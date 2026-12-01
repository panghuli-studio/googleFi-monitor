import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, mock } from "node:test";
import { purgeExpiredHistory, RETENTION_DAYS } from "../src/retention.ts";
import { Service } from "../src/service.ts";
import { ACCOUNT, configuredDb } from "./helpers.ts";

const DAY = 86400;
const NOW = 1_800_000_000;

function seed(db: ReturnType<typeof configuredDb>) {
  const round = (at: number) => Number(db.prepare("INSERT INTO rounds (started_at, finished_at, ok, account_id) VALUES (?, ?, 1, ?)").run(at, at + 5, ACCOUNT).lastInsertRowid);
  const sample = (roundId: number, at: number) => db.prepare("INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily) VALUES (?, 'main', ?, ?, ?, 1, '[]', '[]')").run(roundId, at, at, at + 30 * DAY);
  const event = (at: number, key: string) => Number(db.prepare("INSERT INTO events (created_at, kind, title, detail, dedup_key) VALUES (?, 'card_warning', 't', 'd', ?)").run(at, key).lastInsertRowid);
  const outbox = (eventId: number, status: string, key: string) => db.prepare("INSERT INTO outbox (event_id, target_kind, contact_key, text, status, next_attempt_at, dedup_key) VALUES (?, 'contact', 'admin', 'x', ?, 0, ?)").run(eventId, status, key);
  const old = NOW - 395 * DAY;
  const recent = NOW - 335 * DAY;
  sample(round(old), old);
  sample(round(recent), recent);
  const oldEvent = event(old, "old"); outbox(oldEvent, "sent", "old-o");
  const recentEvent = event(recent, "recent"); outbox(recentEvent, "sent", "recent-o");
  const pendingOld = event(old, "pending-old"); outbox(pendingOld, "pending", "pending-o");
}

test("retention is 12 months", () => assert.equal(RETENTION_DAYS, 365));

test("purge removes the 13-month-old rows and keeps the 11-month-old ones", () => {
  const db = configuredDb();
  seed(db);
  const settingsBefore = db.prepare("SELECT COUNT(*) AS n FROM settings").get();
  const cardsBefore = db.prepare("SELECT COUNT(*) AS n FROM cards").get();
  const counts = purgeExpiredHistory(db, NOW);
  assert.equal(counts.samples, 1);
  assert.deepEqual(db.prepare("SELECT collected_at FROM samples").all(), [{ collected_at: NOW - 335 * DAY }]);
  assert.deepEqual(db.prepare("SELECT dedup_key FROM events ORDER BY dedup_key").all(), [{ dedup_key: "pending-old" }, { dedup_key: "recent" }]);
  assert.deepEqual(db.prepare("SELECT dedup_key FROM outbox ORDER BY dedup_key").all(), [{ dedup_key: "pending-o" }, { dedup_key: "recent-o" }]);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM rounds").get() as { n: number }).n, 1);
  assert.deepEqual(db.prepare("SELECT COUNT(*) AS n FROM settings").get(), settingsBefore);
  assert.deepEqual(db.prepare("SELECT COUNT(*) AS n FROM cards").get(), cardsBefore);
  assert.deepEqual(purgeExpiredHistory(db, NOW), { samples: 0, rounds: 0, events: 0, outbox: 0, mainDeviceUsage: 0 });
});

test("the newest sample and round of a card stay even when older than the period", () => {
  const db = configuredDb();
  const old = NOW - 400 * DAY;
  const round = Number(db.prepare("INSERT INTO rounds (started_at, finished_at, ok, account_id) VALUES (?, ?, 1, ?)").run(old, old + 5, ACCOUNT).lastInsertRowid);
  db.prepare("INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily) VALUES (?, 'main', ?, ?, ?, 1, '[]', '[]')").run(round, old, old, old + 30 * DAY);
  purgeExpiredHistory(db, NOW);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM samples").get() as { n: number }).n, 1);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM rounds").get() as { n: number }).n, 1);
});

test("a failing purge is logged and does not stop the service timer or touch data", (context) => {
  const db = configuredDb();
  seed(db);
  db.exec("DROP TABLE main_device_usage");
  const dir = mkdtempSync(join(tmpdir(), "fi-retention-"));
  const errors: string[] = [];
  context.mock.method(console, "error", (...args: unknown[]) => { errors.push(String(args[0])); });
  context.mock.timers.enable({ apis: ["setInterval", "Date"], now: NOW * 1000 });
  const svc = new Service({ db, dataDir: dir, telegram: false, sender: { requiresToken: false, async send() {} } });
  try {
    svc.start();
    context.mock.timers.tick(60_000);
    assert.ok(errors.includes("History cleanup failed"), "purge failure is logged");
    assert.ok(!errors.includes("Stale check failed"), "staleness check is unaffected");
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM samples").get() as { n: number }).n, 2, "failed purge rolled back");
    context.mock.timers.tick(60_000);
    assert.equal(errors.filter((e) => e === "History cleanup failed").length, 1, "retried only after a day");
  } finally { svc.stop(); mock.timers.reset(); rmSync(dir, { recursive: true, force: true }); }
});
