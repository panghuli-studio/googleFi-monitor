import type { DB } from "./db.ts";
import { now } from "./store.ts";

/** 12 months of usage history and alert log; stated in the privacy policy. */
export const RETENTION_DAYS = 365;

export interface PurgeCounts {
  samples: number;
  rounds: number;
  events: number;
  outbox: number;
  mainDeviceUsage: number;
}

/**
 * Deletes only rows older than the retention period. The newest sample per card and the newest round per account
 * (and per account's newest successful round) stay even when old: scheduling and "last collected" read them.
 * Pending notifications and the events they point to are never removed.
 */
export function purgeExpiredHistory(db: DB, nowSec = now()): PurgeCounts {
  const cutoff = nowSec - RETENTION_DAYS * 86400;
  return db.transaction(() => {
    const samples = db.prepare("DELETE FROM samples WHERE collected_at < ? AND id NOT IN (SELECT MAX(id) FROM samples GROUP BY card_id)").run(cutoff).changes;
    const mainDeviceUsage = db.prepare("DELETE FROM main_device_usage WHERE cycle_start < ? AND cycle_start < (SELECT MAX(m.cycle_start) FROM main_device_usage m WHERE m.card_id = main_device_usage.card_id)").run(cutoff).changes;
    const rounds = db.prepare(`DELETE FROM rounds WHERE started_at < ?
      AND id NOT IN (SELECT round_id FROM samples)
      AND id NOT IN (SELECT MAX(id) FROM rounds GROUP BY account_id)
      AND id NOT IN (SELECT MAX(id) FROM rounds WHERE ok = 1 GROUP BY account_id)`).run(cutoff).changes;
    const outbox = db.prepare("DELETE FROM outbox WHERE status != 'pending' AND event_id IN (SELECT id FROM events WHERE created_at < ?)").run(cutoff).changes;
    const events = db.prepare("DELETE FROM events WHERE created_at < ? AND id NOT IN (SELECT event_id FROM outbox)").run(cutoff).changes;
    return { samples, rounds, events, outbox, mainDeviceUsage };
  })();
}
