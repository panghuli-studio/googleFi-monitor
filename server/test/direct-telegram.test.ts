import assert from "node:assert/strict";
import { test } from "node:test";
import { GrammyError } from "grammy";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { createApi } from "../src/api-core.ts";
import { createContact, issueInvite } from "../src/contacts.ts";
import { getSetting, setSetting, loadConfig, saveConfig } from "../src/store.ts";

import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { openIncident } from "../src/events.ts";
import { configuredDb, bindChats, ACCOUNT } from "./helpers.ts";

const token = "123456:ABCDEFGHIJKLMNOPQRSTUVWX";
const nextToken = "987654:ZYXWVUTSRQPONMLKJIHGFEDC";
const message = (id: number, chat: number, text: string, type = "private") => ({ update_id: id, message: { message_id: id, date: 0, from: { id: chat, is_bot: false, first_name: "Test", username: "verified_name" }, chat: { id: chat, type, first_name: "Test" }, text } });

async function setup(bytes?: Uint8Array) {
  const db = await openPortableDb(bytes);
  const requests: { method: string; body: Record<string, unknown> }[] = [];
  const updates: unknown[] = [];
  let failure: { method: string; code: number } | null = null;
  let persisted: Uint8Array = new Uint8Array();
  const alarms = new Map<string, number>();
  const svc = new BrowserMonitor(db, {
    async persist() { persisted = db.export(); },
    async alarm(name, minutes) { alarms.set(name, minutes); },
    async clearAlarm(name) { alarms.delete(name); }, async openFi() {},
  }, { telegramFetch: async (input, init) => {
    assert.equal(new URL(String(input)).origin, "https://api.telegram.org");
    const method = new URL(String(input)).pathname.split("/").at(-1)!;
    const body = JSON.parse(String(init?.body));
    requests.push({ method, body });
    if (failure?.method === method) return Response.json({ ok: false, error_code: failure.code, description: failure.code === 409 ? "Conflict: another getUpdates consumer" : "Service unavailable" });
    return Response.json({ ok: true, result: method === "getMe" ? { id: 123456, is_bot: true, first_name: "Test", username: "sample_bot" } : method === "getUpdates" ? updates.splice(0) : true });
  } });
  const app = createApi(svc, { current: () => null, async start() { throw new Error("unused"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } });
  const call = (path: string, body: unknown) => app.request(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const configure = (value = token) => call("/api/telegram/token", { token: value });
  return { db, svc, requests, updates, alarms, call, configure, bytes: () => persisted, fail: (method: string, code: number) => { failure = { method, code }; }, recover: () => { failure = null; } };
}

test("direct replies, offset and invite binding recover after a worker restart without replaying updates", async (t) => {
  const s = await setup(); t.after(() => s.db.close());
  assert.equal((await s.configure()).status, 200);
  const key = createContact(s.db, "Alice", []);
  const invite = issueInvite(s.db, key);
  s.updates.push(message(41, 1001, `/start ${invite.token}`));
  s.fail("sendMessage", 503);
  await assert.rejects(s.svc.pollNow());
  assert.equal(getSetting(s.db, "telegram_offset"), "42");
  assert.equal((s.db.prepare("SELECT chat_id FROM contacts WHERE key = ?").get(key) as { chat_id: string }).chat_id, "1001");
  const restored = await setup(s.bytes()); t.after(() => restored.db.close());
  restored.db.prepare("UPDATE telegram_replies SET next_attempt_at = 0").run();
  restored.updates.push(message(41, 1001, `/start ${invite.token}`));
  await restored.svc.pollNow();
  assert.equal(restored.requests.find((r) => r.method === "getUpdates")!.body.offset, 42);
  const sent = restored.requests.filter((r) => r.method === "sendMessage");
  assert.equal(sent.length, 1);
  assert.match(String(sent[0].body.text), /已接通/);
  assert.doesNotMatch(String(sent[0].body.text), /已被使用/);
  assert.equal((restored.db.prepare("SELECT sent FROM telegram_replies WHERE update_id = 41").get() as { sent: number }).sent, 1);
  await restored.svc.pollNow();
  assert.equal(restored.requests.filter((r) => r.method === "sendMessage").length, 1);
});

test("group invitations are never redeemed and unauthorized usage discloses no data", async (t) => {
  const s = await setup(); t.after(() => s.db.close()); await s.configure();
  const key = createContact(s.db, "Alice", []);
  const invite = issueInvite(s.db, key);
  s.updates.push(message(1, -100, `/start ${invite.token}`, "supergroup"), message(2, 999, "/usage"));
  await s.svc.pollNow();
  assert.equal((s.db.prepare("SELECT chat_id FROM contacts WHERE key = ?").get(key) as { chat_id: string | null }).chat_id, null);
  assert.equal(s.requests.filter((r) => r.method === "leaveChat").length, 1);
  assert.deepEqual(s.requests.filter((r) => r.method === "sendMessage").map((r) => r.body.text), ["请使用邀请链接接通本机器人。"]);
});

test("changing tokens clears old bindings, invitations and pending replies while saving the same token is idempotent", async (t) => {
  const s = await setup(); t.after(() => s.db.close()); await s.configure();
  const key = createContact(s.db, "Alice", []);
  const invite = issueInvite(s.db, key);
  s.updates.push(message(1, 1001, `/start ${invite.token}`));
  await s.svc.pollNow();
  const same = await s.configure(); assert.equal(same.status, 200);
  assert.equal((s.db.prepare("SELECT chat_id FROM contacts WHERE key = ?").get(key) as { chat_id: string }).chat_id, "1001");
  assert.equal(getSetting(s.db, "telegram_offset"), "2");
  assert.equal((await s.configure(nextToken)).status, 200);
  const contact = s.db.prepare("SELECT chat_id, tg_source FROM contacts WHERE key = ?").get(key) as { chat_id: string | null; tg_source: string | null };
  assert.deepEqual(contact, { chat_id: null, tg_source: null });
  assert.equal(getSetting(s.db, "telegram_offset"), null);
  assert.equal((s.db.prepare("SELECT count(*) AS n FROM invites").get() as { n: number }).n, 0);
  assert.equal((s.db.prepare("SELECT count(*) AS n FROM telegram_replies").get() as { n: number }).n, 0);
});

test("notification off retains contacts and token, stops polling and restores the 30-second alarm on enable", async (t) => {
  const s = await setup(); t.after(() => s.db.close()); await s.configure();
  const key = createContact(s.db, "Alice", []);
  assert.equal(s.alarms.get("monitor:telegram"), 0.5);
  assert.equal((await s.call("/api/telegram/enabled", { enabled: false })).status, 200);
  assert.equal(s.alarms.has("monitor:telegram"), false);
  const before = s.requests.length;
  await s.svc.pollNow(); await s.svc.flush(); await s.svc.bot.syncCommands();
  assert.equal(s.requests.length, before);
  assert.equal(getSetting(s.db, "telegram_token"), token);
  assert.ok(s.db.prepare("SELECT 1 FROM contacts WHERE key = ?").get(key));
  assert.equal((await s.call("/api/telegram/enabled", { enabled: true })).status, 200);
  assert.equal(s.alarms.get("monitor:telegram"), 0.5);
});

test("hosted mode stops all local Telegram work and does not send the local token to any backend", async (t) => {
  const s = await setup(); t.after(() => s.db.close()); await s.configure();
  setSetting(s.db, "browser_hosting_enabled", "1");
  await s.svc.schedule();
  const before = s.requests.length;
  await s.svc.pollNow(); await s.svc.syncTelegram(); await s.svc.flush(); await s.svc.maintain();
  await assert.rejects(s.svc.collectNow(), /请先连接网页版后台/, "hosted collection reads the platform, never Telegram or Fi");
  assert.equal(s.requests.length, before);
  assert.equal(s.alarms.has("monitor:telegram"), false);
  assert.equal([...s.alarms.keys()].some((name) => name.startsWith("monitor:collect")), false);
  assert.equal((await s.configure(nextToken)).status, 400);
  assert.equal(getSetting(s.db, "telegram_token"), token);
});

test("Telegram conflict is retained as an actionable error and rejects an explicit poll", async (t) => {
  const s = await setup(); t.after(() => s.db.close()); await s.configure();
  s.fail("getUpdates", 409);
  await assert.rejects(s.svc.pollNow(), (error: unknown) => error instanceof GrammyError && error.error_code === 409);
  assert.match(getSetting(s.db, "telegram_error")!, /正被别处同时使用/);
  assert.doesNotMatch(getSetting(s.db, "telegram_error")!, /ABCDEFGHIJKLMNOPQRSTUVWX/);
});


test("versioned reply migration upgrades an existing extension queue without losing its records", (t) => {
  const db = openDb(":memory:", MIGRATIONS.findIndex((sql) => sql.includes("ALTER TABLE telegram_replies"))); t.after(() => db.close());
  db.exec("CREATE TABLE telegram_replies (update_id INTEGER PRIMARY KEY, chat_id TEXT NOT NULL, text TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0)");
  db.prepare("INSERT INTO telegram_replies(update_id,chat_id,text) VALUES (1,'1001','old reply')").run();
  migrate(db);
  assert.deepEqual(db.prepare("SELECT update_id, text, next_part, attempts, command_text FROM telegram_replies").all(), [{ update_id: 1, text: "old reply", next_part: 0, attempts: 0, command_text: "" }]);
});

test("the direct notification outbox survives restart and does not resend a persisted delivery", async (t) => {
  const s = await setup(); t.after(() => s.db.close()); await s.configure();
  const fixture = configuredDb(); t.after(() => fixture.close());
  const cfg = loadConfig(fixture);
  saveConfig(s.db, cfg, 0);
  bindChats(s.db, cfg.contacts);
  openIncident(s.db, "login", ACCOUNT, "Login required", { accountId: ACCOUNT });
  s.fail("sendMessage", 503);
  await s.svc.flush();
  assert.equal((s.db.prepare("SELECT status FROM outbox").get() as { status: string }).status, "pending");
  const resumed = await setup(s.bytes()); t.after(() => resumed.db.close());
  resumed.db.prepare("UPDATE outbox SET next_attempt_at = 0").run();
  await resumed.svc.flush();
  assert.equal(resumed.requests.filter((r) => r.method === "sendMessage").length, 1);
  const delivered = await setup(resumed.bytes()); t.after(() => delivered.db.close());
  await delivered.svc.flush();
  assert.equal(delivered.requests.filter((r) => r.method === "sendMessage").length, 0);
});

test("a queued usage response is regenerated after its contact loses permission", async (t) => {
  const s = await setup(); t.after(() => s.db.close()); await s.configure();
  const fixture = configuredDb(); t.after(() => fixture.close());
  const cfg = loadConfig(fixture); saveConfig(s.db, cfg, 0); bindChats(s.db, cfg.contacts);
  s.updates.push(message(1, 1001, "/usage"));
  s.fail("sendMessage", 503); await assert.rejects(s.svc.pollNow());
  s.db.prepare("UPDATE contacts SET chat_id = NULL WHERE key = 'admin'").run();
  s.db.prepare("UPDATE telegram_replies SET next_attempt_at = 0").run();
  s.recover(); s.requests.length = 0;
  await s.svc.pollNow();
  assert.deepEqual(s.requests.filter((r) => r.method === "sendMessage").map((r) => r.body.text), ["请使用邀请链接接通本机器人。"]);
});


test("a disabled direct bot can validate a replacement token without enabling notifications", async (t) => {
  const s = await setup(); t.after(() => s.db.close());
  assert.equal((await s.call("/api/telegram/enabled", { enabled: false })).status, 200);
  assert.equal((await s.configure()).status, 200);
  assert.equal(getSetting(s.db, "telegram_enabled"), "0");
  assert.equal(s.alarms.has("monitor:telegram"), false);
  const before = s.requests.length;
  await s.svc.pollNow(); assert.equal(s.requests.length, before);
});


test("collection is scheduled before and after the owner accepts the invitation", async (t) => {
  const s = await setup(); t.after(() => s.db.close()); await s.configure();
  const fixture = configuredDb(); t.after(() => fixture.close());
  const cfg = loadConfig(fixture); saveConfig(s.db, cfg, 0); bindChats(s.db, cfg.contacts);
  setSetting(s.db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
  s.db.prepare("UPDATE contacts SET chat_id = NULL WHERE key = 'admin'").run();
  await s.svc.schedule();
  const collectAlarm = `monitor:collect:${encodeURIComponent(ACCOUNT)}`;
  assert.equal(s.alarms.get(collectAlarm), cfg.intervalHours * 60);
  const invite = issueInvite(s.db, "admin");
  s.updates.push(message(1, 1001, `/start ${invite.token}`));
  await s.svc.pollNow();
  assert.equal(s.alarms.get(collectAlarm), cfg.intervalHours * 60);
});

test("direct /usage replies use monospaced text bars and other commands keep their formatting", async (t) => {
  const s = await setup(); t.after(() => s.db.close());
  await s.configure();
  const fixture = configuredDb(); t.after(() => fixture.close());
  const cfg = loadConfig(fixture); saveConfig(s.db, cfg, 0); bindChats(s.db, cfg.contacts);
  const at = Math.floor(Date.now() / 1000);
  s.db.prepare(`INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily)
    VALUES (1, 'data_a', ?, ?, ?, ?, '[]', '[]')`).run(at, at - 86400, at + 86400, 7.5 * 1024 ** 3);
  s.updates.push(message(1, 1002, "/usage@sample_bot"), message(2, 1002, "/help"));
  await s.svc.pollNow();
  const sent = s.requests.filter((r) => r.method === "sendMessage");
  assert.equal(sent.length, 2);
  assert.match(String(sent[0].body.text), /副卡 A\n█{12}░{4} 75%\n7\.50 \/ 10 GB/);
  assert.deepEqual(sent[0].body.entities, [{ type: "pre", offset: 0, length: String(sent[0].body.text).length }]);
  assert.equal(sent[1].body.entities, undefined);
  assert.ok(!s.requests.some((r) => r.method === "sendPhoto"));
});
