import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { buildState } from "../src/api-core.ts";
import { Service } from "../src/service.ts";
import { test } from "node:test";
import { handleMessage } from "../src/bot.ts";
import { render, msg } from "../src/i18n.ts";

const NOT_INVITED = render("zh", msg("bot.notInvited"));
const DISCONNECT_NOT_RELEASED = render("zh", msg("bot.disconnectNotReleased"));
import { createContact, ensureMainContact, INVITE_TTL_SECONDS, issueInvite, redeemInvite } from "../src/contacts.ts";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { bindAccount, configReadiness, listContacts, loadConfig, setSetting } from "../src/store.ts";
import { configuredDb, freshDb } from "./helpers.ts";

const T = 1_800_000_000;

function scannedDb() {
  const db = freshDb();
  setSetting(db, "telegram_bot_username", "fi_bot");
  bindAccount(db, "100000000001");
  db.prepare(
    `INSERT INTO cards (id, account_id, fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at)
     VALUES ('main_01', '100000000001', 'd1', '主卡', 'main', 10, 90, NULL, 0), ('data_01', '100000000001', 'd2', '副卡 A', 'data_only', 10, 90, NULL, 0),
            ('data_02', '100000000001', 'd3', '副卡 B', 'data_only', 10, 90, NULL, 0)`,
  ).run();
  return db;
}

test("invite link is one-time and binds the chat on /start", () => {
  const db = scannedDb();
  const inv = issueInvite(db, ensureMainContact(db), T);
  assert.match(inv.link!, /^https:\/\/t\.me\/fi_bot\?start=[\w-]+$/);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM invites").all()).includes(inv.token), "only the hash is stored");
  assert.match(handleMessage(db, "555", `/start ${inv.token}`, T + 10), /已接通.*主卡联系人/s);
  assert.equal(listContacts(db)[0].chatId, "555");
  assert.match(handleMessage(db, "666", `/start ${inv.token}`, T + 20), /已被使用/);
  assert.equal(listContacts(db)[0].chatId, "555");
});

test("invite expires after the TTL and a new invite replaces the old one", () => {
  const db = scannedDb();
  const key = createContact(db, "小明", ["data_01"]);
  const old = issueInvite(db, key, T);
  assert.equal(redeemInvite(db, old.token, "1", T + INVITE_TTL_SECONDS).ok, false);
  assert.deepEqual(redeemInvite(db, old.token, "1", T + INVITE_TTL_SECONDS + 1), { ok: false, reason: "expired" });
  const fresh = issueInvite(db, key, T + 100);
  assert.deepEqual(redeemInvite(db, old.token, "1", T + 101), { ok: false, reason: "invalid" });
  assert.equal(redeemInvite(db, fresh.token, "1", T + 102).ok, true);
  assert.equal(redeemInvite(db, "nonsense", "2", T).ok, false);
});

test("unknown chats are told to use an invite link", () => {
  const db = scannedDb();
  for (const text of ["hi", "/usage", "/disconnect 副卡 A", "/help", "/start"]) assert.equal(handleMessage(db, "999", text), NOT_INVITED);
});

test("/usage and /disconnect are split by role", () => {
  const db = configuredDb();
  db.prepare(
    `INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily)
     VALUES (1, 'data_a', ?, ?, ?, ?, '[]', '[]'), (1, 'data_b', ?, ?, ?, ?, '[]', '[]')`,
  ).run(T, T - 86400, T + 86400 * 20, 5 * 1024 ** 3, T, T - 86400, T + 86400 * 20, 1024 ** 3);
  // c1 (chat 1002) owns 副卡 A; admin (chat 1001) is the main card's contact.
  const own = handleMessage(db, "1002", "/usage");
  assert.match(own, /副卡 A\n█{8}░{8} 50%\n5\.00 \/ 10 GB/);
  assert.doesNotMatch(own, /副卡 B|主卡/);
  const all = handleMessage(db, "1001", "/usage");
  assert.match(all, /主卡：暂无采样/);
  assert.match(all, /副卡 A/);
  assert.match(all, /副卡 B\n█{2}░{14} 10%\n1\.00 \/ 10 GB/);
  assert.equal(handleMessage(db, "1001", "/disconnect 副卡 A"), DISCONNECT_NOT_RELEASED);
  assert.match(handleMessage(db, "1002", "/disconnect 副卡 A"), /没有权限/);
  assert.match(handleMessage(db, "1001", "/help"), /\/disconnect/);
  assert.doesNotMatch(handleMessage(db, "1002", "/help"), /\/disconnect/);
});

test("unconnected contacts get no notifications and never block monitoring", () => {
  const db = scannedDb();
  ensureMainContact(db);
  assert.deepEqual(configReadiness(db).missing.filter((m) => /Telegram|联系人/.test(m)), []);
  const key = createContact(db, "小明", ["data_01", "data_02"]);
  assert.deepEqual(loadConfig(db).cards.filter((c) => c.contact === key).map((c) => c.id), ["data_01", "data_02"]);
  assert.throws(() => createContact(db, "x", ["main_01"]));
});

test("migration keeps existing contacts, chat ids and cards", () => {
  const db = openDb(":memory:", 1);
  db.prepare("INSERT INTO contacts (key, name, chat_id) VALUES ('admin', '管理员', '303009278')").run();
  db.prepare(
    `INSERT INTO cards (id, fi_device_id, display_name, role, limit_gb, warning_percent, action_percent, on_action, contact, first_configured_at)
     VALUES ('main_01', 'd1', '主卡', 'main', 10, 90, 100, NULL, 'admin', 0)`,
  ).run();
  setSetting(db, "telegram_token", "1:x");
  migrate(db);
  assert.equal(db.pragma("user_version", { simple: true }), MIGRATIONS.length);
  assert.deepEqual(listContacts(db), [{ key: "admin", name: "管理员", chatId: "303009278" }]);
  assert.deepEqual(loadConfig(db).adminContacts, ["admin"]);
  assert.equal(handleMessage(db, "303009278", "/disconnect x"), DISCONNECT_NOT_RELEASED);
});

test("pending messages to an unconnected contact are cancelled, not sent", async () => {
  const { flushOutbox } = await import("../src/notifier.ts");
  const { enqueue } = await import("../src/events.ts");
  const db = configuredDb();
  setSetting(db, "telegram_token", "1:x");
  db.prepare("UPDATE contacts SET chat_id = NULL WHERE key = 'c1'").run();
  const ev = db.prepare("INSERT INTO events (created_at, kind, card_id, title, detail) VALUES (0, 'threshold', 'data_a', 't', 'd')").run();
  enqueue(db, Number(ev.lastInsertRowid), "contact", "c1", "hi", "k1");
  const sent: string[] = [];
  await flushOutbox(db, { send: async (_t, chat) => void sent.push(chat) });
  assert.deepEqual(sent, []);
  assert.equal((db.prepare("SELECT status FROM outbox").get() as { status: string }).status, "cancelled");
});

test("command menu depends on role", async () => {
  const { commandsFor } = await import("../src/bot.ts");
  assert.deepEqual(commandsFor("none"), []);
  assert.deepEqual(commandsFor("main").map((c) => c.command), ["usage", "daily", "disconnect", "alerts", "broadcast", "remind", "help"]);
  assert.deepEqual(commandsFor("contact").map((c) => c.command), ["usage", "daily", "alerts", "remind", "help"]);
});

test("command plan gives each bound chat its menu and resets chats that lost access", async () => {
  const { commandPlan } = await import("../src/bot.ts");
  const db = configuredDb();
  setSetting(db, "bot_command_chats", JSON.stringify(["1001", "4242"]));
  const plan = commandPlan(db);
  assert.deepEqual(plan.set.get("1001")!.map((c) => c.command), ["usage", "daily", "disconnect", "alerts", "broadcast", "remind", "help"]);
  assert.deepEqual(plan.set.get("1002")!.map((c) => c.command), ["usage", "daily", "alerts", "remind", "help"]);
  assert.deepEqual(plan.reset, ["4242"]);
});

test("redeeming an invite stores the verified lowercase Telegram username", () => {
  const db = scannedDb();
  const inv = issueInvite(db, ensureMainContact(db), T);
  handleMessage(db, "555", `/start ${inv.token}`, T + 10, "Alice_Tg");
  assert.equal((db.prepare("SELECT tg_id FROM contacts WHERE chat_id = '555'").get() as { tg_id: string | null }).tg_id, "alice_tg");
});

test("redeeming without a usable username leaves tg_id untouched", () => {
  for (const username of [undefined, null, "", "123456789", "ab", "bad name"]) {
    const db = scannedDb();
    const key = ensureMainContact(db);
    db.prepare("UPDATE contacts SET tg_id = 'kept' WHERE key = ?").run(key);
    handleMessage(db, "555", `/start ${issueInvite(db, key, T).token}`, T + 10, username);
    assert.equal((db.prepare("SELECT tg_id FROM contacts WHERE key = ?").get(key) as { tg_id: string | null }).tg_id, "kept", String(username));
    const other = scannedDb();
    handleMessage(other, "555", `/start ${issueInvite(other, ensureMainContact(other), T).token}`, T + 10, username);
    assert.equal((other.prepare("SELECT tg_id FROM contacts WHERE chat_id = '555'").get() as { tg_id: string | null }).tg_id, null, String(username));
  }
});

test("a contact with a known Telegram username can only be redeemed by that account, and the link stays usable", () => {
  const db = scannedDb();
  const key = createContact(db, "Bo", ["data_01"]);
  db.prepare("UPDATE cards SET display_name = 'tg-sample_friend' WHERE id = 'data_01'").run();
  const inv = issueInvite(db, key, T);
  for (const username of ["someone_else", null]) {
    assert.match(handleMessage(db, "555", `/start ${inv.token}`, T + 10, username), /另一个 Telegram 账号/);
  }
  assert.equal(listContacts(db).find((c) => c.key === key)!.chatId, null);
  assert.match(handleMessage(db, "777", `/start ${inv.token}`, T + 20, "Sample_Friend"), /已接通/);
  assert.equal(listContacts(db).find((c) => c.key === key)!.chatId, "777");
});

test("a typed username, a numeric card id and a verified binding are all enforced", () => {
  const db = scannedDb();
  const typed = createContact(db, "Typed", []);
  db.prepare("UPDATE contacts SET tg_id = 'typed_user', tg_source = 'manual' WHERE key = ?").run(typed);
  assert.equal(redeemInvite(db, issueInvite(db, typed, T).token, "1", T + 1, "intruder").ok, false);

  const numeric = createContact(db, "Numeric", ["data_01"]);
  db.prepare("UPDATE cards SET display_name = 'tg-123456789' WHERE id = 'data_01'").run();
  const inv = issueInvite(db, numeric, T);
  assert.equal(redeemInvite(db, inv.token, "2", T + 1, "intruder").ok, false);
  assert.equal(redeemInvite(db, inv.token, "123456789", T + 2).ok, true);

  const verified = createContact(db, "Verified", []);
  assert.equal(redeemInvite(db, issueInvite(db, verified, T).token, "900", T + 1, "first_name1").ok, true);
  assert.equal(redeemInvite(db, issueInvite(db, verified, T + 2).token, "901", T + 3, "intruder").ok, false);
  // The same chat may reconnect after renaming itself.
  assert.equal(redeemInvite(db, issueInvite(db, verified, T + 4).token, "900", T + 5, "renamed_one").ok, true);
});

test("a contact with no known identity still binds whoever opens the link", () => {
  const db = scannedDb();
  const key = createContact(db, "Unknown", ["data_02"]);
  assert.equal(redeemInvite(db, issueInvite(db, key, T).token, "42", T + 1, "anyone_here").ok, true);
});

test("contact card references exclude disconnected cards and restore reconnected cards", () => {
  const db = configuredDb();
  try {
    db.prepare("UPDATE cards SET contact = 'c1', display_name = 'same-name' WHERE id IN ('data_a', 'data_b')").run();
    db.prepare("UPDATE cards SET disconnected = 1 WHERE id = 'data_b'").run();
    const svc = new Service({ db, dataDir: tmpdir() });
    const state = buildState(svc);
    assert.deepEqual(state.contacts.find((c) => c.key === "c1")!.cardIds, ["data_a"]);
    assert.equal(state.cards.find((c) => c.id === "data_b")!.disconnected, true);
    assert.equal(loadConfig(db).cards.find((c) => c.id === "data_b")!.contact, "c1");
    db.prepare("UPDATE cards SET disconnected = 0 WHERE id = 'data_b'").run();
    assert.deepEqual(buildState(svc).contacts.find((c) => c.key === "c1")!.cardIds.sort(), ["data_a", "data_b"]);
  } finally { db.close(); }
});
