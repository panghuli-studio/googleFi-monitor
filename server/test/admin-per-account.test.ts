import assert from "node:assert/strict";
import { test } from "node:test";
import { handleMessage } from "../src/bot.ts";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { ensureMainContact } from "../src/contacts.ts";
import { closeIncident, openIncident } from "../src/events.ts";
import { adminContact, allAdminContacts, bindAccount, configReadiness, currentVersion, ensureAccount, loadConfig, saveConfig, UNBOUND_ACCOUNT, validateConfig } from "../src/store.ts";
import { ACCOUNT, configuredDb, outbox, updateConfig } from "./helpers.ts";

const SECOND = "200000000002";

/** The configured account plus a second one whose main line belongs to contact c1. */
function twoAccounts() {
  const db = configuredDb();
  updateConfig(db, (c) => {
    c.cards.push(
      { id: "main_x", accountId: SECOND, fiDeviceId: "dev-x-main", displayName: "主卡 X", role: "main", limitGb: 10, warningPercent: 90, autoDisconnect: false, alertsEnabled: true, contact: "c1" },
      { id: "data_x", accountId: SECOND, fiDeviceId: "dev-x-data", displayName: "副卡 X", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c2" },
    );
  });
  return db;
}

test("every account has its own admin and the config lists them once each", () => {
  const db = twoAccounts();
  assert.equal(adminContact(db, ACCOUNT), "admin");
  assert.equal(adminContact(db, SECOND), "c1");
  assert.deepEqual([...loadConfig(db).adminContacts].sort(), ["admin", "c1"]);
  assert.deepEqual([...allAdminContacts(db)].sort(), ["admin", "c1"]);
});

test("one person administering two accounts is listed once", () => {
  const db = twoAccounts();
  updateConfig(db, (c) => (c.cards.find((x) => x.id === "main_x")!.contact = "admin"));
  assert.deepEqual(loadConfig(db).adminContacts, ["admin"]);
});

test("an account-level incident goes only to that account's admin, other incidents to every admin", () => {
  const db = twoAccounts();
  openIncident(db, "login", SECOND, "x");
  assert.deepEqual(outbox(db).map((o) => [o.contact_key, o.incident_key]), [["c1", `login:${SECOND}`]]);
  closeIncident(db, "login", SECOND, "ok");
  openIncident(db, "login", ACCOUNT, "x");
  assert.deepEqual(outbox(db).filter((o) => o.incident_key === `login:${ACCOUNT}`).map((o) => o.contact_key), ["admin"]);
  openIncident(db, "notify_failed", "c2", "x");
  assert.deepEqual(outbox(db).filter((o) => o.incident_key === "notify_failed:c2").map((o) => o.contact_key).sort(), ["admin", "c1"]);
});

test("each account needs exactly one main card with a contact", () => {
  const db = twoAccounts();
  const two = loadConfig(db);
  two.cards.find((x) => x.id === "data_x")!.role = "main";
  assert.throws(() => saveConfig(db, two, currentVersion(db)), /多张主卡/);
  saveConfig(db, two, currentVersion(db), { allowIncomplete: true });
  assert.ok(configReadiness(db).missing.some((m) => m.includes("多张主卡")));
  const db2 = twoAccounts();
  const cfg = loadConfig(db2);
  cfg.cards.find((x) => x.id === "main_x")!.contact = null;
  saveConfig(db2, cfg, currentVersion(db2), { allowIncomplete: true });
  assert.match(validateConfig(loadConfig(db2)).adminContact, /主卡必须选择联系人/);
  assert.equal(configReadiness(db2).missing.some((m) => m.includes("联系人")), false);
});

test("the bot shows an admin only the cards of the accounts they administer", () => {
  const db = twoAccounts();
  const text = handleMessage(db, "1002", "/usage");
  assert.match(text, /主卡 X/);
  assert.match(text, /副卡 X/);
  assert.doesNotMatch(text, /副卡 A/);
});

test("a main contact is shared across accounts instead of creating one per main line", () => {
  const db = twoAccounts();
  const cfg = loadConfig(db);
  cfg.cards.find((x) => x.id === "main_x")!.contact = null;
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  assert.equal(ensureMainContact(db), "admin");
  assert.equal(loadConfig(db).cards.find((x) => x.id === "main_x")!.contact, "admin");
});

test("identifying the account renames its incidents and their events", () => {
  const db = openDb(":memory:");
  const id = ensureAccount(db).id;
  assert.equal(id, UNBOUND_ACCOUNT);
  openIncident(db, "login", id, "x");
  bindAccount(db, "100000000009");
  assert.deepEqual(db.prepare("SELECT key, scope FROM incidents").all(), [{ key: "login:100000000009", scope: "100000000009" }]);
  assert.deepEqual(db.prepare("SELECT incident_key FROM events").all(), [{ incident_key: "login:100000000009" }]);
});

test("migration 7 scopes existing account-level incidents by the account id", () => {
  const db = openDb(":memory:", 6);
  db.prepare("INSERT INTO accounts (id, created_at) VALUES ('100000000001', 1)").run();
  db.prepare("INSERT INTO incidents (key, type, scope, open, seq, opened_at, detail) VALUES ('login:account', 'login', 'account', 1, 1, 5, 'x'), ('notify_failed:c1', 'notify_failed', 'c1', 1, 1, 5, 'y')").run();
  db.prepare("INSERT INTO events (created_at, kind, incident_key, title, detail, dedup_key) VALUES (5, 'incident_open', 'login:account', 't', 'd', 'k1')").run();
  migrate(db);
  assert.equal(db.pragma("user_version", { simple: true }), MIGRATIONS.length);
  assert.deepEqual(db.prepare("SELECT key, scope FROM incidents ORDER BY key").all(), [
    { key: "login:100000000001", scope: "100000000001" },
    { key: "notify_failed:c1", scope: "c1" },
  ]);
  assert.deepEqual(db.prepare("SELECT incident_key FROM events").all(), [{ incident_key: "login:100000000001" }]);
});

test("migration 7 uses the placeholder account when an account-level incident exists before any account", () => {
  const db = openDb(":memory:", 6);
  db.prepare("INSERT INTO incidents (key, type, scope, open, seq, opened_at, detail) VALUES ('login:account', 'login', 'account', 1, 1, 5, 'x')").run();
  migrate(db);
  assert.deepEqual(db.prepare("SELECT id FROM accounts").all(), [{ id: "unbound" }]);
  assert.deepEqual(db.prepare("SELECT key, scope FROM incidents").all(), [{ key: "login:unbound", scope: "unbound" }]);
});

test("moving the main card to another connected contact moves the admin, the command menu and the relay main flag", async () => {
  const { commandPlan } = await import("../src/bot.ts");
  const { TelegramRelay } = await import("../../extension/src/telegram-relay.ts");
  const db = twoAccounts();
  updateConfig(db, (c) => (c.cards.find((x) => x.id === "main")!.contact = "c1"));
  assert.equal(adminContact(db, ACCOUNT), "c1");
  assert.deepEqual([...loadConfig(db).adminContacts].sort(), ["c1"], "both accounts' main cards belong to c1, so the admins dedupe to one");
  assert.equal(configReadiness(db).missing.some((m) => m.includes("主卡")), false);
  const plan = commandPlan(db);
  assert.deepEqual(plan.set.get("1002")!.map((c) => c.command), ["usage", "daily", "disconnect", "alerts", "broadcast", "remind", "help"]);
  const relay = new TelegramRelay(db, async () => {}, fetch);
  const flags = Object.fromEntries(relay["snapshot"]().contacts.map((c) => [c.key, c.isMain]));
  assert.deepEqual(flags, { admin: false, c1: true, c2: false });
});

test("a main card moved to a contact without Telegram does not stop monitoring", () => {
  const db = configuredDb();
  updateConfig(db, (c) => {
    c.contacts.push({ key: "c3", name: "联系人 3", chatId: null });
    c.cards.find((x) => x.id === "main")!.contact = "c3";
  });
  assert.deepEqual(configReadiness(db), { ready: true, missing: [] });
});
