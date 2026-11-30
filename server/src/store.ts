import type { DB } from "./db.ts";
import type { Role } from "./parser.ts";

export const DEFAULTS = {
  limitGb: 10,
  warningPercent: 90,
  intervalHours: 1,
  timeoutMinutes: 10,
} as const;

export interface CardConfig {
  id: string;
  accountId: string;
  fiDeviceId: string;
  displayName: string;
  role: Role;
  limitGb: number;
  warningPercent: number;
  autoDisconnect: boolean;
  /** Off silences the card completely: no threshold or limit events, so no Telegram, desktop notification or alert strip. */
  alertsEnabled: boolean;
  contact: string | null;
}

export interface Contact {
  key: string;
  name: string;
  /** Set only by the bot when the contact opens their invite link; ignored on config save. */
  chatId: string | null;
}

export interface BusinessConfig {
  /** Derived, never stored: each account's main-card contact, de-duplicated. Ignored on save. */
  adminContacts: string[];
  intervalHours: number;
  timeoutMinutes: number;
  contacts: Contact[];
  cards: CardConfig[];
}

export interface CardRow extends CardConfig {
  accountId: string;
  firstConfiguredAt: number;
  disconnected: boolean;
}

export const now = () => Math.floor(Date.now() / 1000);

interface SecretSettingsCodec { seal(value: string, key: string): string; open(value: string, key: string): string }
const secretSettings = new WeakMap<DB, SecretSettingsCodec>();
const encryptedKeys = new Set(["storage_state", "telegram_token"]);
export function configureSecretSettings(db: DB, codec: SecretSettingsCodec) { secretSettings.set(db, codec); }

export function getSetting(db: DB, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  const codec = secretSettings.get(db);
  return row && codec && encryptedKeys.has(key) ? codec.open(row.value, key) : row?.value ?? null;
}

export function setSetting(db: DB, key: string, value: string | null) {
  if (value === null) db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  else {
    const codec = secretSettings.get(db);
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, codec && encryptedKeys.has(key) ? codec.seal(value, key) : value);
  }
}

/** Placeholder id while a login or cards exist but no Fi account has been identified yet. */
export const UNBOUND_ACCOUNT = "unbound";

export interface AccountRow {
  id: string;
  authuser: number | null;
  /** Chosen by the user; null falls back to a numbered default. */
  name: string | null;
  loginOk: boolean | null;
  inventory: { lastSuccessAt: number; unconfigured: number } | null;
  /** New cards found by a scan are added automatically. */
  autoScan: boolean;
  /** A `tg-<id 或用户名>` in a card name links the card to a contact. */
  detectContacts: boolean;
  /** Open the Google sign-in page when the login expires. */
  openLogin: boolean;
  /** Plan data allowance in GB, typed by the user; null when not set. */
  planGb: number | null;
  /** Null follows the legacy global interval; zero is manual-only. */
  refreshIntervalMinutes: number | null;
}

interface AccountDbRow {
  id: string;
  authuser: number | null;
  name: string | null;
  login_ok: number | null;
  inventory_json: string | null;
  auto_scan: number;
  detect_contacts: number;
  open_login: number;
  plan_gb: number | null;
  collect_interval_minutes: number | null;
}

const toAccount = (r: AccountDbRow): AccountRow => ({
  id: r.id,
  authuser: r.authuser,
  name: r.name,
  loginOk: r.login_ok === null ? null : r.login_ok === 1,
  inventory: r.inventory_json ? (JSON.parse(r.inventory_json) as AccountRow["inventory"]) : null,
  autoScan: r.auto_scan === 1,
  detectContacts: r.detect_contacts === 1,
  openLogin: r.open_login === 1,
  planGb: r.plan_gb,
  refreshIntervalMinutes: r.collect_interval_minutes,
});

/** One account is supported for now; this is the single row, whichever id it has. */
export function primaryAccount(db: DB): AccountRow | null {
  const r = db.prepare("SELECT * FROM accounts ORDER BY created_at, id LIMIT 1").get() as AccountDbRow | undefined;
  return r ? toAccount(r) : null;
}

/** The identified Fi account id, or null while none is bound yet. */
export function boundAccountId(db: DB): string | null {
  const id = primaryAccount(db)?.id ?? null;
  return id === UNBOUND_ACCOUNT ? null : id;
}

export function ensureAccount(db: DB): AccountRow {
  const existing = primaryAccount(db);
  if (existing) return existing;
  db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").run(UNBOUND_ACCOUNT, now());
  return primaryAccount(db)!;
}

/** Identifies the account once; callers reject a different account before getting here. */
export const MAX_ACCOUNTS = 5;

export function hasAccount(db: DB, id: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM accounts WHERE id = ?").get(id));
}

/**
 * Makes sure the account exists: an unidentified placeholder takes the id, otherwise a new account is added
 * (up to MAX_ACCOUNTS). Re-registering a known account only updates its authuser.
 */
export function registerAccount(db: DB, id: string, authuser?: number) {
  // Registering is always a deliberate add; see ACCOUNTS_REMOVED in account-delete.ts.
  setSetting(db, "accounts_removed", null);
  if (!hasAccount(db, id)) {
    if (db.prepare("SELECT 1 FROM accounts WHERE id = ?").get(UNBOUND_ACCOUNT)) bindAccount(db, id);
    else if (listAccounts(db).length >= MAX_ACCOUNTS) throw new Error(`最多监控 ${MAX_ACCOUNTS} 个账号`);
    else db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").run(id, now());
  }
  if (authuser !== undefined) setAuthuser(db, authuser, id);
}

export function bindAccount(db: DB, id: string) {
  const current = primaryAccount(db);
  if (!current) {
    db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").run(id, now());
    return;
  }
  if (current.id === id) return;
  if (current.id !== UNBOUND_ACCOUNT) throw new Error("已绑定另一个 Fi 账号");
  if (hasAccount(db, id)) throw new Error("该账号已存在");
  db.prepare("UPDATE accounts SET id = ? WHERE id = ?").run(id, UNBOUND_ACCOUNT);
  db.prepare("UPDATE cards SET account_id = ? WHERE account_id = ?").run(id, UNBOUND_ACCOUNT);
  // Account-level incidents are scoped by the account id; follow the rename.
  db.prepare("UPDATE incidents SET scope = ?, key = type || ':' || ? WHERE scope = ?").run(id, id, UNBOUND_ACCOUNT);
  db.prepare("UPDATE incidents SET account_id = ? WHERE account_id = ?").run(id, UNBOUND_ACCOUNT);
  db.prepare("UPDATE rounds SET account_id = ? WHERE account_id = ?").run(id, UNBOUND_ACCOUNT);
  db.prepare("UPDATE events SET incident_key = substr(incident_key, 1, length(incident_key) - ?) || ? WHERE incident_key LIKE ?").run(
    UNBOUND_ACCOUNT.length + 1,
    `:${id}`,
    `%:${UNBOUND_ACCOUNT}`,
  );
}

/** Without an account id these act on the primary account (the only one while a login has no account yet). */
export function setLoginOk(db: DB, ok: boolean, accountId: string = ensureAccount(db).id) {
  db.prepare("UPDATE accounts SET login_ok = ? WHERE id = ?").run(ok ? 1 : 0, accountId);
}

export function setAuthuser(db: DB, authuser: number, accountId: string = ensureAccount(db).id) {
  db.prepare("UPDATE accounts SET authuser = ? WHERE id = ?").run(authuser, accountId);
}

export function setInventory(db: DB, inventory: { lastSuccessAt: number; unconfigured: number }, accountId: string = ensureAccount(db).id) {
  db.prepare("UPDATE accounts SET inventory_json = ? WHERE id = ?").run(JSON.stringify(inventory), accountId);
}

export function listAccounts(db: DB): AccountRow[] {
  return (db.prepare("SELECT * FROM accounts ORDER BY created_at, id").all() as AccountDbRow[]).map(toAccount);
}

/**
 * Hands the stored bot token over (to the extension) and removes it here, so the server stops polling that bot:
 * two pollers on one bot would steal each other's updates.
 */
export function takeTelegramToken(db: DB): string | null {
  const token = getSetting(db, "telegram_token");
  if (!token) return null;
  setSetting(db, "telegram_token", null);
  setSetting(db, "telegram_bot_username", null);
  setSetting(db, "telegram_offset", null);
  return token;
}

export function telegramEnabled(db: DB): boolean {
  return getSetting(db, "telegram_enabled") !== "0";
}

/** The user's notification switch; separate from `telegram_enabled`, which the service constructor rewrites on every start. */
export function notifyEnabled(db: DB): boolean {
  return telegramEnabled(db) && getSetting(db, "notify_enabled") !== "0";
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
  auto_disconnect: number;
  alerts_enabled: number;
  contact: string | null;
  account_id: string;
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
    autoDisconnect: r.auto_disconnect === 1,
    alertsEnabled: r.alerts_enabled === 1,
    contact: r.contact,
    accountId: r.account_id,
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

type AdminCard = Pick<CardConfig, "accountId" | "role" | "contact">;

/** An account's admin is whoever is bound to its single main card; with zero or several main cards there is none. */
export function deriveAdmin(cards: AdminCard[], accountId: string): string | null {
  const mains = cards.filter((c) => c.accountId === accountId && c.role === "main");
  return mains.length === 1 ? mains[0].contact : null;
}

/** Every account's admin, de-duplicated (one person is usually the admin of all of them). */
export function deriveAdmins(cards: AdminCard[]): string[] {
  const admins = new Set<string>();
  for (const id of new Set(cards.map((c) => c.accountId))) {
    const admin = deriveAdmin(cards, id);
    if (admin) admins.add(admin);
  }
  return [...admins];
}

export function adminContact(db: DB, accountId: string): string | null {
  return deriveAdmin(listCards(db), accountId);
}

export function allAdminContacts(db: DB): string[] {
  return deriveAdmins(listCards(db));
}

export function loadConfig(db: DB): BusinessConfig {
  const cards = listCards(db);
  return {
    adminContacts: deriveAdmins(cards),
    intervalHours: getNumberSetting(db, "interval_hours", DEFAULTS.intervalHours),
    timeoutMinutes: getNumberSetting(db, "timeout_minutes", DEFAULTS.timeoutMinutes),
    contacts: listContacts(db),
    cards: cards.map((r) => ({
      id: r.id,
      accountId: r.accountId,
      fiDeviceId: r.fiDeviceId,
      displayName: r.displayName,
      role: r.role,
      limitGb: r.limitGb,
      warningPercent: r.warningPercent,
      autoDisconnect: r.autoDisconnect,
      alertsEnabled: r.alertsEnabled,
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

export const MULTIPLE_MAINS = "账号下出现多张主卡，无法确定管理员，管理通知暂停";

export function validateConfig(cfg: BusinessConfig): Record<string, string> {
  const errors: Record<string, string> = {};
  const contactKeys = new Set<string>();
  cfg.contacts.forEach((c, i) => {
    if (!c.key || contactKeys.has(c.key)) errors[`contacts.${i}.key`] = "联系人键为空或重复";
    contactKeys.add(c.key);
    if (!c.name?.trim()) errors[`contacts.${i}.name`] = "名称不能为空";
  });
  for (const accountId of new Set(cfg.cards.map((c) => c.accountId))) {
    const mains = cfg.cards.filter((c) => c.accountId === accountId && c.role === "main");
    if (mains.length > 1) errors.adminContact = MULTIPLE_MAINS;
    else if (mains.length === 1 && !mains[0].contact) errors.adminContact ??= "主卡必须选择联系人（主卡联系人即管理员）";
  }
  if (!finite(cfg.intervalHours) || cfg.intervalHours < 1 / 60 || cfg.intervalHours > 24 || cfg.intervalHours !== Math.round(cfg.intervalHours * 60) / 60) errors.intervalHours = "流量更新间隔须为 1–1440 分钟的整数";
  if (!finite(cfg.timeoutMinutes) || cfg.timeoutMinutes < 1 || cfg.timeoutMinutes > 60) errors.timeoutMinutes = "采集超时须在 1–60 分钟";
  const ids = new Set<string>();
  const fiIds = new Set<string>();
  cfg.cards.forEach((c, i) => {
    const p = `cards.${i}`;
    if (!c.id || ids.has(c.id)) errors[`${p}.id`] = "卡 ID 为空或重复";
    if (!c.fiDeviceId || fiIds.has(c.fiDeviceId)) errors[`${p}.fiDeviceId`] = "设备标识为空或重复";
    ids.add(c.id);
    fiIds.add(c.fiDeviceId);
    if (!c.accountId) errors[`${p}.accountId`] = "卡必须属于一个账号";
    if (!c.displayName?.trim()) errors[`${p}.displayName`] = "显示名不能为空";
    if (!finite(c.limitGb) || c.limitGb <= 0) errors[`${p}.limitGb`] = "限额必须是正数";
    if (!finite(c.warningPercent) || !(c.warningPercent > 0 && c.warningPercent < 100)) {
      errors[`${p}.warningPercent`] = "提醒须大于 0 且小于 100";
    }
    if (typeof c.autoDisconnect !== "boolean") errors[`${p}.autoDisconnect`] = "自动断开须为开或关";
    if (c.alertsEnabled !== undefined && typeof c.alertsEnabled !== "boolean") errors[`${p}.alertsEnabled`] = "告警须为开或关";
    if (!c.contact) errors[`${p}.contact`] = "必须选择联系人";
    else if (!contactKeys.has(c.contact)) errors[`${p}.contact`] = "联系人不存在";
  });
  return errors;
}

function summarize(before: BusinessConfig, after: BusinessConfig): string {
  const parts: string[] = [];
  if (before.adminContacts.join(",") !== deriveAdmins(after.cards).join(",")) parts.push("管理员（随主卡联系人）");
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
    if (o.warningPercent !== c.warningPercent) diff.push(`提醒 ${o.warningPercent}→${c.warningPercent}%`);
    if (o.autoDisconnect !== c.autoDisconnect) diff.push(`自动断开→${c.autoDisconnect ? "开" : "关"}`);
    if (o.alertsEnabled !== c.alertsEnabled) diff.push(`告警→${c.alertsEnabled ? "开" : "关"}`);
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
    if (opts.allowIncomplete || !telegramEnabled(db)) {
      for (const k of Object.keys(errors)) if (k === "adminContact" || k.endsWith(".contact")) delete errors[k];
    }
    if (Object.keys(errors).length) throw new ConfigError(errors);
    const before = loadConfig(db);
    const t = now();
    // Clients from before the switch existed omit it; they must not turn a silenced card back on.
    const wasOn = new Map(before.cards.map((c) => [c.id, c.alertsEnabled]));
    for (const c of cfg.cards) c.alertsEnabled ??= wasOn.get(c.id) ?? true;

    // Chat bindings come only from invites, so a stale page can't overwrite or forge them.
    const bound = new Map(
      (db.prepare("SELECT key, chat_id, connected_at, tg_id, tg_source FROM contacts").all() as { key: string; chat_id: string | null; connected_at: number | null; tg_id: string | null; tg_source: string | null }[]).map((r) => [r.key, r]),
    );
    db.prepare("DELETE FROM contacts").run();
    const insContact = db.prepare("INSERT INTO contacts (key, name, chat_id, connected_at, tg_id, tg_source) VALUES (?, ?, ?, ?, ?, ?)");
    for (const c of cfg.contacts) insContact.run(c.key, c.name.trim(), bound.get(c.key)?.chat_id ?? null, bound.get(c.key)?.connected_at ?? null, bound.get(c.key)?.tg_id ?? null, bound.get(c.key)?.tg_source ?? null);
    const keepContacts = new Set(cfg.contacts.map((c) => c.key));
    for (const k of bound.keys()) if (!keepContacts.has(k)) db.prepare("DELETE FROM invites WHERE contact_key = ?").run(k);

    const keep = new Set(cfg.cards.map((c) => c.id));
    const ignore = db.prepare("INSERT OR REPLACE INTO ignored_cards (fi_device_id, account_id, name, role, ignored_at) VALUES (?, ?, ?, ?, ?)");
    for (const c of before.cards) {
      if (keep.has(c.id)) continue;
      db.prepare("DELETE FROM cards WHERE id = ?").run(c.id);
      ignore.run(c.fiDeviceId, c.accountId, c.displayName, c.role, t);
    }
    for (const c of cfg.cards) db.prepare("DELETE FROM ignored_cards WHERE fi_device_id = ?").run(c.fiDeviceId);
    const upsert = db.prepare(`
      INSERT INTO cards (id, account_id, fi_device_id, display_name, role, limit_gb, warning_percent, auto_disconnect, alerts_enabled, contact, first_configured_at)
      VALUES (@id, @accountId, @fiDeviceId, @displayName, @role, @limitGb, @warningPercent, @autoDisconnect, @alertsEnabled, @contact, @t)
      ON CONFLICT(id) DO UPDATE SET fi_device_id = excluded.fi_device_id, display_name = excluded.display_name,
        role = excluded.role, limit_gb = excluded.limit_gb, warning_percent = excluded.warning_percent,
        auto_disconnect = excluded.auto_disconnect, alerts_enabled = excluded.alerts_enabled, contact = excluded.contact`);
    const addAccount = db.prepare("INSERT OR IGNORE INTO accounts (id, created_at) VALUES (?, ?)");
    for (const id of new Set(cfg.cards.map((c) => c.accountId))) addAccount.run(id, t);
    for (const c of cfg.cards) upsert.run({ ...c, autoDisconnect: c.autoDisconnect ? 1 : 0, alertsEnabled: c.alertsEnabled ? 1 : 0, displayName: c.displayName.trim(), t });

    setSetting(db, "admin_contact", null);
    setSetting(db, "interval_hours", String(cfg.intervalHours));
    setSetting(db, "timeout_minutes", String(cfg.timeoutMinutes));

    const info = db
      .prepare("INSERT INTO config_versions (created_at, summary, snapshot) VALUES (?, ?, ?)")
      .run(t, summarize(before, cfg), JSON.stringify({ ...cfg, adminContacts: deriveAdmins(cfg.cards) }));
    return Number(info.lastInsertRowid);
  })();
}

/** Notification setup is deliberately not a condition: collecting usage must work without Telegram. */
export function configReadiness(db: DB): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!getSetting(db, "storage_state")) missing.push("尚未登录 Google");
  if (!boundAccountId(db)) missing.push("尚未扫描卡片（账号未绑定）");
  const cfg = loadConfig(db);
  if (cfg.cards.length === 0) missing.push("没有卡");
  const errors = validateConfig(cfg);
  if (errors.adminContact === MULTIPLE_MAINS) missing.push(MULTIPLE_MAINS);
  if (Object.keys(errors).some((k) => k !== "adminContact" && !k.endsWith(".contact"))) missing.push("配置存在无效字段");
  return { ready: missing.length === 0, missing };
}
