import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { TelegramBridge } from "../../server/src/api-core.ts";
import type { DB } from "../../server/src/db.ts";
import { usageText } from "../../server/src/bot.ts";
import { DeliveryError, type Sender } from "../../server/src/notifier.ts";
import { getSetting, listCards, loadConfig, now, setSetting } from "../../server/src/store.ts";

import type { RelayState, RelayPairResponse, RelayMessageResult, RelayMessageState, RelaySnapshot } from "../../server/src/relay-protocol.ts";

class RelayHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export function relayOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error("请输入网页版的 HTTPS 首页地址");
  return url.origin;
}

export class TelegramRelay implements TelegramBridge {
  private syncing: Promise<void> | null = null;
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

  private async call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const url = getSetting(this.db, "telegram_relay_url");
    const token = getSetting(this.db, "telegram_relay_token");
    if (!url || !token) throw new Error("请先连接网页版后台");
    const response = await this.request(`${url}${path}`, { method: init.method ?? "GET", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    const data = await response.json().catch(() => { throw new Error("后台返回的内容无法识别，请确认网页版地址"); }) as { error?: string };
    if (!response.ok) throw new RelayHttpError(response.status, data.error ?? `后台返回 HTTP ${response.status}`);
    return data as T;
  }

  async pair(value: string, code: string) {
    const url = relayOrigin(value);
    const response = await this.request(`${url}/relay/pair`, { method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ code: code.trim(), name: "Chrome 插件" }) });
    const data = await response.json().catch(() => { throw new Error("后台返回的内容无法识别，请确认网页版地址"); }) as RelayPairResponse & { error?: string };
    if (!response.ok) throw new Error(data.error ?? "无法连接后台，请重新生成配对码");
    if (!data.clientId || !data.token || !data.botUsername) throw new Error("后台返回的连接信息不完整");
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
      setSetting(this.db, "telegram_bot_username", data.botUsername);
      setSetting(this.db, "telegram_token", null);
      setSetting(this.db, "telegram_offset", null);
      setSetting(this.db, "telegram_relay_state", null);
      this.db.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL").run();
      this.db.prepare("DELETE FROM invites").run();
      this.db.prepare("UPDATE outbox SET status = 'cancelled', last_error = '后台连接已变更' WHERE status = 'pending'").run();
    })();
    await this.persist();
    await this.sync();
    setSetting(this.db, "telegram_error", null);
    await this.persist();
    return { cleanupWarning };
  }

  sync(): Promise<void> {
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
        for (const contact of state.contacts) this.db.prepare("UPDATE contacts SET chat_id = ?, connected_at = ? WHERE key = ?").run(contact.chatId, contact.connectedAt, contact.key);
      })();
      await this.persist();
    } while (JSON.stringify(snapshot) !== JSON.stringify(this.snapshot()));
  }

  async invite(key: string) {
    await this.sync();
    const invite = await this.call<{ contactKey: string; link: string; expiresAt: number }>("/relay/invites", { method: "POST", body: { contactKey: key } });
    await this.sync();
    return { contactKey: invite.contactKey, link: invite.link, expiresAt: invite.expiresAt };
  }
}
