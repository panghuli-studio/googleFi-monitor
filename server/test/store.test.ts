import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigError, currentVersion, loadConfig, saveConfig, VersionConflictError } from "../src/store.ts";
import { configuredDb } from "./helpers.ts";

test("invalid values are rejected and the stored config stays unchanged", () => {
  const db = configuredDb();
  const before = loadConfig(db);
  for (const mutate of [
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].limitGb = 0),
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].limitGb = Number.NaN),
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].warningPercent = 100),
    (c: ReturnType<typeof loadConfig>) => (c.cards[0].onAction = "disconnect"),
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].contact = "nobody"),
    (c: ReturnType<typeof loadConfig>) => (c.adminContact = null),
    (c: ReturnType<typeof loadConfig>) => (c.intervalHours = 0.5),
    (c: ReturnType<typeof loadConfig>) => (c.cards[2].fiDeviceId = c.cards[1].fiDeviceId),
  ]) {
    const cfg = loadConfig(db);
    mutate(cfg);
    assert.throws(() => saveConfig(db, cfg, currentVersion(db)), ConfigError);
  }
  assert.deepEqual(loadConfig(db), before);
});

test("saving from a stale page is rejected", () => {
  const db = configuredDb();
  const v = currentVersion(db);
  const cfg = loadConfig(db);
  cfg.cards[1].limitGb = 8;
  saveConfig(db, cfg, v);
  assert.throws(() => saveConfig(db, cfg, v), VersionConflictError);
});

test("each save creates a version with a change summary", () => {
  const db = configuredDb();
  const cfg = loadConfig(db);
  cfg.cards[1].limitGb = 8;
  const v = saveConfig(db, cfg, currentVersion(db));
  const row = db.prepare("SELECT summary FROM config_versions WHERE id = ?").get(v) as { summary: string };
  assert.match(row.summary, /副卡 A：限额 10→8 GB/);
});
