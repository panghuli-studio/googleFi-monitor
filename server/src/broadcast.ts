import type { DB } from "./db.ts";
import { accountLabel } from "./events.ts";
import { render, readerOf, tr } from "./i18n.ts";
import { currentVersion, deriveAdmin, listCards, now, notifyEnabled } from "./store.ts";

interface Recipient { chatId: string; contactKey: string; cardIds: string[] }
interface Audience { accounts: string[]; recipients: Recipient[]; skipped: number }
interface Draft { id: string; owner_chat: string; text: string; audience: string; expires_at: number; status: "draft" | "queued" | "cancelled"; receipt_id: number | null }
export interface BroadcastReply { text: string; draftId?: string }

export function broadcastAudience(db: DB, owner: string): Audience {
  const contacts = db.prepare("SELECT key, chat_id FROM contacts ORDER BY key").all() as { key: string; chat_id: string | null }[];
  const owned = new Set(contacts.filter((c) => c.chat_id === owner).map((c) => c.key));
  const cards = listCards(db);
  const accounts = [...new Set(cards.map((c) => c.accountId))].filter((id) => { const admin = deriveAdmin(cards, id); return admin !== null && owned.has(admin); }).sort();
  const recipients = new Map<string, Recipient>();
  let skipped = 0;
  for (const card of cards.filter((c) => accounts.includes(c.accountId) && c.role === "data_only" && !c.disconnected).sort((a, b) => a.id.localeCompare(b.id))) {
    const contact = contacts.find((ct) => ct.key === card.contact);
    if (!contact?.chat_id || !/^[1-9]\d{0,19}$/.test(contact.chat_id)) { skipped++; continue; }
    const recipient = recipients.get(contact.chat_id) ?? { chatId: contact.chat_id, contactKey: contact.key, cardIds: [] };
    recipient.cardIds.push(card.id); recipients.set(contact.chat_id, recipient);
  }
  return { accounts, recipients: [...recipients.values()].sort((a, b) => a.chatId.localeCompare(b.chatId)), skipped };
}

function enqueue(db: DB, contactKey: string, text: string, dedup: string, t: number): number {
  const event = db.prepare("INSERT INTO events (created_at, kind, title, detail, config_version, dedup_key) VALUES (?, 'broadcast', ?, '', ?, ?)").run(t, tr(db, "broadcast.title"), currentVersion(db), dedup);
  const message = db.prepare("INSERT INTO outbox (event_id, target_kind, contact_key, text, next_attempt_at, dedup_key) VALUES (?, 'contact', ?, ?, ?, ?)").run(event.lastInsertRowid, contactKey, text, t, dedup);
  return Number(message.lastInsertRowid);
}

export function broadcastCommand(db: DB, owner: string, input: string, t = now()): BroadcastReply {
  const audience = broadcastAudience(db, owner);
  if (!audience.accounts.length) return { text: tr(db, "bot.noPermission") };
  const action = /^(confirm|cancel)\s+([a-zA-Z0-9-]{1,50})$/.exec(input.trim());
  if (action) return db.transaction(() => {
    const draft = db.prepare("SELECT * FROM broadcast_drafts WHERE id = ? AND owner_chat = ?").get(action[2], owner) as Draft | undefined;
    if (!draft) return { text: tr(db, "broadcast.expired") };
    if (draft.status !== "draft") return { text: tr(db, draft.status === "queued" ? "broadcast.alreadyQueued" : "broadcast.cancelled") };
    if (action[1] === "cancel") { db.prepare("UPDATE broadcast_drafts SET status = 'cancelled' WHERE id = ?").run(draft.id); return { text: tr(db, "broadcast.cancelled") }; }
    if (draft.expires_at <= t) return { text: tr(db, "broadcast.expired") };
    if (!notifyEnabled(db)) return { text: tr(db, "broadcast.notificationsOff") };
    if (JSON.stringify(audience) !== draft.audience) return { text: tr(db, "broadcast.changed") };
    db.prepare("UPDATE broadcast_drafts SET status = 'queued' WHERE id = ?").run(draft.id);
    for (const recipient of audience.recipients) {
      const outboxId = enqueue(db, recipient.contactKey, draft.text, `broadcast:${draft.id}:${recipient.chatId}`, t);
      db.prepare("INSERT INTO broadcast_targets (draft_id, outbox_id, chat_id) VALUES (?, ?, ?)").run(draft.id, outboxId, recipient.chatId);
    }
    return { text: tr(db, "broadcast.queued", { count: audience.recipients.length }) };
  })();
  const text = input.trim();
  if (!text || text.length > 3500 || /^(confirm|cancel)(?:\s|$)/.test(text)) return { text: tr(db, "broadcast.usage") };
  if (!audience.recipients.length) return { text: tr(db, "broadcast.empty", { count: audience.skipped }) };
  const id = crypto.randomUUID();
  db.transaction(() => {
    db.prepare("UPDATE broadcast_drafts SET status = 'cancelled' WHERE owner_chat = ? AND status = 'draft'").run(owner);
    db.prepare("INSERT INTO broadcast_drafts (id, owner_chat, text, audience, expires_at, status) VALUES (?, ?, ?, ?, ?, 'draft')").run(id, owner, text, JSON.stringify(audience), t + 600);
  })();
  const accounts = audience.accounts.map((account) => render(readerOf(db), accountLabel(db, account))).join(tr(db, "list.comma"));
  return { text: tr(db, "broadcast.preview", { count: audience.recipients.length, skipped: audience.skipped, accounts, text, id }), draftId: id };
}

export function broadcastDeliveryValid(db: DB, outboxId: number): boolean | null {
  const target = db.prepare("SELECT t.chat_id, d.* FROM broadcast_targets t JOIN broadcast_drafts d ON d.id = t.draft_id WHERE t.outbox_id = ?").get(outboxId) as Draft & { chat_id: string } | undefined;
  if (target) {
    const row = db.prepare("SELECT contact_key FROM outbox WHERE id = ?").get(outboxId) as { contact_key: string };
    return broadcastAudience(db, target.owner_chat).recipients.some((r) => r.chatId === target.chat_id && r.contactKey === row.contact_key);
  }
  const receipt = db.prepare("SELECT * FROM broadcast_drafts WHERE receipt_id = ?").get(outboxId) as Draft | undefined;
  if (!receipt) return null;
  const contact = db.prepare("SELECT c.chat_id FROM contacts c JOIN outbox o ON o.contact_key = c.key WHERE o.id = ?").get(outboxId) as { chat_id: string | null } | undefined;
  return contact?.chat_id === receipt.owner_chat && broadcastAudience(db, receipt.owner_chat).accounts.length > 0;
}

export function queueBroadcastReceipts(db: DB, t = now()) {
  db.transaction(() => {
    const drafts = db.prepare("SELECT * FROM broadcast_drafts WHERE status = 'queued' AND receipt_id IS NULL").all() as Draft[];
    for (const draft of drafts) {
      const rows = db.prepare("SELECT o.status FROM broadcast_targets t JOIN outbox o ON o.id = t.outbox_id WHERE t.draft_id = ?").all(draft.id) as { status: string }[];
      if (!rows.length || rows.some((r) => r.status === "pending")) continue;
      const audience = broadcastAudience(db, draft.owner_chat);
      if (!audience.accounts.length) continue;
      const owner = db.prepare("SELECT key FROM contacts WHERE chat_id = ? ORDER BY key LIMIT 1").get(draft.owner_chat) as { key: string } | undefined;
      if (!owner) continue;
      const sent = rows.filter((r) => r.status === "sent").length;
      const id = enqueue(db, owner.key, tr(db, "broadcast.result", { sent, failed: rows.length - sent }), `broadcast-receipt:${draft.id}`, t);
      db.prepare("UPDATE broadcast_drafts SET receipt_id = ? WHERE id = ?").run(id, draft.id);
    }
  })();
}
