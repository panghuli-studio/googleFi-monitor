import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, mock, test } from "node:test";
import { openDb } from "../src/db.ts";
import { nextCyclePayment, setNextCyclePayment } from "../src/card-payments.ts";
import { collectRound } from "../src/collector.ts";
import { hostingStatus } from "../src/hosting.ts";
import { currentVersion, loadConfig, saveConfig, VersionConflictError, ConfigError } from "../src/store.ts";
import { configuredDb, CYCLE_START, CYCLE_END, fakeFetcher, FIXTURE, shiftCycle } from "./helpers.ts";

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 }));
afterEach(() => mock.timers.reset());

test("next-cycle payments, monthly fees and contact bindings survive reopening the database", async () => {
  const source = configuredDb();
  await collectRound(source, fakeFetcher([FIXTURE]));
  const cfg = loadConfig(source);
  cfg.cards[1].monthlyFeeCents = 2500;
  cfg.cards[1].contact = "c2";
  saveConfig(source, cfg, currentVersion(source));
  const file = join(mkdtempSync(join(tmpdir(), "fi-payment-")), "monitor.db");
  source.prepare("VACUUM INTO ?").run(file); source.close();
  let db = openDb(file);
  assert.deepEqual(nextCyclePayment(db, "data_a"), { cycleStart: CYCLE_END, received: false });
  setNextCyclePayment(db, "data_a", { cycleStart: CYCLE_END, received: true, baseVersion: currentVersion(db) });
  db.close(); db = openDb(file);
  try {
    assert.deepEqual(nextCyclePayment(db, "data_a"), { cycleStart: CYCLE_END, received: true });
    const cfg = loadConfig(db);
    assert.equal(cfg.cards.find((c) => c.id === "data_a")?.monthlyFeeCents, 2500);
    assert.equal(cfg.cards.find((c) => c.id === "data_a")?.contact, "c2");
    assert.equal(cfg.contacts.find((c) => c.key === "c2")?.chatId, "1003");
    assert.equal(hostingStatus(db).cards.find((c) => c.id === "data_a")?.nextCyclePayment?.received, true);
    const old = currentVersion(db);
    assert.equal(setNextCyclePayment(db, "data_a", { cycleStart: CYCLE_END, received: true, baseVersion: old }), old, "repeated state is idempotent");
    const legacy = loadConfig(db); delete legacy.cards[1].monthlyFeeCents;
    saveConfig(db, legacy, currentVersion(db));
    const snapshot = db.prepare("SELECT snapshot FROM config_versions ORDER BY id DESC LIMIT 1").get() as { snapshot: string };
    assert.equal(JSON.parse(snapshot.snapshot).cards[1].monthlyFeeCents, 2500);
  } finally { db.close(); }
});

test("payments remain tied to a card and target cycle; stale pages cannot pay a different cycle", async () => {
  const db = configuredDb();
  try {
    assert.equal(nextCyclePayment(db, "data_a"), null);
    assert.throws(() => setNextCyclePayment(db, "data_a", { cycleStart: CYCLE_END, received: true, baseVersion: currentVersion(db) }), ConfigError);
    await collectRound(db, fakeFetcher([FIXTURE]));
    const version = currentVersion(db);
    setNextCyclePayment(db, "data_a", { cycleStart: CYCLE_END, received: true, baseVersion: version });
    assert.equal(nextCyclePayment(db, "data_b")?.received, false);
    assert.throws(() => setNextCyclePayment(db, "data_b", { cycleStart: CYCLE_END, received: true, baseVersion: version }), VersionConflictError);
    assert.throws(() => setNextCyclePayment(db, "data_a", { cycleStart: CYCLE_END + 1, received: true, baseVersion: currentVersion(db) }), ConfigError);
    mock.timers.setTime((CYCLE_END + 86400) * 1000);
    await collectRound(db, fakeFetcher([shiftCycle(CYCLE_END - CYCLE_START)]));
    assert.deepEqual(nextCyclePayment(db, "data_a"), { cycleStart: CYCLE_END * 2 - CYCLE_START, received: false });
    assert.equal((db.prepare("SELECT p.received FROM card_payments p JOIN cards c ON c.fi_device_id = p.fi_device_id WHERE c.id = ? AND p.cycle_start = ?").get("data_a", CYCLE_END) as { received: number }).received, 1);
  } finally { db.close(); }
});

test("Telegram hosting handover preserves fees, bindings and cycle-scoped accounting by device identity", async () => {
  const { releaseHandover, parseRelease, applyTelegramSettings } = await import("../src/telegram-handover.ts");
  const { paymentRecords } = await import("../src/card-payments.ts");
  const source = configuredDb(); const target = configuredDb();
  try {
    await collectRound(source, fakeFetcher([FIXTURE]));
    const cfg = loadConfig(source); cfg.cards[1].monthlyFeeCents = 2900;
    saveConfig(source, cfg, currentVersion(source));
    setNextCyclePayment(source, "data_a", { cycleStart: CYCLE_END, received: true, baseVersion: currentVersion(source) });
    const release = releaseHandover(source, 10);
    assert.ok(parseRelease(release));
    target.prepare("UPDATE cards SET id = 'different-local-id' WHERE id = 'data_a'").run();
    target.transaction(() => applyTelegramSettings(target, release))();
    assert.equal(loadConfig(target).cards.find((c) => c.id === "different-local-id")?.monthlyFeeCents, 2900);
    assert.equal(loadConfig(target).contacts.find((c) => c.key === "c1")?.chatId, "1002");
    assert.equal(paymentRecords(target, "different-local-id")[0].received, true);
    assert.equal(parseRelease({ ...release, cards: release.cards.map((c) => ({ ...c, payments: [{ cycleStart: -1, received: true, updatedAt: 1 }] })) }), null);
    const legacy = { ...release, cards: release.cards.map((c) => { const legacy = { ...c }; delete legacy.payments; delete legacy.monthlyFeeCents; return legacy; }) };
    target.transaction(() => applyTelegramSettings(target, legacy))();
    assert.equal(loadConfig(target).cards.find((c) => c.id === "different-local-id")?.monthlyFeeCents, 2900);
    assert.equal(paymentRecords(target, "different-local-id")[0].received, true);
  } finally { source.close(); target.close(); }
});

test("removing a monitor and undoing it with a different local id preserves accounting for the same Fi device", async () => {
  const { paymentRecords } = await import("../src/card-payments.ts");
  const db = configuredDb();
  try {
    await collectRound(db, fakeFetcher([FIXTURE]));
    setNextCyclePayment(db, "data_a", { cycleStart: CYCLE_END, received: true, baseVersion: currentVersion(db) });
    const cfg = loadConfig(db); const card = cfg.cards.find((c) => c.id === "data_a")!;
    cfg.cards = cfg.cards.filter((c) => c.id !== card.id);
    saveConfig(db, cfg, currentVersion(db));
    cfg.cards.push({ ...card, id: "restored-local-id", monthlyFeeCents: 2500 });
    saveConfig(db, cfg, currentVersion(db));
    assert.equal(paymentRecords(db, "restored-local-id")[0].received, true);
  } finally { db.close(); }
});
