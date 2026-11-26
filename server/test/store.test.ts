import assert from "node:assert/strict";
import { test } from "node:test";
import { adminContact, ConfigError, configReadiness, currentVersion, loadConfig, saveConfig, VersionConflictError } from "../src/store.ts";
import { ACCOUNT, configuredDb, updateConfig } from "./helpers.ts";

test("invalid values are rejected and the stored config stays unchanged", () => {
  const db = configuredDb();
  const before = loadConfig(db);
  for (const mutate of [
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].limitGb = 0),
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].limitGb = Number.NaN),
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].warningPercent = 100),
    (c: ReturnType<typeof loadConfig>) => ((c.cards[1] as { autoDisconnect: unknown }).autoDisconnect = "yes"),
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].contact = "nobody"),
    (c: ReturnType<typeof loadConfig>) => (c.cards[0].contact = null),
    (c: ReturnType<typeof loadConfig>) => (c.cards[1].role = "main"),
    (c: ReturnType<typeof loadConfig>) => (c.intervalHours = 0.5 / 60),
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

test("the admin is the main card's contact and follows it when that contact changes", () => {
  const db = configuredDb();
  assert.deepEqual(loadConfig(db).adminContacts, ["admin"]);
  updateConfig(db, (c) => {
    c.adminContacts = ["c2"];
    c.cards[0].contact = "c1";
  });
  assert.equal(adminContact(db, ACCOUNT), "c1");
});

test("with several main cards there is no admin and the config is incomplete", () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET role = 'main' WHERE id = 'data_a'").run();
  assert.equal(adminContact(db, ACCOUNT), null);
  assert.ok(configReadiness(db).missing.some((m) => m.includes("多张主卡")));
});
