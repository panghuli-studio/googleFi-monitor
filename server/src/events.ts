import type { DB } from "./db.ts";
import { formatGb, isStale, levelFor, limitBytes, percentOf, type Level } from "./rules.ts";
import { adminContact, allAdminContacts, currentVersion, listAccounts, listCards, loadConfig, now, telegramEnabled, type CardRow } from "./store.ts";

export type IncidentType =
  | "login"
  | "account_mismatch"
  | "inventory"
  | "card_failure"
  | "stale"
  | "unconfigured"
  | "not_ready"
  | "notify_failed";

const INCIDENT_TITLES: Record<IncidentType, string> = {
  login: "Google 登录失效",
  account_mismatch: "账号与绑定不符",
  inventory: "卡列表核验失败",
  card_failure: "单卡采集失败",
  stale: "采集过期",
  unconfigured: "发现未配置的卡",
  not_ready: "采集已暂停",
  notify_failed: "通知永久失败",
};

/** What the reminder log shows: anomalies and their recovery, plus the informational new-cycle row. */
export const EVENT_KINDS = ["card_warning", "card_action", "incident_open", "incident_recover", "cycle_start", "notify_blocked"];

interface NewEvent {
  kind: string;
  title: string;
  detail: string;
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
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO events (created_at, kind, card_id, level, cycle_start, usage_bytes, limit_bytes,
        warning_percent, config_version, incident_key, title, detail, dedup_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      e.title,
      e.detail,
      e.dedupKey ?? null,
    );
  return info.changes ? Number(info.lastInsertRowid) : null;
}

export function enqueue(db: DB, eventId: number, targetKind: "contact" | "admin", contactKey: string, text: string, dedupKey: string) {
  if (!telegramEnabled(db)) return;
  db.prepare(
    `INSERT OR IGNORE INTO outbox (event_id, target_kind, contact_key, text, next_attempt_at, dedup_key)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(eventId, targetKind, contactKey, text, now(), dedupKey);
}

function eventIdByKey(db: DB, dedupKey: string): number | null {
  const row = db.prepare("SELECT id FROM events WHERE dedup_key = ?").get(dedupKey) as { id: number } | undefined;
  return row?.id ?? null;
}

export function isIncidentOpen(db: DB, key: string): boolean {
  const row = db.prepare("SELECT open FROM incidents WHERE key = ?").get(key) as { open: number } | undefined;
  return row?.open === 1;
}

/** Opens an admin incident; does nothing while it is already open (no repeat notifications). */
/** `accountId` ties the incident to an account (its admin is told, and only that account's collection closes it). */
export function openIncident(db: DB, type: IncidentType, scope: string, detail: string, opts: { notifyAdmin?: boolean; accountId?: string } = {}) {
  const key = `${type}:${scope}`;
  if (isIncidentOpen(db, key)) return;
  const t = now();
  const accountId = opts.accountId ?? (db.prepare("SELECT 1 FROM accounts WHERE id = ?").get(scope) ? scope : null);
  const { seq } = db
    .prepare(
      `INSERT INTO incidents (key, type, scope, open, seq, opened_at, closed_at, detail, account_id) VALUES (?, ?, ?, 1, 1, ?, NULL, ?, ?)
       ON CONFLICT(key) DO UPDATE SET open = 1, seq = seq + 1, opened_at = excluded.opened_at, closed_at = NULL, detail = excluded.detail,
         account_id = excluded.account_id
       RETURNING seq`,
    )
    .get(key, type, scope, t, detail, accountId) as { seq: number };
  const title = INCIDENT_TITLES[type];
  const id = insertEvent(db, { kind: "incident_open", title, detail, incidentKey: key, dedupKey: `incident:${key}:${seq}:open` });
  if (id !== null && opts.notifyAdmin !== false) {
    for (const admin of adminsFor(db, accountId)) enqueue(db, id, "admin", admin, `【告警】${title}\n${detail}`, `incident:${key}:${seq}:open:${admin}`);
  }
}

/** An incident tied to an account goes to that account's admin; anything else goes to every admin. */
function adminsFor(db: DB, accountId: string | null): string[] {
  if (accountId === null) return allAdminContacts(db);
  const admin = adminContact(db, accountId);
  return admin ? [admin] : [];
}

export function closeIncident(db: DB, type: IncidentType, scope: string, detail: string) {
  const key = `${type}:${scope}`;
  const row = db.prepare("SELECT open, seq, account_id FROM incidents WHERE key = ?").get(key) as { open: number; seq: number; account_id: string | null } | undefined;
  if (row?.open !== 1) return;
  db.prepare("UPDATE incidents SET open = 0, closed_at = ? WHERE key = ?").run(now(), key);
  const title = `已恢复：${INCIDENT_TITLES[type]}`;
  const id = insertEvent(db, { kind: "incident_recover", title, detail, incidentKey: key, dedupKey: `incident:${key}:${row.seq}:recover` });
  if (id !== null) {
    for (const admin of adminsFor(db, row.account_id)) enqueue(db, id, "admin", admin, `【恢复】${title}\n${detail}`, `incident:${key}:${row.seq}:recover:${admin}`);
  }
}

export function openIncidents(db: DB): { key: string; type: IncidentType; scope: string; openedAt: number; detail: string; title: string }[] {
  return (
    db.prepare("SELECT key, type, scope, opened_at, detail FROM incidents WHERE open = 1 ORDER BY opened_at").all() as {
      key: string;
      type: IncidentType;
      scope: string;
      opened_at: number;
      detail: string;
    }[]
  ).map((r) => ({ key: r.key, type: r.type, scope: r.scope, openedAt: r.opened_at, detail: r.detail, title: INCIDENT_TITLES[r.type] }));
}

export interface SampleRow {
  id: number;
  card_id: string;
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

const fmtDate = (sec: number) =>
  new Date(sec * 1000).toLocaleDateString("zh-CN", { timeZone: "America/Los_Angeles", month: "numeric", day: "numeric" });
const fmtTime = (sec: number) =>
  new Date(sec * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function cardMessage(card: CardRow, s: SampleRow, level: Exclude<Level, "none">): string {
  const pct = percentOf(s.usage_bytes, card.limitGb).toFixed(0);
  const role = card.role === "main" ? "主卡" : "副卡";
  const head =
    level === "warning"
      ? `【提醒】${card.displayName}（${role}）用量已达提醒阈值 ${card.warningPercent}%`
      : `【限额】${card.displayName}（${role}）用量已达限额`;
  const tail =
    level === "warning"
      ? ""
      : card.autoDisconnect
        ? "\n自动断开尚未上线，本次只通知，卡保持连接。"
        : "\n未开启自动断开，请留意剩余流量。";
  const cycleEndIncl = s.cycle_end - 1;
  return (
    `${head}\n用量 ${formatGb(s.usage_bytes)} / ${card.limitGb} GB（${pct}%）\n` +
    `账期 ${fmtDate(s.cycle_start)}–${fmtDate(cycleEndIncl)}，采集于 ${fmtTime(s.collected_at)}（北京时间）\n` +
    `Google Fi 网页数据约延迟一天。${tail}`
  );
}

/**
 * A reminder that has nobody to reach is recorded (never sent): once per card, cycle and level, under its own
 * dedup key, so it is independent of the `card:` event that a later-set contact would produce.
 * `alertsEnabled` comes from the per-card mute; a missing field means on.
 */
function recordBlockedReminder(db: DB, card: CardRow, s: SampleRow, level: Exclude<Level, "none">, recipients: Map<string, unknown>) {
  if ((card as { alertsEnabled?: boolean }).alertsEnabled === false || !telegramEnabled(db)) return;
  const chat = db.prepare("SELECT chat_id FROM contacts WHERE key = ?");
  const reachable = [...recipients.keys()].some((key) => (chat.get(key) as { chat_id: string | null } | undefined)?.chat_id);
  if (reachable) return;
  insertEvent(db, {
    kind: "notify_blocked",
    title: "提醒发不出去",
    detail: `${card.displayName}：${recipients.size === 0 ? "联系人未知" : "联系人未接通"}`,
    dedupKey: `blocked:${card.id}:${s.cycle_start}:${level}`,
    cardId: card.id,
    level,
    cycleStart: s.cycle_start,
  });
}

/** Same numbering as the page: the first account is "我的 Fi" unless the user named it. */
export function accountLabel(db: DB, accountId: string): string {
  const accounts = listAccounts(db);
  const i = accounts.findIndex((a) => a.id === accountId);
  return accounts[i]?.name || (i <= 0 ? "我的 Fi" : `Fi 账号 ${i + 1}`);
}

/** Records the first sample of a new billing cycle once per account; informational, never queued for notification. */
export function recordCycleStart(db: DB, accountId: string, cycleStart: number) {
  insertEvent(db, {
    kind: "cycle_start",
    title: `新账期开始（${accountLabel(db, accountId)}）`,
    detail: "所有卡用量归零",
    dedupKey: `cycle:${accountId}:${cycleStart}`,
    cycleStart,
  });
}

/**
 * Generates threshold events from a card's latest successful sample. Idempotent: dedup keys are
 * card + cycle start + level (+ recipient for the outbox), so re-running never re-notifies.
 */
export function evaluateCard(db: DB, card: CardRow, s: SampleRow) {
  if (card.disconnected) return;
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
      title: level === "warning" ? "达到提醒阈值" : "达到限额",
      detail:
        `${card.displayName} 用量 ${formatGb(s.usage_bytes)} / ${card.limitGb} GB（${pct}%）` +
        (level === "action" && card.autoDisconnect ? "，自动断开尚未上线，只通知" : ""),
      dedupKey: evKey,
      cardId: card.id,
      level,
      cycleStart: s.cycle_start,
      usageBytes: s.usage_bytes,
      limitBytes: limitBytes(card),
      warningPercent: card.warningPercent,
    });
  if (eventId === null) return;
  const text = cardMessage(card, s, level);
  for (const [key, kind] of recipients) enqueue(db, eventId, kind, key, text, `${evKey}:${key}`);
}

/**
 * Re-evaluates every card from its latest successful sample without contacting Fi
 * (after a config save and at startup). Skips samples from a finished cycle and stale data.
 */
export function reevaluateAll(db: DB, nowSec = now()) {
  const cfg = loadConfig(db);
  db.transaction(() => {
    for (const card of listCards(db)) {
      const s = latestSample(db, card.id);
      if (!s || s.cycle_end <= nowSec) continue;
      const st = db.prepare("SELECT last_success_at FROM card_state WHERE card_id = ?").get(card.id) as { last_success_at: number | null } | undefined;
      if (isStale(st?.last_success_at ?? null, card.firstConfiguredAt, nowSec, cfg.intervalHours, cfg.timeoutMinutes)) continue;
      evaluateCard(db, card, s);
    }
  })();
}
