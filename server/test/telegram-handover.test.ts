import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test, type TestContext } from "node:test";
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

/** A server that hosts the user's account but has no bot yet, and an extension with its own bot and connected contacts. */
async function setup(t: TestContext, prepare: (server: DB) => void = () => {}) {
  const server = configuredDb();
  server.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL").run();
  setHostingEnabled(server, true);
  prepare(server);
  const svc = new Service({ db: server, dataDir: mkdtempSync(join(tmpdir(), "gf-handover-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} }, telegram: true });
  const restarts = mock.method(svc, "tokenChanged", () => {});
  const bot: { method: string; offset?: number }[] = [];
  const app = createApp(svc, svc.login, createMetrics(server), "/nonexistent", {
    telegramApi: (value) => ({
      async getMe() { bot.push({ method: "getMe" }); if (value === "000000:BROKENBROKENBROKENBROKEN") throw new Error("Unauthorized"); return { id: 1, is_bot: true, first_name: "Bot", username: "own_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false, has_topics_enabled: false, allows_users_to_create_topics: false } as Awaited<ReturnType<import("grammy").Api["getMe"]>>; },
      async getUpdates(other) { bot.push({ method: "getUpdates", offset: other?.offset }); return []; },
    }),
  });
  const requests: { path: string; body: string }[] = [];
  const fetchMock = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://hub.example", "the extension talks only to its paired server");
    requests.push({ path: url.pathname, body: String(init?.body ?? "") });
    return app.request(url.pathname + url.search, { ...init, headers: { ...(init?.headers as Record<string, string>), host: "hub.example" } });
  });
  const logs: string[] = [];
  for (const level of ["log", "warn", "error", "info"] as const) mock.method(console, level, (...args: unknown[]) => { logs.push(args.map(String).join(" ")); });

  const db = await openPortableDb();
  const alarms = new Map<string, number>();
  const ext = new BrowserMonitor(db, { async persist() {}, async alarm(name, minutes) { alarms.set(name, minutes); }, async clearAlarm(name) { alarms.delete(name); }, async openFi() {} });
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
  t.after(() => { fetchMock.mock.restore(); mock.restoreAll(); svc.stop(); server.close(); db.close(); });
  return { server, db, ext, alarms, client, bot, requests, logs, restarts, hosting, call: (path: string, init: RequestInit) => app.request(path, { ...init, headers: { "content-type": "application/json", host: "hub.example", ...(init.headers as Record<string, string>) } }) };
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

test("repeating the handover for the same bot is idempotent and turning hosting off sends nothing back", async (t) => {
  const s = await setup(t);
  assert.equal((await s.hosting(true)).status, 200);
  const version = currentVersion(s.server);
  const snapshot = { contacts: contacts(s.server), cards: cardSettings(s.server) };
  s.requests.length = 0;
  assert.equal((await s.hosting(false)).status, 200);
  assert.equal(s.requests.length, 0, "turning hosting off never returns the token");
  assert.equal(getSetting(s.db, "telegram_token"), token, "the extension keeps its own token");
  // Settings edited on the web app while hosted must survive the next handover.
  s.server.prepare("UPDATE cards SET limit_gb = 20").run();
  snapshot.cards = cardSettings(s.server);
  assert.equal((await s.hosting(true)).status, 200);
  assert.deepEqual({ contacts: contacts(s.server), cards: cardSettings(s.server) }, snapshot);
  assert.equal(currentVersion(s.server), version);
  assert.equal(s.bot.length, 2, "a bot the server already polls is not contacted again, which would cut its poll off");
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
