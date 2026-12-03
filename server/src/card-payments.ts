import type { DB } from "./db.ts";
import { latestSample } from "./events.ts";
import { languageOf, tr } from "./i18n.ts";
import { ConfigError, currentVersion, listCards, loadConfig, now, VersionConflictError } from "./store.ts";

export interface NextCyclePayment {
  cycleStart: number;
  received: boolean;
}

function paymentIdentity(db: DB, cardId: string): string | null {
  return (db.prepare("SELECT fi_device_id FROM cards WHERE id = ?").get(cardId) as { fi_device_id: string } | undefined)?.fi_device_id ?? null;
}

export function nextCyclePayment(db: DB, cardId: string, t = now()): NextCyclePayment | null {
  const sample = latestSample(db, cardId);
  if (!sample || sample.cycle_end <= t) return null;
  const row = db.prepare("SELECT received FROM card_payments WHERE fi_device_id = ? AND cycle_start = ?").get(paymentIdentity(db, cardId), sample.cycle_end) as { received: number } | undefined;
  return { cycleStart: sample.cycle_end, received: row?.received === 1 };
}

export function setNextCyclePayment(db: DB, cardId: string, input: { cycleStart: number; received: boolean; baseVersion: number }, t = now()): number {
  return db.transaction(() => {
    if (currentVersion(db) !== input.baseVersion) throw new VersionConflictError(languageOf(db));
    if (!listCards(db).some((card) => card.id === cardId && !card.disconnected)) throw new ConfigError({ cardId: tr(db, "error.cardMissing") });
    const target = nextCyclePayment(db, cardId, t);
    if (!target || target.cycleStart !== input.cycleStart) throw new ConfigError({ cycleStart: tr(db, "payment.cycleChanged") });
    if (typeof input.received !== "boolean") throw new ConfigError({ received: tr(db, "payment.invalid") });
    if (target.received === input.received) return currentVersion(db);
    db.prepare(`INSERT INTO card_payments (fi_device_id, cycle_start, received, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(fi_device_id, cycle_start) DO UPDATE SET received = excluded.received, updated_at = excluded.updated_at`).run(paymentIdentity(db, cardId), target.cycleStart, input.received ? 1 : 0, t);
    const cfg = loadConfig(db);
    const entry = { cardId, cycleStart: target.cycleStart, received: input.received };
    const version = db.prepare("INSERT INTO config_versions (created_at, summary, snapshot) VALUES (?, ?, ?)").run(t, tr(db, input.received ? "payment.received" : "payment.unpaid"), JSON.stringify({ ...cfg, payment: entry }));
    return Number(version.lastInsertRowid);
  })();
}

export interface PaymentRecord { cycleStart: number; received: boolean; updatedAt: number }

export function paymentRecords(db: DB, cardId: string): PaymentRecord[] {
  return (db.prepare("SELECT cycle_start, received, updated_at FROM card_payments WHERE fi_device_id = ? ORDER BY cycle_start").all(paymentIdentity(db, cardId)) as { cycle_start: number; received: number; updated_at: number }[]).map((r) => ({ cycleStart: r.cycle_start, received: r.received === 1, updatedAt: r.updated_at }));
}

export function importPaymentRecords(db: DB, cardId: string, records: PaymentRecord[]) {
  const write = db.prepare(`INSERT INTO card_payments (fi_device_id, cycle_start, received, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(fi_device_id, cycle_start) DO UPDATE SET received = excluded.received, updated_at = excluded.updated_at
    WHERE excluded.updated_at >= card_payments.updated_at`);
  for (const record of records) write.run(paymentIdentity(db, cardId), record.cycleStart, record.received ? 1 : 0, record.updatedAt);
}
