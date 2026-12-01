import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { ConfigError, DEFAULTS, bindAccount, currentVersion, loadConfig, saveConfig, setSetting } from "../src/store.ts";
import { ACCOUNT, bindChats, configuredDb } from "./helpers.ts";

test("the default usage interval is one hour", () => {
  assert.equal(DEFAULTS.intervalHours, 1);
});

test("custom usage intervals accept whole minutes and reject invalid values without saving", () => {
  const db = configuredDb();
  for (const minutes of [1, 7, 30, 31, 72, 90, 300, 1440]) {
    const cfg = loadConfig(db);
    cfg.intervalHours = minutes / 60;
    saveConfig(db, cfg, currentVersion(db));
    assert.equal(loadConfig(db).intervalHours, minutes / 60);
  }
  const saved = loadConfig(db).intervalHours;
  const version = currentVersion(db);
  for (const hours of [0, -1, 0.5 / 60, 1.5 / 60, 1441 / 60, 1e20, Number.NaN, Number.POSITIVE_INFINITY]) {
    const cfg = loadConfig(db);
    cfg.intervalHours = hours;
    assert.throws(() => saveConfig(db, cfg, currentVersion(db)), ConfigError);
    assert.equal(loadConfig(db).intervalHours, saved);
    assert.equal(currentVersion(db), version);
  }
  db.close();
});

test("the extension reschedules its collection alarm using the configured minute interval", async () => {
  const source = configuredDb();
  const cfg = loadConfig(source);
  source.close();
  const db = await openPortableDb();
  bindAccount(db, ACCOUNT);
  saveConfig(db, cfg, currentVersion(db));
  bindChats(db, cfg.contacts);
  setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
  const alarms = new Map<string, number>();
  const monitor = new BrowserMonitor(db, {
    async persist() {}, async openFi() {},
    async alarm(name, minutes) { alarms.set(name, minutes); },
    async clearAlarm(name) { alarms.delete(name); },
  });
  await monitor.schedule();
  assert.equal(alarms.get(`monitor:collect:${ACCOUNT}`), 360);
  for (const minutes of [7, 1, 90]) {
    const config = loadConfig(db);
    config.intervalHours = minutes / 60;
    saveConfig(db, config, currentVersion(db));
    await monitor.schedule();
    assert.equal(alarms.get(`monitor:collect:${ACCOUNT}`), minutes);
    assert.equal(alarms.get("monitor:maintenance"), 0.5);
  }
  let release!: () => void;
  let entered!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const writingOldInterval = new Promise<void>((resolve) => { entered = resolve; });
  monitor.host.alarm = async (name, minutes) => {
    if (name === `monitor:collect:${ACCOUNT}` && minutes === 90) { entered(); await blocked; }
    alarms.set(name, minutes);
  };
  const oldSchedule = monitor.schedule();
  await writingOldInterval;
  const latestConfig = loadConfig(db);
  latestConfig.intervalHours = 1 / 60;
  saveConfig(db, latestConfig, currentVersion(db));
  const latestSchedule = monitor.schedule();
  release();
  await Promise.all([oldSchedule, latestSchedule]);
  assert.equal(alarms.get(`monitor:collect:${ACCOUNT}`), 1, "a late-finishing old schedule must not override the last saved interval");
  db.close();
});
