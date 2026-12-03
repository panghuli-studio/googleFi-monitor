import { paymentRecords, importPaymentRecords } from "./card-payments.ts";
import type { DB } from "./db.ts";
import type { TelegramHandover, TelegramHandoverContact, TelegramRelease, TelegramSettings } from "./hosting-protocol.ts";
import { currentVersion, getSetting, listContacts, loadConfig, saveConfig, setSetting } from "./store.ts";

/** The relay client whose handover put the current bot here; a bot set up on the web app has none and is never released. */
const HOLDER = "telegram_token_client";

const SOURCES = new Set(["verified", "manual", "name"]);
const isObject = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const exactKeys = (x: Record<string, unknown>, keys: string[]) => Object.keys(x).length === keys.length && keys.every((key) => key in x);
const str = (x: unknown, max: number): x is string => typeof x === "string" && x.trim().length > 0 && x.length <= max;
const optional = (x: unknown, max: number) => x === null || str(x, max);

function validSettings(body: Record<string, unknown>): boolean {
  if (typeof body.enabled !== "boolean" || !Number.isSafeInteger(body.offset) || (body.offset as number) < 0) return false;
  if (!Array.isArray(body.contacts) || body.contacts.length > 100 || !Array.isArray(body.cards) || body.cards.length > 200) return false;
  const keys = new Set<string>();
  for (const c of body.contacts) {
    if (!isObject(c) || !exactKeys(c, ["key", "name", "chatId", "connectedAt", "telegramUsername", "telegramSource", "paymentReminder"])) return false;
    if (!str(c.key, 100) || !str(c.name, 100) || keys.has(c.key)) return false;
    if (!(c.chatId === null || (typeof c.chatId === "string" && /^-?\d{1,20}$/.test(c.chatId)))) return false;
    if (!(c.connectedAt === null || Number.isSafeInteger(c.connectedAt)) || !optional(c.telegramUsername, 64)) return false;
    if (!(c.telegramSource === null || SOURCES.has(c.telegramSource as string)) || typeof c.paymentReminder !== "boolean") return false;
    keys.add(c.key);
  }
  for (const card of body.cards) {
    if (!isObject(card) || !exactKeys(card, ["fiDeviceId", "limitGb", "warningPercent", "alertsEnabled", "contact", ...("monthlyFeeCents" in card ? ["monthlyFeeCents"] : []), ...("payments" in card ? ["payments"] : [])])) return false;
    if (card.payments !== undefined && (!Array.isArray(card.payments) || card.payments.length > 240 || card.payments.some((p) => !isObject(p) || !exactKeys(p, ["cycleStart", "received", "updatedAt"]) || !Number.isSafeInteger(p.cycleStart) || Number(p.cycleStart) <= 0 || typeof p.received !== "boolean" || !Number.isSafeInteger(p.updatedAt) || Number(p.updatedAt) < 0))) return false;
    if (card.monthlyFeeCents !== undefined && card.monthlyFeeCents !== null && (!Number.isSafeInteger(card.monthlyFeeCents) || (card.monthlyFeeCents as number) < 0)) return false;
    if (!str(card.fiDeviceId, 200) || typeof card.limitGb !== "number" || typeof card.warningPercent !== "number" || typeof card.alertsEnabled !== "boolean") return false;
    if (!(card.contact === null || (typeof card.contact === "string" && keys.has(card.contact)))) return false;
  }
  return true;
}

export function parseHandover(body: unknown): TelegramHandover | null {
  if (!isObject(body) || !exactKeys(body, ["token", "enabled", "offset", "contacts", "cards"])) return null;
  if (typeof body.token !== "string" || !/^\d+:[\w-]{20,100}$/.test(body.token)) return null;
  return validSettings(body) ? body as unknown as TelegramHandover : null;
}

export function parseRelease(body: unknown): TelegramRelease | null {
  if (!isObject(body) || !exactKeys(body, ["enabled", "offset", "contacts", "cards"])) return null;
  return validSettings(body) ? body as unknown as TelegramRelease : null;
}

interface ContactRow { key: string; chat_id: string | null }

/**
 * Message code of the reason the handover must not be applied, or null. A different bot, or chat bindings the
 * payload does not account for, are never overwritten: they belong to whoever already uses this server.
 */
export function handoverConflict(db: DB, h: TelegramHandover): string | null {
  const token = getSetting(db, "telegram_token");
  if (token && token !== h.token) return "relay.handoverOtherBot";
  const rows = db.prepare("SELECT key, chat_id FROM contacts").all() as ContactRow[];
  // Without a token the server's bindings belong to a bot it no longer has; adopting a bot over them would mix two audiences.
  if (!token && rows.some((r) => r.chat_id)) return "relay.handoverBound";
  const server = new Map(rows.map((r) => [r.key, r.chat_id]));
  if (h.contacts.some((c) => c.chatId && server.get(c.key) && server.get(c.key) !== c.chatId)) return "relay.handoverBound";
  return null;
}

/** Whether the server already polls this bot, so the handover only merges contacts. */
export const sameBot = (db: DB, h: TelegramHandover) => getSetting(db, "telegram_token") === h.token;

export const heldBy = (db: DB, clientId: string) => Boolean(getSetting(db, "telegram_token")) && getSetting(db, HOLDER) === clientId;

const writeContact = (db: DB, c: TelegramHandoverContact) => db.prepare(`INSERT INTO contacts (key, name, chat_id, connected_at, tg_id, tg_source, payment_reminder) VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (key) DO UPDATE SET name = excluded.name, chat_id = excluded.chat_id, connected_at = excluded.connected_at, tg_id = excluded.tg_id, tg_source = excluded.tg_source, payment_reminder = excluded.payment_reminder`)
  .run(c.key, c.name.trim(), c.chatId, c.connectedAt, c.telegramUsername, c.telegramSource, c.paymentReminder ? 1 : 0);

/**
 * Writes contacts with their bindings and the per-SIM settings, matched by Fi device id, as one config version.
 * `mirror` drops contacts the other side no longer has; otherwise they are kept. Call inside a transaction.
 */
export function applyTelegramSettings(db: DB, s: Pick<TelegramSettings, "contacts" | "cards">, { mirror = false } = {}) {
  for (const c of s.contacts) writeContact(db, c);
  const cfg = loadConfig(db);
  const keep = new Set(s.contacts.map((c) => c.key));
  cfg.contacts = listContacts(db).filter((c) => !mirror || keep.has(c.key));
  const contacts = new Set(cfg.contacts.map((c) => c.key));
  const settings = new Map(s.cards.map((card) => [card.fiDeviceId, card]));
  for (const card of cfg.cards) {
    const other = settings.get(card.fiDeviceId);
    if (other?.payments) importPaymentRecords(db, card.id, other.payments);
    if (other) Object.assign(card, { limitGb: other.limitGb, ...(other.monthlyFeeCents !== undefined ? { monthlyFeeCents: other.monthlyFeeCents } : {}), warningPercent: other.warningPercent, alertsEnabled: other.alertsEnabled, contact: other.contact });
    if (card.contact && !contacts.has(card.contact)) card.contact = null;
  }
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
}

/**
 * First handover: the extension's bot, contacts and card settings become this server's, held by that client. Repeating
 * it for the same bot only adds contacts and bindings the server lacks, so it is idempotent and never undoes edits made
 * on the web app. Call inside a transaction after `handoverConflict` returned null.
 */
export function applyHandover(db: DB, h: TelegramHandover, botUsername: string, clientId: string) {
  if (sameBot(db, h)) {
    const server = new Map((db.prepare("SELECT key, chat_id FROM contacts").all() as ContactRow[]).map((r) => [r.key, r.chat_id]));
    for (const c of h.contacts) {
      if (!server.has(c.key)) writeContact(db, c);
      else if (c.chatId && !server.get(c.key)) db.prepare("UPDATE contacts SET chat_id = ?, connected_at = ?, tg_id = COALESCE(?, tg_id), tg_source = COALESCE(?, tg_source) WHERE key = ?").run(c.chatId, c.connectedAt, c.telegramUsername, c.telegramSource, c.key);
    }
    return;
  }
  setSetting(db, "telegram_token", h.token);
  setSetting(db, "telegram_bot_username", botUsername);
  setSetting(db, "telegram_offset", null);
  setSetting(db, HOLDER, clientId);
  setSetting(db, "notify_enabled", h.enabled ? "1" : "0");
  // The first bot handover may follow web billing edits, whose prices are already authoritative.
  const fees = new Map(loadConfig(db).cards.map((c) => [c.fiDeviceId, c.monthlyFeeCents]));
  applyTelegramSettings(db, { ...h, cards: h.cards.map((c) => ({ ...c, monthlyFeeCents: fees.get(c.fiDeviceId) ?? c.monthlyFeeCents })) });
}

/**
 * Gives the bot back to the client that handed it over: returns the current contacts, bindings and SIM settings and
 * forgets the bot here. Bindings are cleared too, since without the bot they cannot reach anyone and would block the
 * next handover. Call inside a transaction, after the server's poll stopped.
 */
export function releaseHandover(db: DB, offset: number): TelegramRelease {
  const contacts = (db.prepare("SELECT key, name, chat_id, connected_at, tg_id, tg_source, payment_reminder FROM contacts ORDER BY key").all() as { key: string; name: string; chat_id: string | null; connected_at: number | null; tg_id: string | null; tg_source: TelegramHandoverContact["telegramSource"]; payment_reminder: number }[])
    .map((c) => ({ key: c.key, name: c.name, chatId: c.chat_id, connectedAt: c.connected_at, telegramUsername: c.tg_id, telegramSource: c.tg_source, paymentReminder: c.payment_reminder === 1 }));
  const cards = loadConfig(db).cards.map((c) => ({ fiDeviceId: c.fiDeviceId, limitGb: c.limitGb, monthlyFeeCents: c.monthlyFeeCents ?? null, payments: paymentRecords(db, c.id), warningPercent: c.warningPercent, alertsEnabled: c.alertsEnabled, contact: c.contact }));
  const release = { enabled: getSetting(db, "notify_enabled") !== "0", offset, contacts, cards };
  for (const key of ["telegram_token", "telegram_bot_username", "telegram_offset", HOLDER, "bot_command_chats"]) setSetting(db, key, null);
  db.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL").run();
  db.prepare("DELETE FROM invites").run();
  return release;
}
