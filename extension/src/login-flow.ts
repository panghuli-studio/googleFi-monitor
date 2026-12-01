import { ACCOUNTS_REMOVED } from "../../server/src/account-delete.ts";
import { getSetting, listAccounts, primaryAccount, setLoginOk, setSetting } from "../../server/src/store.ts";
import { LoginRequiredError } from "../../server/src/parser.ts";
import { errorMessage, languageOf, localizedError, render, tr } from "../../server/src/i18n.ts";
import type { BrowserMonitor } from "./service.ts";

const FIRST_USE_ACCOUNTS = 5;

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
    if (this.svc.hosting.enabled()) return this.svc.collectNow().then(() => ({ connected: true }));
    if (!this.detection) this.detection = this.detectExisting(urls).finally(() => { this.detection = null; });
    return this.detection;
  }

  private async detectExisting(urls: string[]) {
    if (!this.svc.localActive()) return { connected: false };
    const accounts = listAccounts(this.svc.db);
    if (!accounts.length && getSetting(this.svc.db, ACCOUNTS_REMOVED)) return { connected: false };
    const stored = accounts.length > 0 && Boolean(getSetting(this.svc.db, "storage_state"));
    // A stored failure is only a memory: re-read it now instead of waiting until the account is due again.
    const doubtful = accounts.filter((account) => account.loginOk !== true && account.refreshIntervalMinutes !== 0);
    if (stored && !doubtful.length) {
      const result = await this.svc.collectAutomatic(undefined, { waitForDelivery: false });
      if (!result.ok) {
        if (listAccounts(this.svc.db).every((account) => account.loginOk === false)) return { connected: false };
        throw localizedError(this.svc.db, "extension.checkLoginRetry", { reason: result.error ?? "" });
      }
      return { connected: listAccounts(this.svc.db).some((account) => account.loginOk === true) };
    }
    const candidates = new Set<number>();
    // Tabs are ignored for a stored account so that re-checking it never adds another one.
    for (const value of stored ? [] : urls) {
      const url = new URL(value);
      if (url.origin !== "https://fi.google.com" || !/^\/account\/?$/.test(url.pathname)) continue;
      const authuser = Number(url.searchParams.get("authuser") ?? 0);
      if (Number.isInteger(authuser) && authuser >= 0 && authuser <= 99) candidates.add(authuser);
    }
    for (const account of stored ? doubtful : accounts) if (account.authuser !== null && account.refreshIntervalMinutes !== 0) candidates.add(account.authuser);
    for (const account of accounts) if (account.refreshIntervalMinutes === 0 && account.authuser !== null) candidates.delete(account.authuser);
    if (accounts.length && !candidates.size) return { connected: false };
    let connected = false;
    let unavailable: string | null = null;
    const read = async (authuser: number) => {
      try {
        await this.svc.useAccount(authuser);
        connected = true;
        return "connected" as const;
      } catch (error) {
        if (error instanceof LoginRequiredError) {
          await this.svc.exclusive(async () => {
            for (const account of accounts) if (account.authuser === authuser) setLoginOk(this.svc.db, false, account.id);
          });
          return "signed-out" as const;
        }
        unavailable ??= error instanceof TypeError ? tr(this.svc.db, "extension.networkFailed") : render(languageOf(this.svc.db), errorMessage(error));
        return error instanceof TypeError ? "offline" as const : "unreadable" as const;
      }
    };
    for (const authuser of candidates) await read(authuser);
    // On first use the Fi account may not be the browser's first Google account.
    if (!accounts.length && !connected) {
      for (let authuser = 0; authuser < FIRST_USE_ACCOUNTS; authuser++) {
        if (candidates.has(authuser)) continue;
        const result = await read(authuser);
        if (result !== "unreadable") break;
      }
    }
    if (!connected && unavailable !== null) throw localizedError(this.svc.db, "extension.checkLogin", { reason: unavailable });
    return { connected };
  }

  pending(): PendingLogin | null {
    const value = getSetting(this.svc.db, "browser_login_pending");
    if (!value) return null;
    const pending = JSON.parse(value) as PendingLogin;
    return pending.expiresAt > Date.now() ? pending : null;
  }

  async begin(returnTabId: number | null) {
    if (this.svc.hosting.enabled()) throw localizedError(this.svc.db, "extension.hostedLogin");
    const authuser = primaryAccount(this.svc.db)?.authuser ?? null;
    const tab = await this.tabs.open(`https://fi.google.com/account${authuser === null ? "" : `?authuser=${authuser}`}`);
    if (tab.id === undefined) throw localizedError(this.svc.db, "extension.openLoginFailed");
    setSetting(this.svc.db, "browser_login_error", null);
    setSetting(this.svc.db, "browser_login_pending", JSON.stringify({ fiTabId: tab.id, returnTabId, expiresAt: Date.now() + 20 * 60_000 }));
    await this.svc.host.persist();
  }

  async updated(tabId: number, url: string) {
    if (this.svc.hosting.enabled()) return;
    const pending = this.pending();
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
      setSetting(this.svc.db, "browser_login_error", tr(this.svc.db, "extension.loginNotRead"));
      await this.svc.host.persist();
    } finally { this.checking = false; }
  }
}
