import { Mutex } from "async-mutex";
import type { ApiService } from "../../server/src/api-core.ts";
import { collectAccount, collectRound, type PageFetcher } from "../../server/src/collector.ts";
import { closeIncident, openIncident, reevaluateAll } from "../../server/src/events.ts";
import { flushOutbox, type Sender } from "../../server/src/notifier.ts";
import { LoginRequiredError, parseAccountHtml } from "../../server/src/parser.ts";
import { isStale } from "../../server/src/rules.ts";
import { configReadiness, getSetting, telegramEnabled, listAccounts, listCards, loadConfig, now, primaryAccount, registerAccount, setLoginOk, setSetting } from "../../server/src/store.ts";
import type { PortableDatabase } from "./database.ts";
import { DirectTelegram, telegramErrorText } from "./direct-telegram.ts";
export { telegramErrorText } from "./direct-telegram.ts";
import { BrowserHosting } from "./hosting.ts";
import { TelegramRelay } from "./telegram-relay.ts";
import type { HostingEnvironment } from "../../server/src/environment-protocol.ts";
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

export class BrowserMonitor implements ApiService {
  readonly lock = new Mutex();
  private readonly notifications = new Mutex();
  private readonly scheduling = new Mutex();
  readonly loginSession = null;
  readonly bot = { syncCommands: () => this.telegramTask(() => this.telegram.syncCommands()) };
  readonly telegram: DirectTelegram;
  readonly connection: TelegramRelay;
  readonly hosting: BrowserHosting;
  readonly environment?: HostingEnvironment;
  readonly fetcher: PageFetcher;
  readonly sender: Sender;
  readonly db: PortableDatabase;
  readonly host: MonitorHost;
  private readonly accountFetcher: (authuser: number, timeout: number) => Promise<FetchResult>;

  constructor(db: PortableDatabase, host: MonitorHost, deps: { environment?: HostingEnvironment; fetcher?: PageFetcher; sender?: Sender; telegramFetch?: typeof fetch; accountFetcher?: (authuser: number, timeout: number) => Promise<FetchResult> } = {}) {
    this.db = db;
    this.environment = deps.environment;
    this.host = host;
    this.accountFetcher = deps.accountFetcher ?? ((authuser, timeout) => this.fetchPage(authuser, timeout));
    this.fetcher = async (...args) => {
      if (this.hosting.enabled()) throw new Error("托管中，本机采集已停止");
      return deps.fetcher ? deps.fetcher(...args) : this.accountFetcher(args[2] ?? this.authuser(), args[1]);
    };
    this.telegram = new DirectTelegram(db, () => host.persist(), () => this.localActive(), this.lock, deps.telegramFetch);
    this.connection = new TelegramRelay(db, () => host.persist(), undefined, deps.environment);
    this.hosting = new BrowserHosting(db, this.connection, () => host.persist());
    this.sender = deps.sender ?? this.telegram.sender;
  }

  localActive() { return !this.hosting.enabled(); }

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
    const count = await this.exclusive(async () => {
      if (this.hosting.enabled()) throw new Error("托管中，请在网页版管理 Google Fi 账号");
      const page = await this.accountFetcher(authuser, loadConfig(this.db).timeoutMinutes * 60_000);
      const parsed = parseAccountHtml(page.html, page.finalUrl);
      registerAccount(this.db, parsed.accountId, authuser);
      setSetting(this.db, "storage_state", JSON.stringify(browserState));
      setLoginOk(this.db, true, parsed.accountId);
      closeIncident(this.db, "login", parsed.accountId, "浏览器登录态校验成功。");
      const account = listAccounts(this.db).find((account) => account.id === parsed.accountId)!;
      // Login validation already fetched this page; synchronizing must not issue a second account GET.
      const result = await collectAccount(this.db, this.fetcher, browserState, account, { parsed, fetched: page });
      if (!result.ok) throw new Error(result.error ?? "无法同步 Google Fi 卡片");
      return parsed.cards.length;
    });
    await this.schedule();
    void this.telegramTask(() => this.telegram.sync());
    return { ok: true, cards: count };
  }

  loginStorageState() { return getSetting(this.db, "storage_state") ? browserState : null; }

  async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return this.lock.runExclusive(async () => {
      try { return await fn(); } finally { await this.host.persist(); }
    });
  }

  async collectNow() {
    const result = await this.exclusive(async () => {
      if (this.hosting.enabled()) {
        const data = await this.hosting.sync();
        return { ok: true, cards: data.cards.length };
      }
      return collectRound(this.db, this.fetcher, this.loginStorageState());
    });
    if (!this.localActive()) return result;
    await this.syncTelegram();
    await this.flush();
    return result;
  }

  async schedule() {
    await this.scheduling.runExclusive(async () => {
      if (this.localActive() && configReadiness(this.db).ready) await this.host.alarm("monitor:collect", loadConfig(this.db).intervalHours * 60);
      else await this.host.clearAlarm("monitor:collect");
      await this.host.alarm("monitor:maintenance", 0.5);
      if (this.localActive() && telegramEnabled(this.db) && this.telegram.state().configured) await this.host.alarm("monitor:telegram", 0.5);
      else await this.host.clearAlarm("monitor:telegram");
    });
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
      .prepare("SELECT id, title, detail FROM events WHERE id > ? AND kind IN ('card_warning', 'card_action', 'incident_open') ORDER BY id")
      .all(Number(last)) as { id: number; title: string; detail: string }[];
    for (const row of rows) {
      try { await this.host.notify(`event-${row.id}`, row.title, row.detail); } catch { /* a notification that cannot show must not stop collection */ }
    }
  }

  async tokenChanged() { await this.schedule(); }

  async pollNow() {
    if (!this.localActive()) return;
    await this.telegramTask(() => this.telegram.sync(), true);
    await this.schedule();
    await this.flush();
  }

  async syncTelegram() {
    if (this.hosting.enabled()) return;
    await this.telegramTask(() => this.telegram.sync());
    await this.schedule();
  }

  private async telegramTask(task: () => Promise<void>, propagate = false) {
    if (!this.localActive()) return;
    try {
      await task();
      setSetting(this.db, "telegram_error", null);
    } catch (error) {
      setSetting(this.db, "telegram_error", telegramErrorText(error));
      await this.host.persist();
      if (propagate) throw error;
      return;
    }
    await this.host.persist();
  }

  async maintain() {
    if (this.hosting.enabled()) {
      try { await this.hosting.sync(); } catch { /* The saved error and snapshot remain available offline. */ }
      return;
    }
    await this.exclusive(async () => {
      if (this.hosting.enabled()) return;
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
    await this.schedule();
    await this.flush();
  }
}
