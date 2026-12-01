import type { DB } from "./db.ts";
import { enqueue, insertEvent, latestSample } from "./events.ts";
import { msg } from "./i18n.ts";
import { formatGb } from "./rules.ts";
import { allAdminContacts, listCards, notifyEnabled, now } from "./store.ts";

export const REMINDER_DAYS = 3;
export const REMINDER_CODE = "outbox.payment_reminder";

/** Fi's cycle dates are Pacific calendar days, the same ones /usage shows. */
const fiDay = (sec: number) => new Date(sec * 1000).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

/** Due from the Pacific day REMINDER_DAYS before the cycle's last day until the cycle ends. */
export function reminderDue(cycleEnd: number, at: number): boolean {
  if (at >= cycleEnd) return false;
  const from = new Date(`${fiDay(cycleEnd - 1)}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - REMINDER_DAYS);
  return fiDay(at) >= from.toISOString().slice(0, 10);
}

/**
 * Queues one payment reminder per data-only SIM and billing cycle for its subscribed, connected contact.
 * The event's dedup key (card + cycle start) makes it once per cycle across restarts; main SIM holders and SIMs
 * Fi reports as disconnected never get one.
 */
export function queuePaymentReminders(db: DB, at = now()) {
  if (!notifyEnabled(db)) return;
  const admins = new Set(allAdminContacts(db));
  const subscribed = db.prepare("SELECT 1 FROM contacts WHERE key = ? AND payment_reminder = 1 AND chat_id IS NOT NULL");
  db.transaction(() => {
    for (const card of listCards(db)) {
      if (card.role !== "data_only" || card.disconnected || !card.contact || admins.has(card.contact) || !subscribed.get(card.contact)) continue;
      const s = latestSample(db, card.id);
      if (!s || !reminderDue(s.cycle_end, at)) continue;
      const params = { card: card.displayName, end: { fiDate: s.cycle_end - 1 }, used: formatGb(s.usage_bytes) };
      const key = `payment:${card.id}:${s.cycle_start}`;
      const id = insertEvent(db, { kind: "payment_reminder", params, dedupKey: key, cardId: card.id, cycleStart: s.cycle_start, usageBytes: s.usage_bytes });
      if (id !== null) enqueue(db, id, "contact", card.contact, msg(REMINDER_CODE, params), `${key}:${card.contact}`);
    }
  })();
}
