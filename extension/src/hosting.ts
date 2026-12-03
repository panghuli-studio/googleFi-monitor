import { paymentRecords } from "../../server/src/card-payments.ts";
import { Mutex } from "async-mutex";
import type { DB } from "../../server/src/db.ts";
import type { HostingStatus, BrowserHostingState, TelegramHandover, HostedCache } from "../../server/src/hosting-protocol.ts";
import { applyTelegramSettings, parseRelease } from "../../server/src/telegram-handover.ts";
import { readLocale } from "../../server/src/locale-store.ts";
import { readTimeZone } from "../../server/src/time-zone.ts";
import { errorMessage, languageOf, localizedError, render, tr } from "../../server/src/i18n.ts";
import { getSetting, listCards, now, setSetting, telegramEnabled } from "../../server/src/store.ts";
import { RelayHttpError, type TelegramRelay } from "./telegram-relay.ts";

/** The relay client this extension handed its bot to; only that client can take it back. */
const HANDED_OVER = "telegram_handed_over_to";

/** This extension's own bot as the hosting server needs it; null when it has none (no token, or the relay bot). */
export function telegramHandover(db: DB): TelegramHandover | null {
  const token = getSetting(db, "telegram_token");
  if (!token) return null;
  const contacts = db.prepare("SELECT key, name, chat_id, connected_at, tg_id, tg_source, payment_reminder FROM contacts ORDER BY key").all() as { key: string; name: string; chat_id: string | null; connected_at: number | null; tg_id: string | null; tg_source: TelegramHandover["contacts"][number]["telegramSource"]; payment_reminder: number }[];
  return {
    token,
    enabled: telegramEnabled(db),
    offset: Number(getSetting(db, "telegram_offset") ?? 0),
    contacts: contacts.map((c) => ({ key: c.key, name: c.name, chatId: c.chat_id, connectedAt: c.connected_at, telegramUsername: c.tg_id, telegramSource: c.tg_source, paymentReminder: c.payment_reminder === 1 })),
    cards: listCards(db).map((c) => ({ fiDeviceId: c.fiDeviceId, limitGb: c.limitGb, monthlyFeeCents: c.monthlyFeeCents ?? null, payments: paymentRecords(db, c.id), warningPercent: c.warningPercent, alertsEnabled: c.alertsEnabled, contact: c.contact })),
  };
}

export class BrowserHosting {
  private readonly syncLock = new Mutex();
  private readonly db: DB;
  private readonly relay: TelegramRelay;
  private readonly persist: () => Promise<void>;
  private readonly stopLocalTelegram: () => Promise<void>;
  constructor(db: DB, relay: TelegramRelay, persist: () => Promise<void>, stopLocalTelegram: () => Promise<void> = async () => {}) {
    this.db = db; this.relay = relay; this.persist = persist; this.stopLocalTelegram = stopLocalTelegram;
  }

  enabled() { return getSetting(this.db, "browser_hosting_enabled") === "1"; }
  autoSync() { return getSetting(this.db, "browser_hosting_auto_sync") !== "0"; }
  async setAutoSync(on: boolean) {
    setSetting(this.db, "browser_hosting_auto_sync", on ? null : "0");
    await this.persist();
  }
  private connection() { return JSON.stringify([getSetting(this.db, "telegram_relay_url"), getSetting(this.db, "telegram_relay_client")]); }

  state(): BrowserHostingState {
    const matches = getSetting(this.db, "browser_hosting_connection") === this.connection();
    const text = matches ? getSetting(this.db, "browser_hosting_snapshot") : null;
    const connection = this.relay.state();
    return {
      enabled: this.enabled(),
      paired: connection.configured,
      clientId: getSetting(this.db, "telegram_relay_client"),
      backendUrl: connection.relayUrl,
      syncedAt: matches ? Number(getSetting(this.db, "browser_hosting_synced_at")) || null : null,
      autoSync: this.autoSync(),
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
        if (this.enabled() && (data.telegramConfigured === false || (getSetting(this.db, HANDED_OVER) !== getSetting(this.db, "telegram_relay_client") && getSetting(this.db, "telegram_handover_connection") !== connection))) {
          const handover = telegramHandover(this.db);
          if (handover) {
            await this.relay.pauseForHosting();
            // Telegram allows one getUpdates consumer per token: stop locally before the server starts.
            await this.stopLocalTelegram();
            const { held } = await this.relay.call<{ held: boolean }>("/relay/client/telegram", { method: "PUT", body: handover });
            setSetting(this.db, HANDED_OVER, held ? getSetting(this.db, "telegram_relay_client") : null);
            setSetting(this.db, "telegram_handover_connection", connection);
          }
        }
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

  async readManagement<T>(kind: "contacts" | "events"): Promise<HostedCache<T>> {
    const connection = this.connection();
    const key = `browser_hosting_${kind}`;
    const saved = JSON.parse(getSetting(this.db, key) ?? "null") as { connection: string; data: T; syncedAt: number } | null;
    const cache = saved?.connection === connection ? saved : null;
    try {
      const data = await this.relay.call<T>(`/relay/hosting/${kind}`);
      const value = data as { configVersion?: number; contacts?: unknown[]; snapshot?: { version?: number } };
      if (kind === "events" ? !Array.isArray(data) : !value || !Number.isSafeInteger(value.configVersion) || !Array.isArray(value.contacts) || value.snapshot?.version !== 1) throw localizedError(this.db, "extension.hostingIncompatible");
      if (connection !== this.connection()) throw localizedError(this.db, "extension.connectionChanged");
      const syncedAt = now();
      setSetting(this.db, key, JSON.stringify({ connection, data, syncedAt }));
      await this.persist();
      return { data, syncedAt, error: null };
    } catch (error) {
      return { data: connection === this.connection() ? cache?.data ?? null : null, syncedAt: connection === this.connection() ? cache?.syncedAt ?? null : null, error: error instanceof TypeError ? tr(this.db, "extension.hostingUnreachable") : error instanceof Error ? render(languageOf(this.db), errorMessage(error)) : tr(this.db, "extension.syncFailed"), ...(error instanceof RelayHttpError ? { status: error.status } : {}) };
    }
  }

  /**
   * While hosting, the server sends the Telegram messages, so it needs the language and time zone chosen here.
   * A failed push (offline, or a server too old to know the route) stays pending and is retried after the next sync.
   */
  async pushLocale() {
    setSetting(this.db, "locale_push_pending", "1");
    try {
      await this.relay.call("/relay/locale", { method: "PUT", body: readLocale(this.db) });
      // Servers older than the time zone route answer 404; they keep Beijing time and nothing else is affected.
      await this.relay.call("/relay/time-zone", { method: "PUT", body: { timeZone: readTimeZone(this.db) } }).catch((error: unknown) => {
        if (!(error instanceof RelayHttpError && error.status === 404)) throw error;
      });
      setSetting(this.db, "locale_push_pending", null);
    } catch { /* Retried by sync(). */ }
    await this.persist();
  }

  /**
   * Gets the bot back before local Telegram resumes. Any other failure keeps hosting on, so exactly one side receives:
   * 409 means the server no longer holds the bot for this client and 401 that the credential is gone, neither of
   * which another attempt can change.
   */
  private async takeBotBack() {
    const client = getSetting(this.db, HANDED_OVER);
    if (!client || client !== getSetting(this.db, "telegram_relay_client")) return;
    let release = null;
    try {
      release = parseRelease(await this.relay.call("/relay/client/telegram", { method: "DELETE" }));
      if (!release) throw localizedError(this.db, "extension.hostingIncompatible");
    } catch (error) {
      if (error instanceof TypeError) throw localizedError(this.db, "extension.hostingUnreachable");
      if (!(error instanceof RelayHttpError && (error.status === 409 || error.status === 401))) throw error;
    }
    this.db.transaction(() => {
      if (release) {
        applyTelegramSettings(this.db, release, { mirror: true });
        setSetting(this.db, "telegram_offset", String(Math.max(Number(getSetting(this.db, "telegram_offset") ?? 0), release.offset)));
        setSetting(this.db, "telegram_enabled", release.enabled ? "1" : "0");
      }
      setSetting(this.db, HANDED_OVER, null);
    })();
    await this.persist();
  }

  async setEnabled(on: boolean) {
    const previous = this.enabled();
    if (!on && previous) await this.takeBotBack();
    setSetting(this.db, "browser_hosting_enabled", on ? "1" : null);
    if (!on) setSetting(this.db, "telegram_handover_connection", null);
    if (on) {
      try {
        await this.sync();
        if (!telegramHandover(this.db)) await this.relay.pauseForHosting();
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
