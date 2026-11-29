import { Mutex } from "async-mutex";
import lockfile from "proper-lockfile";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { collectRound, loadStorageState, readAccount, saveStorageState, type PageFetcher, type RoundResult } from "./collector.ts";
import type { DB } from "./db.ts";
import { closeIncident, openIncident, reevaluateAll } from "./events.ts";
import { fetchAccountPage, type StorageState } from "./fetcher.ts";
import { BotRunner, type BotController } from "./bot.ts";
import { flushRelayMessages } from "./relay.ts";
import { LoginSession } from "./login.ts";
import { purgeExpiredHistory } from "./retention.ts";
import { flushOutbox, telegramSender, type Sender } from "./notifier.ts";
import { accountCollectionAt, accountIntervalMinutes, accountReadiness, cardIsStale, dueAccountIds } from "./account-schedule.ts";
import { boundAccountId, configReadiness, ensureAccount, getSetting, listAccounts, listCards, loadConfig, now, setLoginOk, setSetting, telegramEnabled, notifyEnabled } from "./store.ts";

/** Marks stale cards; runs on its own timer so a stuck collection loop is still detected. */
export function checkStaleness(db: DB, nowSec = now()) {
  const enabled = listAccounts(db).filter((account) => accountIntervalMinutes(db, account) !== null);
  for (const account of listAccounts(db)) if (accountIntervalMinutes(db, account) === null) closeIncident(db, "stale", account.id, "已关闭自动更新，停止检查采集有效期。");
  if (!enabled.length) { closeIncident(db, "not_ready", "config", "已关闭自动更新。"); return; }
  const readiness = configReadiness(db);
  if (!readiness.ready && !listAccounts(db).some((account) => accountReadiness(db, account).ready)) {
    const collectedBefore = db.prepare("SELECT 1 FROM rounds WHERE ok = 1 LIMIT 1").get();
    if (collectedBefore) openIncident(db, "not_ready", "config", `配置未就绪，采集已暂停：${readiness.missing.join("；")}。`);
    return;
  }
  closeIncident(db, "not_ready", "config", "配置已就绪，采集恢复。");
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
        openIncident(db, "stale", accountId, `以下卡超过账号更新间隔的两倍加超时时间没有成功采集：${names.join("、")}。`);
      } else {
        const account = listAccounts(db).find((account) => account.id === accountId);
        closeIncident(db, "stale", accountId, account && accountIntervalMinutes(db, account) === null ? "已关闭自动更新，停止检查采集有效期。" : "所有卡已恢复成功采集。");
      }
    }
  })();
}

export interface ServiceOptions {
  db: DB;
  dataDir: string;
  fetcher?: PageFetcher;
  sender?: Sender;
  /** Tests and one-shot maintenance can explicitly disable the server bot. */
  telegram?: boolean;
  bot?: BotController;
  allowed?: () => boolean;
}

/** Owns the collection lock, the scheduler and the background loops of `serve`. */
export class Service {
  readonly db: DB;
  readonly dataDir: string;
  readonly fetcher: PageFetcher;
  readonly sender: Sender;
  readonly lock = new Mutex();
  private timers: NodeJS.Timeout[] = [];
  private nextRun: NodeJS.Timeout | null = null;
  private stopped = false;
  private started = false;
  lastRound: (RoundResult & { at: number }) | null = null;
  readonly bot: BotController;
  private readonly allowed: () => boolean;
  loginSession: LoginSession | null = null;
  firefoxBin = "firefox-esr";

  constructor(opts: ServiceOptions) {
    this.db = opts.db;
    this.dataDir = opts.dataDir;
    this.fetcher = async (...args) => {
      if (!this.allowed()) throw new Error("托管访问权限已撤销");
      return (opts.fetcher ?? fetchAccountPage)(...args);
    };
    this.sender = opts.sender ?? telegramSender;
    this.bot = opts.bot ?? new BotRunner(this.db);
    this.allowed = opts.allowed ?? (() => true);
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

  async collectNow(accountId?: string): Promise<RoundResult> {
    if (!this.allowed()) return { ok: false, error: "托管访问权限已撤销" };
    const result = await this.exclusive(() => collectRound(this.db, this.fetcher, undefined, accountId ? [accountId] : undefined));
    this.lastRound = { ...result, at: now() };
    if (this.started) this.schedule();
    void this.flush();
    return result;
  }

  async collectAutomatic(accountId?: string): Promise<RoundResult> {
    const result = await this.exclusive(() => {
      const ids = dueAccountIds(this.db, now(), accountId);
      return ids.length ? collectRound(this.db, this.fetcher, undefined, ids) : Promise.resolve({ ok: true, cards: 0 });
    });
    this.lastRound = { ...result, at: now() };
    if (this.started) this.schedule();
    void this.flush();
    return result;
  }

  async flush() {
    if (!this.allowed()) return;
    try {
      await flushOutbox(this.db, this.sender);
      if (notifyEnabled(this.db)) await flushRelayMessages(this.db, this.sender);
    } catch (err) {
      console.error("发送通知失败", err instanceof Error ? err.message : err);
    }
  }

  private lastPurge = 0;

  start() {
    if (this.started || this.stopped) return;
    reevaluateAll(this.db);
    this.started = true;
    if (telegramEnabled(this.db)) void this.bot.restart(getSetting(this.db, "telegram_token"));
    this.timers.push(setInterval(() => void this.flush(), 15_000));
    this.timers.push(
      setInterval(() => {
        try {
          checkStaleness(this.db);
        } catch (err) {
          console.error("过期检查失败", err);
        }
        // Rides this timer; its own try/catch keeps a failed purge from touching staleness checks or collection.
        if (Date.now() - this.lastPurge >= 24 * 3600_000) {
          this.lastPurge = Date.now();
          try {
            purgeExpiredHistory(this.db);
          } catch (err) {
            console.error("历史数据清理失败", err);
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
      if (!this.allowed()) { this.schedule(); return; }
      try { await this.collectAutomatic(); }
      catch (err) { console.error("采集失败", err instanceof Error ? err.message : err); this.schedule(); }
    }, Math.max(1, Math.min(...deadlines) - time) * 1000);
  }

  /** Only a running server polls Telegram; tests and one-shot CLI commands must not. */
  tokenChanged() {
    if (!this.started || this.stopped) return;
    if (telegramEnabled(this.db)) void this.bot.restart(getSetting(this.db, "telegram_token"));
    else void this.bot.stop();
  }

  loginStorageState(): StorageState | null {
    return loadStorageState(this.db);
  }

  /** Validates a Google login by reading the account page once, then stores it. */
  async acceptStorageState(state: StorageState): Promise<{ accountId: string; cards: number }> {
    return this.exclusive(async () => {
      const { parsed, fetched } = await readAccount(state, this.fetcher, loadConfig(this.db).timeoutMinutes * 60_000);
      const bound = boundAccountId(this.db);
      if (bound && bound !== parsed.accountId) throw new Error("登录的 Google 账号与已绑定的 Fi 账号不同，登录态未保存");
      this.db.transaction(() => {
        saveStorageState(this.db, fetched.storageState);
        setLoginOk(this.db, true);
        closeIncident(this.db, "login", ensureAccount(this.db).id, "已重新登录 Google。");
      })();
      this.schedule();
      return { accountId: parsed.accountId, cards: parsed.cards.length };
    });
  }

  login = {
    current: () => this.loginSession,
    start: async () => {
      if (this.loginSession) return this.loginSession;
      const session = new LoginSession({ onIdle: () => void this.login.cancel(), firefoxBin: this.firefoxBin });
      await session.start();
      this.loginSession = session;
      return session;
    },
    finish: async () => {
      const session = this.loginSession;
      if (!session) throw new Error("没有进行中的登录");
      try {
        const state = await session.finish();
        await this.acceptStorageState(state);
      } finally {
        this.loginSession = null;
        await session.close();
      }
    },
    cancel: async () => {
      const session = this.loginSession;
      this.loginSession = null;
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
