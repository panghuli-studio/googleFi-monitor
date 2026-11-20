import { Api, GrammyError, HttpError } from "grammy";
import type { DB } from "./db.ts";
import { closeIncident, isIncidentOpen, openIncident } from "./events.ts";
import { getSetting, now } from "./store.ts";

export interface Sender {
  send(token: string, chatId: string, text: string): Promise<void>;
}

export const telegramSender: Sender = {
  async send(token, chatId, text) {
    await new Api(token).sendMessage(chatId, text);
  },
};

export type SendErrorKind = "temporary" | "permanent";

export function classifyError(err: unknown): SendErrorKind {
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
}

/** Cancels a pending message whose recipient is no longer responsible for it. */
function stillValid(db: DB, row: OutboxRow): boolean {
  if (row.target_kind === "admin") {
    if (getSetting(db, "admin_contact") !== row.contact_key) return false;
  } else if (row.card_id) {
    const card = db.prepare("SELECT contact FROM cards WHERE id = ?").get(row.card_id) as { contact: string | null } | undefined;
    if (!card || card.contact !== row.contact_key) return false;
  }
  if (row.incident_key?.startsWith("unconfigured:") && !isIncidentOpen(db, row.incident_key)) return false;
  return true;
}

/** Sends due outbox messages once. Returns how many were sent. */
export async function flushOutbox(db: DB, sender: Sender = telegramSender, nowSec = now()): Promise<number> {
  const token = getSetting(db, "telegram_token");
  if (!token) return 0;
  const rows = db
    .prepare(
      `SELECT o.id, o.event_id, o.target_kind, o.contact_key, o.text, o.attempts, e.incident_key, e.card_id
       FROM outbox o JOIN events e ON e.id = o.event_id
       WHERE o.status = 'pending' AND o.next_attempt_at <= ? ORDER BY o.id LIMIT 50`,
    )
    .all(nowSec) as OutboxRow[];
  let sent = 0;
  for (const row of rows) {
    if (!stillValid(db, row)) {
      db.prepare("UPDATE outbox SET status = 'cancelled', last_error = '接收目标已变更' WHERE id = ?").run(row.id);
      continue;
    }
    const contact = db.prepare("SELECT name, chat_id FROM contacts WHERE key = ?").get(row.contact_key) as { name: string; chat_id: string } | undefined;
    if (!contact) {
      db.prepare("UPDATE outbox SET status = 'cancelled', last_error = '联系人已删除' WHERE id = ?").run(row.id);
      continue;
    }
    try {
      await sender.send(token, contact.chat_id, row.text);
      db.prepare("UPDATE outbox SET status = 'sent', sent_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?").run(now(), row.id);
      sent++;
    } catch (err) {
      const kind = classifyError(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (kind === "permanent") {
        db.transaction(() => {
          db.prepare("UPDATE outbox SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?").run(msg, row.id);
          const isAdmin = getSetting(db, "admin_contact") === row.contact_key;
          openIncident(db, "notify_failed", row.contact_key, `发给 ${contact.name} 的 Telegram 消息被拒绝：${msg}。请确认对方已给机器人发过 /start，然后在联系人页发送测试消息。`, {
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
  }
  return sent;
}

/** A successful test message ends a "notification permanently failed" incident for that contact. */
export async function sendTestMessage(db: DB, contactKey: string, sender: Sender = telegramSender) {
  const token = getSetting(db, "telegram_token");
  if (!token) throw new Error("尚未填写 Telegram bot token");
  const contact = db.prepare("SELECT name, chat_id FROM contacts WHERE key = ?").get(contactKey) as { name: string; chat_id: string } | undefined;
  if (!contact) throw new Error("联系人不存在");
  await sender.send(token, contact.chat_id, `Google Fi 流量监控：这是一条测试消息，发给 ${contact.name}。`);
  closeIncident(db, "notify_failed", contactKey, `发给 ${contact.name} 的测试消息已送达。`);
}

export async function verifyToken(token: string): Promise<{ username: string }> {
  const me = await new Api(token).getMe();
  return { username: me.username };
}

export interface ChatCandidate {
  chatId: string;
  name: string;
  type: string;
}

export async function findChats(token: string): Promise<ChatCandidate[]> {
  const updates = await new Api(token).getUpdates({ limit: 100, timeout: 0 });
  const chats = new Map<string, ChatCandidate>();
  for (const u of updates) {
    const chat = u.message?.chat ?? u.my_chat_member?.chat ?? u.channel_post?.chat ?? u.edited_message?.chat;
    if (!chat) continue;
    const name = "title" in chat && chat.title ? chat.title : [("first_name" in chat && chat.first_name) || "", ("last_name" in chat && chat.last_name) || ""].join(" ").trim();
    chats.set(String(chat.id), { chatId: String(chat.id), name: name || ("username" in chat && chat.username) || String(chat.id), type: chat.type });
  }
  return [...chats.values()];
}
