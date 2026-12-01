import type { DB } from "./db.ts";
import { isStale } from "./rules.ts";
import { tr } from "./i18n.ts";
import { deriveAdmins, getSetting, hasMultipleMains, listAccounts, loadConfig, UNBOUND_ACCOUNT, validateConfig, type AccountRow, type CardRow } from "./store.ts";

export const ACCOUNT_COLLECTION_INTERVALS = [15, 30, 60, 360] as const;

export function accountIntervalMinutes(db: DB, account: AccountRow): number | null {
  if (account.refreshIntervalMinutes === 0) return null;
  return account.refreshIntervalMinutes ?? Math.round(loadConfig(db).intervalHours * 60);
}

export function accountReadiness(db: DB, account: AccountRow) {
  const missing: string[] = [];
  if (!getSetting(db, "storage_state")) missing.push(tr(db, "readiness.notSignedIn"));
  if (account.id === UNBOUND_ACCOUNT) missing.push(tr(db, "readiness.unbound"));
  const config = loadConfig(db);
  const cards = config.cards.filter((card) => card.accountId === account.id);
  if (!cards.length) missing.push(tr(db, "readiness.noCards"));
  const keys = new Set(cards.flatMap((card) => card.contact ? [card.contact] : []));
  const scoped = { ...config, cards, contacts: config.contacts.filter((contact) => keys.has(contact.key)), adminContacts: deriveAdmins(cards) };
  const errors = validateConfig(scoped);
  if (hasMultipleMains(scoped)) missing.push(tr(db, "readiness.multipleMains"));
  if (Object.keys(errors).some((key) => key !== "adminContact" && !key.endsWith(".contact"))) missing.push(tr(db, "readiness.invalidConfig"));
  return { ready: missing.length === 0, missing };
}

export function accountCollectionAt(db: DB, account: AccountRow, time: number): number | null {
  const interval = accountIntervalMinutes(db, account);
  if (interval === null || !accountReadiness(db, account).ready) return null;
  const row = db.prepare("SELECT MAX(started_at) AS at FROM rounds WHERE account_id=?").get(account.id) as { at: number | null };
  return row.at === null ? time : row.at + interval * 60;
}

export function dueAccountIds(db: DB, time: number, accountId?: string) {
  return listAccounts(db).filter((account) => accountId === undefined || account.id === accountId).filter((account) => {
    const at = accountCollectionAt(db, account, time);
    return at !== null && at <= time;
  }).map((account) => account.id);
}

export function cardIsStale(db: DB, card: Pick<CardRow, "accountId" | "firstConfiguredAt">, lastSuccessAt: number | null, time: number, requireFreshSample = false) {
  const account = listAccounts(db).find((value) => value.id === card.accountId);
  const interval = account ? accountIntervalMinutes(db, account) : Math.round(loadConfig(db).intervalHours * 60);
  // Disabling scheduled reads silences expiry alerts; cached samples still need an age limit before re-evaluation.
  if (interval === null && !requireFreshSample) return false;
  return isStale(lastSuccessAt, card.firstConfiguredAt, time, interval === null ? loadConfig(db).intervalHours : interval / 60, loadConfig(db).timeoutMinutes);
}
