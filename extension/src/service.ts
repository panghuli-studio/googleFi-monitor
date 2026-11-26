import { GrammyError, HttpError } from "grammy";
import { Mutex } from "async-mutex";
import type { ApiService } from "../../server/src/api-core.ts";
import type { FiCardActionClient } from "../../server/src/card-actions.ts";
import { collectAccount, collectRound, type PageFetcher } from "../../server/src/collector.ts";
import { closeIncident, openIncident, reevaluateAll } from "../../server/src/events.ts";
import { flushOutbox, type Sender } from "../../server/src/notifier.ts";
import { LoginRequiredError, parseAccountHtml } from "../../server/src/parser.ts";
import { isStale } from "../../server/src/rules.ts";
import { configReadiness, getSetting, listAccounts, listCards, loadConfig, now, primaryAccount, registerAccount, setLoginOk, setSetting } from "../../server/src/store.ts";
import type { PortableDatabase } from "./database.ts";
import { TelegramRelay } from "./telegram-relay.ts";
import type { FetchResult } from "../../server/src/fetcher.ts";

export interface MonitorHost {
  persist(): Promise<void>;
  alarm(name: string, periodMinutes: number): Promise<void>;
  clearAlarm(name: string): Promise<void>;
  openFi(authuser: number): Promise<void>;
  /** Shows a desktop notification; `id` makes repeats replace each other. */
  notify?(id: string, title: string, message: string): Promise<void>;
}

const browserState = { cookies: [], origins: [] };

/** Says what went wrong in words the user can act on; a conflict means another process polls the same bot. */
export function telegramErrorText(err: unknown): string {
  if (err instanceof GrammyError) {
    if (err.error_code === 409) return "这个机器人正被别处同时使用（比如还在运行的旧服务器、另一个浏览器里的扩展，或设置过 webhook），消息被抢走了。请停掉那一处，再回来点开始。";
    if (err.error_code === 401) return "机器人 token 无效或已被撤销，请到 BotFather 重新获取并更换。";
    return `Telegram 返回错误：${err.description}`;
  }
  if (err instanceof HttpError) return "连不上 Telegram，请检查浏览器网络或代理。邀请会在连接恢复后继续处理。";
  return "Telegram 连接失败，请检查机器人设置和浏览器网络。";
}

export class BrowserMonitor implements ApiService {
  readonly lock = new Mutex();
  private readonly notifications = new Mutex();
  private readonly scheduling = new Mutex();
  readonly loginSession = null;
  readonly bot = { syncCommands: () => this.telegramTask(() => this.telegram.sync()) };
  readonly telegram: TelegramRelay;
  readonly fetcher: PageFetcher;
  readonly sender: Sender;
  readonly db: PortableDatabase;
  readonly host: MonitorHost;
  readonly cardActions?: FiCardActionClient;
  private readonly accountFetcher: (authuser: number, timeout: number) => Promise<FetchResult>;

  constructor(db: PortableDatabase, host: MonitorHost, deps: { fetcher?: PageFetcher; sender?: Sender; accountFetcher?: (authuser: number, timeout: number) => Promise<FetchResult>; cardActions?: FiCardActionClient } = {}) {
    this.db = db;
    this.cardActions = deps.cardActions;
    this.host = host;
    this.accountFetcher = deps.accountFetcher ?? ((authuser, timeout) => this.fetchPage(authuser, timeout));
    this.fetcher = deps.fetcher ?? ((_state, timeout, authuser) => this.accountFetcher(authuser ?? this.authuser(), timeout));
    this.telegram = new TelegramRelay(db, () => host.persist());
    this.sender = deps.sender ?? this.telegram.sender;
  }

  authuser() { return primaryAccount(this.db)?.authuser ?? 0; }

  private async fetchPage(authuser: number, timeout: number) {
    const url = `https://fi.google.com/account?authuser=${authuser}`;
    const res = await fetch(url, { credentials: "include", redirect: "manual", signal: AbortSignal.timeout(timeout) });
    if (res.type === "opaqueredirect") throw new LoginRequiredError();
    if (!res.ok) throw new Error(`账户页返回 HTTP ${res.status}`);
    return { html: await res.text(), finalUrl: res.url, status: res.status, storageState: browserState };
  }

  async useAccount(authuser: number) {
    if (!Number.isInteger(authuser) || authuser < 0 || authuser > 99) throw new Error("账号序号必须为 0–99 的整数");
    const page = await this.accountFetcher(authuser, loadConfig(this.db).timeoutMinutes * 60_000);
    const parsed = parseAccountHtml(page.html, page.finalUrl);
    await this.exclusive(async () => {
      registerAccount(this.db, parsed.accountId, authuser);
      setSetting(this.db, "storage_state", JSON.stringify(browserState));
      setLoginOk(this.db, true, parsed.accountId);
      closeIncident(this.db, "login", parsed.accountId, "浏览器登录态校验成功。");
      const account = listAccounts(this.db).find((account) => account.id === parsed.accountId)!;
      // Login validation already fetched this page; synchronizing must not issue a second account GET.
      const result = await collectAccount(this.db, this.fetcher, browserState, account, { parsed, fetched: page });
      if (!result.ok) throw new Error(result.error ?? "无法同步 Google Fi 卡片");
    });
    await this.schedule();
    void this.telegramTask(() => this.telegram.sync());
    return { ok: true, cards: parsed.cards.length };
  }

  loginStorageState() { return getSetting(this.db, "storage_state") ? browserState : null; }

  async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return this.lock.runExclusive(async () => {
      try { return await fn(); } finally { await this.host.persist(); }
    });
  }

  async collectNow() {
    const result = await this.exclusive(() => collectRound(this.db, this.fetcher, this.loginStorageState()));
    await this.syncTelegram();
    await this.flush();
    return result;
  }

  async schedule() {
    await this.scheduling.runExclusive(async () => {
      if (configReadiness(this.db).ready) await this.host.alarm("monitor:collect", loadConfig(this.db).intervalHours * 60);
      else await this.host.clearAlarm("monitor:collect");
      await this.host.alarm("monitor:maintenance", 0.5);
    });
  }

  async flush() {
    await this.notifications.runExclusive(async () => {
      if (this.telegram.state().configured || this.sender.requiresToken !== false) await flushOutbox(this.db, this.sender);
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
      .prepare("SELECT id, title, detail FROM events WHERE id > ? AND kind IN ('card_warning', 'card_action', 'incident_open') ORDER BY id")
      .all(Number(last)) as { id: number; title: string; detail: string }[];
    for (const row of rows) {
      try { await this.host.notify(`event-${row.id}`, row.title, row.detail); } catch { /* a notification that cannot show must not stop collection */ }
    }
  }

  tokenChanged() {}

  async pollNow() {
    await this.syncTelegram();
    await this.flush();
  }

  async syncTelegram() {
    await this.telegramTask(() => this.telegram.sync());
    await this.schedule();
  }

  private async telegramTask(task: () => Promise<void>) {
    try {
      await task();
      setSetting(this.db, "telegram_error", null);
    } catch (error) {
      setSetting(this.db, "telegram_error", error instanceof TypeError ? "无法连接网页版后台，请检查浏览器网络和后台地址" : error instanceof Error ? error.message : "无法连接网页版后台，请检查网络和后台运行状态");
    }
    await this.host.persist();
  }

  async maintain() {
    await this.exclusive(async () => {
      reevaluateAll(this.db);
      if (!configReadiness(this.db).ready) return;
      const cfg = loadConfig(this.db);
      const cards = listCards(this.db);
      for (const accountId of new Set(cards.map((c) => c.accountId))) {
        const stale = cards.filter((card) => {
          if (card.accountId !== accountId) return false;
          const row = this.db.prepare("SELECT last_success_at FROM card_state WHERE card_id = ?").get(card.id) as { last_success_at: number | null } | undefined;
          return isStale(row?.last_success_at ?? null, card.firstConfiguredAt, now(), cfg.intervalHours, cfg.timeoutMinutes);
        });
        if (stale.length) openIncident(this.db, "stale", accountId, "部分卡已超过采集有效期，请检查浏览器网络和 Google 登录状态。");
        else closeIncident(this.db, "stale", accountId, "所有卡已恢复采集。");
      }
    });
    await this.syncTelegram();
    await this.flush();
  }
}
