import type { FiCardActionClient } from "./card-actions.ts";
import { disconnectOverLimit } from "./auto-disconnect.ts";
import { createServerFiClient } from "./fi-disconnect-fetcher.ts";
import { Mutex } from "async-mutex";
import lockfile from "proper-lockfile";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { collectRound, loadStorageState, readAccount, saveStorageState, type PageFetcher, type RoundResult } from "./collector.ts";
import type { DB } from "./db.ts";
import { closeIncident, openIncident, reevaluateAll } from "./events.ts";
import { fetchAccountPage, type StorageState } from "./fetcher.ts";
import { BotRunner } from "./bot.ts";
import { handleBotDisconnect } from "./bot-disconnect.ts";
import { flushRelayMessages } from "./relay.ts";
import { queuePaymentReminders } from "./payment-reminder.ts";
import { LoginSession } from "./login.ts";
import { purgeExpiredHistory } from "./retention.ts";
import { flushOutbox, telegramSender, type Sender } from "./notifier.ts";
import { localizedError, msg, tr } from "./i18n.ts";
import { accountCollectionAt, accountIntervalMinutes, accountReadiness, cardIsStale, dueAccountIds } from "./account-schedule.ts";
import { configReadiness, getSetting, hasAccount, listAccounts, listCards, loadConfig, now, registerAccount, setLoginOk, setSetting, telegramEnabled, notifyEnabled, UNBOUND_ACCOUNT } from "./store.ts";

/** Marks stale cards; runs on its own timer so a stuck collection loop is still detected. */
export function checkStaleness(db: DB, nowSec = now()) {
  const enabled = listAccounts(db).filter((account) => accountIntervalMinutes(db, account) !== null);
  for (const account of listAccounts(db)) if (accountIntervalMinutes(db, account) === null) closeIncident(db, "stale", account.id, msg("detail.autoUpdateOffStale"));
  if (!enabled.length) { closeIncident(db, "not_ready", "config", msg("detail.autoUpdateOff")); return; }
  const readiness = configReadiness(db);
  if (!readiness.ready && !listAccounts(db).some((account) => accountReadiness(db, account).ready)) {
    const collectedBefore = db.prepare("SELECT 1 FROM rounds WHERE ok = 1 LIMIT 1").get();
    if (collectedBefore) openIncident(db, "not_ready", "config", msg("detail.notReady", { missing: readiness.missing.join(tr(db, "list.semicolon")) }));
    return;
  }
  closeIncident(db, "not_ready", "config", msg("detail.ready"));
  const active = new Set(listAccounts(db).filter((account) => accountReadiness(db, account).ready || accountIntervalMinutes(db, account) === null).map((account) => account.id));
  const cards = listCards(db).filter((card) => active.has(card.accountId));
  const stale = new Map<string, string[]>(cards.map((c) => [c.accountId, []]));
  for (const card of cards) {
    if (card.disconnected) continue;
    const st = db.prepare("SELECT last_success_at FROM card_state WHERE card_id = ?").get(card.id) as { last_success_at: number | null } | undefined;
    if (cardIsStale(db, card, st?.last_success_at ?? null, nowSec)) stale.get(card.accountId)!.push(card.displayName);
  }
  db.transaction(() => {
    for (const [accountId, names] of stale) {
      if (names.length) {
        openIncident(db, "stale", accountId, msg("detail.stale", { names: names.join(tr(db, "list.comma")) }));
      } else {
        const account = listAccounts(db).find((account) => account.id === accountId);
        closeIncident(db, "stale", accountId, msg(account && accountIntervalMinutes(db, account) === null ? "detail.autoUpdateOffStale" : "detail.staleRecovered"));
      }
    }
  })();
}

export interface ServiceOptions {
  db: DB;
  dataDir: string;
  fetcher?: PageFetcher;
  sender?: Sender;
  cardActions?: FiCardActionClient;
  /** Tests and one-shot maintenance can explicitly disable the server bot. */
  telegram?: boolean;
}

/** Owns the collection lock, the scheduler and the background loops of `serve`. */
export class Service {
  readonly db: DB;
  readonly dataDir: string;
  readonly fetcher: PageFetcher;
  readonly sender: Sender;
  readonly cardActions: FiCardActionClient;
  readonly lock = new Mutex();
  private timers: NodeJS.Timeout[] = [];
  private nextRun: NodeJS.Timeout | null = null;
  private stopped = false;
  private started = false;
  lastRound: (RoundResult & { at: number }) | null = null;
  readonly bot: BotRunner;
  loginSession: LoginSession | null = null;
  private loginAccountId: string | undefined;
  firefoxBin = "firefox-esr";

  constructor(opts: ServiceOptions) {
    this.db = opts.db;
    this.dataDir = opts.dataDir;
    this.fetcher = opts.fetcher ?? fetchAccountPage;
    this.sender = opts.sender ?? telegramSender;
    this.cardActions = opts.cardActions ?? createServerFiClient((accountId) => this.loginStorageState(accountId));
    this.bot = new BotRunner(this.db, undefined, this.cardActions.available ? (chat, text) => handleBotDisconnect(this, chat, text) : undefined);
    setSetting(this.db, "telegram_enabled", opts.telegram === false ? "0" : "1");
  }

  /** In-process mutex plus a file lock so the `collect` CLI never runs alongside `serve`. */
  async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return this.lock.runExclusive(async () => {
      const lockTarget = join(this.dataDir, "collect.lock");
      mkdirSync(this.dataDir, { recursive: true });
      if (!existsSync(lockTarget)) writeFileSync(lockTarget, "");
      const release = await lockfile.lock(lockTarget, { retries: { retries: 30, minTimeout: 1000, maxTimeout: 5000 }, stale: 30 * 60_000 });
      try {
        return await fn();
      } finally {
        await release();
      }
    });
  }

  get autoDisconnectAvailable() { return this.cardActions.available; }

  private async collectAndDisconnect(ids?: readonly string[]): Promise<RoundResult> {
    const afterRound = (this.db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM rounds").get() as { id: number }).id;
    const result = await collectRound(this.db, this.fetcher, undefined, ids, this.autoDisconnectAvailable);
    // The caller holds both locks; the executor must not acquire them recursively.
    await disconnectOverLimit({ db: this.db, fetcher: this.fetcher, loginStorageState: id => this.loginStorageState(id), cardActions: this.cardActions, exclusive: fn => fn() }, afterRound);
    return result;
  }

  async collectNow(accountId?: string): Promise<RoundResult> {
    const result = await this.exclusive(() => this.collectAndDisconnect(accountId ? [accountId] : undefined));
    this.lastRound = { ...result, at: now() };
    if (this.started) this.schedule();
    void this.flush();
    return result;
  }

  async collectAutomatic(accountId?: string): Promise<RoundResult> {
    const result = await this.exclusive(() => {
      const ids = dueAccountIds(this.db, now(), accountId);
      return ids.length ? this.collectAndDisconnect(ids) : Promise.resolve({ ok: true, cards: 0 });
    });
    this.lastRound = { ...result, at: now() };
    if (this.started) this.schedule();
    void this.flush();
    return result;
  }

  async flush() {
    try {
      await flushOutbox(this.db, this.sender);
      if (notifyEnabled(this.db)) await flushRelayMessages(this.db, this.sender);
    } catch (err) {
      console.error("Failed to send notifications", err instanceof Error ? err.message : err);
    }
  }

  private lastPurge = 0;

  start() {
    if (this.started || this.stopped) return;
    reevaluateAll(this.db, now(), this.autoDisconnectAvailable);
    this.started = true;
    if (telegramEnabled(this.db)) void this.bot.restart(getSetting(this.db, "telegram_token"));
    this.timers.push(setInterval(() => void this.flush(), 15_000));
    this.timers.push(
      setInterval(() => {
        try {
          checkStaleness(this.db);
        } catch (err) {
          console.error("Stale check failed", err);
        }
        try {
          queuePaymentReminders(this.db);
        } catch (err) {
          console.error("Payment reminder check failed", err);
        }
        // Rides this timer; its own try/catch keeps a failed purge from touching staleness checks or collection.
        if (Date.now() - this.lastPurge >= 24 * 3600_000) {
          this.lastPurge = Date.now();
          try {
            purgeExpiredHistory(this.db);
          } catch (err) {
            console.error("History cleanup failed", err);
          }
        }
      }, 60_000),
    );
    this.schedule();
  }

  schedule() {
    if (this.stopped) return;
    if (this.nextRun) clearTimeout(this.nextRun);
    const time = now();
    const enabled = listAccounts(this.db).filter((account) => accountIntervalMinutes(this.db, account) !== null);
    const deadlines = enabled.map((account) => accountCollectionAt(this.db, account, time)).filter((at): at is number => at !== null);
    // Telegram invitation redemption can make an account ready without a configuration write.
    if (deadlines.length < enabled.length) deadlines.push(time + 60);
    if (!deadlines.length) { this.nextRun = null; return; }
    this.nextRun = setTimeout(async () => {
      try { await this.collectAutomatic(); }
      catch (err) { console.error("Collection failed", err instanceof Error ? err.message : err); this.schedule(); }
    }, Math.max(1, Math.min(...deadlines) - time) * 1000);
  }

  /** Only a running server polls Telegram; tests and one-shot CLI commands must not. */
  tokenChanged() {
    if (!this.started || this.stopped) return;
    if (telegramEnabled(this.db)) void this.bot.restart(getSetting(this.db, "telegram_token"));
    else void this.bot.stop();
  }

  loginStorageState(accountId?: string): StorageState | null {
    return loadStorageState(this.db, accountId);
  }

  /** Validates a Google login by reading the account page once, then stores it. */
  async acceptStorageState(state: StorageState, expectedAccountId?: string): Promise<{ accountId: string; cards: number }> {
    return this.exclusive(async () => {
      if (expectedAccountId && !hasAccount(this.db, expectedAccountId)) throw localizedError(this.db, "error.accountMissing");
      const { parsed, fetched } = await readAccount(state, this.fetcher, loadConfig(this.db).timeoutMinutes * 60_000);
      if (expectedAccountId && expectedAccountId !== UNBOUND_ACCOUNT && expectedAccountId !== parsed.accountId) throw localizedError(this.db, "error.wrongGoogleAccount");
      this.db.transaction(() => {
        registerAccount(this.db, parsed.accountId, 0);
        saveStorageState(this.db, fetched.storageState, parsed.accountId);
        if (!getSetting(this.db, "storage_state")) saveStorageState(this.db, fetched.storageState);
        setLoginOk(this.db, true, parsed.accountId);
        closeIncident(this.db, "login", parsed.accountId, msg("detail.relogged"));
      })();
      this.schedule();
      return { accountId: parsed.accountId, cards: parsed.cards.length };
    });
  }

  login = {
    current: () => this.loginSession,
    start: (accountId?: string) => this.exclusive(async () => {
      if (this.loginSession) {
        if (this.loginAccountId !== accountId) throw localizedError(this.db, "error.loginInProgress");
        return this.loginSession;
      }
      const session = new LoginSession({ onIdle: () => void this.login.cancel(), firefoxBin: this.firefoxBin });
      await session.start();
      this.loginSession = session;
      this.loginAccountId = accountId;
      return session;
    }),
    finish: async () => {
      const session = this.loginSession;
      if (!session) throw localizedError(this.db, "error.noLoginSession");
      const expectedAccountId = this.loginAccountId;
      try {
        const state = await session.finish();
        await this.acceptStorageState(state, expectedAccountId);
      } finally {
        if (this.loginSession === session) {
          this.loginSession = null;
          this.loginAccountId = undefined;
        }
        await session.close();
      }
    },
    cancel: async () => {
      const session = this.loginSession;
      this.loginSession = null;
      this.loginAccountId = undefined;
      if (session) await session.close();
    },
  };

  stop() {
    this.stopped = true;
    for (const t of this.timers) clearInterval(t);
    if (this.nextRun) clearTimeout(this.nextRun);
    void this.bot.stop();
    void this.login.cancel();
  }
}
