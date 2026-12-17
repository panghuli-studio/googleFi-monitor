import { nextCyclePayment, setNextCyclePayment } from "./card-payments.ts";
import { deleteAccount } from "./account-delete.ts";
import { ACCOUNT_COLLECTION_INTERVALS, accountIntervalMinutes, cardIsStale, accountCollectionAt } from "./account-schedule.ts";
import { cardActionState, disconnectCard, type FiCardActionClient } from "./card-actions.ts";
import { Hono, type Context } from "hono";
import type { HostedContact } from "./hosting-protocol.ts";
import type { DB } from "./db.ts";
import { linkContactsFromNames, listIgnored, newCardConfig, restoreIgnored } from "./cards.ts";
import { mainDeviceReplacement, readAccount, saveStorageState, isCollecting } from "./collector.ts";
import { closeIncident, EVENT_KINDS, eventText, latestSample, openIncidents, reevaluateAll } from "./events.ts";
import { errorMessage, languageOf, msg, readerOf, render, tr } from "./i18n.ts";
import type { Language } from "./locale.ts";
import { parseLocale } from "./locale.ts";
import { readLocale, writeLocale } from "./locale-store.ts";
import { parseTimeZone, readTimeZone, writeTimeZone } from "./time-zone.ts";
import type { LoginSession } from "./login.ts";
import { ContactError, telegramUsernameHint, createContact, deleteContact, ensureMainContact, inviteStatus, issueInvite, updateContact } from "./contacts.ts";
import { sendTestMessage, verifyToken } from "./notifier.ts";
import { formatGb, levelFor, percentOf } from "./rules.ts";
import type { Service } from "./service.ts";
import {
  boundAccountId,
  ConfigError,
  configReadiness,
  currentVersion,
  DEFAULTS,
  getSetting,
  hasAccount,
  MAX_ACCOUNTS,
  registerAccount,
  UNBOUND_ACCOUNT,
  listAccounts,
  listCards,
  loadConfig,
  now,
  primaryAccount,
  saveConfig,
  setLoginOk,
  setSetting,
  telegramEnabled,
  notifyEnabled,
  VersionConflictError,
  type BusinessConfig,
  type CardRow,
} from "./store.ts";

export type CardStatus = "ok" | "warning" | "action" | "disconnected" | "unavailable" | "no_data";

export interface LoginController {
  current(): LoginSession | null;
  start(accountId?: string): Promise<LoginSession>;
  finish(): Promise<void>;
  cancel(): Promise<void>;
}

const tz = "America/Los_Angeles";

export interface TelegramBridge {
  state(): { transport?: "direct"; configured: boolean; last4: string | null; botUsername: string | null; relayUrl: string | null; error: string | null; cleanupWarning: string | null };
  configure?(token: string): Promise<{ botUsername: string; last4: string }>;
  inviteStatus(key: string): { pending: boolean; expiresAt: number | null };
  invite(key: string): Promise<{ contactKey: string; link: string; expiresAt: number }>;
}

export type ApiService = Pick<Service, "db" | "fetcher" | "sender" | "loginSession" | "exclusive" | "schedule" | "flush" | "tokenChanged" | "loginStorageState" | "collectNow"> & { autoDisconnectAvailable?: boolean; cardActions?: FiCardActionClient; bot: Pick<Service["bot"], "syncCommands"> & Partial<Pick<Service["bot"], "release">>; telegram?: TelegramBridge };

/** One account's current billing cycle and its per-day usage, one column per card. Accounts have different cycles, so never mix them. */
export function cycleAndDaily(db: DB, accountCards: CardRow[], t: number) {
  const samples = accountCards
    .map((c) => ({ card: c, s: latestSample(db, c.id) }))
    .filter((x) => x.s && x.s.cycle_end > t);
  const cycle = samples[0]?.s ? { start: samples[0].s.cycle_start, end: samples[0].s.cycle_end } : null;
  const daily: Record<string, number | string>[] = [];
  if (cycle) {
    const dayStarts = JSON.parse(samples[0].s!.day_starts) as number[];
    dayStarts.forEach((ds, i) => {
      const row: Record<string, number | string> = {
        day: new Date(ds * 1000).toLocaleDateString("en-US", { timeZone: tz, month: "numeric", day: "numeric" }),
      };
      daily.push(row);
      // Future days keep an empty slot so the axis spans the whole cycle.
      if (ds > t) return;
      for (const { card, s } of samples) {
        if (s!.cycle_start !== cycle.start) continue;
        const vals = JSON.parse(s!.device_daily) as number[];
        row[card.id] = Number(formatGb(vals[i] ?? 0));
      }
    });
  }
  return { cycle, daily };
}

/** Why a card shows "无法更新", so the page can say it instead of only showing the label. */
function unavailableReason(language: Language, x: { hasLogin: boolean; previousCycle: boolean; stale: boolean; lastError: string | null; staleHours: number }): string {
  if (x.hasLogin) return render(language, msg("status.login"));
  if (x.lastError) return render(language, msg("status.lastError", { error: x.lastError }));
  if (x.previousCycle) return render(language, msg("status.previousCycle"));
  if (x.stale) return render(language, msg("status.stale", { hours: Math.round(x.staleHours) }));
  return render(language, msg("status.noData"));
}

export function buildState(svc: ApiService) {
  const db = svc.db;
  const cfg = loadConfig(db);
  const t = now();
  const incidents = openIncidents(db);
  const brokenAccounts = new Set(incidents.filter((i) => i.type === "login" || i.type === "account_mismatch").map((i) => i.scope));
  const token = getSetting(db, "telegram_token");
  const cards = listCards(db).map((card) => {
    const s = latestSample(db, card.id);
    const st = db.prepare("SELECT last_success_at, last_attempt_at, last_ok, last_error FROM card_state WHERE card_id = ?").get(card.id) as
      | { last_success_at: number | null; last_attempt_at: number | null; last_ok: number | null; last_error: string | null }
      | undefined;
    const stale = cardIsStale(db, card, st?.last_success_at ?? null, t);
    const current = s && s.cycle_end > t ? s : null;
    let status: CardStatus;
    if (card.disconnected) status = "disconnected";
    else if (!s) status = stale || st?.last_ok === 0 ? "unavailable" : "no_data";
    else if (!current || stale || brokenAccounts.has(card.accountId) || st?.last_ok === 0) status = "unavailable";
    else {
      const level = levelFor(current.usage_bytes, card);
      status = level === "none" || !card.alertsEnabled ? "ok" : level;
    }
    return {
      ...card,
      nextCyclePayment: nextCyclePayment(db, card.id, t),
      // A reading from an ended cycle is not this cycle's usage: it counts toward neither the card nor the account total.
      usageBytes: current?.usage_bytes ?? null,
      usageGb: current ? Number(formatGb(current.usage_bytes)) : null,
      percent: current ? percentOf(current.usage_bytes, card.limitGb) : null,
      action: cardActionState(db, card.id),
      displayText: s?.display_text ?? null,
      sampleFromPreviousCycle: Boolean(s && !current),
      status,
      stale,
      lastSuccessAt: st?.last_success_at ?? null,
      lastError: st?.last_ok === 0 ? st.last_error : null,
      statusReason: status !== "unavailable" ? null : unavailableReason(languageOf(db), { hasLogin: brokenAccounts.has(card.accountId), previousCycle: Boolean(s && !current), stale, lastError: st?.last_ok === 0 ? st.last_error : null, staleHours: cfg.intervalHours * 2 + cfg.timeoutMinutes / 60 }),
    };
  });

  const accounts = listAccounts(db).map((account) => ({
    id: account.id,
    authuser: account.authuser,
    loginOk: account.loginOk,
    autoScan: account.autoScan,
    detectContacts: account.detectContacts,
    name: account.name,
    openLogin: account.openLogin,
    planGb: account.planGb,
    collectIntervalMinutes: accountIntervalMinutes(db, account),
    collecting: isCollecting(db, account.id),
    nextCollectAt: accountCollectionAt(db, account, t),
    cardIds: cards.filter((c) => c.accountId === account.id).map((c) => c.id),
    ...cycleAndDaily(db, listCards(db).filter((c) => c.accountId === account.id), t),
    lastSuccessAt: (db.prepare("SELECT MAX(finished_at) AS t FROM rounds WHERE ok = 1 AND account_id = ?").get(account.id) as { t: number | null }).t,
  }));
  // Top-level cycle and daily stay for clients that still show a single account: the first account that has one.
  const { cycle, daily } = accounts.find((a) => a.cycle) ?? { cycle: null, daily: [] as Record<string, number | string>[] };
  const lastRound = db.prepare("SELECT started_at, finished_at, ok, error FROM rounds ORDER BY id DESC LIMIT 1").get() as
    | { started_at: number; finished_at: number | null; ok: number; error: string | null }
    | undefined;
  const lastOk = db.prepare("SELECT MAX(finished_at) AS t FROM rounds WHERE ok = 1").get() as { t: number | null };
  const pending = db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'pending'").get() as { n: number };
  const readiness = configReadiness(db);

  return {
    now: t,
    configVersion: currentVersion(db),
    readiness,
    accounts,
    ignored: listIgnored(db),
    account: { id: boundAccountId(db), loginStored: Boolean(getSetting(db, "storage_state")), loginOk: primaryAccount(db)?.loginOk ?? null },
    telegram: { enabled: telegramEnabled(db), notify: notifyEnabled(db), error: getSetting(db, "telegram_error"), ...(svc.telegram?.state() ?? { configured: Boolean(token), last4: token ? token.slice(-4) : null, botUsername: getSetting(db, "telegram_bot_username") }) },
    autoDisconnect: { available: Boolean(svc.autoDisconnectAvailable), enabled: Boolean(svc.autoDisconnectAvailable) },
    cardControl: { available: Boolean(svc.cardActions?.available) },
    intervalHours: cfg.intervalHours,
    timeoutMinutes: cfg.timeoutMinutes,
    adminContacts: cfg.adminContacts,
    contacts: cfg.contacts.map((ct) => {
      const row = db.prepare("SELECT connected_at, tg_id, tg_source, wechat FROM contacts WHERE key = ?").get(ct.key) as { connected_at: number | null; tg_id: string | null; tg_source: HostedContact["telegramSource"]; wechat: string | null } | undefined;
      const invite = svc.telegram?.inviteStatus(ct.key) ?? inviteStatus(db, ct.key, t);
      return {
        key: ct.key,
        name: ct.name,
        wechat: row?.wechat ?? null,
        connected: Boolean(ct.chatId),
        connectedAt: row?.connected_at ?? null,
        telegramUsername: row?.tg_id && !/^\d+$/.test(row.tg_id) ? row.tg_id : null,
        telegramSource: row?.tg_id && !/^\d+$/.test(row.tg_id) ? (row.tg_source ?? "name") : null,
        isMain: cfg.adminContacts.includes(ct.key),
        cardIds: cards.filter((card) => card.contact === ct.key && !card.disconnected).map((card) => card.id),
        invitePending: invite.pending,
        inviteExpiresAt: invite.expiresAt,
      };
    }),
    cycle,
    lastRound: lastRound ?? null,
    lastSuccessAt: lastOk.t,
    pendingNotifications: telegramEnabled(db) ? pending.n : 0,
    incidents,
    cards,
    daily,
    defaults: DEFAULTS,
    loginSession: svc.loginSession ? { active: true, startedAt: svc.loginSession.startedAt } : { active: false },
    locale: readLocale(db),
    timeZone: readTimeZone(db),
  };
}

async function body<T>(c: { req: { json(): Promise<unknown> } }): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    return {} as T;
  }
}

export interface Metrics { contentType: string; render(): Promise<string> }

/** `/healthz` and `/metrics` on their own listener, so the port behind the Ingress never serves them. */
export function createOpsApp(metrics: Metrics) {
  const app = new Hono();
  app.get("/healthz", (c) => c.text("ok"));
  app.get("/metrics", async (c) => c.body(await metrics.render(), 200, { "Content-Type": metrics.contentType }));
  return app;
}

export function createApi(svc: ApiService, login: LoginController, metrics: Metrics, opts: { ops?: boolean } = {}) {
  const db = svc.db;
  const app = new Hono();
  const t = (code: string, params?: Parameters<typeof tr>[2]) => tr(db, code, params);
  const errorText = (err: unknown) => render(languageOf(db), errorMessage(err));

  // Writes must come from this site: blocks cross-site form posts and fetches from other pages.
  app.use("/api/*", async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const origin = c.req.header("origin");
      const host = c.req.header("host");
      if (origin && (!host || new URL(origin).host !== host)) return c.json({ error: t("error.crossSite") }, 403);
    }
    await next();
  });

  if (opts.ops !== false) app.route("/", createOpsApp(metrics));

  app.get("/api/state", (c) => c.json(buildState(svc)));

  app.get("/api/events", (c) => {
    const limit = Math.min(Number(c.req.query("limit") ?? 200) || 200, 1000);
    const rows = db
      .prepare(
        `SELECT e.id, e.created_at AS createdAt, e.kind, e.card_id AS cardId, e.level, e.title, e.detail, e.code, e.params, e.config_version AS configVersion,
           (SELECT GROUP_CONCAT(o.status) FROM outbox o WHERE o.event_id = e.id) AS deliveries
         FROM events e WHERE e.kind IN (${EVENT_KINDS.map(() => "?").join(", ")}) ORDER BY e.id DESC LIMIT ?`,
      )
      .all(...EVENT_KINDS, limit) as { code: string | null; params: string | null; title: string; detail: string }[];
    const reader = readerOf(db);
    return c.json(rows.map(({ code, params, ...row }) => ({ ...row, ...eventText(reader, { code, params, title: row.title, detail: row.detail }) })));
  });

  app.get("/api/config/versions", (c) =>
    c.json(db.prepare("SELECT id, created_at AS createdAt, summary FROM config_versions ORDER BY id DESC LIMIT 100").all()),
  );
  app.get("/api/config/versions/:id", (c) => {
    const row = db.prepare("SELECT id, created_at AS createdAt, summary, snapshot FROM config_versions WHERE id = ?").get(Number(c.req.param("id"))) as
      | { snapshot: string }
      | undefined;
    return row ? c.json({ ...row, snapshot: JSON.parse(row.snapshot) }) : c.json({ error: t("error.versionMissing") }, 404);
  });
  app.get("/api/config/export", (c) => c.json({ version: currentVersion(db), config: loadConfig(db) }));

  app.put("/api/config", async (c) => {
    const b = await body<{ baseVersion: number; config: BusinessConfig }>(c);
    try {
      const version = await svc.exclusive(async () => {
        // Admin and per-card contacts may still be missing during first setup; readiness keeps monitoring off until they are set.
        const v = saveConfig(db, b.config, b.baseVersion, { allowIncomplete: true });
        reevaluateAll(db, now(), svc.autoDisconnectAvailable);
        return v;
      });
      await svc.schedule();
      void svc.flush();
      void svc.bot.syncCommands();
      return c.json({ version });
    } catch (err) {
      if (err instanceof VersionConflictError) return c.json({ error: err.message }, 409);
      if (err instanceof ConfigError) return c.json({ error: err.message, fields: err.fields }, 400);
      throw err;
    }
  });

  app.post("/api/scan", async (c) => {
    const requested = (await c.req.json().catch(() => ({}))) as { authuser?: unknown; accountId?: unknown };
    if (requested.accountId !== undefined && (typeof requested.accountId !== "string" || !hasAccount(db, requested.accountId))) return c.json({ error: t("error.accountMissing") }, 404);
    const account = listAccounts(db).find((a) => a.id === requested.accountId);
    const state = svc.loginStorageState(account?.id);
    if (!state) return c.json({ error: t("error.googleFirst") }, 400);
    const authuser = account ? account.authuser ?? undefined : Number.isInteger(requested.authuser) && (requested.authuser as number) >= 0 ? (requested.authuser as number) : undefined;
    try {
      const result = await svc.exclusive(() => readAccount(state, svc.fetcher, loadConfig(db).timeoutMinutes * 60_000, authuser));
      if (account && result.parsed.accountId !== account.id) return c.json({ error: t("error.wrongGoogleAccount") }, 409);
      // A page for an account that is not registered yet is a new account to add, not an error.
      const bound = hasAccount(db, result.parsed.accountId) ? result.parsed.accountId : null;
      if (bound) saveStorageState(db, result.fetched.storageState, bound);
      if (bound) {
        setLoginOk(db, true, bound);
        closeIncident(db, "login", bound, msg("detail.loginRead"));
      } else if (listAccounts(db).length >= MAX_ACCOUNTS && !hasAccount(db, UNBOUND_ACCOUNT)) {
        return c.json({ error: t("config.maxAccounts", { max: MAX_ACCOUNTS }) }, 409);
      }
      const known = new Map(listCards(db).filter((x) => x.accountId === result.parsed.accountId).map((x) => [x.fiDeviceId, x]));
      const replacement = mainDeviceReplacement(db, bound, result.parsed);
      if (replacement) known.set(replacement.device.fiDeviceId, replacement.card);
      return c.json({
        accountId: result.parsed.accountId,
        accountBound: Boolean(bound),
        cards: result.parsed.cards.map((pc) => ({
          fiDeviceId: pc.fiDeviceId,
          name: pc.name,
          role: pc.role,
          statusText: pc.statusText,
          usageGb: Number(formatGb(pc.usageBytes)),
          configuredAs: known.get(pc.fiDeviceId)?.id ?? null,
          roleConflict: Boolean(known.get(pc.fiDeviceId) && known.get(pc.fiDeviceId)!.role !== pc.role),
        })),
      });
    } catch (err) {
      return c.json({ error: errorText(err) }, 502);
    }
  });

  /** Adds the chosen new cards with default limits; binds the account on first use. */
  app.post("/api/scan/apply", async (c) => {
    const b = await body<{ baseVersion: number; accountId: string; authuser?: number; cards: { fiDeviceId: string; name: string; role: "main" | "data_only" }[] }>(c);
    try {
      const version = await svc.exclusive(async () =>
        db.transaction(() => {
          registerAccount(db, b.accountId, Number.isInteger(b.authuser) ? b.authuser : undefined);
          const cfg = loadConfig(db);
          const existing = new Set(cfg.cards.map((x) => x.fiDeviceId));
          for (const pc of b.cards ?? []) {
            if (existing.has(pc.fiDeviceId)) continue;
            cfg.cards.push(newCardConfig(cfg, b.accountId, pc));
          }
          return saveConfig(db, cfg, b.baseVersion, { allowIncomplete: true });
        })(),
      );
      svc.schedule();
      return c.json({ version });
    } catch (err) {
      if (err instanceof VersionConflictError) return c.json({ error: err.message }, 409);
      if (err instanceof ConfigError) return c.json({ error: err.message, fields: err.fields }, 400);
      throw err;
    }
  });

  /** Per-account settings: name, plan size (planGb), and switches for auto-adding scanned cards, reading `tg-<id or username>` from card names, opening the login page on expiry. */
  app.put("/api/accounts/:id", async (c) => {
    const id = c.req.param("id");
    if (!hasAccount(db, id)) return c.json({ error: t("error.accountMissing") }, 404);
    const b = await body<{ autoScan?: boolean; detectContacts?: boolean; openLogin?: boolean; name?: string; planGb?: unknown; collectIntervalMinutes?: unknown }>(c);
    const clearsPlan = b.planGb === null || b.planGb === "";
    if ("planGb" in b && !clearsPlan && !(Number.isInteger(b.planGb) && (b.planGb as number) >= 1 && (b.planGb as number) <= 10000)) {
      return c.json({ error: t("error.planGb") }, 400);
    }
    if ("collectIntervalMinutes" in b && b.collectIntervalMinutes !== null && !(typeof b.collectIntervalMinutes === "number" && ACCOUNT_COLLECTION_INTERVALS.includes(b.collectIntervalMinutes as 15))) return c.json({ error: t("error.interval") }, 400);
    if ("collectIntervalMinutes" in b) db.prepare("UPDATE accounts SET collect_interval_minutes = ? WHERE id = ?").run(b.collectIntervalMinutes === null ? 0 : b.collectIntervalMinutes, id);
    if ("planGb" in b) db.prepare("UPDATE accounts SET plan_gb = ? WHERE id = ?").run(clearsPlan ? null : b.planGb, id);
    if (typeof b.name === "string") {
      const name = b.name.trim().slice(0, 30);
      db.prepare("UPDATE accounts SET name = ? WHERE id = ?").run(name || null, id);
    }
    for (const [key, column] of [["autoScan", "auto_scan"], ["detectContacts", "detect_contacts"], ["openLogin", "open_login"]] as const) {
      if (typeof b[key] === "boolean") db.prepare(`UPDATE accounts SET ${column} = ? WHERE id = ?`).run(b[key] ? 1 : 0, id);
    }
    if (b.detectContacts === true && id !== UNBOUND_ACCOUNT) linkContactsFromNames(db, id);
    await svc.schedule();
    return c.json({ ok: true });
  });

  app.post("/api/accounts/:id/link-contacts", async (c) => {
    const id = c.req.param("id");
    if (!hasAccount(db, id) || id === UNBOUND_ACCOUNT) return c.json({ error: t("error.accountMissing") }, 404);
    const { cardId } = await c.req.json().catch(() => ({})) as { cardId?: unknown };
    linkContactsFromNames(db, id, typeof cardId === "string" ? cardId : undefined);
    return c.json({ ok: true });
  });

  app.post("/api/ignored/:fiDeviceId/restore", (c) =>
    restoreIgnored(db, c.req.param("fiDeviceId")) ? c.json({ ok: true }) : c.json({ error: t("error.ignoredMissing") }, 404));

  app.delete("/api/accounts/:id", async (c) => {
    const removed = await svc.exclusive(async () => deleteAccount(db, c.req.param("id")));
    if (!removed) return c.json({ error: t("error.accountMissing") }, 404);
    await svc.schedule();
    return c.json({ ok: true });
  });

  app.post("/api/accounts/:id/collect", async (c) => {
    const id = c.req.param("id");
    if (!hasAccount(db, id) || id === UNBOUND_ACCOUNT) return c.json({ error: t("error.accountMissing") }, 404);
    try { return c.json(await svc.collectNow(id)); }
    catch (error) { return c.json({ error: errorText(error) }, 500); }
  });

  app.post("/api/collect", async (c) => {
    try {
      return c.json(await svc.collectNow());
    } catch (err) {
      return c.json({ error: errorText(err) }, 500);
    }
  });

  app.put("/api/telegram/enabled", async (c) => {
    const b = await body<{ enabled: boolean }>(c);
    if (typeof b.enabled !== "boolean") return c.json({ error: t("error.enabledBoolean") }, 400);
    await svc.exclusive(async () => { setSetting(db, "telegram_enabled", b.enabled ? "1" : "0"); });
    await svc.tokenChanged();
    await svc.schedule();
    return c.json({ enabled: b.enabled });
  });

  // An explicitly disabled Telegram integration must not create or change chat bindings.
  app.use("/api/telegram/*", async (c, next) => (telegramEnabled(db) || (c.req.path === "/api/telegram/token" && svc.telegram?.configure) ? next() : c.json({ error: t("error.telegramOff") }, 409)));
  app.use("/api/contacts/*", async (c, next) => (c.req.method === "GET" || telegramEnabled(db) ? next() : c.json({ error: t("error.telegramOff") }, 409)));
  app.post("/api/contacts", async (c, next) => (telegramEnabled(db) ? next() : c.json({ error: t("error.telegramOff") }, 409)));

  app.put("/api/telegram/token", async (c) => {
    if (svc.telegram && !svc.telegram.configure) return c.json({ error: t("error.tokenManaged") }, 409);
    const b = await body<{ token: string }>(c);
    // Pasted tokens can carry whitespace and invisible characters that Telegram rejects.
    const token = (b.token ?? "").replace(/[\s\u200b-\u200f\u2060\ufeff]/g, "");
    if (!/^\d+:[\w-]{20,}$/.test(token)) return c.json({ error: t("error.tokenFormat") }, 400);
    try {
      if (svc.telegram?.configure) {
        const result = await svc.telegram.configure(token);
        await svc.tokenChanged();
        return c.json(result);
      }
      const me = await verifyToken(token);
      setSetting(db, "telegram_token", token);
      setSetting(db, "telegram_bot_username", me.username);
      svc.tokenChanged();
      void svc.flush();
      return c.json({ botUsername: me.username, last4: token.slice(-4) });
    } catch (err) {
      return c.json({ error: t("error.getMe", { reason: errorText(err) }) }, 400);
    }
  });

  const contactRoute = async (c: Context, fn: () => unknown) => {
    try {
      const input = await c.req.json().catch(() => null) as { baseVersion?: unknown } | null;
      const version = input?.baseVersion;
      if (version !== undefined && (!Number.isSafeInteger(version) || Number(version) < 0)) return c.json({ error: t("contacts.badVersion") }, 400);
      const out = await svc.exclusive(async () => {
        if (version !== undefined && version !== currentVersion(db)) throw new VersionConflictError(languageOf(db));
        return fn();
      });
      void svc.flush();
      void svc.bot.syncCommands();
      return c.json(out ?? { ok: true });
    } catch (err) {
      if (err instanceof ContactError || err instanceof ConfigError) return c.json({ error: err.message }, 400);
      if (err instanceof VersionConflictError) return c.json({ error: err.message }, 409);
      throw err;
    }
  };
  const inviteBody = (inv: ReturnType<typeof issueInvite>) => {
    if (!inv.link) throw new ContactError(t("contacts.botFirst"));
    return { contactKey: inv.contactKey, link: inv.link, expiresAt: inv.expiresAt };
  };

  app.post("/api/contacts/main/invite", (c) =>
    contactRoute(c, () => {
      if (svc.telegram) return svc.telegram.invite(ensureMainContact(db));
      if (!getSetting(db, "telegram_bot_username")) throw new ContactError(t("contacts.botFirst"));
      return inviteBody(issueInvite(db, ensureMainContact(db)));
    }),
  );
  app.post("/api/contacts", async (c) => {
    const b = await body<{ name: string; cardIds: string[]; wechat?: unknown }>(c);
    return contactRoute(c, () => {
      const key = createContact(db, String(b.name ?? ""), b.cardIds ?? [], b.wechat);
      // A contact is useful without notifications; the invite link needs a bot and can be requested later.
      const hasBot = svc.telegram ? svc.telegram.state().configured : Boolean(getSetting(db, "telegram_bot_username"));
      if (!hasBot) return { contactKey: key, link: null };
      return svc.telegram ? svc.telegram.invite(key) : inviteBody(issueInvite(db, key));
    });
  });
  app.put("/api/contacts/:key", async (c) => {
    const b = await body<{ name: string; cardIds?: string[]; telegramUsername?: unknown; wechat?: unknown }>(c);
    return contactRoute(c, () => {
      if (b.telegramUsername !== undefined && typeof b.telegramUsername !== "string") throw new ContactError(telegramUsernameHint(db));
      updateContact(db, c.req.param("key"), String(b.name ?? ""), b.cardIds, b.telegramUsername, b.wechat);
    });
  });
  app.delete("/api/contacts/:key", (c) => contactRoute(c, () => deleteContact(db, c.req.param("key"))));
  app.post("/api/contacts/:key/invite", (c) => contactRoute(c, () => svc.telegram ? svc.telegram.invite(c.req.param("key")) : inviteBody(issueInvite(db, c.req.param("key")))));

  app.post("/api/telegram/test", async (c) => {
    const b = await body<{ contactKey: string }>(c);
    try {
      const result = await sendTestMessage(db, b.contactKey, svc.sender);
      return c.json({ ok: true, ...result });
    } catch (err) {
      return c.json({ error: errorText(err) }, 400);
    }
  });

  app.put("/api/locale", async (c) => {
    const locale = parseLocale(await body<unknown>(c));
    if (!locale) return c.json({ error: t("error.badLocale") }, 400);
    writeLocale(db, locale);
    return c.json(locale);
  });

  app.put("/api/time-zone", async (c) => {
    const timeZone = parseTimeZone(await body<unknown>(c));
    if (!timeZone) return c.json({ error: t("error.badTimeZone") }, 400);
    writeTimeZone(db, timeZone);
    return c.json({ timeZone });
  });

  app.put("/api/notify", async (c) => {
    const b = await body<{ enabled?: unknown } | null>(c);
    if (typeof b?.enabled !== "boolean") return c.json({ error: t("error.enabledBoolean") }, 400);
    setSetting(db, "notify_enabled", b.enabled ? "1" : "0");
    if (b.enabled) void svc.flush();
    return c.json({ enabled: b.enabled });
  });

  app.put("/api/auto-disconnect", (c) => c.json({ error: t("error.autoDisconnect") }, 409));
  app.put("/api/cards/:id/settings", async (c) => {
    const input = await body<{ baseVersion: number; settings: Partial<Pick<CardRow, "limitGb" | "monthlyFeeCents" | "contact" | "alertsEnabled">> }>(c);
    if (!input || !Number.isSafeInteger(input.baseVersion) || input.baseVersion < 0 || !input.settings || typeof input.settings !== "object" || Array.isArray(input.settings) || Object.keys(input.settings).some((key) => !["limitGb", "monthlyFeeCents", "contact", "alertsEnabled"].includes(key))) return c.json({ error: t("payment.invalid") }, 400);
    try {
      const version = await svc.exclusive(async () => {
        const config = loadConfig(db);
        const card = config.cards.find((item) => item.id === c.req.param("id"));
        if (!card) throw new ConfigError({ cardId: t("error.cardMissing") });
        Object.assign(card, input.settings);
        const version = saveConfig(db, config, input.baseVersion, { allowIncomplete: true });
        reevaluateAll(db, now(), svc.autoDisconnectAvailable);
        return version;
      });
      void svc.flush(); void svc.bot.syncCommands();
      return c.json({ version });
    } catch (error) {
      if (error instanceof VersionConflictError) return c.json({ error: error.message }, 409);
      if (error instanceof ConfigError) return c.json({ error: error.message, fields: error.fields }, 400);
      throw error;
    }
  });
  app.put("/api/cards/:id/payment", async (c) => {
    const input = await body<{ baseVersion: number; cycleStart: number; received: boolean }>(c);
    if (!input || !Number.isSafeInteger(input.baseVersion) || input.baseVersion < 0 || !Number.isSafeInteger(input.cycleStart) || typeof input.received !== "boolean") return c.json({ error: t("payment.invalid") }, 400);
    try {
      const version = await svc.exclusive(async () => setNextCyclePayment(db, c.req.param("id"), input));
      return c.json({ version });
    } catch (error) {
      if (error instanceof VersionConflictError) return c.json({ error: error.message }, 409);
      if (error instanceof ConfigError) return c.json({ error: error.message, fields: error.fields }, 400);
      throw error;
    }
  });

  app.post("/api/cards/:id/disconnect", async (c) => {
    const b = await body<{ confirm?: unknown }>(c);
    const reply = await disconnectCard(svc, c.req.param("id"), b.confirm);
    return c.json(reply.body, reply.status);
  });

  app.post("/api/login/start", async (c) => {
    const requested = await c.req.json().catch(() => ({})) as { accountId?: unknown };
    if (requested.accountId !== undefined && (typeof requested.accountId !== "string" || !hasAccount(db, requested.accountId))) return c.json({ error: t("error.accountMissing") }, 404);
    try {
      const s = await login.start(requested.accountId as string | undefined);
      return c.json({ id: s.id, wsPath: "/api/login/vnc" });
    } catch (err) {
      return c.json({ error: t("error.loginBrowser", { reason: errorText(err) }) }, 500);
    }
  });
  app.get("/api/login/status", async (c) => c.json({ signedIn: (await login.current()?.signedIn()) ?? false }));
  app.post("/api/login/finish", async (c) => {
    try {
      await login.finish();
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: errorText(err) }, 400);
    }
  });
  app.post("/api/login/cancel", async (c) => {
    await login.cancel();
    return c.json({ ok: true });
  });

  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: errorText(err) }, 500);
  });

  return app;
}
