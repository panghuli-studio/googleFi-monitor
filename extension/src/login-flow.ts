import { getSetting, listAccounts, primaryAccount, setLoginOk, setSetting } from "../../server/src/store.ts";
import { LoginRequiredError } from "../../server/src/parser.ts";
import type { BrowserMonitor } from "./service.ts";

interface PendingLogin { fiTabId: number; returnTabId: number | null; expiresAt: number }
export interface LoginTabs {
  open(url: string): Promise<{ id?: number }>;
  returnTo(tabId: number | null): Promise<void>;
}

export class LoginFlow {
  private readonly svc: BrowserMonitor;
  private readonly tabs: LoginTabs;
  private checking = false;
  private detection: Promise<{ connected: boolean }> | null = null;
  constructor(svc: BrowserMonitor, tabs: LoginTabs) { this.svc = svc; this.tabs = tabs; }

  detect(urls: string[]) {
    if (!this.svc.localActive()) return Promise.resolve({ connected: Boolean(this.svc.hosting.state().snapshot) });
    if (!this.detection) this.detection = this.detectExisting(urls).finally(() => { this.detection = null; });
    return this.detection;
  }

  private async detectExisting(urls: string[]) {
    if (!this.svc.localActive()) return { connected: false };
    const accounts = listAccounts(this.svc.db);
    if (accounts.length && getSetting(this.svc.db, "storage_state")) {
      const result = await this.svc.collectAutomatic();
      if (!result.ok) {
        if (listAccounts(this.svc.db).every((account) => account.loginOk === false)) return { connected: false };
        throw new Error(`暂时无法校验 Google Fi 登录状态，请检查网络后重试：${result.error}`);
      }
      return { connected: listAccounts(this.svc.db).some((account) => account.loginOk === true) };
    }
    const candidates = new Set<number>();
    for (const value of urls) {
      const url = new URL(value);
      if (url.origin !== "https://fi.google.com" || !/^\/account\/?$/.test(url.pathname)) continue;
      const authuser = Number(url.searchParams.get("authuser") ?? 0);
      if (Number.isInteger(authuser) && authuser >= 0 && authuser <= 99) candidates.add(authuser);
    }
    for (const account of accounts) if (account.authuser !== null && account.refreshIntervalMinutes !== 0) candidates.add(account.authuser);
    for (const account of accounts) if (account.refreshIntervalMinutes === 0 && account.authuser !== null) candidates.delete(account.authuser);
    if (accounts.length && !candidates.size) return { connected: false };
    if (!candidates.size) candidates.add(0);
    let connected = false;
    let unavailable: string | null = null;
    for (const authuser of candidates) {
      try {
        await this.svc.useAccount(authuser);
        connected = true;
      } catch (error) {
        if (error instanceof LoginRequiredError) {
          await this.svc.exclusive(async () => {
            for (const account of accounts) if (account.authuser === authuser) setLoginOk(this.svc.db, false, account.id);
          });
        } else unavailable ??= error instanceof TypeError ? "网络请求失败，请检查网络后重试" : error instanceof Error ? error.message : String(error);
      }
    }
    if (!connected && unavailable !== null) throw new Error(`暂时无法校验 Google Fi 登录状态：${unavailable}`);
    return { connected };
  }

  pending(): PendingLogin | null {
    const value = getSetting(this.svc.db, "browser_login_pending");
    if (!value) return null;
    const pending = JSON.parse(value) as PendingLogin;
    return pending.expiresAt > Date.now() ? pending : null;
  }

  async begin(returnTabId: number | null) {
    if (!this.svc.localActive()) throw new Error("托管模式已暂停本机登录检查");
    const authuser = primaryAccount(this.svc.db)?.authuser ?? null;
    const tab = await this.tabs.open(`https://fi.google.com/account${authuser === null ? "" : `?authuser=${authuser}`}`);
    if (tab.id === undefined) throw new Error("无法打开 Google Fi 登录页面");
    setSetting(this.svc.db, "browser_login_error", null);
    setSetting(this.svc.db, "browser_login_pending", JSON.stringify({ fiTabId: tab.id, returnTabId, expiresAt: Date.now() + 20 * 60_000 }));
    await this.svc.host.persist();
  }

  async updated(tabId: number, url: string) {
    const pending = this.pending();
    if (!this.svc.localActive()) return;
    if (!pending || pending.fiTabId !== tabId || this.checking) return;
    const page = new URL(url);
    if (page.origin !== "https://fi.google.com" || !/^\/account\/?$/.test(page.pathname)) return;
    const authuser = Number(page.searchParams.get("authuser") ?? 0);
    this.checking = true;
    try {
      await this.svc.useAccount(authuser);
      setSetting(this.svc.db, "browser_login_pending", null);
      setSetting(this.svc.db, "browser_login_error", null);
      await this.svc.host.persist();
      await this.tabs.returnTo(pending.returnTabId);
    } catch {
      setSetting(this.svc.db, "browser_login_error", "尚未读到账户用量。请在 Google Fi 完成登录，并切换到你的 Fi 账号；看到用量主页后会自动连接。");
      await this.svc.host.persist();
    } finally { this.checking = false; }
  }
}
