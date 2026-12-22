import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { buildState } from "../src/api-core.ts";
import { collectRound } from "../src/collector.ts";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { evaluateCard, latestSample, reevaluateAll } from "../src/events.ts";
import { currentVersion, listCards, loadConfig, saveConfig } from "../src/store.ts";
import { CYCLE_START, configuredDb, DATA_A, DATA_B, fakeFetcher, GiB, outbox, updateConfig, withUsage } from "./helpers.ts";

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 }));
afterEach(() => mock.timers.reset());

const eventCount = (db: ReturnType<typeof configuredDb>) => (db.prepare("SELECT COUNT(*) AS n FROM events WHERE card_id IS NOT NULL").get() as { n: number }).n;

test("the migration adds alerts_enabled and every existing card keeps alerting", () => {
  const db = openDb(":memory:", MIGRATIONS.length - 1);
  db.prepare(
    `INSERT INTO cards (id, account_id, fi_device_id, display_name, role, limit_gb, warning_percent, auto_disconnect, contact, first_configured_at)
     VALUES ('data_01', 'unbound', 'd1', '副卡', 'data_only', 5, 80, 1, NULL, 0)`,
  ).run();
  migrate(db);
  assert.equal(db.pragma("user_version", { simple: true }), MIGRATIONS.length);
  assert.deepEqual(db.prepare("SELECT alerts_enabled FROM cards").all(), [{ alerts_enabled: 1 }]);
});

test("alertsEnabled defaults to true, saves, shows up in the summary, and a client that omits it keeps the stored value", () => {
  const db = configuredDb();
  assert.ok(loadConfig(db).cards.every((c) => c.alertsEnabled === true));
  updateConfig(db, (cfg) => { cfg.cards.find((c) => c.id === "data_a")!.alertsEnabled = false; });
  assert.equal(listCards(db).find((c) => c.id === "data_a")!.alertsEnabled, false);
  assert.match((db.prepare("SELECT summary FROM config_versions ORDER BY id DESC LIMIT 1").get() as { summary: string }).summary, /副卡 A：告警→关/);

  const cfg = loadConfig(db);
  for (const c of cfg.cards) delete (c as { alertsEnabled?: boolean }).alertsEnabled;
  saveConfig(db, cfg, currentVersion(db));
  assert.equal(listCards(db).find((c) => c.id === "data_a")!.alertsEnabled, false);
  assert.equal(listCards(db).find((c) => c.id === "data_b")!.alertsEnabled, true);

  const bad = loadConfig(db);
  (bad.cards[0] as { alertsEnabled: unknown }).alertsEnabled = "no";
  assert.throws(() => saveConfig(db, bad, currentVersion(db)), /告警/);
});

test("a card with alerts off produces no event and nothing in the outbox, at the limit or at the threshold", async () => {
  const db = configuredDb((cfg) => { cfg.cards.find((c) => c.id === "data_a")!.alertsEnabled = false; });
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.5 * GiB, [DATA_B]: 9.5 * GiB })]));
  assert.deepEqual(outbox(db).map((o) => o.card_id), ["data_b"]);
  assert.equal(eventCount(db), 1);
  const card = listCards(db).find((c) => c.id === "data_a")!;
  evaluateCard(db, card, latestSample(db, "data_a")!);
  reevaluateAll(db);
  assert.equal(outbox(db).filter((o) => o.card_id === "data_a").length, 0);
});

test("turning alerts back on alerts for the current cycle", async () => {
  const db = configuredDb((cfg) => { cfg.cards.find((c) => c.id === "data_a")!.alertsEnabled = false; });
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  assert.equal(outbox(db).length, 0);
  updateConfig(db, (cfg) => { cfg.cards.find((c) => c.id === "data_a")!.alertsEnabled = true; });
  reevaluateAll(db);
  assert.deepEqual(outbox(db).map((o) => [o.card_id, o.kind]), [["data_a", "card_warning"]]);
});

test("state carries alertsEnabled; a silenced card reads as ok even over the threshold, other cards keep their level", async () => {
  const db = configuredDb((cfg) => { cfg.cards.find((c) => c.id === "data_a")!.alertsEnabled = false; });
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.5 * GiB, [DATA_B]: 9.5 * GiB })]));
  const cards = Object.fromEntries(buildState({ db } as never).cards.map((c) => [c.id, c]));
  assert.equal(cards.data_a.alertsEnabled, false);
  assert.equal(cards.data_a.status, "ok");
  assert.equal(cards.data_a.percent! > 100, true, "the reading itself is unchanged");
  assert.equal(cards.data_b.alertsEnabled, true);
  assert.equal(cards.data_b.status, "warning");
});

test("a reading from an ended cycle is not counted: usage and percent are null, other cards keep theirs", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 4 * GiB, [DATA_B]: 3 * GiB })]));
  db.prepare("UPDATE samples SET cycle_end = 1 WHERE card_id = 'data_a'").run();
  const cards = Object.fromEntries(buildState({ db } as never).cards.map((c) => [c.id, c]));
  assert.equal(cards.data_a.sampleFromPreviousCycle, true);
  assert.equal(cards.data_a.usageGb, null);
  assert.equal(cards.data_a.usageBytes, null);
  assert.equal(cards.data_a.percent, null);
  assert.equal(cards.data_b.usageGb, 3);
});
