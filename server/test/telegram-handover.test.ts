import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test, type TestContext } from "node:test";
import { Api } from "grammy";
import { openPortableDb } from "../../extension/src/database.ts";
import { createHostingApi } from "../../extension/src/hosting-api.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { createApp } from "../src/api.ts";
import { BotRunner } from "../src/bot.ts";
import type { DB } from "../src/db.ts";
import { setHostingEnabled } from "../src/hosting.ts";
import { createMetrics } from "../src/metrics.ts";
import { createRelayClient } from "../src/relay.ts";
import { Service } from "../src/service.ts";
import { currentVersion, getSetting, loadConfig, saveConfig, setSetting } from "../src/store.ts";
import { bindChats, configuredDb, DATA_A, fakeFetcher, FIXTURE } from "./helpers.ts";

const token = "123456:ABCDEFGHIJKLMNOPQRSTUVWX";
const otherToken = "987654:ZYXWVUTSRQPONMLKJIHGFEDC";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Bound = { key: string; chat_id: string | null; tg_id: string | null; tg_source: string | null; payment_reminder: number };
const contacts = (db: DB) => db.prepare("SELECT key, chat_id, tg_id, tg_source, payment_reminder FROM contacts ORDER BY key").all() as Bound[];
const cardSettings = (db: DB) => loadConfig(db).cards.map((c) => ({ fiDeviceId: c.fiDeviceId, limitGb: c.limitGb, warningPercent: c.warningPercent, alertsEnabled: c.alertsEnabled, contact: c.contact })).sort((a, b) => a.fiDeviceId.localeCompare(b.fiDeviceId));

/**
 * Telegram's long-poll contract shared by both sides: getUpdates holds until an update at or after `offset` exists,
 * a higher offset acknowledges earlier updates, and a second consumer while one is held is a conflict (409).
 */
function telegramServer() {
  const queue: { update_id: number; message: Record<string, unknown> }[] = [];
  const wakers = new Set<() => void>();
  const sent: string[] = [];
  const state = { active: 0, conflicts: 0, nextId: 100 };
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const method = new URL(String(input)).pathname.split("/").at(-1)!;
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (method === "getMe") return Response.json({ ok: true, result: { id: 1, is_bot: true, first_name: "Bot", username: "own_bot" } });
    if (method === "sendMessage") { sent.push(String(body.chat_id)); return Response.json({ ok: true, result: { message_id: 1, date: 0, chat: { id: body.chat_id, type: "private" } } }); }
    if (method !== "getUpdates") return Response.json({ ok: true, result: true });
    if (state.active) { state.conflicts++; return Response.json({ ok: false, error_code: 409, description: "Conflict: terminated by other getUpdates request" }); }
    state.active++;
    let held = true;
    const release = () => { if (held) { held = false; state.active--; } };
    // A client abort ends the request at once, as closing the connection does for Telegram.
    init?.signal?.addEventListener("abort", release);
    try {
      queue.splice(0, queue.filter((u) => u.update_id < (body.offset ?? 0)).length);
      const deadline = performance.now() + (body.timeout ?? 0) * 1000;
      while (!queue.length && performance.now() < deadline && !init?.signal?.aborted) {
        await new Promise<void>((resolve) => {
          const done = () => { clearTimeout(timer); wakers.delete(done); init?.signal?.removeEventListener("abort", done); resolve(); };
          const timer = setTimeout(done, deadline - performance.now());
          wakers.add(done);
          init?.signal?.addEventListener("abort", done);
        });
      }
      if (init?.signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
      return Response.json({ ok: true, result: queue.slice(0, 100) });
    } finally { release(); }
  };
  const push = (chatId: number, text = "/usage") => {
    const id = state.nextId++;
    queue.push({ update_id: id, message: { message_id: id, date: 0, from: { id: chatId, is_bot: false, first_name: "Test" }, chat: { id: chatId, type: "private", first_name: "Test" }, text } });
    for (const wake of [...wakers]) wake();
  };
  return { fetch, push, sent, state };
}
type TelegramServer = ReturnType<typeof telegramServer>;

/**
 * A server that hosts the user's account but has no bot yet, and an extension with its own bot and connected contacts.
 * With `telegram`, both sides really poll one simulated Telegram: the server through its bot runner, the extension
 * through its continuous long poll.
 */
async function setup(t: TestContext, prepare: (server: DB) => void = () => {}, { telegram }: { telegram?: TelegramServer } = {}) {
  const server = configuredDb();
  server.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL").run();
  setHostingEnabled(server, true);
  prepare(server);
  const svc = new Service({ db: server, dataDir: mkdtempSync(join(tmpdir(), "gf-handover-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} }, telegram: true });
  const runner = new BotRunner(server, { fetch: telegram?.fetch as typeof fetch });
  const restarts = mock.method(svc, "tokenChanged", () => { if (telegram) void runner.restart(getSetting(server, "telegram_token")); });
  const release = mock.method(svc.bot, "release", () => runner.release());
  const bot: { method: string; offset?: number }[] = [];
  const app = createApp(svc, svc.login, createMetrics(server), "/nonexistent", {
    telegramApi: telegram ? (value) => new Api(value, { fetch: telegram.fetch as typeof fetch }) : (value) => ({
      async getMe() { bot.push({ method: "getMe" }); if (value === "000000:BROKENBROKENBROKENBROKEN") throw new Error("Unauthorized"); return { id: 1, is_bot: true, first_name: "Bot", username: "own_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false, has_topics_enabled: false, allows_users_to_create_topics: false } as Awaited<ReturnType<import("grammy").Api["getMe"]>>; },
      async getUpdates(other) { bot.push({ method: "getUpdates", offset: other?.offset }); return []; },
    }),
  });
  const requests: { path: string; method: string; body: string }[] = [];
  const network = { releaseFails: false, handoverFails: false };
  const fetchMock = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://hub.example", "the extension talks only to its paired server");
    requests.push({ path: url.pathname, method: init?.method ?? "GET", body: String(init?.body ?? "") });
    if (network.handoverFails && url.pathname === "/relay/client/telegram" && init?.method === "PUT") throw new TypeError("fetch failed");
    if (network.releaseFails && init?.method === "DELETE") throw new TypeError("fetch failed");
    return app.request(url.pathname + url.search, { ...init, headers: { ...(init?.headers as Record<string, string>), host: "hub.example" } });
  });
  const logs: string[] = [];
  for (const level of ["log", "warn", "error", "info"] as const) mock.method(console, level, (...args: unknown[]) => { logs.push(args.map(String).join(" ")); });

  const db = await openPortableDb();
  const alarms = new Map<string, number>();
  const ext = new BrowserMonitor(db, { async persist() {}, async alarm(name, minutes) { alarms.set(name, minutes); }, async clearAlarm(name) { alarms.delete(name); }, async openFi() {}, ...(telegram ? { async keepAlive() {} } : {}) }, telegram ? { telegramFetch: telegram.fetch as typeof fetch } : {});
  const cfg = loadConfig(configuredDb());
  for (const card of cfg.cards) { card.limitGb = 7; card.warningPercent = 75; }
  cfg.cards.find((c) => c.fiDeviceId === DATA_A)!.alertsEnabled = false;
  saveConfig(db, cfg, currentVersion(db));
  bindChats(db, cfg.contacts);
  db.prepare("UPDATE contacts SET tg_id = 'alice', tg_source = 'verified' WHERE key = 'admin'").run();
  db.prepare("UPDATE contacts SET payment_reminder = 1 WHERE key = 'c1'").run();
  setSetting(db, "telegram_token", token);
  setSetting(db, "telegram_bot_username", "own_bot");
  setSetting(db, "telegram_offset", "42");
  const client = createRelayClient(server, "Chrome");
  setSetting(db, "telegram_relay_url", "https://hub.example");
  setSetting(db, "telegram_relay_token", client.token);
  setSetting(db, "telegram_relay_client", client.clientId);
  await ext.schedule();
  const hostingApp = createHostingApi(ext);
  const hosting = async (enabled: boolean) => {
    const response = await hostingApp.request("/api/browser/hosting", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) });
    return { status: response.status, body: await response.json() as { error?: string } };
  };
  t.after(async () => {
    setSetting(db, "telegram_enabled", "0");
    await ext.schedule();
    await runner.stop();
    await sleep(20);
    fetchMock.mock.restore(); mock.restoreAll(); svc.stop(); server.close(); db.close();
  });
  return { server, db, ext, alarms, client, bot, requests, network, logs, restarts, release, runner, hosting, call: (path: string, init: RequestInit) => app.request(path, { ...init, headers: { "content-type": "application/json", host: "hub.example", ...(init.headers as Record<string, string>) } }) };
}

test("turning hosting on moves the bot, chat bindings and SIM settings to the server, which takes over polling", async (t) => {
  const s = await setup(t);
  const before = currentVersion(s.server);
  assert.equal(s.alarms.get("monitor:telegram"), 0.5);
  const result = await s.hosting(true);
  assert.equal(result.status, 200, result.body.error ?? "");
  assert.equal(getSetting(s.server, "telegram_token"), token);
  assert.equal(getSetting(s.server, "telegram_bot_username"), "own_bot");
  assert.equal(getSetting(s.server, "notify_enabled"), "1");
  assert.deepEqual(contacts(s.server), contacts(s.db), "contacts keep their chats, verified usernames and reminders: nobody is invited again");
  assert.deepEqual(cardSettings(s.server), cardSettings(s.db));
  assert.equal(currentVersion(s.server), before + 1, "the change is one config version on the server");
  assert.deepEqual(s.bot, [{ method: "getMe" }, { method: "getUpdates", offset: 42 }], "already answered messages are acknowledged, not answered again");
  assert.equal(s.restarts.mock.callCount(), 1, "the server restarts its long poll with the adopted token");
  assert.equal(s.alarms.has("monitor:telegram"), false, "the extension stopped polling before the server started");
  assert.equal(getSetting(s.db, "telegram_token"), token);
  const handover = s.requests.filter((r) => r.path === "/relay/client/telegram");
  assert.equal(handover.length, 1);
  assert.ok(s.requests.findIndex((r) => r.path === "/relay/client/hosting") < s.requests.findIndex((r) => r.path === "/relay/client/telegram"));
  for (const line of s.logs) assert.doesNotMatch(line, /ABCDEFGHIJKLMNOPQRSTUVWX/);
});

test("first bot handover preserves monthly fees already saved on the server", async (t) => {
  const s = await setup(t, (db) => {
    const config = loadConfig(db); config.cards.find((c) => c.id === "data_a")!.monthlyFeeCents = 1299;
    config.cards.find((c) => c.id === "data_b")!.monthlyFeeCents = 0;
    saveConfig(db, config, currentVersion(db));
  });
  const config = loadConfig(s.db); config.cards.find((c) => c.id === "data_a")!.monthlyFeeCents = null;
  config.cards.find((c) => c.id === "data_c")!.monthlyFeeCents = 750;
  config.cards.find((c) => c.id === "data_b")!.monthlyFeeCents = 600;
  saveConfig(s.db, config, currentVersion(s.db));
  assert.equal((await s.hosting(true)).status, 200);
  const cards = loadConfig(s.server).cards;
  assert.equal(cards.find((c) => c.id === "data_a")!.monthlyFeeCents, 1299);
  assert.equal(cards.find((c) => c.id === "data_c")!.monthlyFeeCents, 750);
  assert.equal(cards.find((c) => c.id === "data_b")!.monthlyFeeCents, 0);
  assert.ok(getSetting(s.server, "telegram_token"));
  assert.deepEqual(contacts(s.server), contacts(s.db));
});

test("maintenance hands over a bot when hosting was enabled before handover support", async (t) => {
  const s = await setup(t);
  setSetting(s.db, "browser_hosting_enabled", "1");
  s.server.prepare("UPDATE relay_clients SET hosting = 1 WHERE id = ?").run(s.client.clientId);
  await s.ext.maintain();
  assert.ok(getSetting(s.server, "telegram_token"), "the already-hosted extension must deliver its bot");
  assert.deepEqual(contacts(s.server), contacts(s.db));
  assert.deepEqual(cardSettings(s.server), cardSettings(s.db));
  assert.equal(getSetting(s.db, "telegram_handed_over_to"), s.client.clientId);
  const count = s.requests.filter((r) => r.path === "/relay/client/telegram").length;
  await s.ext.maintain();
  assert.equal(s.requests.filter((r) => r.path === "/relay/client/telegram").length, count, "successful handover is not repeated on every maintenance tick");
});

test("a stale successful handover marker cannot hide a server that no longer has the bot", async (t) => {
  const s = await setup(t);
  assert.equal((await s.hosting(true)).status, 200);
  const count = s.requests.filter((r) => r.path === "/relay/client/telegram").length;
  for (const key of ["telegram_token", "telegram_bot_username", "telegram_token_client"]) setSetting(s.server, key, null);
  s.server.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL").run();
  await s.ext.maintain();
  assert.equal(getSetting(s.server, "telegram_token"), token);
  assert.deepEqual(contacts(s.server), contacts(s.db));
  assert.equal(s.requests.filter((r) => r.path === "/relay/client/telegram").length, count + 1);
  await s.ext.maintain();
  assert.equal(s.requests.filter((r) => r.path === "/relay/client/telegram").length, count + 1);
});

test("a failed upgrade handover stays visible and is delivered on the next maintenance", async (t) => {
  const s = await setup(t);
  setSetting(s.db, "browser_hosting_enabled", "1");
  s.network.handoverFails = true;
  await s.ext.maintain();
  assert.equal(getSetting(s.server, "telegram_token"), null);
  assert.equal(getSetting(s.db, "telegram_handed_over_to"), null);
  assert.ok(s.ext.hosting.state().error);
  s.network.handoverFails = false;
  await s.ext.maintain();
  assert.ok(getSetting(s.server, "telegram_token"));
  assert.equal(s.ext.hosting.state().error, null);
  assert.deepEqual(contacts(s.server), contacts(s.db));
});

test("maintenance does not repeatedly submit a bot already configured on the server", async (t) => {
  const s = await setup(t, (server) => setSetting(server, "telegram_token", token));
  assert.equal((await s.hosting(true)).status, 200);
  const count = s.requests.filter((r) => r.path === "/relay/client/telegram").length;
  await s.ext.maintain();
  assert.equal(s.requests.filter((r) => r.path === "/relay/client/telegram").length, count);
});

test("turning hosting off waits for an upgrade handover before taking the bot back", async (t) => {
  const s = await setup(t);
  setSetting(s.db, "browser_hosting_enabled", "1");
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const call = s.ext.connection.call.bind(s.ext.connection);
  mock.method(s.ext.connection, "call", async (...[path, init]: Parameters<typeof s.ext.connection.call>) => {
    if (path === "/relay/client/telegram" && init?.method === "PUT") {
      entered.resolve();
      await resume.promise;
    }
    return call(path, init);
  });
  const maintenance = s.ext.maintain();
  await entered.promise;
  const disabled = s.hosting(false);
  await sleep(20);
  resume.resolve();
  await maintenance;
  assert.equal((await disabled).status, 200);
  assert.equal(s.ext.hosting.enabled(), false);
  assert.equal(Boolean(getSetting(s.server, "telegram_token")), false, "the server must not start polling after local mode resumes");
  assert.equal(getSetting(s.db, "telegram_handed_over_to"), null);
});

test("repeating the handover for the same bot is idempotent", async (t) => {
  const s = await setup(t);
  assert.equal((await s.hosting(true)).status, 200);
  const version = currentVersion(s.server);
  // Settings edited on the web app while hosted must survive a repeated handover.
  s.server.prepare("UPDATE cards SET limit_gb = 20").run();
  const snapshot = { token: getSetting(s.server, "telegram_token"), contacts: contacts(s.server), cards: cardSettings(s.server) };
  assert.equal((await s.hosting(true)).status, 200);
  assert.deepEqual({ token: getSetting(s.server, "telegram_token"), contacts: contacts(s.server), cards: cardSettings(s.server) }, snapshot);
  assert.equal(currentVersion(s.server), version);
  assert.equal(s.bot.length, 2, "a bot the server already polls is not contacted again, which would cut its poll off");
});

test("turning hosting off gives the bot back with the server's current bindings, settings and offset", async (t) => {
  const s = await setup(t);
  assert.equal((await s.hosting(true)).status, 200);
  // While hosted, the web app changes settings and a contact connects or changes a subscription on the server.
  s.server.prepare("UPDATE cards SET limit_gb = 20").run();
  s.server.prepare("INSERT INTO contacts (key, name, chat_id, connected_at, tg_id, tg_source) VALUES ('c9', 'Web', '1009', 5, 'web_user', 'verified')").run();
  s.server.prepare("UPDATE contacts SET payment_reminder = 0 WHERE key = 'c1'").run();
  s.release.mock.mockImplementation(async () => 77);
  const expected = { contacts: contacts(s.server), cards: cardSettings(s.server) };
  s.requests.length = 0;
  const result = await s.hosting(false);
  assert.equal(result.status, 200, result.body.error ?? "");
  assert.deepEqual(s.requests.map((r) => `${r.method} ${r.path}`), ["DELETE /relay/client/telegram"]);
  assert.doesNotMatch(s.requests[0].body, /ABCDEFGHIJKLMNOPQRSTUVWX/);
  assert.deepEqual({ contacts: contacts(s.db), cards: cardSettings(s.db) }, expected, "contacts need no new invitation");
  assert.equal(getSetting(s.db, "telegram_offset"), "77", "the extension resumes where the server stopped");
  assert.equal(getSetting(s.db, "telegram_token"), token);
  assert.equal(getSetting(s.server, "telegram_token"), null, "the server forgot the bot");
  assert.equal(getSetting(s.server, "telegram_token_client"), null);
  assert.equal((s.server.prepare("SELECT COUNT(*) AS n FROM contacts WHERE chat_id IS NOT NULL").get() as { n: number }).n, 0);
  assert.equal(s.alarms.get("monitor:telegram"), 0.5, "the extension polls again");
  assert.equal(s.ext.hosting.enabled(), false);

  assert.equal((await s.hosting(true)).status, 200, "the next handover is not blocked by stale bindings");
  assert.deepEqual({ contacts: contacts(s.server), cards: cardSettings(s.server) }, { contacts: contacts(s.db), cards: cardSettings(s.db) });
  for (const line of s.logs) assert.doesNotMatch(line, /ABCDEFGHIJKLMNOPQRSTUVWX/);
});

test("on, off and on again: both sides poll one Telegram without a conflict, a lost or a repeated reply", async (t) => {
  const telegram = telegramServer();
  const s = await setup(t, () => {}, { telegram });
  const chats: number[] = [];
  const message = (wait = true) => { const chat = 3000 + chats.length; chats.push(chat); telegram.push(chat); return wait ? until(() => telegram.sent.includes(String(chat))) : Promise.resolve(); };
  const until = async (done: () => boolean) => { const end = performance.now() + 3000; while (!done() && performance.now() < end) await sleep(5); assert.ok(done(), "no reply within 3 s"); };
  await sleep(30);
  assert.ok(s.ext.telegramPolling());
  await message();
  assert.equal((await s.hosting(true)).status, 200);
  await message();
  await message(false);
  assert.equal((await s.hosting(false)).status, 200);
  await message(false);
  assert.equal((await s.hosting(true)).status, 200);
  await message(false);
  await until(() => chats.every((chat) => telegram.sent.includes(String(chat))));
  assert.equal((await s.hosting(false)).status, 200);
  await message();
  await sleep(200);
  assert.deepEqual(chats.map((chat) => telegram.sent.filter((c) => c === String(chat)).length), chats.map(() => 1), "every message is answered exactly once");
  assert.equal(telegram.state.conflicts, 0);
  assert.deepEqual(contacts(s.server).map((c) => c.chat_id).filter(Boolean), [], "the server holds no bindings once the bot is back");
  assert.deepEqual(contacts(s.db).filter((c) => c.chat_id).map((c) => c.key), ["admin", "c1", "c2"]);
});

test("a failed release keeps hosting on, so exactly one side keeps receiving", async (t) => {
  const s = await setup(t);
  assert.equal((await s.hosting(true)).status, 200);
  s.network.releaseFails = true;
  const offline = await s.hosting(false);
  assert.equal(offline.status, 400);
  assert.match(offline.body.error!, /无法连接/);
  assert.equal(s.ext.hosting.enabled(), true);
  assert.equal(s.alarms.has("monitor:telegram"), false, "the extension does not poll while the server still does");
  assert.equal(getSetting(s.server, "telegram_token"), token);

  s.network.releaseFails = false;
  s.release.mock.mockImplementation(async () => { throw new Error("network"); });
  const restarts = s.restarts.mock.callCount();
  const failed = await s.hosting(false);
  assert.equal(failed.status, 400);
  assert.match(failed.body.error!, /暂时无法停止/);
  assert.equal(s.ext.hosting.enabled(), true);
  assert.equal(getSetting(s.server, "telegram_token"), token);
  assert.equal(s.restarts.mock.callCount(), restarts + 1, "the server resumes its own poll");

  s.release.mock.mockImplementation(async () => 0);
  assert.equal((await s.hosting(false)).status, 200);
  assert.equal(s.ext.hosting.enabled(), false);
});

test("only the client that handed the bot over can take it back; a bot set up on the web app stays", async (t) => {
  await t.test("another client or no credential", async (t) => {
    const s = await setup(t);
    assert.equal((await s.hosting(true)).status, 200);
    const other = createRelayClient(s.server, "Other");
    assert.equal((await s.call("/relay/client/telegram", { method: "DELETE" })).status, 401);
    const refused = await s.call("/relay/client/telegram", { method: "DELETE", headers: { authorization: `Bearer ${other.token}` } });
    assert.equal(refused.status, 409);
    assert.match((await refused.json() as { error: string }).error, /不是由这个插件迁移来的/);
    assert.equal(getSetting(s.server, "telegram_token"), token);
    assert.equal(s.release.mock.callCount(), 0);
  });
  await t.test("a bot configured on the web app", async (t) => {
    const s = await setup(t, (server) => { setSetting(server, "telegram_token", token); setSetting(server, "telegram_bot_username", "own_bot"); });
    assert.equal((await s.hosting(true)).status, 200);
    s.requests.length = 0;
    assert.equal((await s.hosting(false)).status, 200);
    assert.deepEqual(s.requests, [], "nothing to take back");
    const refused = await s.call("/relay/client/telegram", { method: "DELETE", headers: { authorization: `Bearer ${s.client.token}` } });
    assert.equal(refused.status, 409);
    assert.equal(getSetting(s.server, "telegram_token"), token);
  });
});

test("a new contact connected in the extension is added on the next handover without touching the server's", async (t) => {
  const s = await setup(t);
  assert.equal((await s.hosting(true)).status, 200);
  assert.equal((await s.hosting(false)).status, 200);
  s.db.prepare("INSERT INTO contacts (key, name, chat_id, connected_at) VALUES ('c9', 'New', '1009', 1)").run();
  assert.equal((await s.hosting(true)).status, 200);
  assert.equal((s.server.prepare("SELECT chat_id FROM contacts WHERE key = 'c9'").get() as { chat_id: string }).chat_id, "1009");
});

test("a server with another bot or with bindings of its own is never overwritten", async (t) => {
  for (const [name, prepare, message] of [
    ["another bot", (db: DB) => setSetting(db, "telegram_token", otherToken), /另一个 Telegram 机器人/],
    ["bindings without a bot", (db: DB) => db.prepare("UPDATE contacts SET chat_id = '2001' WHERE key = 'admin'").run(), /已有联系人连接了 Telegram/],
    ["the same bot with a contact bound elsewhere", (db: DB) => { setSetting(db, "telegram_token", token); db.prepare("UPDATE contacts SET chat_id = '2001' WHERE key = 'admin'").run(); }, /已有联系人连接了 Telegram/],
  ] as const) {
    await t.test(name, async (t) => {
      const s = await setup(t, prepare);
      const before = { token: getSetting(s.server, "telegram_token"), contacts: contacts(s.server), cards: cardSettings(s.server), version: currentVersion(s.server) };
      const result = await s.hosting(true);
      assert.equal(result.status, 400);
      assert.match(result.body.error!, message);
      assert.deepEqual({ token: getSetting(s.server, "telegram_token"), contacts: contacts(s.server), cards: cardSettings(s.server), version: currentVersion(s.server) }, before);
      assert.equal(s.ext.hosting.enabled(), false, "hosting stays off so the user's own bot keeps working");
      assert.equal(s.restarts.mock.callCount(), 0);
      await s.ext.schedule();
      assert.equal(s.alarms.get("monitor:telegram"), 0.5);
    });
  }
});

test("a bot the server cannot reach is not adopted", async (t) => {
  const s = await setup(t);
  setSetting(s.db, "telegram_token", "000000:BROKENBROKENBROKENBROKEN");
  const result = await s.hosting(true);
  assert.equal(result.status, 400);
  assert.match(result.body.error!, /连不上这个 Telegram 机器人/);
  assert.equal(getSetting(s.server, "telegram_token"), null);
});

test("only a paired client that switched to hosting may hand over a bot", async (t) => {
  const s = await setup(t);
  const body = JSON.stringify({ token, enabled: true, offset: 0, contacts: [], cards: [] });
  const put = (authorization?: string, payload = body) => s.call("/relay/client/telegram", { method: "PUT", body: payload, headers: authorization ? { authorization } : {} });
  assert.equal((await put()).status, 401);
  assert.equal((await put("Bearer wrong")).status, 401);
  assert.equal((await put(`Bearer ${s.client.token}`)).status, 409, "paired but not hosting");
  s.server.prepare("UPDATE relay_clients SET hosting = 1 WHERE id = ?").run(s.client.clientId);
  setHostingEnabled(s.server, false);
  assert.equal((await put(`Bearer ${s.client.token}`)).status, 409, "hosting off on the server");
  setHostingEnabled(s.server, true);
  for (const bad of [{}, { token: "x", enabled: true, offset: 0, contacts: [], cards: [] }, { token, enabled: true, offset: -1, contacts: [], cards: [] }, { token, enabled: true, offset: 0, contacts: [], cards: [{ fiDeviceId: "d", limitGb: 1, warningPercent: 80, alertsEnabled: true, contact: "missing" }] }]) {
    assert.equal((await put(`Bearer ${s.client.token}`, JSON.stringify(bad))).status, 400);
  }
  const ok = await put(`Bearer ${s.client.token}`);
  assert.equal(ok.status, 200);
  assert.doesNotMatch(await ok.text(), /ABCDEFGHIJKLMNOPQRSTUVWX/, "the token is never echoed");
  s.server.prepare("DELETE FROM relay_clients").run();
  assert.equal((await put(`Bearer ${s.client.token}`)).status, 401, "a revoked client is refused");
});

test("the server bot answers within 2 s at p95 with its long poll", async (t) => {
  const db = configuredDb();
  const queue: { update_id: number; message: Record<string, unknown> }[] = [];
  const wakers = new Set<() => void>();
  const sent: { chat: string; at: number }[] = [];
  let nextId = 1;
  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const method = new URL(String(input)).pathname.split("/").at(-1)!;
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (method === "getMe") return Response.json({ ok: true, result: { id: 1, is_bot: true, first_name: "Bot", username: "own_bot" } });
    if (method === "sendMessage") { sent.push({ chat: String(body.chat_id), at: performance.now() }); return Response.json({ ok: true, result: { message_id: 1, date: 0, chat: { id: body.chat_id, type: "private" } } }); }
    if (method !== "getUpdates") return Response.json({ ok: true, result: true });
    queue.splice(0, queue.filter((u) => u.update_id < (body.offset ?? 0)).length);
    const deadline = performance.now() + (body.timeout ?? 0) * 1000;
    while (!queue.length && performance.now() < deadline && !init?.signal?.aborted) {
      await new Promise<void>((resolve) => {
        const done = () => { clearTimeout(timer); wakers.delete(done); init?.signal?.removeEventListener("abort", done); resolve(); };
        const timer = setTimeout(done, deadline - performance.now());
        wakers.add(done);
        init?.signal?.addEventListener("abort", done);
      });
    }
    if (init?.signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
    return Response.json({ ok: true, result: queue.slice(0, 100) });
  };
  const runner = new BotRunner(db, { fetch: fakeFetch as typeof fetch });
  t.after(async () => { await runner.stop(); db.close(); });
  await runner.restart(token);
  const latencies: number[] = [];
  for (let i = 0; i < 20; i++) {
    await sleep(50 + Math.random() * 400);
    const id = nextId++;
    queue.push({ update_id: id, message: { message_id: id, date: 0, from: { id: 1001, is_bot: false, first_name: "Admin" }, chat: { id: 1001, type: "private", first_name: "Admin" }, text: i % 2 ? "/usage" : "/daily" } });
    const at = performance.now();
    for (const wake of [...wakers]) wake();
    while (!sent.some((m) => m.at >= at) && performance.now() - at < 5000) await sleep(5);
    const reply = sent.find((m) => m.at >= at);
    assert.ok(reply, `message ${i} got no reply`);
    latencies.push(reply.at - at);
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
  t.diagnostic(`server long poll: n=${sorted.length} p50=${sorted[9].toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${sorted.at(-1)!.toFixed(1)}ms`);
  assert.ok(p95 < 2000, `p95 ${p95} ms`);
});
