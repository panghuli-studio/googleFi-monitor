import type { DB } from "./db.ts";
import type { Role } from "./parser.ts";

export const DEFAULTS = {
  limitGb: 10,
  warningPercent: 90,
  actionPercent: 100,
  intervalHours: 6,
  timeoutMinutes: 10,
} as const;

export interface CardConfig {
  id: string;
  fiDeviceId: string;
  displayName: string;
  role: Role;
  limitGb: number;
  warningPercent: number;
  actionPercent: number;
  onAction: "disconnect" | "notify" | null;
  contact: string | null;
}

export interface Contact {
  key: string;
  name: string;
  /** Set only by the bot when the contact opens their invite link; ignored on config save. */
  chatId: string | null;
}

export interface BusinessConfig {
  /** Derived, never stored: the main card's contact. Ignored on save. */
  adminContact: string | null;
  intervalHours: number;
  timeoutMinutes: number;
  contacts: Contact[];
  cards: CardConfig[];
}

export interface CardRow extends CardConfig {
  firstConfiguredAt: number;
  disconnected: boolean;
}

export const now = () => Math.floor(Date.now() / 1000);

export function getSetting(db: DB, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(db: DB, key: string, value: string | null) {
  if (value === null) db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  else db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

export function getNumberSetting(db: DB, key: string, fallback: number): number {
  const v = getSetting(db, key);
  return v === null ? fallback : Number(v);
}

interface CardDbRow {
  id: string;
  fi_device_id: string;
  display_name: string;
  role: Role;
  limit_gb: number;
  warning_percent: number;
  action_percent: number;
  on_action: "disconnect" | "notify" | null;
  contact: string | null;
  first_configured_at: number;
  disconnected: number;
}

export function listCards(db: DB): CardRow[] {
  return (db.prepare("SELECT * FROM cards ORDER BY role = 'data_only', display_name").all() as CardDbRow[]).map((r) => ({
    id: r.id,
    fiDeviceId: r.fi_device_id,
    displayName: r.display_name,
    role: r.role,
    limitGb: r.limit_gb,
    warningPercent: r.warning_percent,
    actionPercent: r.action_percent,
    onAction: r.on_action,
    contact: r.contact,
    firstConfiguredAt: r.first_configured_at,
    disconnected: r.disconnected === 1,
  }));
}

export function listContacts(db: DB): Contact[] {
  return (db.prepare("SELECT key, name, chat_id FROM contacts ORDER BY name").all() as { key: string; name: string; chat_id: string | null }[]).map(
    (r) => ({ key: r.key, name: r.name, chatId: r.chat_id }),
  );
}

export function currentVersion(db: DB): number {
  const row = db.prepare("SELECT MAX(id) AS v FROM config_versions").get() as { v: number | null };
  return row.v ?? 0;
}

/** The admin is whoever is bound to the account's single main card; with zero or several main cards there is none. */
export function deriveAdmin(cards: Pick<CardConfig, "role" | "contact">[]): string | null {
  const mains = cards.filter((c) => c.role === "main");
  return mains.length === 1 ? mains[0].contact : null;
}

export function adminContact(db: DB): string | null {
  return deriveAdmin(listCards(db));
}

export function loadConfig(db: DB): BusinessConfig {
  const cards = listCards(db);
  return {
    adminContact: deriveAdmin(cards),
    intervalHours: getNumberSetting(db, "interval_hours", DEFAULTS.intervalHours),
    timeoutMinutes: getNumberSetting(db, "timeout_minutes", DEFAULTS.timeoutMinutes),
    contacts: listContacts(db),
    cards: cards.map((r) => ({
      id: r.id,
      fiDeviceId: r.fiDeviceId,
      displayName: r.displayName,
      role: r.role,
      limitGb: r.limitGb,
      warningPercent: r.warningPercent,
      actionPercent: r.actionPercent,
      onAction: r.onAction,
      contact: r.contact,
    })),
  };
}

export class ConfigError extends Error {
  readonly fields: Record<string, string>;
  constructor(fields: Record<string, string>) {
    super(Object.values(fields).join("；"));
    this.name = "ConfigError";
    this.fields = fields;
  }
}

export class VersionConflictError extends Error {
  constructor() {
    super("配置已在别处更新，请刷新页面后再保存");
    this.name = "VersionConflictError";
  }
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function validateConfig(cfg: BusinessConfig): Record<string, string> {
  const errors: Record<string, string> = {};
  const contactKeys = new Set<string>();
  cfg.contacts.forEach((c, i) => {
    if (!c.key || contactKeys.has(c.key)) errors[`contacts.${i}.key`] = "联系人键为空或重复";
    contactKeys.add(c.key);
    if (!c.name?.trim()) errors[`contacts.${i}.name`] = "名称不能为空";
  });
  const mains = cfg.cards.filter((c) => c.role === "main");
  if (mains.length > 1) errors.adminContact = "账号下出现多张主卡，无法确定管理员，管理通知暂停";
  else if (mains.length === 1 && !mains[0].contact) errors.adminContact = "主卡必须选择联系人（主卡联系人即管理员）";
  if (!finite(cfg.intervalHours) || cfg.intervalHours < 1) errors.intervalHours = "采集间隔至少 1 小时";
  if (!finite(cfg.timeoutMinutes) || cfg.timeoutMinutes < 1 || cfg.timeoutMinutes > 60) errors.timeoutMinutes = "采集超时须在 1–60 分钟";
  const ids = new Set<string>();
  const fiIds = new Set<string>();
  cfg.cards.forEach((c, i) => {
    const p = `cards.${i}`;
    if (!c.id || ids.has(c.id)) errors[`${p}.id`] = "卡 ID 为空或重复";
    if (!c.fiDeviceId || fiIds.has(c.fiDeviceId)) errors[`${p}.fiDeviceId`] = "设备标识为空或重复";
    ids.add(c.id);
    fiIds.add(c.fiDeviceId);
    if (!c.displayName?.trim()) errors[`${p}.displayName`] = "显示名不能为空";
    if (!finite(c.limitGb) || c.limitGb <= 0) errors[`${p}.limitGb`] = "限额必须是正数";
    if (!finite(c.warningPercent) || !finite(c.actionPercent) || !(c.warningPercent > 0 && c.warningPercent < c.actionPercent)) {
      errors[`${p}.warningPercent`] = "须满足 0 < 提醒阈值 < 处理阈值";
    }
    if (c.role === "main" && c.onAction !== null) errors[`${p}.onAction`] = "主卡不能设置处理动作";
    if (c.role === "data_only" && c.onAction !== "disconnect" && c.onAction !== "notify") errors[`${p}.onAction`] = "副卡处理动作须为 disconnect 或 notify";
    if (!c.contact) errors[`${p}.contact`] = "必须选择联系人";
    else if (!contactKeys.has(c.contact)) errors[`${p}.contact`] = "联系人不存在";
  });
  return errors;
}

function summarize(before: BusinessConfig, after: BusinessConfig): string {
  const parts: string[] = [];
  if (before.adminContact !== deriveAdmin(after.cards)) parts.push("管理员（随主卡联系人）");
  if (before.intervalHours !== after.intervalHours) parts.push(`采集间隔 ${before.intervalHours}→${after.intervalHours} 小时`);
  if (before.timeoutMinutes !== after.timeoutMinutes) parts.push(`采集超时 ${before.timeoutMinutes}→${after.timeoutMinutes} 分钟`);
  const oldContacts = new Map(before.contacts.map((c) => [c.key, c]));
  for (const c of after.contacts) {
    const o = oldContacts.get(c.key);
    if (!o) parts.push(`新增联系人 ${c.name}`);
    else if (o.name !== c.name) parts.push(`修改联系人 ${c.name}`);
    oldContacts.delete(c.key);
  }
  for (const c of oldContacts.values()) parts.push(`删除联系人 ${c.name}`);
  const oldCards = new Map(before.cards.map((c) => [c.id, c]));
  for (const c of after.cards) {
    const o = oldCards.get(c.id);
    if (!o) {
      parts.push(`新增卡 ${c.displayName}`);
      continue;
    }
    const diff: string[] = [];
    if (o.fiDeviceId !== c.fiDeviceId) diff.push("设备绑定已更新");
    if (o.displayName !== c.displayName) diff.push(`名称→${c.displayName}`);
    if (o.limitGb !== c.limitGb) diff.push(`限额 ${o.limitGb}→${c.limitGb} GB`);
    if (o.warningPercent !== c.warningPercent || o.actionPercent !== c.actionPercent) {
      diff.push(`阈值 ${o.warningPercent}/${o.actionPercent}→${c.warningPercent}/${c.actionPercent}%`);
    }
    if (o.onAction !== c.onAction) diff.push(`处理动作→${c.onAction}`);
    if (o.contact !== c.contact) diff.push("联系人");
    if (diff.length) parts.push(`${c.displayName}：${diff.join("，")}`);
    oldCards.delete(c.id);
  }
  for (const c of oldCards.values()) parts.push(`删除卡 ${c.displayName}`);
  return parts.join("；") || "无变化";
}

/** Saves the whole business config as a new version. Throws on validation failure or stale base version. */
export function saveConfig(db: DB, cfg: BusinessConfig, baseVersion: number, opts: { allowIncomplete?: boolean } = {}): number {
  return db.transaction(() => {
    if (currentVersion(db) !== baseVersion) throw new VersionConflictError();
    const errors = validateConfig(cfg);
    if (opts.allowIncomplete) {
      for (const k of Object.keys(errors)) if (k === "adminContact" || k.endsWith(".contact")) delete errors[k];
    }
    if (Object.keys(errors).length) throw new ConfigError(errors);
    const before = loadConfig(db);
    const t = now();

    // Chat bindings come only from invites, so a stale page can't overwrite or forge them.
    const bound = new Map(
      (db.prepare("SELECT key, chat_id, connected_at FROM contacts").all() as { key: string; chat_id: string | null; connected_at: number | null }[]).map((r) => [r.key, r]),
    );
    db.prepare("DELETE FROM contacts").run();
    const insContact = db.prepare("INSERT INTO contacts (key, name, chat_id, connected_at) VALUES (?, ?, ?, ?)");
    for (const c of cfg.contacts) insContact.run(c.key, c.name.trim(), bound.get(c.key)?.chat_id ?? null, bound.get(c.key)?.connected_at ?? null);
    const keepContacts = new Set(cfg.contacts.map((c) => c.key));
    for (const k of bound.keys()) if (!keepContacts.has(k)) db.prepare("DELETE FROM invites WHERE contact_key = ?").run(k);

    const keep = new Set(cfg.cards.map((c) => c.id));
    for (const c of before.cards) if (!keep.has(c.id)) db.prepare("DELETE FROM cards WHERE id = ?").run(c.id);
    const upsert = db.prepare(`
      INSERT INTO cards (id, fi_device_id, display_name, role, limit_gb, warning_percent, action_percent, on_action, contact, first_configured_at)
      VALUES (@id, @fiDeviceId, @displayName, @role, @limitGb, @warningPercent, @actionPercent, @onAction, @contact, @t)
      ON CONFLICT(id) DO UPDATE SET fi_device_id = excluded.fi_device_id, display_name = excluded.display_name,
        role = excluded.role, limit_gb = excluded.limit_gb, warning_percent = excluded.warning_percent,
        action_percent = excluded.action_percent, on_action = excluded.on_action, contact = excluded.contact`);
    for (const c of cfg.cards) upsert.run({ ...c, displayName: c.displayName.trim(), t });

    setSetting(db, "admin_contact", null);
    setSetting(db, "interval_hours", String(cfg.intervalHours));
    setSetting(db, "timeout_minutes", String(cfg.timeoutMinutes));

    const info = db
      .prepare("INSERT INTO config_versions (created_at, summary, snapshot) VALUES (?, ?, ?)")
      .run(t, summarize(before, cfg), JSON.stringify({ ...cfg, adminContact: deriveAdmin(cfg.cards) }));
    return Number(info.lastInsertRowid);
  })();
}

/** Monitoring runs only when the config is complete and a Google login is stored. */
export function configReadiness(db: DB): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!getSetting(db, "storage_state")) missing.push("尚未登录 Google");
  if (!getSetting(db, "account_id")) missing.push("尚未扫描卡片（账号未绑定）");
  const cfg = loadConfig(db);
  if (cfg.cards.length === 0) missing.push("没有卡");
  const errors = validateConfig(cfg);
  if (errors.adminContact) missing.push(errors.adminContact);
  const admin = cfg.adminContact ? cfg.contacts.find((c) => c.key === cfg.adminContact) : null;
  if (admin && !admin.chatId) missing.push("主卡联系人尚未通过邀请链接接通 Telegram");
  if (Object.keys(errors).some((k) => k.endsWith(".contact"))) missing.push("有卡未选择联系人");
  if (Object.keys(errors).some((k) => k !== "adminContact" && !k.endsWith(".contact"))) missing.push("配置存在无效字段");
  return { ready: missing.length === 0, missing };
}
