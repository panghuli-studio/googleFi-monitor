import type { DB } from "./db.ts";
import type { TelegramHandover, TelegramHandoverContact } from "./hosting-protocol.ts";
import { currentVersion, getSetting, listContacts, loadConfig, saveConfig, setSetting } from "./store.ts";

const SOURCES = new Set(["verified", "manual", "name"]);
const isObject = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const exactKeys = (x: Record<string, unknown>, keys: string[]) => Object.keys(x).length === keys.length && keys.every((key) => key in x);
const str = (x: unknown, max: number): x is string => typeof x === "string" && x.trim().length > 0 && x.length <= max;
const optional = (x: unknown, max: number) => x === null || str(x, max);

export function parseHandover(body: unknown): TelegramHandover | null {
  if (!isObject(body) || !exactKeys(body, ["token", "enabled", "offset", "contacts", "cards"])) return null;
  if (typeof body.token !== "string" || !/^\d+:[\w-]{20,100}$/.test(body.token) || typeof body.enabled !== "boolean" || !Number.isSafeInteger(body.offset) || (body.offset as number) < 0) return null;
  if (!Array.isArray(body.contacts) || body.contacts.length > 100 || !Array.isArray(body.cards) || body.cards.length > 200) return null;
  const keys = new Set<string>();
  for (const c of body.contacts) {
    if (!isObject(c) || !exactKeys(c, ["key", "name", "chatId", "connectedAt", "telegramUsername", "telegramSource", "paymentReminder"])) return null;
    if (!str(c.key, 100) || !str(c.name, 100) || keys.has(c.key)) return null;
    if (!(c.chatId === null || (typeof c.chatId === "string" && /^-?\d{1,20}$/.test(c.chatId)))) return null;
    if (!(c.connectedAt === null || Number.isSafeInteger(c.connectedAt)) || !optional(c.telegramUsername, 64)) return null;
    if (!(c.telegramSource === null || SOURCES.has(c.telegramSource as string)) || typeof c.paymentReminder !== "boolean") return null;
    keys.add(c.key);
  }
  for (const card of body.cards) {
    if (!isObject(card) || !exactKeys(card, ["fiDeviceId", "limitGb", "warningPercent", "alertsEnabled", "contact"])) return null;
    if (!str(card.fiDeviceId, 200) || typeof card.limitGb !== "number" || typeof card.warningPercent !== "number" || typeof card.alertsEnabled !== "boolean") return null;
    if (!(card.contact === null || (typeof card.contact === "string" && keys.has(card.contact)))) return null;
  }
  return body as unknown as TelegramHandover;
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

const writeContact = (db: DB, c: TelegramHandoverContact) => db.prepare(`INSERT INTO contacts (key, name, chat_id, connected_at, tg_id, tg_source, payment_reminder) VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (key) DO UPDATE SET name = excluded.name, chat_id = excluded.chat_id, connected_at = excluded.connected_at, tg_id = excluded.tg_id, tg_source = excluded.tg_source, payment_reminder = excluded.payment_reminder`)
  .run(c.key, c.name.trim(), c.chatId, c.connectedAt, c.telegramUsername, c.telegramSource, c.paymentReminder ? 1 : 0);

/**
 * First handover: the extension's bot, contacts and card settings become this server's. Repeating it for the same bot
 * only adds contacts and bindings the server lacks, so it is idempotent and never undoes edits made on the web app.
 * Call inside a transaction after `handoverConflict` returned null.
 */
export function applyHandover(db: DB, h: TelegramHandover, botUsername: string) {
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
  setSetting(db, "notify_enabled", h.enabled ? "1" : "0");
  for (const c of h.contacts) writeContact(db, c);
  const cfg = loadConfig(db);
  cfg.contacts = listContacts(db);
  const settings = new Map(h.cards.map((card) => [card.fiDeviceId, card]));
  for (const card of cfg.cards) {
    const local = settings.get(card.fiDeviceId);
    if (!local) continue;
    Object.assign(card, { limitGb: local.limitGb, warningPercent: local.warningPercent, alertsEnabled: local.alertsEnabled, contact: local.contact });
  }
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
}
