import { broadcastDeliveryValid, queueBroadcastReceipts } from "./broadcast.ts";
import { Api, GrammyError, HttpError } from "grammy";
import type { DB } from "./db.ts";
import { closeIncident, isIncidentOpen, openIncident, outboxText } from "./events.ts";
import { errorMessage, languageOf, LocalizedError, localizedError, msg, readerOf, render, tr } from "./i18n.ts";
import { REMINDER_CODE } from "./payment-reminder.ts";
import { adminContact, allAdminContacts, getSetting, now, notifyEnabled } from "./store.ts";

export interface Sender {
  requiresToken?: boolean;
  send(token: string | null, chatId: string, text: string, dedupKey?: string, contactKey?: string): Promise<void | "queued">;
}

export const telegramSender: Sender = {
  async send(token, chatId, text) {
    // No database here: the error carries its message so callers render it in the saved language (the text defaults to Chinese, as before).
    if (!token) throw new LocalizedError("zh", msg("error.noBotToken"));
    await new Api(token).sendMessage(chatId, text);
  },
};

export class DeliveryError extends Error {
  readonly status: "failed" | "cancelled";
  constructor(status: "failed" | "cancelled", message: string) {
    super(message);
    this.status = status;
  }
}

export type SendErrorKind = "temporary" | "permanent";

export function classifyError(err: unknown): SendErrorKind {
  if (err instanceof DeliveryError) return "permanent";
  if (err instanceof GrammyError) {
    if (err.error_code === 429 || err.error_code >= 500) return "temporary";
    return "permanent";
  }
  if (err instanceof HttpError) return "temporary";
  return "temporary";
}

const backoffSeconds = (attempts: number) => Math.min(30 * 2 ** attempts, 3600);

interface OutboxRow {
  id: number;
  event_id: number;
  target_kind: "contact" | "admin";
  contact_key: string;
  text: string;
  code: string | null;
  params: string | null;
  attempts: number;
  incident_key: string | null;
  card_id: string | null;
  account_id: string | null;
}

/** Cancels a pending message whose recipient is no longer responsible for it. */
function stillValid(db: DB, row: OutboxRow): boolean {
  const broadcast = broadcastDeliveryValid(db, row.id);
  if (broadcast !== null) return broadcast;
  if (row.target_kind === "admin") {
    if (row.account_id ? adminContact(db, row.account_id) !== row.contact_key : !allAdminContacts(db).includes(row.contact_key)) return false;
  } else if (row.card_id) {
    const card = db.prepare("SELECT contact FROM cards WHERE id = ?").get(row.card_id) as { contact: string | null } | undefined;
    if (!card || card.contact !== row.contact_key) return false;
  }
  if (row.incident_key?.startsWith("unconfigured:") && !isIncidentOpen(db, row.incident_key)) return false;
  if (row.code === REMINDER_CODE && !db.prepare("SELECT 1 FROM contacts WHERE key = ? AND payment_reminder = 1").get(row.contact_key)) return false;
  return true;
}

/** Sends due outbox messages once. Returns how many were sent. */
export async function flushOutbox(db: DB, sender: Sender = telegramSender, nowSec = now(), persist?: () => Promise<void>): Promise<number> {
  const token = getSetting(db, "telegram_token");
  if ((!token && sender.requiresToken !== false) || !notifyEnabled(db)) return 0;
  const rows = db
    .prepare(
      `SELECT o.id, o.event_id, o.target_kind, o.contact_key, o.text, o.code, o.params, o.attempts, e.incident_key, e.card_id, COALESCE(i.account_id, card.account_id) AS account_id
       FROM outbox o JOIN events e ON e.id = o.event_id
       LEFT JOIN incidents i ON i.key = e.incident_key
       LEFT JOIN cards card ON card.id = e.card_id
       WHERE o.status = 'pending' AND o.next_attempt_at <= ? ORDER BY o.id LIMIT 50`,
    )
    .all(nowSec) as OutboxRow[];
  let sent = 0;
  for (const row of rows) {
    if (!stillValid(db, row)) {
      db.prepare("UPDATE outbox SET status = 'cancelled', last_error = ? WHERE id = ?").run(tr(db, "outboxError.targetChanged"), row.id);
      continue;
    }
    const contact = db.prepare("SELECT name, chat_id FROM contacts WHERE key = ?").get(row.contact_key) as { name: string; chat_id: string | null } | undefined;
    if (!contact) {
      db.prepare("UPDATE outbox SET status = 'cancelled', last_error = ? WHERE id = ?").run(tr(db, "outboxError.contactDeleted"), row.id);
      continue;
    }
    if (!contact.chat_id) {
      db.prepare("UPDATE outbox SET status = 'cancelled', last_error = ? WHERE id = ?").run(tr(db, "outboxError.contactNotConnected"), row.id);
      continue;
    }
    try {
      await persist?.();
      const text = outboxText(readerOf(db), row);
      const result = await sender.send(token, contact.chat_id, text, `outbox:${row.id}`, row.contact_key);
      if (result === "queued") {
        // The relay matches retries by dedup key and text, so a queued message keeps the wording it was first sent with.
        db.prepare("UPDATE outbox SET next_attempt_at = ?, last_error = NULL, text = ?, code = NULL, params = NULL WHERE id = ?").run(nowSec + 30, text, row.id);
        continue;
      }
      db.prepare("UPDATE outbox SET status = 'sent', sent_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?").run(now(), row.id);
      sent++;
    } catch (err) {
      const kind = classifyError(err);
      const reason = errorMessage(err);
      const lastError = render(languageOf(db), reason);
      if (kind === "permanent") {
        db.transaction(() => {
          const status = err instanceof DeliveryError ? err.status : "failed";
          db.prepare("UPDATE outbox SET status = ?, attempts = attempts + 1, last_error = ? WHERE id = ?").run(status, lastError, row.id);
          if (status === "cancelled") return;
          const isAdmin = allAdminContacts(db).includes(row.contact_key);
          openIncident(db, "notify_failed", row.contact_key, msg("detail.notifyRejected", { name: contact.name, reason }), {
            notifyAdmin: !isAdmin,
          });
        })();
      } else {
        db.prepare("UPDATE outbox SET attempts = attempts + 1, next_attempt_at = ?, last_error = ? WHERE id = ?").run(
          nowSec + backoffSeconds(row.attempts),
          lastError,
          row.id,
        );
      }
    }
    await persist?.();
  }
  queueBroadcastReceipts(db, nowSec);
  return sent;
}

/** A successful test message ends a "notification permanently failed" incident for that contact. */
export async function sendTestMessage(db: DB, contactKey: string, sender: Sender = telegramSender) {
  const token = getSetting(db, "telegram_token");
  if (!token && sender.requiresToken !== false) throw localizedError(db, "error.telegramNotConnected");
  const contact = db.prepare("SELECT name, chat_id FROM contacts WHERE key = ?").get(contactKey) as { name: string; chat_id: string | null } | undefined;
  if (!contact) throw localizedError(db, "error.contactMissing");
  if (!contact.chat_id) throw localizedError(db, "error.contactNotInvited");
  const result = await sender.send(token, contact.chat_id, tr(db, "outbox.test", { name: contact.name }), undefined, contactKey);
  if (result === "queued") return { queued: true };
  closeIncident(db, "notify_failed", contactKey, msg("detail.testDelivered", { name: contact.name }));
  return { queued: false };
}

export async function verifyToken(token: string): Promise<{ username: string }> {
  const me = await new Api(token).getMe();
  if (!me.username) throw new LocalizedError("zh", msg("error.noBotUsername"));
  return { username: me.username };
}
