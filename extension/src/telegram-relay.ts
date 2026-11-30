import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { TelegramBridge } from "../../server/src/api-core.ts";
import type { DB } from "../../server/src/db.ts";
import { usageText } from "../../server/src/bot.ts";
import { DeliveryError, type Sender } from "../../server/src/notifier.ts";
import { getSetting, listCards, loadConfig, now, setSetting } from "../../server/src/store.ts";

import { privateHost } from "../../server/src/private-host.ts";
import type { RelayState, RelayPairResponse, RelayMessageResult, RelayMessageState, RelaySnapshot } from "../../server/src/relay-protocol.ts";

class RelayHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export const BAD_ADDRESS = "请填 https:// 开头的地址，内网地址可以用 http://";
const NOT_A_SERVER = "这个地址不是 Usage Monitor for Google Fi™ 服务器，或版本过旧";

export function relayOrigin(value: string): string {
  const url = new URL(value);
  const secure = url.protocol === "https:" || (url.protocol === "http:" && privateHost(url.hostname));
  if (!secure || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error(BAD_ADDRESS);
  return url.origin;
}

const OWNER_INVITE = "telegram_relay_main_invite";
const DEVICE_PAIR = "hosting_pair_request";

interface DevicePair { origin: string; id: string; deviceSecret: string; code: string; expiresAt: number; intervalSeconds: number; verificationUrl: string }

interface OwnerInvite { link: string; expiresAt: number; clientId: string; contactKey: string }

export class TelegramRelay implements TelegramBridge {
  private syncing: Promise<void> | null = null;
  private devicePolling: ReturnType<TelegramRelay["pollOnce"]> | null = null;
  private readonly ownerRequests = new Map<string, Promise<{ contactKey: string; link: string; expiresAt: number }>>();
  readonly sender: Sender;

  private readonly db: DB;
  private readonly persist: () => Promise<void>;
  private readonly request: typeof fetch;

  constructor(db: DB, persist: () => Promise<void>, request?: typeof fetch) {
    this.db = db;
    this.persist = persist;
    this.request = request ?? ((input, init) => fetch(input, init));
    this.sender = { requiresToken: false, send: async (_token, _chatId, text, dedupKey, contactKey) => {
      if (!contactKey) throw new Error("通知缺少联系人信息");
      await this.sync();
      if (dedupKey) {
        try {
          const state = await this.call<RelayMessageState>(`/relay/messages?dedupKey=${encodeURIComponent(dedupKey)}`);
          return this.deliveryResult(state.status);
        } catch (error) {
          if (!(error instanceof RelayHttpError) || error.status !== 404) throw error;
        }
      }
      const result = await this.call<RelayMessageResult>("/relay/messages", { method: "POST", body: { contactKey, text, dedupKey: dedupKey ?? crypto.randomUUID() } });
      return this.deliveryResult(result.status);
    } };
  }

  private deliveryResult(status: RelayMessageState["status"]): void | "queued" {
    if (status === "sent") return;
    if (status === "queued") return "queued";
    if (status === "failed") throw new DeliveryError("failed", "后台未能发送这条 Telegram 提醒，请检查联系人连接状态");
    if (status === "cancelled") throw new DeliveryError("cancelled", "接收目标已变更，后台已取消这条提醒");
    throw new Error("后台返回的发送状态无法识别");
  }

  state() {
    return { configured: Boolean(getSetting(this.db, "telegram_relay_token")), last4: null, botUsername: getSetting(this.db, "telegram_bot_username"), relayUrl: getSetting(this.db, "telegram_relay_url"), error: getSetting(this.db, "telegram_error"), cleanupWarning: getSetting(this.db, "telegram_relay_cleanup_warning") };
  }

  inviteStatus(key: string) {
    const state = this.savedState();
    const contact = state?.contacts.find((c) => c.key === key);
    return { pending: Boolean(contact?.invitePending && (contact.inviteExpiresAt ?? 0) > now()), expiresAt: contact?.inviteExpiresAt ?? null };
  }

  private savedState(): RelayState | null {
    const text = getSetting(this.db, "telegram_relay_state");
    return text ? JSON.parse(text) as RelayState : null;
  }

  async call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const url = getSetting(this.db, "telegram_relay_url");
    const token = getSetting(this.db, "telegram_relay_token");
    if (!url || !token) throw new Error("请先连接网页版后台");
    const response = await this.request(`${url}${path}`, { method: init.method ?? "GET", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    const data = await response.json().catch(() => { throw new Error("后台返回的内容无法识别，请确认网页版地址"); }) as { error?: string };
    if (!response.ok) {
      if (response.status === 401) { setSetting(this.db, OWNER_INVITE, null); await this.persist(); }
      throw new RelayHttpError(response.status, data.error ?? `后台返回 HTTP ${response.status}`);
    }
    return data as T;
  }

  /** `telegram: false` is the hosting connection: it must not touch the standalone bot token, bindings or queue. */
  async pair(value: string, code: string, options: { telegram?: boolean } = {}) {
    const telegram = options.telegram !== false;
    const url = relayOrigin(value);
    const response = await this.request(`${url}/relay/pair`, { method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ code: code.trim(), name: "Chrome 插件" }) });
    const data = await response.json().catch(() => { throw new Error("后台返回的内容无法识别，请确认网页版地址"); }) as RelayPairResponse & { error?: string };
    if (!response.ok) throw new Error(data.error ?? "无法连接后台，请重新生成配对码");
    if (!data.clientId || !data.token || (telegram && !data.botUsername)) throw new Error("后台返回的连接信息不完整");
    return this.adopt(url, data, telegram);
  }

  /** Hosting pairing confirmed on the website: the device secret never leaves this extension, the user only compares the four-digit code. */
  async startDevicePair(value: string, label = "Chrome 插件") {
    const origin = relayOrigin(value);
    const options = { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15_000) } as const;
    const info = await this.request(`${origin}/relay/info`, options).catch(() => { throw new Error("连不上这个地址"); });
    const server = await info.json().catch(() => null) as { app?: string; devicePairing?: number } | null;
    if (!info.ok || server?.app !== "googlefi-monitor" || server.devicePairing !== 1) throw new Error(NOT_A_SERVER);
    const response = await this.request(`${origin}/relay/pair/start`, { ...options, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label }) });
    const data = await response.json().catch(() => { throw new Error(NOT_A_SERVER); }) as Partial<DevicePair> & { error?: string };
    if (!response.ok) throw new Error(data.error ?? "无法发起连接，请稍后重试");
    if (typeof data.id !== "string" || typeof data.deviceSecret !== "string" || !/^\d{4}$/.test(data.code ?? "") || !Number.isFinite(data.expiresAt) || !Number.isFinite(data.intervalSeconds) || typeof data.verificationUrl !== "string") throw new Error(NOT_A_SERVER);
    // The page the user confirms on must be the server they typed, not wherever the response points.
    if (!data.verificationUrl.startsWith(`${origin}/#/pair?id=`)) throw new Error("服务器的 PUBLIC_URL 和填写的地址不一致");
    const pending: DevicePair = { origin, id: data.id, deviceSecret: data.deviceSecret, code: data.code!, expiresAt: data.expiresAt!, intervalSeconds: data.intervalSeconds!, verificationUrl: data.verificationUrl };
    setSetting(this.db, DEVICE_PAIR, JSON.stringify(pending));
    await this.persist();
    return { code: pending.code, verificationUrl: pending.verificationUrl, expiresAt: pending.expiresAt, intervalSeconds: pending.intervalSeconds };
  }

  async cancelDevicePair() {
    if (getSetting(this.db, DEVICE_PAIR) === null) return;
    setSetting(this.db, DEVICE_PAIR, null);
    await this.persist();
  }

  /** One poll. `approved` hands over the credential exactly once and stores it; every other final status clears the request. */
  pollDevicePair(): Promise<{ status: "pending"; intervalSeconds: number } | { status: "approved" | "denied" | "expired"; cleanupWarning?: string | null }> {
    this.devicePolling ??= this.pollOnce().finally(() => { this.devicePolling = null; });
    return this.devicePolling;
  }

  private async pollOnce() {
    const text = getSetting(this.db, DEVICE_PAIR);
    if (!text) throw new Error("没有进行中的连接请求");
    const pending = JSON.parse(text) as DevicePair;
    const finish = async <T,>(result: T) => { setSetting(this.db, DEVICE_PAIR, null); await this.persist(); return result; };
    if (pending.expiresAt * 1000 <= Date.now()) return finish({ status: "expired" as const });
    const response = await this.request(`${pending.origin}/relay/pair/${pending.id}`, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { authorization: `Device ${pending.deviceSecret}` } });
    const data = await response.json().catch(() => { throw new Error("后台返回的内容无法识别，请稍后重试"); }) as { status?: string; token?: string; clientId?: string; intervalSeconds?: number; error?: string };
    if (response.status === 404) return finish({ status: "expired" as const });
    if (!response.ok) throw new Error(data.error ?? `后台返回 HTTP ${response.status}`);
    if (data.status === "pending") return { status: "pending" as const, intervalSeconds: data.intervalSeconds ?? pending.intervalSeconds };
    if (data.status === "denied" || data.status === "expired") return finish({ status: data.status as "denied" | "expired" });
    if (data.status !== "approved" || !data.token || !data.clientId) throw new Error("后台返回的连接信息不完整");
    const { cleanupWarning } = await this.adopt(pending.origin, { clientId: data.clientId, token: data.token }, false);
    return finish({ status: "approved" as const, cleanupWarning });
  }

  private async adopt(url: string, data: { clientId: string; token: string; botUsername?: string }, telegram: boolean) {
    await this.syncing?.catch(() => undefined);
    const oldUrl = getSetting(this.db, "telegram_relay_url");
    const oldToken = getSetting(this.db, "telegram_relay_token");
    let cleanupWarning = getSetting(this.db, "telegram_relay_cleanup_warning");
    if (oldUrl && oldToken) {
      try {
        const revoked = await this.request(`${oldUrl}/relay/client`, { method: "DELETE", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${oldToken}` } });
        const confirmation = await revoked.json() as { ok?: boolean };
        if (!revoked.ok || confirmation.ok !== true) throw new Error("旧连接未撤销");
      } catch {
        const warning = `旧后台 ${oldUrl} 的连接尚未撤销。请在原后台解除旧插件连接，避免机器人继续显示旧数据。`;
        cleanupWarning = cleanupWarning ? `${cleanupWarning}\n${warning}` : warning;
      }
    }
    this.db.transaction(() => {
      setSetting(this.db, "telegram_relay_cleanup_warning", cleanupWarning);
      setSetting(this.db, "telegram_relay_url", url);
      setSetting(this.db, "telegram_relay_token", data.token);
      setSetting(this.db, "telegram_relay_client", data.clientId);
      if (!telegram) return;
      setSetting(this.db, "telegram_bot_username", data.botUsername ?? null);
      setSetting(this.db, "telegram_token", null);
      setSetting(this.db, "telegram_offset", null);
      setSetting(this.db, "telegram_relay_state", null);
      setSetting(this.db, OWNER_INVITE, null);
      this.db.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL").run();
      this.db.prepare("DELETE FROM invites").run();
      this.db.prepare("UPDATE outbox SET status = 'cancelled', last_error = '后台连接已变更' WHERE status = 'pending'").run();
    })();
    await this.persist();
    if (telegram) {
      await this.sync();
      setSetting(this.db, "telegram_error", null);
      await this.persist();
    }
    return { cleanupWarning };
  }

  async pauseForHosting() {
    await this.syncing;
    await this.call("/relay/client/hosting", { method: "PUT", body: { enabled: true } });
  }

  sync(): Promise<void> {
    if (getSetting(this.db, "browser_hosting_enabled") === "1") return Promise.resolve();
    if (!this.state().configured) return Promise.resolve();
    this.syncing ??= this.synchronize().finally(() => { this.syncing = null; });
    return this.syncing;
  }

  private snapshot(): RelaySnapshot {
    const cfg = loadConfig(this.db);
    const cards = listCards(this.db);
    return { contacts: cfg.contacts.map((c) => {
      const accounts = new Set(cards.filter((card) => card.role === "main" && card.contact === c.key).map((card) => card.accountId));
      const visible = new Set(cards.filter((card) => accounts.has(card.accountId) || card.contact === c.key).map((card) => card.id));
      const scopeKey = bytesToHex(sha256(new TextEncoder().encode(JSON.stringify([...visible].sort()))));
      return { key: c.key, name: c.name, isMain: cfg.adminContacts.includes(c.key), scopeKey, usageText: usageText(this.db, visible) };
    }) };
  }

  private async synchronize() {
    let snapshot: RelaySnapshot;
    do {
      snapshot = this.snapshot();
      const state = await this.call<RelayState>("/relay/snapshot", { method: "PUT", body: snapshot });
      this.db.transaction(() => {
        setSetting(this.db, "telegram_relay_state", JSON.stringify(state));
        setSetting(this.db, "telegram_bot_username", state.botUsername);
        for (const contact of state.contacts) {
          this.db.prepare("UPDATE contacts SET chat_id = ?, connected_at = ? WHERE key = ?").run(contact.chatId, contact.connectedAt, contact.key);
          if (contact.telegramUsername) this.db.prepare("UPDATE contacts SET tg_id = ?, tg_source = 'verified' WHERE key = ?").run(contact.telegramUsername, contact.key);
        }
        if (!this.reusableOwnerInvite()) setSetting(this.db, OWNER_INVITE, null);
      })();
      await this.persist();
    } while (getSetting(this.db, "browser_hosting_enabled") !== "1" && JSON.stringify(snapshot) !== JSON.stringify(this.snapshot()));
  }

  /** The saved owner link, only while it can still bind: same client, still the main contact, unexpired, unbound and pending at the backend. */
  private reusableOwnerInvite(key?: string): OwnerInvite | null {
    const text = getSetting(this.db, OWNER_INVITE);
    if (!text) return null;
    const saved = JSON.parse(text) as OwnerInvite;
    if (key !== undefined && saved.contactKey !== key) return null;
    if (saved.clientId !== getSetting(this.db, "telegram_relay_client") || saved.expiresAt <= now()) return null;
    if (!loadConfig(this.db).adminContacts.includes(saved.contactKey)) return null;
    const contact = this.savedState()?.contacts.find((c) => c.key === saved.contactKey);
    return contact && !contact.chatId && contact.invitePending ? saved : null;
  }

  private async issue(key: string) {
    await this.sync();
    const invite = await this.call<{ contactKey: string; link: string; expiresAt: number }>("/relay/invites", { method: "POST", body: { contactKey: key } });
    await this.sync();
    return { contactKey: invite.contactKey, link: invite.link, expiresAt: invite.expiresAt };
  }

  /** The main contact's link is reused while valid, because opening a new one invalidates the previous link the user may already have open. */
  invite(key: string) {
    if (!loadConfig(this.db).adminContacts.includes(key)) return this.issue(key);
    let request = this.ownerRequests.get(key);
    if (!request) {
      request = (async () => {
        await this.sync();
        const saved = this.reusableOwnerInvite(key);
        if (saved) return { contactKey: key, link: saved.link, expiresAt: saved.expiresAt };
        const invite = await this.issue(key);
        setSetting(this.db, OWNER_INVITE, JSON.stringify({ ...invite, clientId: getSetting(this.db, "telegram_relay_client") ?? "" } satisfies OwnerInvite));
        await this.persist();
        return invite;
      })().finally(() => this.ownerRequests.delete(key));
      this.ownerRequests.set(key, request);
    }
    return request;
  }
}
