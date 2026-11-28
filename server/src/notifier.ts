import { Api, GrammyError, HttpError } from "grammy";
import type { DB } from "./db.ts";
import { closeIncident, isIncidentOpen, openIncident } from "./events.ts";
import { adminContact, allAdminContacts, getSetting, now, telegramEnabled } from "./store.ts";

export interface Sender {
  requiresToken?: boolean;
  send(token: string | null, chatId: string, text: string, dedupKey?: string, contactKey?: string): Promise<void | "queued">;
}

export const telegramSender: Sender = {
  async send(token, chatId, text) {
    if (!token) throw new Error("尚未填写 Telegram bot token");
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
  attempts: number;
  incident_key: string | null;
  card_id: string | null;
  account_id: string | null;
}

/** Cancels a pending message whose recipient is no longer responsible for it. */
function stillValid(db: DB, row: OutboxRow): boolean {
  if (row.target_kind === "admin") {
    if (row.account_id ? adminContact(db, row.account_id) !== row.contact_key : !allAdminContacts(db).includes(row.contact_key)) return false;
  } else if (row.card_id) {
    const card = db.prepare("SELECT contact FROM cards WHERE id = ?").get(row.card_id) as { contact: string | null } | undefined;
    if (!card || card.contact !== row.contact_key) return false;
  }
  if (row.incident_key?.startsWith("unconfigured:") && !isIncidentOpen(db, row.incident_key)) return false;
  return true;
}

/** Sends due outbox messages once. Returns how many were sent. */
export async function flushOutbox(db: DB, sender: Sender = telegramSender, nowSec = now(), persist?: () => Promise<void>): Promise<number> {
  const token = getSetting(db, "telegram_token");
  if ((!token && sender.requiresToken !== false) || !telegramEnabled(db)) return 0;
  const rows = db
    .prepare(
      `SELECT o.id, o.event_id, o.target_kind, o.contact_key, o.text, o.attempts, e.incident_key, e.card_id, COALESCE(i.account_id, card.account_id) AS account_id
       FROM outbox o JOIN events e ON e.id = o.event_id
       LEFT JOIN incidents i ON i.key = e.incident_key
       LEFT JOIN cards card ON card.id = e.card_id
       WHERE o.status = 'pending' AND o.next_attempt_at <= ? ORDER BY o.id LIMIT 50`,
    )
    .all(nowSec) as OutboxRow[];
  let sent = 0;
  for (const row of rows) {
    if (!stillValid(db, row)) {
      db.prepare("UPDATE outbox SET status = 'cancelled', last_error = '接收目标已变更' WHERE id = ?").run(row.id);
      continue;
    }
    const contact = db.prepare("SELECT name, chat_id FROM contacts WHERE key = ?").get(row.contact_key) as { name: string; chat_id: string | null } | undefined;
    if (!contact) {
      db.prepare("UPDATE outbox SET status = 'cancelled', last_error = '联系人已删除' WHERE id = ?").run(row.id);
      continue;
    }
    if (!contact.chat_id) {
      db.prepare("UPDATE outbox SET status = 'cancelled', last_error = '联系人未接通 Telegram' WHERE id = ?").run(row.id);
      continue;
    }
    try {
      await persist?.();
      const result = await sender.send(token, contact.chat_id, row.text, `outbox:${row.id}`, row.contact_key);
      if (result === "queued") {
        db.prepare("UPDATE outbox SET next_attempt_at = ?, last_error = NULL WHERE id = ?").run(nowSec + 30, row.id);
        continue;
      }
      db.prepare("UPDATE outbox SET status = 'sent', sent_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?").run(now(), row.id);
      sent++;
    } catch (err) {
      const kind = classifyError(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (kind === "permanent") {
        db.transaction(() => {
          const status = err instanceof DeliveryError ? err.status : "failed";
          db.prepare("UPDATE outbox SET status = ?, attempts = attempts + 1, last_error = ? WHERE id = ?").run(status, msg, row.id);
          if (status === "cancelled") return;
          const isAdmin = allAdminContacts(db).includes(row.contact_key);
          openIncident(db, "notify_failed", row.contact_key, `发给 ${contact.name} 的 Telegram 消息被拒绝：${msg}。可能对方屏蔽了机器人；请在联系人页重新生成邀请链接让对方再次点开。`, {
            notifyAdmin: !isAdmin,
          });
        })();
      } else {
        db.prepare("UPDATE outbox SET attempts = attempts + 1, next_attempt_at = ?, last_error = ? WHERE id = ?").run(
          nowSec + backoffSeconds(row.attempts),
          msg,
          row.id,
        );
      }
    }
    await persist?.();
  }
  return sent;
}

/** A successful test message ends a "notification permanently failed" incident for that contact. */
export async function sendTestMessage(db: DB, contactKey: string, sender: Sender = telegramSender) {
  const token = getSetting(db, "telegram_token");
  if (!token && sender.requiresToken !== false) throw new Error("尚未连接 Telegram");
  const contact = db.prepare("SELECT name, chat_id FROM contacts WHERE key = ?").get(contactKey) as { name: string; chat_id: string | null } | undefined;
  if (!contact) throw new Error("联系人不存在");
  if (!contact.chat_id) throw new Error("联系人尚未通过邀请链接接通");
  const result = await sender.send(token, contact.chat_id, `Google Fi 流量监控：这是一条测试消息，发给 ${contact.name}。`, undefined, contactKey);
  if (result === "queued") return { queued: true };
  closeIncident(db, "notify_failed", contactKey, `发给 ${contact.name} 的测试消息已送达。`);
  return { queued: false };
}

export async function verifyToken(token: string): Promise<{ username: string }> {
  const me = await new Api(token).getMe();
  if (!me.username) throw new Error("Telegram 未返回机器人用户名");
  return { username: me.username };
}
