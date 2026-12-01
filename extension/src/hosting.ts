import { Mutex } from "async-mutex";
import type { DB } from "../../server/src/db.ts";
import type { HostingStatus, BrowserHostingState } from "../../server/src/hosting-protocol.ts";
import { readLocale } from "../../server/src/locale-store.ts";
import { errorMessage, languageOf, localizedError, render, tr } from "../../server/src/i18n.ts";
import { getSetting, now, setSetting } from "../../server/src/store.ts";
import type { TelegramRelay } from "./telegram-relay.ts";

export class BrowserHosting {
  private readonly syncLock = new Mutex();
  private readonly db: DB;
  private readonly relay: TelegramRelay;
  private readonly persist: () => Promise<void>;
  constructor(db: DB, relay: TelegramRelay, persist: () => Promise<void>) {
    this.db = db; this.relay = relay; this.persist = persist;
  }

  enabled() { return getSetting(this.db, "browser_hosting_enabled") === "1"; }
  private connection() { return JSON.stringify([getSetting(this.db, "telegram_relay_url"), getSetting(this.db, "telegram_relay_client")]); }

  state(): BrowserHostingState {
    const matches = getSetting(this.db, "browser_hosting_connection") === this.connection();
    const text = matches ? getSetting(this.db, "browser_hosting_snapshot") : null;
    const connection = this.relay.state();
    return {
      enabled: this.enabled(),
      paired: connection.configured,
      backendUrl: connection.relayUrl,
      syncedAt: matches ? Number(getSetting(this.db, "browser_hosting_synced_at")) || null : null,
      error: matches ? getSetting(this.db, "browser_hosting_error") : this.enabled() ? tr(this.db, "extension.connectionChanged") : null,
      snapshot: text ? JSON.parse(text) as HostingStatus : null,
    };
  }

  async sync() {
    return this.syncLock.runExclusive(async () => {
      const connection = this.connection();
      try {
        const data = await this.relay.call<HostingStatus>("/relay/hosting");
        if (data.version !== 1 || data.enabled !== true || !Array.isArray(data.accounts) || !Array.isArray(data.cards) || !Number.isFinite(data.now) || !Number.isFinite(data.intervalHours) || !Number.isFinite(data.timeoutMinutes) || data.cards.some((c) => !Number.isInteger(c.accountIndex)) || data.accounts.some((a) => !Array.isArray(a.daily))) throw localizedError(this.db, "extension.hostingIncompatible");
        if (connection !== this.connection()) throw localizedError(this.db, "extension.connectionChanged");
        setSetting(this.db, "browser_hosting_connection", connection);
        setSetting(this.db, "browser_hosting_snapshot", JSON.stringify(data));
        setSetting(this.db, "browser_hosting_synced_at", String(now()));
        setSetting(this.db, "browser_hosting_error", null);
        await this.persist();
        if (getSetting(this.db, "locale_push_pending")) await this.pushLocale();
        return data;
      } catch (error) {
        if (connection === this.connection()) setSetting(this.db, "browser_hosting_error", error instanceof TypeError ? tr(this.db, "extension.hostingUnreachable") : error instanceof Error ? render(languageOf(this.db), errorMessage(error)) : tr(this.db, "extension.syncFailed"));
        await this.persist();
        throw error;
      }
    });
  }

  /**
   * While hosting, the server sends the Telegram messages, so it needs the language chosen here.
   * A failed push (offline, or a server too old to know the route) stays pending and is retried after the next sync.
   */
  async pushLocale() {
    setSetting(this.db, "locale_push_pending", "1");
    try {
      await this.relay.call("/relay/locale", { method: "PUT", body: readLocale(this.db) });
      setSetting(this.db, "locale_push_pending", null);
    } catch { /* Retried by sync(). */ }
    await this.persist();
  }

  async setEnabled(on: boolean) {
    const previous = this.enabled();
    setSetting(this.db, "browser_hosting_enabled", on ? "1" : null);
    if (on) {
      try {
        await this.sync();
        await this.relay.pauseForHosting();
        await this.pushLocale();
      } catch (error) {
        setSetting(this.db, "browser_hosting_enabled", previous ? "1" : null);
        await this.persist();
        throw error;
      }
    }
    setSetting(this.db, "browser_login_pending", null);
    await this.persist();
    return this.state();
  }
}
