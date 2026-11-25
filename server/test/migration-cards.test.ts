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
