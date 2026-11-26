import type { DB } from "./db.ts";
import { latestSample } from "./events.ts";
import { isStale } from "./rules.ts";
import { configReadiness, getSetting, listAccounts, listCards, loadConfig, now, setSetting } from "./store.ts";

export interface HostingStatus {
  enabled: boolean;
  now: number;
  ready: boolean;
  missing: string[];
  accounts: { index: number; loginOk: boolean | null; lastSuccessAt: number | null }[];
  cards: {
    id: string;
    name: string;
    role: "main" | "data_only";
    limitGb: number;
    usageBytes: number | null;
    cycleStart: number | null;
    cycleEnd: number | null;
    lastSuccessAt: number | null;
    stale: boolean;
  }[];
}

export const hostingEnabled = (db: DB) => getSetting(db, "hosting_enabled") === "1";
export const setHostingEnabled = (db: DB, on: boolean) => setSetting(db, "hosting_enabled", on ? "1" : null);

/** Read-only view for remote clients: no account id, device id, cookie or contact data, so a client credential cannot reach them. */
export function hostingStatus(db: DB, t = now()): HostingStatus {
  const cfg = loadConfig(db);
  const readiness = configReadiness(db);
  const accounts = listAccounts(db).map((a, index) => ({
    index: index + 1,
    loginOk: a.loginOk,
    lastSuccessAt: (db.prepare("SELECT MAX(finished_at) AS t FROM rounds WHERE ok = 1 AND account_id = ?").get(a.id) as { t: number | null }).t,
  }));
  const cards = listCards(db).map((card) => {
    const s = latestSample(db, card.id);
    const current = s && s.cycle_end > t ? s : null;
    const st = db.prepare("SELECT last_success_at FROM card_state WHERE card_id = ?").get(card.id) as { last_success_at: number | null } | undefined;
    const lastSuccessAt = st?.last_success_at ?? null;
    return {
      id: card.id,
      name: card.displayName,
      role: card.role,
      limitGb: card.limitGb,
      usageBytes: current?.usage_bytes ?? null,
      cycleStart: current?.cycle_start ?? null,
      cycleEnd: current?.cycle_end ?? null,
      lastSuccessAt,
      stale: isStale(lastSuccessAt, card.firstConfiguredAt, t, cfg.intervalHours, cfg.timeoutMinutes),
    };
  });
  return { enabled: true, now: t, ready: readiness.ready, missing: readiness.missing, accounts, cards };
}
