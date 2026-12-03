import { nextCyclePayment } from "./card-payments.ts";
import { cardIsStale } from "./account-schedule.ts";
import { cycleAndDaily } from "./api-core.ts";
import type { DB } from "./db.ts";
import { latestSample } from "./events.ts";
import { configReadiness, getSetting, listAccounts, listCards, loadConfig, now, setSetting } from "./store.ts";

import type { HostingStatus } from "./hosting-protocol.ts";
export type { HostingStatus } from "./hosting-protocol.ts";

export const hostingEnabled = (db: DB) => getSetting(db, "hosting_enabled") === "1";
export const setHostingEnabled = (db: DB, on: boolean) => setSetting(db, "hosting_enabled", on ? "1" : null);

/** Read-only view for remote clients: no account id, device id, cookie or contact data, so a client credential cannot reach them. */
export function hostingStatus(db: DB, t = now()): HostingStatus {
  const cfg = loadConfig(db);
  const readiness = configReadiness(db);
  const rows = listAccounts(db);
  const accounts = rows.map((a, index) => ({
    index: index + 1,
    name: a.name,
    planGb: a.planGb,
    ...cycleAndDaily(db, listCards(db).filter((c) => c.accountId === a.id), t),
    loginOk: a.loginOk,
    lastSuccessAt: (db.prepare("SELECT MAX(finished_at) AS t FROM rounds WHERE ok = 1 AND account_id = ?").get(a.id) as { t: number | null }).t,
  }));
  const cards = listCards(db).map((card) => {
    const s = latestSample(db, card.id);
    const current = s && s.cycle_end > t ? s : null;
    const st = db.prepare("SELECT last_success_at, last_ok FROM card_state WHERE card_id = ?").get(card.id) as { last_success_at: number | null; last_ok: number | null } | undefined;
    const lastSuccessAt = st?.last_success_at ?? null;
    return {
      id: card.id,
      name: card.displayName,
      accountIndex: rows.findIndex((a) => a.id === card.accountId) + 1,
      warningPercent: card.warningPercent,
      alertsEnabled: card.alertsEnabled,
      role: card.role,
      limitGb: card.limitGb,
      monthlyFeeCents: card.monthlyFeeCents ?? null,
      nextCyclePayment: nextCyclePayment(db, card.id, t),
      usageBytes: current?.usage_bytes ?? null,
      cycleStart: current?.cycle_start ?? null,
      cycleEnd: current?.cycle_end ?? null,
      lastSuccessAt,
      collectionOk: st?.last_ok === null || st?.last_ok === undefined ? null : st.last_ok === 1,
      disconnected: card.disconnected,
      stale: cardIsStale(db, card, lastSuccessAt, t),
    };
  });
  return { version: 1, cardSettings: true, telegramConfigured: Boolean(getSetting(db, "telegram_token")), enabled: true, intervalHours: cfg.intervalHours, timeoutMinutes: cfg.timeoutMinutes, now: t, ready: readiness.ready, missing: readiness.missing, accounts, cards };
}
