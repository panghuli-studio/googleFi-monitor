import { cardIsStale } from "./account-schedule.ts";
import type { DB } from "./db.ts";
import { isMessage, msg, readerOf, render, type Message, type Params, type Reader } from "./i18n.ts";
import type { Language } from "./locale.ts";
import { formatGb, levelFor, limitBytes, percentOf, type Level } from "./rules.ts";
import { adminContact, allAdminContacts, currentVersion, listAccounts, listCards, now, notifyEnabled, type CardRow } from "./store.ts";

export type IncidentType =
  | "login"
  | "account_mismatch"
  | "inventory"
  | "card_failure"
  | "stale"
  | "unconfigured"
  | "not_ready"
  | "notify_failed";

const incidentTitle = (type: IncidentType) => msg(`incident.${type}`);

/** What the reminder log shows: anomalies and recovery, new cycles, disconnect outcomes and cards Fi reports as disconnected. */
export const EVENT_KINDS = ["card_warning", "card_action", "incident_open", "incident_recover", "cycle_start", "notify_blocked", "card_disconnect", "card_removed"];

/**
 * `params` fill the catalog's `events.<kind>.title` and `.detail` when the event is read, in the language saved then.
 * `title`/`detail` strings are for callers that store fixed text (tests and rows from before messages were data).
 */
interface NewEvent {
  kind: string;
  params?: Params;
  title?: string;
  detail?: string;
  dedupKey?: string;
  cardId?: string;
  level?: Level;
  cycleStart?: number;
  usageBytes?: number;
  limitBytes?: number;
  warningPercent?: number;
  incidentKey?: string;
}

/** Returns the event id, or null when the dedup key already exists. */
export function insertEvent(db: DB, e: NewEvent): number | null {
  const code = e.params ? e.kind : null;
  const text = code ? eventText(readerOf(db), { code, params: JSON.stringify(e.params), title: "", detail: "" }) : { title: e.title ?? "", detail: e.detail ?? "" };
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO events (created_at, kind, card_id, level, cycle_start, usage_bytes, limit_bytes,
        warning_percent, config_version, incident_key, title, detail, dedup_key, code, params)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      now(),
      e.kind,
      e.cardId ?? null,
      e.level ?? null,
      e.cycleStart ?? null,
      e.usageBytes ?? null,
      e.limitBytes ?? null,
      e.warningPercent ?? null,
      currentVersion(db),
      e.incidentKey ?? null,
      text.title,
      text.detail,
      e.dedupKey ?? null,
      code,
      code ? JSON.stringify(e.params) : null,
    );
  return info.changes ? Number(info.lastInsertRowid) : null;
}

/** Title and detail of a stored event: rendered from its message when it has one, else the text stored with it. */
export function eventText(reader: Language | Reader, row: { code: string | null; params: string | null; title: string; detail: string }) {
  if (!row.code) return { title: row.title, detail: row.detail };
  const params = JSON.parse(row.params ?? "{}") as Params;
  return { title: render(reader, msg(`events.${row.code}.title`, params)), detail: render(reader, msg(`events.${row.code}.detail`, params)) };
}

/** A queued message keeps its Message so it is rendered in the language saved when it is sent; `text` holds a rendering for old readers. */
export function enqueue(db: DB, eventId: number, targetKind: "contact" | "admin", contactKey: string, text: string | Message, dedupKey: string) {
  if (!notifyEnabled(db)) return;
  const message = isMessage(text) ? text : null;
  db.prepare(
    `INSERT OR IGNORE INTO outbox (event_id, target_kind, contact_key, text, next_attempt_at, dedup_key, code, params)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(eventId, targetKind, contactKey, render(readerOf(db), text), now(), dedupKey, message?.code ?? null, message ? JSON.stringify(message.params ?? {}) : null);
}

/** The text to send for an outbox row, in the given language. */
export function outboxText(reader: Language | Reader, row: { code: string | null; params: string | null; text: string }) {
  return row.code ? render(reader, msg(row.code, JSON.parse(row.params ?? "{}") as Params)) : row.text;
}

function eventIdByKey(db: DB, dedupKey: string): number | null {
  const row = db.prepare("SELECT id FROM events WHERE dedup_key = ?").get(dedupKey) as { id: number } | undefined;
  return row?.id ?? null;
}

export function isIncidentOpen(db: DB, key: string): boolean {
  const row = db.prepare("SELECT open FROM incidents WHERE key = ?").get(key) as { open: number } | undefined;
  return row?.open === 1;
}

/** `accountId` ties the incident to an account (its admin is told, and only that account's collection closes it). */
export function openIncident(db: DB, type: IncidentType, scope: string, detail: Message | string, opts: { notifyAdmin?: boolean; accountId?: string } = {}) {
  const key = `${type}:${scope}`;
  if (isIncidentOpen(db, key)) {
    db.prepare("UPDATE incidents SET detail = ?, detail_message = ? WHERE key = ?")
      .run(render(readerOf(db), detail), isMessage(detail) ? JSON.stringify(detail) : null, key);
    return;
  }
  const t = now();
  const accountId = opts.accountId ?? (db.prepare("SELECT 1 FROM accounts WHERE id = ?").get(scope) ? scope : null);
  const { seq } = db
    .prepare(
      `INSERT INTO incidents (key, type, scope, open, seq, opened_at, closed_at, detail, account_id, detail_message) VALUES (?, ?, ?, 1, 1, ?, NULL, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET open = 1, seq = seq + 1, opened_at = excluded.opened_at, closed_at = NULL, detail = excluded.detail,
         account_id = excluded.account_id, detail_message = excluded.detail_message
       RETURNING seq`,
    )
    .get(key, type, scope, t, render(readerOf(db), detail), accountId, isMessage(detail) ? JSON.stringify(detail) : null) as { seq: number };
  const params = { incident: incidentTitle(type), detail };
  const id = insertEvent(db, { kind: "incident_open", params, incidentKey: key, dedupKey: `incident:${key}:${seq}:open` });
  if (id !== null && opts.notifyAdmin !== false) {
    for (const admin of adminsFor(db, accountId)) enqueue(db, id, "admin", admin, msg("outbox.incident_open", params), `incident:${key}:${seq}:open:${admin}`);
  }
}

/** An incident tied to an account goes to that account's admin; anything else goes to every admin. */
function adminsFor(db: DB, accountId: string | null): string[] {
  if (accountId === null) return allAdminContacts(db);
  const admin = adminContact(db, accountId);
  return admin ? [admin] : [];
}

export function closeIncident(db: DB, type: IncidentType, scope: string, detail: Message | string) {
  const key = `${type}:${scope}`;
  const row = db.prepare("SELECT open, seq, account_id FROM incidents WHERE key = ?").get(key) as { open: number; seq: number; account_id: string | null } | undefined;
  if (row?.open !== 1) return;
  db.prepare("UPDATE incidents SET open = 0, closed_at = ? WHERE key = ?").run(now(), key);
  const params = { incident: incidentTitle(type), detail };
  const id = insertEvent(db, { kind: "incident_recover", params, incidentKey: key, dedupKey: `incident:${key}:${row.seq}:recover` });
  if (id !== null) {
    for (const admin of adminsFor(db, row.account_id)) enqueue(db, id, "admin", admin, msg("outbox.incident_recover", params), `incident:${key}:${row.seq}:recover:${admin}`);
  }
}

export function openIncidents(db: DB): { key: string; type: IncidentType; scope: string; openedAt: number; detail: string; title: string }[] {
  return (
    db.prepare("SELECT key, type, scope, opened_at, detail, detail_message FROM incidents WHERE open = 1 ORDER BY opened_at").all() as {
      key: string;
      type: IncidentType;
      scope: string;
      opened_at: number;
      detail: string;
      detail_message: string | null;
    }[]
  ).map((r) => {
    const reader = readerOf(db);
    const detail = r.detail_message ? render(reader, JSON.parse(r.detail_message) as Message) : r.detail;
    return { key: r.key, type: r.type, scope: r.scope, openedAt: r.opened_at, detail, title: render(reader, incidentTitle(r.type)) };
  });
}

export interface SampleRow {
  id: number;
  card_id: string;
  round_id: number;
  collected_at: number;
  cycle_start: number;
  cycle_end: number;
  usage_bytes: number;
  tethered_bytes: number | null;
  display_text: string | null;
  day_starts: string;
  device_daily: string;
}

export function latestSample(db: DB, cardId: string): SampleRow | null {
  return (db.prepare("SELECT * FROM samples WHERE card_id = ? ORDER BY collected_at DESC, id DESC LIMIT 1").get(cardId) as SampleRow | undefined) ?? null;
}

function cardMessage(card: CardRow, s: SampleRow, level: Exclude<Level, "none">, autoDisconnectAvailable: boolean): Message {
  const body = msg("outbox.body", {
    used: formatGb(s.usage_bytes),
    limit: card.limitGb,
    pct: percentOf(s.usage_bytes, card.limitGb).toFixed(0),
    start: { fiDate: s.cycle_start },
    end: { fiDate: s.cycle_end - 1 },
    at: { beijingTime: s.collected_at },
  });
  const head = { card: card.displayName, role: msg(`role.${card.role}`), body };
  if (level === "warning") return msg("outbox.card_warning", { ...head, warn: card.warningPercent });
  return msg("outbox.card_action", { ...head, tail: msg(card.role === "data_only" && card.autoDisconnect ? autoDisconnectAvailable ? "outbox.autoScheduled" : "outbox.autoPending" : "outbox.autoOff") });
}

/**
 * A reminder that has nobody to reach is recorded (never sent): once per card, cycle and level, under its own
 * dedup key, so it is independent of the `card:` event that a later-set contact would produce.
 */
function recordBlockedReminder(db: DB, card: CardRow, s: SampleRow, level: Exclude<Level, "none">, recipients: Map<string, unknown>) {
  if (!notifyEnabled(db)) return;
  const chat = db.prepare("SELECT chat_id FROM contacts WHERE key = ?");
  const reachable = [...recipients.keys()].some((key) => (chat.get(key) as { chat_id: string | null } | undefined)?.chat_id);
  if (reachable) return;
  insertEvent(db, {
    kind: "notify_blocked",
    params: { card: card.displayName, reason: msg(recipients.size === 0 ? "event.noContact" : "event.unreachable") },
    dedupKey: `blocked:${card.id}:${s.cycle_start}:${level}`,
    cardId: card.id,
    level,
    cycleStart: s.cycle_start,
  });
}

/** Same numbering as the page: the first account is "我的 Fi" unless the user named it. */
export function accountLabel(db: DB, accountId: string): Message | string {
  const accounts = listAccounts(db);
  const i = accounts.findIndex((a) => a.id === accountId);
  return accounts[i]?.name || (i <= 0 ? msg("account.first") : msg("account.numbered", { n: i + 1 }));
}

/** Records the first sample of a new billing cycle once per account; informational, never queued for notification. */
export function recordCycleStart(db: DB, accountId: string, cycleStart: number) {
  insertEvent(db, {
    kind: "cycle_start",
    params: { account: accountLabel(db, accountId) },
    dedupKey: `cycle:${accountId}:${cycleStart}`,
    cycleStart,
  });
}

/**
 * Generates threshold events from a card's latest successful sample. Idempotent: dedup keys are
 * card + cycle start + level (+ recipient for the outbox), so re-running never re-notifies.
 */
export function evaluateCard(db: DB, card: CardRow, s: SampleRow, autoDisconnectAvailable = false) {
  if (card.disconnected || !card.alertsEnabled) return;
  const level = levelFor(s.usage_bytes, card);
  if (level === "none") return;
  const recipients = new Map<string, "contact" | "admin">();
  if (card.contact) recipients.set(card.contact, "contact");
  const admin = adminContact(db, card.accountId);
  if (level === "action" && card.role === "data_only" && admin && !recipients.has(admin)) recipients.set(admin, "admin");
  recordBlockedReminder(db, card, s, level, recipients);
  if (recipients.size === 0) return;

  const evKey = `card:${card.id}:${s.cycle_start}:${level}`;
  const existing = eventIdByKey(db, evKey);
  const pct = percentOf(s.usage_bytes, card.limitGb).toFixed(0);
  const eventId =
    existing ??
    insertEvent(db, {
      kind: level === "warning" ? "card_warning" : "card_action",
      params: {
        card: card.displayName,
        used: formatGb(s.usage_bytes),
        limit: card.limitGb,
        pct,
        ...(level === "action" ? { note: card.role === "data_only" && card.autoDisconnect ? msg(autoDisconnectAvailable ? "event.autoDisconnectScheduled" : "event.autoDisconnectNote") : "" } : {}),
      },
      dedupKey: evKey,
      cardId: card.id,
      level,
      cycleStart: s.cycle_start,
      usageBytes: s.usage_bytes,
      limitBytes: limitBytes(card),
      warningPercent: card.warningPercent,
    });
  if (eventId === null) return;
  const text = cardMessage(card, s, level, autoDisconnectAvailable);
  for (const [key, kind] of recipients) enqueue(db, eventId, kind, key, text, `${evKey}:${key}`);
}

/**
 * Re-evaluates every card from its latest successful sample without contacting Fi
 * (after a config save and at startup). Skips samples from a finished cycle and stale data.
 */
export function reevaluateAll(db: DB, nowSec = now(), autoDisconnectAvailable = false) {
  db.transaction(() => {
    for (const card of listCards(db)) {
      const s = latestSample(db, card.id);
      if (!s || s.cycle_end <= nowSec) continue;
      const st = db.prepare("SELECT last_success_at FROM card_state WHERE card_id = ?").get(card.id) as { last_success_at: number | null } | undefined;
      if (cardIsStale(db, card, st?.last_success_at ?? null, nowSec, true)) continue;
      evaluateCard(db, card, s, autoDisconnectAvailable);
    }
  })();
}
