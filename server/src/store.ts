import type { DB } from "./db.ts";
import type { Role } from "./parser.ts";
import { languageOf, localizedError, msg, render, tr } from "./i18n.ts";
import type { Language } from "./locale.ts";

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
  monthlyFeeCents?: number | null;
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

export function getSetting(db: DB, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(db: DB, key: string, value: string | null) {
  if (value === null) db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  else db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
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
  /** A `tg-<id or username>` in a card name links the card to a contact. */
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
    else if (listAccounts(db).length >= MAX_ACCOUNTS) throw localizedError(db, "config.maxAccounts", { max: MAX_ACCOUNTS });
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
  if (current.id !== UNBOUND_ACCOUNT) throw localizedError(db, "config.otherAccountBound");
  if (hasAccount(db, id)) throw localizedError(db, "config.accountExists");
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
  monthly_fee_cents: number | null;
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
    monthlyFeeCents: r.monthly_fee_cents,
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
      monthlyFeeCents: r.monthlyFeeCents,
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
  constructor(language: Language) {
    super(render(language, msg("config.conflict")));
    this.name = "VersionConflictError";
  }
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** More than one main card in an account leaves its admin unknown, which pauses admin notifications. */
export function hasMultipleMains(cfg: BusinessConfig) {
  return [...new Set(cfg.cards.map((c) => c.accountId))].some((accountId) => cfg.cards.filter((c) => c.accountId === accountId && c.role === "main").length > 1);
}

export function validateConfig(cfg: BusinessConfig, language: Language = "zh"): Record<string, string> {
  const errors: Record<string, string> = {};
  const t = (code: string) => render(language, msg(code));
  const contactKeys = new Set<string>();
  cfg.contacts.forEach((c, i) => {
    if (!c.key || contactKeys.has(c.key)) errors[`contacts.${i}.key`] = t("config.contactKey");
    contactKeys.add(c.key);
    if (!c.name?.trim()) errors[`contacts.${i}.name`] = t("config.nameEmpty");
  });
  for (const accountId of new Set(cfg.cards.map((c) => c.accountId))) {
    const mains = cfg.cards.filter((c) => c.accountId === accountId && c.role === "main");
    if (mains.length > 1) errors.adminContact = t("readiness.multipleMains");
    else if (mains.length === 1 && !mains[0].contact) errors.adminContact ??= t("config.adminContact");
  }
  if (!finite(cfg.intervalHours) || cfg.intervalHours < 1 / 60 || cfg.intervalHours > 24 || cfg.intervalHours !== Math.round(cfg.intervalHours * 60) / 60) errors.intervalHours = t("config.interval");
  if (!finite(cfg.timeoutMinutes) || cfg.timeoutMinutes < 1 || cfg.timeoutMinutes > 60) errors.timeoutMinutes = t("config.timeout");
  const ids = new Set<string>();
  const fiIds = new Set<string>();
  cfg.cards.forEach((c, i) => {
    const p = `cards.${i}`;
    if (!c.id || ids.has(c.id)) errors[`${p}.id`] = t("config.cardId");
    if (!c.fiDeviceId || fiIds.has(c.fiDeviceId)) errors[`${p}.fiDeviceId`] = t("config.deviceId");
    ids.add(c.id);
    fiIds.add(c.fiDeviceId);
    if (!c.accountId) errors[`${p}.accountId`] = t("config.account");
    if (!c.displayName?.trim()) errors[`${p}.displayName`] = t("config.displayName");
    if (!finite(c.limitGb) || c.limitGb <= 0) errors[`${p}.limitGb`] = t("config.limit");
    if (c.monthlyFeeCents !== undefined && c.monthlyFeeCents !== null && (!Number.isSafeInteger(c.monthlyFeeCents) || c.monthlyFeeCents < 0)) errors[`${p}.monthlyFeeCents`] = t("config.monthlyFee");
    if (!finite(c.warningPercent) || !(c.warningPercent > 0 && c.warningPercent < 100)) {
      errors[`${p}.warningPercent`] = t("config.warning");
    }
    if (typeof c.autoDisconnect !== "boolean") errors[`${p}.autoDisconnect`] = t("config.autoDisconnect");
    if (c.alertsEnabled !== undefined && typeof c.alertsEnabled !== "boolean") errors[`${p}.alertsEnabled`] = t("config.alerts");
    if (!c.contact) errors[`${p}.contact`] = t("config.contactRequired");
    else if (!contactKeys.has(c.contact)) errors[`${p}.contact`] = t("config.contactMissing");
  });
  return errors;
}

function summarize(language: Language, before: BusinessConfig, after: BusinessConfig): string {
  const t = (code: string, params?: Record<string, string | number>) => render(language, msg(code, params));
  const parts: string[] = [];
  if (before.adminContacts.join(",") !== deriveAdmins(after.cards).join(",")) parts.push(t("summary.admins"));
  if (before.intervalHours !== after.intervalHours) parts.push(t("summary.interval", { from: before.intervalHours, to: after.intervalHours }));
  if (before.timeoutMinutes !== after.timeoutMinutes) parts.push(t("summary.timeout", { from: before.timeoutMinutes, to: after.timeoutMinutes }));
  const oldContacts = new Map(before.contacts.map((c) => [c.key, c]));
  for (const c of after.contacts) {
    const o = oldContacts.get(c.key);
    if (!o) parts.push(t("summary.contactAdded", { name: c.name }));
    else if (o.name !== c.name) parts.push(t("summary.contactRenamed", { name: c.name }));
    oldContacts.delete(c.key);
  }
  for (const c of oldContacts.values()) parts.push(t("summary.contactDeleted", { name: c.name }));
  const oldCards = new Map(before.cards.map((c) => [c.id, c]));
  for (const c of after.cards) {
    const o = oldCards.get(c.id);
    if (!o) {
      parts.push(t("summary.cardAdded", { name: c.displayName }));
      continue;
    }
    const diff: string[] = [];
    if (o.fiDeviceId !== c.fiDeviceId) diff.push(t("summary.device"));
    if (o.displayName !== c.displayName) diff.push(t("summary.name", { name: c.displayName }));
    if (o.limitGb !== c.limitGb) diff.push(t("summary.limit", { from: o.limitGb, to: c.limitGb }));
    if (o.monthlyFeeCents !== c.monthlyFeeCents) diff.push(t("summary.monthlyFee"));
    if (o.warningPercent !== c.warningPercent) diff.push(t("summary.warning", { from: o.warningPercent, to: c.warningPercent }));
    if (o.autoDisconnect !== c.autoDisconnect) diff.push(t(c.autoDisconnect ? "summary.autoDisconnectOn" : "summary.autoDisconnectOff"));
    if (o.alertsEnabled !== c.alertsEnabled) diff.push(t(c.alertsEnabled ? "summary.alertsOn" : "summary.alertsOff"));
    if (o.contact !== c.contact) diff.push(t("summary.contact"));
    if (diff.length) parts.push(t("summary.card", { name: c.displayName, changes: diff.join(t("list.clause")) }));
    oldCards.delete(c.id);
  }
  for (const c of oldCards.values()) parts.push(t("summary.cardDeleted", { name: c.displayName }));
  return parts.join(t("list.semicolon")) || t("summary.none");
}

export function archiveLinkedCard(db: DB, id: string) {
  db.prepare(`INSERT INTO telegram_card_history
    SELECT ct.chat_id, c.id, c.display_name, c.limit_gb, NULL
    FROM cards c JOIN contacts ct ON ct.key = c.contact
    WHERE c.id = ? AND ct.chat_id IS NOT NULL
    ON CONFLICT(chat_id, card_id) DO UPDATE SET display_name = excluded.display_name, limit_gb = excluded.limit_gb`).run(id);
}

/** Saves the whole business config as a new version. Throws on validation failure or stale base version. */
export function saveConfig(db: DB, cfg: BusinessConfig, baseVersion: number, opts: { allowIncomplete?: boolean } = {}): number {
  return db.transaction(() => {
    if (currentVersion(db) !== baseVersion) throw new VersionConflictError(languageOf(db));
    const errors = validateConfig(cfg, languageOf(db));
    if (opts.allowIncomplete || !telegramEnabled(db)) {
      for (const k of Object.keys(errors)) if (k === "adminContact" || k.endsWith(".contact")) delete errors[k];
    }
    if (Object.keys(errors).length) throw new ConfigError(errors);
    const before = loadConfig(db);
    const t = now();
    // Clients from before the switch existed omit it; they must not turn a silenced card back on.
    const previous = new Map(before.cards.map((c) => [c.id, c]));
    cfg = { ...cfg, cards: cfg.cards.map((c) => ({ ...c, monthlyFeeCents: c.monthlyFeeCents === undefined ? previous.get(c.id)?.monthlyFeeCents ?? null : c.monthlyFeeCents })) };
    const wasOn = new Map(before.cards.map((c) => [c.id, c.alertsEnabled]));
    for (const c of cfg.cards) c.alertsEnabled ??= wasOn.get(c.id) ?? true;

    // Chat bindings come only from invites, so a stale page can't overwrite or forge them.
    const bound = new Map(
      (db.prepare("SELECT key, chat_id, connected_at, tg_id, tg_source, payment_reminder, wechat FROM contacts").all() as { key: string; chat_id: string | null; connected_at: number | null; tg_id: string | null; tg_source: string | null; payment_reminder: number; wechat: string | null }[]).map((r) => [r.key, r]),
    );
    const nextContacts = new Map(cfg.cards.map((c) => [c.id, c.contact]));
    for (const card of before.cards) {
      if (card.contact && nextContacts.get(card.id) !== card.contact) archiveLinkedCard(db, card.id);
    }
    db.prepare("DELETE FROM contacts").run();
    const insContact = db.prepare("INSERT INTO contacts (key, name, chat_id, connected_at, tg_id, tg_source, payment_reminder, wechat) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const c of cfg.contacts) insContact.run(c.key, c.name.trim(), bound.get(c.key)?.chat_id ?? null, bound.get(c.key)?.connected_at ?? null, bound.get(c.key)?.tg_id ?? null, bound.get(c.key)?.tg_source ?? null, bound.get(c.key)?.payment_reminder ?? 0, bound.get(c.key)?.wechat ?? null);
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
      INSERT INTO cards (id, account_id, fi_device_id, display_name, role, limit_gb, monthly_fee_cents, warning_percent, auto_disconnect, alerts_enabled, contact, first_configured_at)
      VALUES (@id, @accountId, @fiDeviceId, @displayName, @role, @limitGb, @monthlyFeeCents, @warningPercent, @autoDisconnect, @alertsEnabled, @contact, @t)
      ON CONFLICT(id) DO UPDATE SET fi_device_id = excluded.fi_device_id, display_name = excluded.display_name,
        role = excluded.role, limit_gb = excluded.limit_gb, monthly_fee_cents = excluded.monthly_fee_cents, warning_percent = excluded.warning_percent,
        auto_disconnect = excluded.auto_disconnect, alerts_enabled = excluded.alerts_enabled, contact = excluded.contact`);
    const addAccount = db.prepare("INSERT OR IGNORE INTO accounts (id, created_at) VALUES (?, ?)");
    for (const id of new Set(cfg.cards.map((c) => c.accountId))) addAccount.run(id, t);
    for (const c of cfg.cards) upsert.run({ ...c, autoDisconnect: c.autoDisconnect ? 1 : 0, alertsEnabled: c.alertsEnabled ? 1 : 0, displayName: c.displayName.trim(), t });

    setSetting(db, "admin_contact", null);
    setSetting(db, "interval_hours", String(cfg.intervalHours));
    setSetting(db, "timeout_minutes", String(cfg.timeoutMinutes));

    const info = db
      .prepare("INSERT INTO config_versions (created_at, summary, snapshot) VALUES (?, ?, ?)")
      .run(t, summarize(languageOf(db), before, cfg), JSON.stringify({ ...cfg, adminContacts: deriveAdmins(cfg.cards) }));
    return Number(info.lastInsertRowid);
  })();
}

/** Notification setup is deliberately not a condition: collecting usage must work without Telegram. */
export function configReadiness(db: DB): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!getSetting(db, "storage_state")) missing.push(tr(db, "readiness.notSignedIn"));
  if (!boundAccountId(db)) missing.push(tr(db, "readiness.unbound"));
  const cfg = loadConfig(db);
  if (cfg.cards.length === 0) missing.push(tr(db, "readiness.noCards"));
  const errors = validateConfig(cfg);
  if (hasMultipleMains(cfg)) missing.push(tr(db, "readiness.multipleMains"));
  if (Object.keys(errors).some((k) => k !== "adminContact" && !k.endsWith(".contact"))) missing.push(tr(db, "readiness.invalidConfig"));
  return { ready: missing.length === 0, missing };
}
