import { RealFiClient, type FiCardActionClient } from "../../server/src/card-actions.ts";
import { Mutex } from "async-mutex";
import { GrammyError } from "grammy";
import type { ApiService } from "../../server/src/api-core.ts";
import { collectAccount, collectRound, type PageFetcher } from "../../server/src/collector.ts";
import { closeIncident, eventText, openIncident, reevaluateAll } from "../../server/src/events.ts";
import { languageOf, localizedError, msg, readerOf } from "../../server/src/i18n.ts";
import { flushOutbox, type Sender } from "../../server/src/notifier.ts";
import { queuePaymentReminders } from "../../server/src/payment-reminder.ts";
import { LoginRequiredError, parseAccountEmail, parseAccountIdentity } from "../../server/src/parser.ts";
import { accountCollectionAt, accountIntervalMinutes, accountReadiness, cardIsStale, dueAccountIds } from "../../server/src/account-schedule.ts";
import { getSetting, hasAccount, telegramEnabled, listAccounts, listCards, loadConfig, now, primaryAccount, registerAccount, setLoginOk, setSetting } from "../../server/src/store.ts";
import type { PortableDatabase } from "./database.ts";
import { DirectTelegram, telegramErrorText } from "./direct-telegram.ts";
export { telegramErrorText } from "./direct-telegram.ts";
import { BrowserHosting } from "./hosting.ts";
import { TelegramRelay } from "./telegram-relay.ts";
import type { BuildEnvironment } from "./environment.ts";
import type { FetchResult } from "../../server/src/fetcher.ts";

export interface MonitorHost {
  persist(): Promise<void>;
  alarm(name: string, periodMinutes: number, delayMinutes?: number): Promise<void>;
  clearAlarm(name: string): Promise<void>;
  openFi(authuser: number): Promise<void>;
  /** Shows a desktop notification; `id` makes repeats replace each other. */
  notify?(id: string, title: string, message: string): Promise<void>;
  /**
   * Resets the service worker idle timer. A host that provides it gets a continuous Telegram long poll; without it a
   * worker could be stopped mid-request, so replies wait for the `monitor:telegram` alarm.
   */
  keepAlive?(): Promise<void>;
}

/** Below Chrome's 30 s idle and fetch-response limits for extension service workers. */
export const TELEGRAM_LONG_POLL_SECONDS = 25;
const KEEP_ALIVE_MS = 20_000;
/** An empty poll that returns sooner than this (a proxy or a server ignoring `timeout`) must not become a tight loop. */
const MIN_POLL_GAP_MS = 1_000;
const MAX_BACKOFF_SECONDS = 300;

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

const browserState = { cookies: [], origins: [] };

export class BrowserMonitor implements ApiService {
  readonly lock = new Mutex();
  private readonly notifications = new Mutex();
  private readonly scheduling = new Mutex();
  readonly loginSession = null;
  readonly bot = { syncCommands: () => this.telegramTask(() => this.telegram.syncCommands()) };
  readonly telegram: DirectTelegram;
  readonly connection: TelegramRelay;
  readonly hosting: BrowserHosting;
  readonly environment?: BuildEnvironment;
  readonly fetcher: PageFetcher;
  readonly sender: Sender;
  readonly db: PortableDatabase;
  readonly host: MonitorHost;
  readonly cardActions: FiCardActionClient;
  private readonly accountFetcher: (authuser: number, timeout: number) => Promise<FetchResult>;

  constructor(db: PortableDatabase, host: MonitorHost, deps: { cardActions?: FiCardActionClient; environment?: BuildEnvironment; fetcher?: PageFetcher; sender?: Sender; telegramFetch?: typeof fetch; accountFetcher?: (authuser: number, timeout: number) => Promise<FetchResult> } = {}) {
    this.db = db;
    this.environment = deps.environment;
    this.host = host;
    this.cardActions = deps.cardActions ?? new RealFiClient(async (request) => {
      if (!this.localActive()) throw localizedError(this.db, "extension.hostingPausedLocal");
      const response = await fetch(request.url, { method: "POST", credentials: "include", redirect: "error", headers: { "Content-Type": "application/json", "X-Fi-PageToken": request.pageToken }, body: request.body, signal: AbortSignal.timeout(30_000) });
      return { status: response.status };
    });
    this.accountFetcher = deps.accountFetcher ?? ((authuser, timeout) => this.fetchPage(authuser, timeout));
    this.fetcher = async (state, timeout, authuser) => {
      if (!this.localActive()) throw localizedError(this.db, "extension.hostingPausedCollect");
      return deps.fetcher ? deps.fetcher(state, timeout, authuser) : this.accountFetcher(authuser ?? this.authuser(), timeout);
    };
    this.telegram = new DirectTelegram(db, () => host.persist(), () => this.localActive(), this.lock, deps.telegramFetch);
    this.connection = new TelegramRelay(db, () => host.persist());
    this.hosting = new BrowserHosting(db, this.connection, () => host.persist(), () => this.schedule());
    this.sender = deps.sender ?? this.telegram.sender;
  }

  localActive() { return !this.hosting.enabled(); }

  authuser() { return primaryAccount(this.db)?.authuser ?? 0; }

  private async fetchPage(authuser: number, timeout: number) {
    const url = `https://fi.google.com/account?authuser=${authuser}`;
    const res = await fetch(url, { credentials: "include", redirect: "manual", signal: AbortSignal.timeout(timeout) });
    if (res.type === "opaqueredirect") throw new LoginRequiredError();
    if (!res.ok) throw localizedError(this.db, "error.accountPageStatus", { status: res.status });
    return { html: await res.text(), finalUrl: res.url, status: res.status, storageState: browserState };
  }

  /** Reads which Fi account an `authuser` index serves, without adding it. */
  async peekAccount(authuser: number) {
    if (!this.localActive()) throw localizedError(this.db, "extension.hostingPausedCollect");
    const page = await this.accountFetcher(authuser, loadConfig(this.db).timeoutMinutes * 60_000);
    const parsed = parseAccountIdentity(page.html, page.finalUrl);
    return { accountId: parsed.accountId, email: parseAccountEmail(page.html), cards: parsed.cards.map((card) => card.name) };
  }

  /**
   * With `onlyNew`, an account that is already added is left untouched and reported as `known`.
   * With `expect`, the index must still serve that account: Google renumbers accounts when one signs in or out.
   */
  async useAccount(authuser: number, options?: { expect?: string }): Promise<{ ok: true; cards: number; collectionOk: boolean }>;
  async useAccount(authuser: number, options: { onlyNew: boolean }): Promise<{ ok: true; cards: number; collectionOk: boolean } | { ok: true; known: true }>;
  async useAccount(authuser: number, { onlyNew = false, expect }: { onlyNew?: boolean; expect?: string } = {}) {
    if (!Number.isInteger(authuser) || authuser < 0 || authuser > 99) throw localizedError(this.db, "extension.authuserRange");
    const verified = await this.exclusive(async () => {
      if (!this.localActive()) throw localizedError(this.db, "extension.hostingPausedCollect");
      const page = await this.accountFetcher(authuser, loadConfig(this.db).timeoutMinutes * 60_000);
      const parsed = parseAccountIdentity(page.html, page.finalUrl);
      if (expect !== undefined && parsed.accountId !== expect) throw localizedError(this.db, "extension.accountMoved");
      if (onlyNew && hasAccount(this.db, parsed.accountId)) return null;
      registerAccount(this.db, parsed.accountId, authuser);
      setSetting(this.db, "storage_state", JSON.stringify(browserState));
      setLoginOk(this.db, true, parsed.accountId);
      closeIncident(this.db, "login", parsed.accountId, msg("detail.browserLoginOk"));
      const account = listAccounts(this.db).find((account) => account.id === parsed.accountId)!;
      // Login validation already fetched this page; synchronizing must not issue a second account GET.
      const result = await collectAccount(this.db, async () => page, browserState, account);
      return { cards: parsed.cards.length, collectionOk: result.ok };
    });
    if (!verified) return { ok: true as const, known: true as const };
    await this.schedule();
    void this.telegramTask(() => this.telegram.sync());
    return { ok: true as const, ...verified };
  }

  loginStorageState() { return getSetting(this.db, "storage_state") ? browserState : null; }

  async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return this.lock.runExclusive(async () => {
      try { return await fn(); } finally { await this.host.persist(); }
    });
  }

  async collectNow(accountId?: string) {
    const result = await this.exclusive(async () => {
      if (this.hosting.enabled()) {
        const data = await this.hosting.sync();
        return { ok: true, cards: data.cards.length };
      }
      return collectRound(this.db, this.fetcher, this.loginStorageState(), accountId ? [accountId] : undefined);
    });
    if (!this.localActive()) return result;
    await this.syncTelegram();
    await this.flush();
    return result;
  }

  /** `waitForDelivery: false` is for a caller with a user waiting: Telegram may take its full timeout. */
  async collectAutomatic(accountId?: string, { waitForDelivery = true } = {}) {
    const result = await this.exclusive(() => {
      const ids = this.localActive() ? dueAccountIds(this.db, now(), accountId) : [];
      return ids.length ? collectRound(this.db, this.fetcher, this.loginStorageState(), ids) : Promise.resolve({ ok: true, cards: 0 });
    });
    await this.schedule();
    if (this.localActive()) {
      const delivery = this.syncTelegram().then(() => this.flush());
      if (waitForDelivery) await delivery;
      else void delivery.catch((error) => console.error("Notification delivery failed", error));
    }
    return result;
  }

  async schedule() {
    await this.scheduling.runExclusive(async () => {
      await this.host.clearAlarm("monitor:collect");
      const previous = JSON.parse(getSetting(this.db, "browser_collect_alarms") ?? "[]") as string[];
      const names: string[] = [];
      if (this.localActive()) {
        const time = now();
        for (const account of listAccounts(this.db)) {
          const at = accountCollectionAt(this.db, account, time);
          if (at === null) continue;
          const name = `monitor:collect:${encodeURIComponent(account.id)}`;
          names.push(name);
          const period = accountIntervalMinutes(this.db, account)!;
          await this.host.alarm(name, period, Math.max(0.5, (at - time) / 60));
        }
      }
      for (const name of previous) if (!names.includes(name)) await this.host.clearAlarm(name);
      setSetting(this.db, "browser_collect_alarms", JSON.stringify(names));
      await this.host.alarm("monitor:maintenance", 0.5);
      if (this.telegramWanted()) {
        await this.host.alarm("monitor:telegram", 0.5);
        this.startTelegramLoop();
      } else {
        await this.host.clearAlarm("monitor:telegram");
        this.stopTelegramLoop();
      }
      await this.host.persist();
    });
  }

  private telegramWanted() { return this.localActive() && telegramEnabled(this.db) && this.telegram.state().configured; }

  private telegramLoop: { stop: AbortController; wake: () => void } | null = null;

  /** True while the continuous poll runs; tests and the toolbar read it, nothing persists it. */
  telegramPolling() { return this.telegramLoop !== null; }

  private startTelegramLoop() {
    if (this.telegramLoop || !this.host.keepAlive || !this.telegramWanted()) return;
    const loop = { stop: new AbortController(), wake: () => {} };
    this.telegramLoop = loop;
    void this.runTelegramLoop(loop).finally(() => { if (this.telegramLoop === loop) this.telegramLoop = null; });
  }

  private stopTelegramLoop() {
    this.telegramLoop?.stop.abort();
    this.telegramLoop = null;
  }

  private backoff(): { failures: number; until: number } {
    return JSON.parse(getSetting(this.db, "telegram_backoff") ?? '{"failures":0,"until":0}') as { failures: number; until: number };
  }

  /** The loop resumes from the persisted backoff after the worker restarts, so an outage is not retried every 30 s. */
  private async recordTelegramResult(error?: unknown) {
    if (error === undefined) {
      if (getSetting(this.db, "telegram_backoff") === null && getSetting(this.db, "telegram_error") === null) return;
      setSetting(this.db, "telegram_backoff", null);
      setSetting(this.db, "telegram_error", null);
    } else {
      const failures = this.backoff().failures + 1;
      const retryAfter = error instanceof GrammyError ? error.parameters.retry_after ?? 0 : 0;
      const delay = Math.max(retryAfter, Math.min(2 ** failures, MAX_BACKOFF_SECONDS));
      setSetting(this.db, "telegram_backoff", JSON.stringify({ failures, until: Date.now() + delay * 1000 }));
      setSetting(this.db, "telegram_error", telegramErrorText(error, languageOf(this.db)));
    }
    await this.host.persist();
  }

  private async runTelegramLoop(loop: { stop: AbortController; wake: () => void }) {
    const signal = loop.stop.signal;
    const keepAlive = setInterval(() => { void this.host.keepAlive?.().catch(() => undefined); }, KEEP_ALIVE_MS);
    try {
      while (!signal.aborted && this.telegramWanted()) {
        const wait = this.backoff().until - Date.now();
        if (wait > 0) {
          const woken = new AbortController();
          loop.wake = () => woken.abort();
          await pause(wait, AbortSignal.any([signal, woken.signal]));
          continue;
        }
        const started = Date.now();
        let received: number;
        try {
          received = await this.telegram.sync({ wait: TELEGRAM_LONG_POLL_SECONDS, signal });
        } catch (error) {
          if (signal.aborted) return;
          await this.recordTelegramResult(error);
          continue;
        }
        await this.recordTelegramResult();
        if (!received) await pause(MIN_POLL_GAP_MS - (Date.now() - started), signal);
      }
    } finally {
      clearInterval(keepAlive);
    }
  }

  async flush() {
    if (this.hosting.enabled()) return;
    await this.notifications.runExclusive(async () => {
      if (!this.localActive()) return;
      await this.lock.runExclusive(() => flushOutbox(this.db, this.sender, now(), () => this.host.persist()));
      await this.notifyDesktop();
      await this.host.persist();
    });
  }

  /**
   * One desktop notification per new threshold or alert event; the event's own dedup key already makes it once per
   * card, cycle and level. The first call only records the current position so old events are never replayed.
   */
  private async notifyDesktop() {
    const last = getSetting(this.db, "desktop_notified_event_id");
    const newest = (this.db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM events").get() as { id: number }).id;
    setSetting(this.db, "desktop_notified_event_id", String(newest));
    if (last === null || !this.host.notify) return;
    const rows = this.db
      .prepare("SELECT id, title, detail, code, params FROM events WHERE id > ? AND kind IN ('card_warning', 'card_action', 'incident_open') ORDER BY id")
      .all(Number(last)) as { id: number; title: string; detail: string; code: string | null; params: string | null }[];
    const reader = readerOf(this.db);
    for (const row of rows) {
      const { title, detail } = eventText(reader, row);
      try { await this.host.notify(`event-${row.id}`, title, detail); } catch { /* a notification that cannot show must not stop collection */ }
    }
  }

  async tokenChanged() {
    if (getSetting(this.db, "telegram_backoff") !== null) {
      setSetting(this.db, "telegram_backoff", null);
      await this.host.persist();
    }
    // A poll still held with the previous token would make the new one wait for its timeout.
    this.stopTelegramLoop();
    await this.schedule();
  }

  /** An explicit poll: it runs even during a backoff, and a success ends the backoff at once. */
  async pollNow() {
    if (!this.localActive()) return;
    await this.telegramTask(() => this.telegram.sync(), true);
    if (getSetting(this.db, "telegram_backoff") !== null) {
      setSetting(this.db, "telegram_backoff", null);
      this.telegramLoop?.wake();
    }
    await this.schedule();
    await this.flush();
  }

  /** The `monitor:telegram` alarm: restarts a long poll lost with a stopped worker, or polls once on a host without one. */
  async telegramAlarm() {
    if (!this.host.keepAlive) return this.pollNow();
    await this.schedule();
    await this.flush();
  }

  private telegramSyncing: Promise<void> | null = null;

  /** Every state poll asks for this, so overlapping calls share one request: queued 15 s timeouts would pile up. */
  async syncTelegram() {
    if (this.hosting.enabled()) return;
    if (this.host.keepAlive) return this.startTelegramLoop();
    this.telegramSyncing ??= (async () => {
      await this.telegramTask(() => this.telegram.sync());
      await this.schedule();
    })().finally(() => { this.telegramSyncing = null; });
    return this.telegramSyncing;
  }

  private async telegramTask(task: () => Promise<unknown>, propagate = false) {
    if (!this.localActive()) return;
    try {
      await task();
      setSetting(this.db, "telegram_error", null);
    } catch (error) {
      setSetting(this.db, "telegram_error", telegramErrorText(error, languageOf(this.db)));
      await this.host.persist();
      if (propagate) throw error;
      return;
    }
    await this.host.persist();
  }

  async maintain() {
    if (this.hosting.enabled()) {
      if (this.hosting.autoSync()) try { await this.exclusive(() => this.hosting.sync()); } catch { /* The saved error and snapshot remain available offline. */ }
      await this.schedule();
      return;
    }
    await this.exclusive(async () => {
      if (this.hosting.enabled()) return;
      reevaluateAll(this.db);
      queuePaymentReminders(this.db);
      const active = new Set(listAccounts(this.db).filter((account) => accountReadiness(this.db, account).ready || accountIntervalMinutes(this.db, account) === null).map((account) => account.id));
      const cards = listCards(this.db).filter((card) => active.has(card.accountId));
      for (const accountId of new Set(cards.map((c) => c.accountId))) {
        const stale = cards.filter((card) => {
          if (card.accountId !== accountId) return false;
          const row = this.db.prepare("SELECT last_success_at FROM card_state WHERE card_id = ?").get(card.id) as { last_success_at: number | null } | undefined;
          return cardIsStale(this.db, card, row?.last_success_at ?? null, now());
        });
        if (stale.length) openIncident(this.db, "stale", accountId, msg("detail.browserStale"));
        else {
          const account = listAccounts(this.db).find((account) => account.id === accountId)!;
          closeIncident(this.db, "stale", accountId, msg(accountIntervalMinutes(this.db, account) === null ? "detail.autoUpdateOffStale" : "detail.browserStaleRecovered"));
        }
      }
    });
    await this.schedule();
    await this.flush();
  }
}
