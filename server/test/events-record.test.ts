import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { createApp } from "../src/api.ts";
import { collectRound } from "../src/collector.ts";
import { evaluateCard, latestSample, reevaluateAll } from "../src/events.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { listCards, setSetting } from "../src/store.ts";
import { configuredDb, CYCLE_START, DATA_A, fakeFetcher, FIXTURE, GiB, outbox, shiftCycle, withUsage } from "./helpers.ts";

const DAY = 86400;
beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 2 * DAY) * 1000 });
});

const events = (db: ReturnType<typeof configuredDb>, kind: string) =>
  db.prepare("SELECT kind, title, detail, card_id, level, dedup_key FROM events WHERE kind = ? ORDER BY id").all(kind) as {
    kind: string;
    title: string;
    detail: string;
    card_id: string | null;
    level: string | null;
    dedup_key: string | null;
  }[];

test("cycle_start: written once when the cycle changes, never on the first sample, never notified", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([FIXTURE]));
  assert.deepEqual(events(db, "cycle_start"), []);
  mock.timers.tick(30 * DAY * 1000);
  const next = shiftCycle(30 * DAY);
  await collectRound(db, fakeFetcher([next]));
  await collectRound(db, fakeFetcher([next]));
  const rows = events(db, "cycle_start");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "新账期开始（我的 Fi）");
  assert.equal(rows[0].detail, "所有卡用量归零");
  assert.equal(outbox(db).filter((o) => o.kind === "cycle_start").length, 0);
});

test("notify_blocked: no contact is recorded once per card, cycle and level, without any notification", async () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET contact = NULL WHERE id = 'data_a'").run();
  const page = withUsage({ [DATA_A]: 9.2 * GiB });
  await collectRound(db, fakeFetcher([page]));
  await collectRound(db, fakeFetcher([page]));
  const rows = events(db, "notify_blocked");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "提醒发不出去");
  assert.equal(rows[0].detail, "Data SIM A：联系人未知");
  assert.equal(rows[0].card_id, "data_a");
  assert.equal(rows[0].level, "warning");
  assert.deepEqual(outbox(db), []);
  assert.deepEqual(events(db, "card_warning"), []);
});

test("notify_blocked: a contact without a chat id is recorded as not connected", async () => {
  const db = configuredDb();
  db.prepare("UPDATE contacts SET chat_id = NULL WHERE key = 'c1'").run();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.2 * GiB })]));
  const rows = events(db, "notify_blocked");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].detail, "Data SIM A：联系人未接通");
});

test("notify_blocked: a reachable admin at the action level means the reminder is not blocked", async () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET contact = NULL WHERE id = 'data_a'").run();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.5 * GiB })]));
  assert.deepEqual(events(db, "notify_blocked"), []);
});

test("notify_blocked: a new level or a new cycle writes another record", async () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET contact = NULL WHERE id = 'data_a'").run();
  db.prepare("UPDATE contacts SET chat_id = NULL WHERE key = 'admin'").run();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.2 * GiB })]));
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.5 * GiB })]));
  assert.deepEqual(events(db, "notify_blocked").map((e) => e.level), ["warning", "action"]);
  mock.timers.tick(30 * DAY * 1000);
  await collectRound(db, fakeFetcher([shiftCycle(30 * DAY, withUsage({ [DATA_A]: 9.2 * GiB }))]));
  assert.equal(events(db, "notify_blocked").length, 3);
});

test("notify_blocked: nothing is recorded when Telegram is off", async () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET contact = NULL WHERE id = 'data_a'").run();
  await collectRound(db, fakeFetcher([FIXTURE]));
  const card = listCards(db).find((c) => c.id === "data_a")!;
  const hot = { ...latestSample(db, "data_a")!, usage_bytes: 9.2 * GiB };
  setSetting(db, "telegram_enabled", "0");
  evaluateCard(db, card, hot);
  assert.deepEqual(events(db, "notify_blocked"), []);
  setSetting(db, "telegram_enabled", "1");
  evaluateCard(db, card, hot);
  assert.equal(events(db, "notify_blocked").length, 1);
});

test("notify_blocked: a card with alerts muted produces neither notify_blocked nor any other event", async () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET contact = NULL, alerts_enabled = 0 WHERE id = 'data_a'").run();
  db.prepare("UPDATE contacts SET chat_id = NULL WHERE key = 'admin'").run();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.5 * GiB })]));
  assert.deepEqual(events(db, "notify_blocked"), []);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM events WHERE card_id = 'data_a'").get() as { n: number }).n, 0);
  db.prepare("UPDATE cards SET alerts_enabled = 1 WHERE id = 'data_a'").run();
  reevaluateAll(db);
  assert.equal(events(db, "notify_blocked").length, 1, "unmuting records the blocked reminder for the current cycle");
});

test("GET /api/events lists only anomalies, recoveries, new cycles and blocked reminders", async () => {
  const db = configuredDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-events-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} }, telegram: true });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const kinds = ["card_warning", "card_action", "incident_open", "incident_recover", "cycle_start", "notify_blocked", "threshold", "x"];
  for (const kind of kinds) db.prepare("INSERT INTO events (created_at, kind, title, detail) VALUES (1, ?, 't', 'd')").run(kind);
  const r = await app.request("/api/events", { headers: { host: "gf.local" } });
  const got = ((await r.json()) as { kind: string }[]).map((e) => e.kind).sort();
  assert.deepEqual(got, kinds.slice(0, 6).sort());
});
