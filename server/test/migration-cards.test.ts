import assert from "node:assert/strict";
import { test } from "node:test";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";

test("dropping the second threshold keeps every card and its settings", () => {
  const db = openDb(":memory:", 3);
  db.prepare(
    `INSERT INTO cards (id, fi_device_id, display_name, role, limit_gb, warning_percent, action_percent, on_action, contact, first_configured_at, disconnected)
     VALUES ('main_01', 'd1', '主卡', 'main', 10, 90, 100, NULL, 'admin', 11, 0),
            ('data_01', 'd2', '副卡 A', 'data_only', 5, 80, 95, 'disconnect', 'c1', 22, 1)`,
  ).run();
  migrate(db);
  assert.equal(db.pragma("user_version", { simple: true }), MIGRATIONS.length);
  const cols = (db.prepare("PRAGMA table_info(cards)").all() as { name: string }[]).map((c) => c.name);
  assert.ok(!cols.includes("action_percent") && !cols.includes("on_action"));
  assert.deepEqual(db.prepare("SELECT id, display_name, role, limit_gb, warning_percent, contact, first_configured_at, disconnected FROM cards ORDER BY id").all(), [
    { id: "data_01", display_name: "副卡 A", role: "data_only", limit_gb: 5, warning_percent: 80, contact: "c1", first_configured_at: 22, disconnected: 1 },
    { id: "main_01", display_name: "主卡", role: "main", limit_gb: 10, warning_percent: 90, contact: "admin", first_configured_at: 11, disconnected: 0 },
  ]);
});

test("migrating twice is a no-op", () => {
  const db = openDb(":memory:", 3);
  migrate(db);
  migrate(db);
  assert.equal(db.pragma("user_version", { simple: true }), MIGRATIONS.length);
});

test("accounts migration moves the single-account settings into one account row", () => {
  const db = openDb(":memory:", 4);
  db.prepare("INSERT INTO settings (key, value) VALUES ('account_id', '100000000001'), ('browser_authuser', '2'), ('login_ok', '1'), ('login_checked_at', '1800000000'), ('inventory', '{\"lastSuccessAt\":5,\"unconfigured\":1}')").run();
  db.prepare(
    `INSERT INTO cards (id, fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at)
     VALUES ('main_01', 'd1', '主卡', 'main', 10, 90, 'admin', 0), ('data_01', 'd2', '副卡 A', 'data_only', 10, 90, NULL, 0)`,
  ).run();
  migrate(db);
  assert.deepEqual(db.prepare("SELECT id, authuser, login_ok, inventory_json FROM accounts").all(), [
    { id: "100000000001", authuser: 2, login_ok: 1, inventory_json: '{"lastSuccessAt":5,"unconfigured":1}' },
  ]);
  assert.deepEqual(db.prepare("SELECT id, account_id FROM cards ORDER BY id").all(), [
    { id: "data_01", account_id: "100000000001" },
    { id: "main_01", account_id: "100000000001" },
  ]);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM settings WHERE key IN ('account_id','browser_authuser','login_ok','login_checked_at','inventory')").get() as { n: number }).n, 0);
});

test("a login with no identified account, and cards with no account, land on the placeholder", () => {
  const login = openDb(":memory:", 4);
  login.prepare("INSERT INTO settings (key, value) VALUES ('login_ok', '1')").run();
  migrate(login);
  assert.deepEqual(login.prepare("SELECT id, login_ok FROM accounts").all(), [{ id: "unbound", login_ok: 1 }]);

  const cards = openDb(":memory:", 4);
  cards.prepare(
    `INSERT INTO cards (id, fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at)
     VALUES ('main_01', 'd1', '主卡', 'main', 10, 90, NULL, 0)`,
  ).run();
  migrate(cards);
  assert.deepEqual(cards.prepare("SELECT id FROM accounts").all(), [{ id: "unbound" }]);
  assert.deepEqual(cards.prepare("SELECT account_id FROM cards").all(), [{ account_id: "unbound" }]);
});

test("an empty database gets no account row", () => {
  const db = openDb(":memory:", 4);
  migrate(db);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM accounts").get() as { n: number }).n, 0);
});

test("auto-disconnect migration: data-only SIMs on, main lines off, and new cards follow their type", () => {
  const db = openDb(":memory:", 5);
  db.prepare("INSERT INTO accounts (id, created_at) VALUES ('100000000001', 1)").run();
  db.prepare(
    `INSERT INTO cards (id, account_id, fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at)
     VALUES ('main_01', '100000000001', 'd1', '主卡', 'main', 10, 90, NULL, 0), ('data_01', '100000000001', 'd2', '副卡 A', 'data_only', 10, 90, NULL, 0)`,
  ).run();
  migrate(db);
  assert.deepEqual(db.prepare("SELECT id, auto_disconnect FROM cards ORDER BY id").all(), [
    { id: "data_01", auto_disconnect: 1 },
    { id: "main_01", auto_disconnect: 0 },
  ]);
});

test("contact-name migration strips tg- only from names that equal tg-<tg_id>", () => {
  const db = openDb(":memory:", MIGRATIONS.findIndex((m) => m.includes("substr(name, 4)")));
  db.prepare(
    `INSERT INTO contacts (key, name, chat_id, tg_id) VALUES
      ('c1', 'tg-sample_tg01', '', 'sample_tg01'),
      ('c2', 'TG-SampleUser', '', 'sampleuser'),
      ('c3', '老王', '', 'wang12345'),
      ('c4', 'tg-other', '', 'wang12345'),
      ('c5', 'tg-nobody', '', NULL)`,
  ).run();
  migrate(db);
  const names = Object.fromEntries((db.prepare("SELECT key, name FROM contacts").all() as { key: string; name: string }[]).map((r) => [r.key, r.name]));
  assert.deepEqual(names, { c1: "sample_tg01", c2: "SampleUser", c3: "老王", c4: "tg-other", c5: "tg-nobody" });
});
