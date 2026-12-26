import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import type { DB } from "./db.ts";
import { msg, tr } from "./i18n.ts";
import { closeIncident } from "./events.ts";
import { archiveLinkedCard, currentVersion, getSetting, loadConfig, now, saveConfig, type BusinessConfig } from "./store.ts";

export const INVITE_TTL_SECONDS = 7 * 86400;

const hashToken = (token: string) => bytesToHex(sha256(new TextEncoder().encode(token)));

export class ContactError extends Error {}

function save(db: DB, mutate: (cfg: BusinessConfig) => void): number {
  const cfg = loadConfig(db);
  mutate(cfg);
  return saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
}

function newKey(cfg: BusinessConfig, prefix: string): string {
  const used = new Set(cfg.contacts.map((c) => c.key));
  let n = 1;
  while (used.has(`${prefix}_${n}`)) n++;
  return `${prefix}_${n}`;
}

export interface Invite {
  contactKey: string;
  token: string;
  /** Null until a bot token is saved, because the link needs the bot's username. */
  link: string | null;
  expiresAt: number;
}

/** Replaces any earlier invite of the contact; the token itself is only returned here, the database keeps its hash. */
export function issueInvite(db: DB, contactKey: string, nowSec = now()): Invite {
  const exists = db.prepare("SELECT 1 FROM contacts WHERE key = ?").get(contactKey);
  if (!exists) throw new ContactError(tr(db, "contacts.notFound"));
  const token = randomBytes(18).toBase64({ alphabet: "base64url", omitPadding: true });
  const expiresAt = nowSec + INVITE_TTL_SECONDS;
  db.transaction(() => {
    db.prepare("DELETE FROM invites WHERE contact_key = ?").run(contactKey);
    db.prepare("INSERT INTO invites (token_hash, contact_key, created_at, expires_at) VALUES (?, ?, ?, ?)").run(hashToken(token), contactKey, nowSec, expiresAt);
  })();
  const bot = getSetting(db, "telegram_bot_username");
  return { contactKey, token, link: bot ? `https://t.me/${bot}?start=${token}` : null, expiresAt };
}

export function inviteStatus(db: DB, contactKey: string, nowSec = now()): { pending: boolean; expiresAt: number | null } {
  const row = db.prepare("SELECT expires_at, used_at FROM invites WHERE contact_key = ? ORDER BY created_at DESC LIMIT 1").get(contactKey) as
    | { expires_at: number; used_at: number | null }
    | undefined;
  if (!row || row.used_at !== null) return { pending: false, expiresAt: null };
  return { pending: row.expires_at > nowSec, expiresAt: row.expires_at };
}

/** The main card's contact, created on demand so the owner can be invited before anything else is set up. */
export function ensureMainContact(db: DB): string {
  const cfg = loadConfig(db);
  const mains = cfg.cards.filter((c) => c.role === "main");
  if (!mains.length) throw new ContactError(tr(db, "contacts.scanFirst"));
  // One person usually administers every account: reuse a main card's contact before creating a new one.
  const existing = mains.find((c) => c.contact)?.contact ?? null;
  if (existing && mains.every((c) => c.contact)) return existing;
  const key = existing ?? newKey(cfg, "main");
  save(db, (c) => {
    if (!existing) c.contacts.push({ key, name: tr(db, "contacts.mainContactName"), chatId: null });
    for (const card of c.cards) if (card.role === "main" && !card.contact) card.contact = key;
  });
  return key;
}

function assignCards(db: DB, cfg: BusinessConfig, key: string, cardIds: string[]) {
  const wanted = new Set(cardIds);
  for (const card of cfg.cards) {
    if (card.role !== "data_only") {
      if (wanted.has(card.id)) throw new ContactError(tr(db, "contacts.mainViaInvite"));
      continue;
    }
    if (wanted.has(card.id)) card.contact = key;
    else if (card.contact === key) card.contact = null;
  }
  for (const id of wanted) if (!cfg.cards.some((c) => c.id === id)) throw new ContactError(tr(db, "contacts.cardMissing", { id }));
}

function wechatValue(db: DB, value: unknown): string | null {
  if (typeof value !== "string" || value.length > 100) throw new ContactError(tr(db, "contacts.wechatInvalid"));
  return value.trim() || null;
}

export function createContact(db: DB, name: string, cardIds: string[], wechat?: unknown): string {
  if (!name.trim()) throw new ContactError(tr(db, "contacts.nameEmpty"));
  const value = wechat === undefined ? null : wechatValue(db, wechat);
  const key = newKey(loadConfig(db), "contact");
  db.transaction(() => {
    save(db, (cfg) => {
      cfg.contacts.push({ key, name: name.trim(), chatId: null });
      assignCards(db, cfg, key, cardIds);
    });
    db.prepare("UPDATE contacts SET wechat = ? WHERE key = ?").run(value, key);
  })();
  return key;
}

export const telegramUsernameHint = (db: DB) => tr(db, "contacts.usernameHint");

/**
 * Sets the username a user typed. It only labels the contact (chat binding, and so who may act, still comes from the
 * invite), so it is marked 'manual' and a username Telegram verified can never be replaced or cleared this way.
 * An empty value clears a manual or card-name username.
 */
function setManualTelegramUsername(db: DB, key: string, raw: string) {
  const row = db.prepare("SELECT tg_id, tg_source FROM contacts WHERE key = ?").get(key) as { tg_id: string | null; tg_source: string | null };
  const name = raw.replace(/[@\s]/g, "").toLowerCase();
  if (row.tg_source === "verified") {
    if (name === row.tg_id) return;
    throw new ContactError(tr(db, "contacts.usernameVerified"));
  }
  if (!name) {
    db.prepare("UPDATE contacts SET tg_id = NULL, tg_source = NULL WHERE key = ?").run(key);
    return;
  }
  // All-digit ids are chat ids, which the state never shows as a username.
  if (!/^[a-z0-9_]{5,32}$/.test(name) || /^\d+$/.test(name)) throw new ContactError(telegramUsernameHint(db));
  if (db.prepare("SELECT 1 FROM contacts WHERE tg_id = ? AND key <> ?").get(name, key)) throw new ContactError(tr(db, "contacts.usernameTaken"));
  db.prepare("UPDATE contacts SET tg_id = ?, tg_source = 'manual' WHERE key = ?").run(name, key);
}

export function updateContact(db: DB, key: string, name: string, cardIds: string[] | undefined, telegramUsername?: string, wechat?: unknown) {
  if (!name.trim()) throw new ContactError(tr(db, "contacts.nameEmpty"));
  const value = wechat === undefined ? undefined : wechatValue(db, wechat);
  db.transaction(() => {
    save(db, (cfg) => {
      const c = cfg.contacts.find((x) => x.key === key);
      if (!c) throw new ContactError(tr(db, "contacts.notFound"));
      c.name = name.trim();
      if (cardIds) assignCards(db, cfg, key, cardIds);
    });
    if (value !== undefined) db.prepare("UPDATE contacts SET wechat = ? WHERE key = ?").run(value, key);
    if (telegramUsername !== undefined) setManualTelegramUsername(db, key, telegramUsername);
  })();
}

export function deleteContact(db: DB, key: string) {
  save(db, (cfg) => {
    if (!cfg.contacts.some((x) => x.key === key)) throw new ContactError(tr(db, "contacts.notFound"));
    if (cfg.cards.some((c) => c.role === "main" && c.contact === key)) throw new ContactError(tr(db, "contacts.mainUndeletable"));
    cfg.contacts = cfg.contacts.filter((x) => x.key !== key);
    for (const card of cfg.cards) if (card.contact === key) card.contact = null;
  });
}

/** Telegram usernames are 5-32 letters, digits or underscores starting with a letter; anything else (incl. numeric ids) is not a username. */
export function verifiedTelegramUsername(username: string | null | undefined): string | null {
  const name = username?.trim().replace(/^@/, "").toLowerCase();
  return name && /^[a-z][a-z0-9_]{4,31}$/.test(name) ? name : null;
}

/**
 * A verified username is recorded when the invite is redeemed; people can rename themselves in Telegram afterwards,
 * so every message from a connected chat refreshes it. Alerts go by chat id and are unaffected either way.
 * No (valid) username keeps the recorded one, and a name another contact already uses is left alone.
 */
export function refreshTelegramUsername(db: DB, chatId: string, username: string | null | undefined) {
  const name = verifiedTelegramUsername(username);
  if (!name) return;
  const rows = db.prepare("SELECT key, tg_id FROM contacts WHERE chat_id = ?").all(chatId) as { key: string; tg_id: string | null }[];
  for (const row of rows) {
    if (row.tg_id === name) continue;
    if (db.prepare("SELECT 1 FROM contacts WHERE tg_id = ? AND key <> ?").get(name, row.key)) {
      console.warn(`Telegram username of contact ${row.key} not updated: another contact already uses the new one`);
      continue;
    }
    db.prepare("UPDATE contacts SET tg_id = ?, tg_source = 'verified' WHERE key = ?").run(name, row.key);
  }
}

export type RedeemResult = { ok: true; contactKey: string; name: string } | { ok: false; reason: "invalid" | "expired" | "used" | "wrong_account" };

/**
 * A t.me link cannot be restricted to one person; /start is the first moment the sender is known. The recorded
 * username wins over `tg-<id or username>` card names. With neither, whoever holds the link is accepted.
 */
function isIntendedAccount(db: DB, key: string, chatId: string, username: string | null): boolean {
  const row = db.prepare("SELECT chat_id, tg_id, tg_source FROM contacts WHERE key = ?").get(key) as { chat_id: string | null; tg_id: string | null; tg_source: string | null };
  // The same chat may have renamed itself since Telegram verified it.
  if (row.tg_source === "verified" && row.chat_id === chatId) return true;
  const expected = row.tg_id ? [row.tg_id] : (db.prepare("SELECT display_name FROM cards WHERE contact = ?").all(key) as { display_name: string }[])
    .flatMap((card) => /\btg-([A-Za-z0-9_]{5,32})\b/i.exec(card.display_name)?.[1] ?? []);
  // Digit-only ids are private chat ids.
  return expected.length === 0 || expected.some((id) => (/^\d+$/.test(id) ? id === chatId : id.toLowerCase() === username));
}

/** Binds the chat to the invite's contact. Each token works once and only before it expires. */
export function redeemInvite(db: DB, token: string, chatId: string, nowSec = now(), username?: string | null): RedeemResult {
  return db.transaction((): RedeemResult => {
    const row = db.prepare("SELECT contact_key, expires_at, used_at FROM invites WHERE token_hash = ?").get(hashToken(token)) as
      | { contact_key: string; expires_at: number; used_at: number | null }
      | undefined;
    if (!row) return { ok: false, reason: "invalid" };
    if (row.used_at !== null) return { ok: false, reason: "used" };
    if (row.expires_at <= nowSec) return { ok: false, reason: "expired" };
    const contact = db.prepare("SELECT name FROM contacts WHERE key = ?").get(row.contact_key) as { name: string } | undefined;
    if (!contact) return { ok: false, reason: "invalid" };
    const tgId = verifiedTelegramUsername(username);
    if (!isIntendedAccount(db, row.contact_key, chatId, tgId)) return { ok: false, reason: "wrong_account" };
    db.prepare("UPDATE invites SET used_at = ? WHERE token_hash = ?").run(nowSec, hashToken(token));
    const previous = db.prepare("SELECT id FROM cards JOIN contacts ON contact = key WHERE key = ? AND chat_id <> ?").all(row.contact_key, chatId) as { id: string }[];
    for (const card of previous) archiveLinkedCard(db, card.id);
    // The opt-in belongs to the chat that sent /remind, not to whoever redeems the contact's next invite.
    db.prepare("UPDATE contacts SET payment_reminder = CASE WHEN chat_id IS ? THEN payment_reminder ELSE 0 END, chat_id = ?, connected_at = ? WHERE key = ?").run(chatId, chatId, nowSec, row.contact_key);
    if (tgId) db.prepare("UPDATE contacts SET tg_id = ?, tg_source = 'verified' WHERE key = ?").run(tgId, row.contact_key);
    closeIncident(db, "notify_failed", row.contact_key, msg("detail.reconnected", { name: contact.name }));
    return { ok: true, contactKey: row.contact_key, name: contact.name };
  })();
}
