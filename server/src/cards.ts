import type { DB } from "./db.ts";
import type { ParsedCard } from "./parser.ts";
import { currentVersion, DEFAULTS, loadConfig, saveConfig, type AccountRow, type BusinessConfig, type CardConfig } from "./store.ts";

/** A new card with the default limits; its local id is the next free `main_NN` / `data_NN`. */
export function newCardConfig(cfg: BusinessConfig, accountId: string, pc: { fiDeviceId: string; name: string; role: "main" | "data_only" }): CardConfig {
  const prefix = pc.role === "main" ? "main" : "data";
  const used = new Set(cfg.cards.map((c) => c.id));
  let n = 1;
  while (used.has(`${prefix}_${String(n).padStart(2, "0")}`)) n++;
  return {
    id: `${prefix}_${String(n).padStart(2, "0")}`,
    accountId,
    fiDeviceId: pc.fiDeviceId,
    displayName: pc.name,
    role: pc.role,
    limitGb: DEFAULTS.limitGb,
    warningPercent: DEFAULTS.warningPercent,
    autoDisconnect: pc.role === "data_only",
    alertsEnabled: true,
    contact: null,
  };
}

export interface IgnoredCard {
  fiDeviceId: string;
  accountId: string;
  name: string;
  role: "main" | "data_only";
  ignoredAt: number;
}

export function listIgnored(db: DB): IgnoredCard[] {
  return (db.prepare("SELECT fi_device_id, account_id, name, role, ignored_at FROM ignored_cards ORDER BY ignored_at DESC").all() as {
    fi_device_id: string; account_id: string; name: string; role: "main" | "data_only"; ignored_at: number;
  }[]).map((r) => ({ fiDeviceId: r.fi_device_id, accountId: r.account_id, name: r.name, role: r.role, ignoredAt: r.ignored_at }));
}

/** The next scan adds the card again. */
export function restoreIgnored(db: DB, fiDeviceId: string): boolean {
  return db.prepare("DELETE FROM ignored_cards WHERE fi_device_id = ?").run(fiDeviceId).changes > 0;
}

/** `tg-<handle>`: a numeric Telegram id or a username (5–32 letters, digits, underscores). */
const TG_ID = /\btg-([A-Za-z0-9_]{5,32})\b/i;

/** The Telegram id or username written into a card name as `tg-<handle>` (lower-cased), or null. */
export function telegramIdFromName(name: string): string | null {
  return TG_ID.exec(name)?.[1].toLowerCase() ?? null;
}

/**
 * Links cards without a contact to the contact named by a `tg-<id or username>` in the card's name (creating that contact
 * unconnected when none has the id yet). On a main card that contact is the administrator. The id never gives the
 * contact a chat — that still needs the invite link, which only the named account can redeem.
 */
export function linkContactsFromNames(db: DB, accountId: string, cardId?: string) {
  const cfg = loadConfig(db);
  const pending = cfg.cards.filter((c) => c.accountId === accountId && (cardId === undefined || c.id === cardId) && !c.contact && telegramIdFromName(c.displayName));
  if (!pending.length) return;
  const created = new Map<string, string>();
  for (const card of pending) {
    const tg = telegramIdFromName(card.displayName)!;
    const row = db.prepare("SELECT key FROM contacts WHERE tg_id = ? OR chat_id = ?").get(tg, tg) as { key: string } | undefined;
    let key = row?.key ?? created.get(tg);
    if (!key) {
      let n = 1;
      const used = new Set(cfg.contacts.map((c) => c.key));
      while (used.has(`contact_${n}`)) n++;
      key = `contact_${n}`;
      cfg.contacts.push({ key, name: card.displayName.replace(TG_ID, "").replace(/[\s·\-_]+$/, "").trim() || TG_ID.exec(card.displayName)![1], chatId: null });
      created.set(tg, key);
    }
    card.contact = key;
  }
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  const mark = db.prepare("UPDATE contacts SET tg_id = ?, tg_source = 'name' WHERE key = ? AND tg_id IS NULL");
  for (const [tg, key] of created) mark.run(tg, key);
}

/** Synchronizes Fi names and adds scanned cards that are neither configured nor ignored. */
export function addNewCards(db: DB, account: AccountRow, scanned: ParsedCard[]): ParsedCard[] {
  const cfg = loadConfig(db);
  const known = new Set(cfg.cards.map((c) => c.fiDeviceId));
  const ignored = new Set(listIgnored(db).map((c) => c.fiDeviceId));
  const fresh = scanned.filter((pc) => !known.has(pc.fiDeviceId) && !ignored.has(pc.fiDeviceId));
  const scannedById = new Map(scanned.map((card) => [card.fiDeviceId, card]));
  let renamed = false;
  for (const card of cfg.cards) {
    if (card.accountId !== account.id) continue;
    const source = scannedById.get(card.fiDeviceId);
    if (!source || source.role !== card.role || source.name === card.displayName) continue;
    card.displayName = source.name;
    renamed = true;
  }
  if (account.autoScan) for (const pc of fresh) cfg.cards.push(newCardConfig(cfg, account.id, pc));
  if (renamed || (account.autoScan && fresh.length)) saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  return account.autoScan ? [] : fresh;
}
