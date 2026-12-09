import { Api, GrammyError, HttpError } from "grammy";
import { Mutex } from "async-mutex";
import type { TelegramBridge } from "../../server/src/api-core.ts";
import { commandPlan, handleIncomingMessage, isConnectedReply, splitMessage } from "../../server/src/bot.ts";
import { inviteStatus, issueInvite } from "../../server/src/contacts.ts";
import type { DB } from "../../server/src/db.ts";
import { languageOf, localizedError, msg, render, tr, type Params } from "../../server/src/i18n.ts";
import type { Language } from "../../server/src/locale.ts";
import { DeliveryError, classifyError, type Sender } from "../../server/src/notifier.ts";
import { getSetting, now, setSetting, telegramEnabled } from "../../server/src/store.ts";

export function telegramErrorText(err: unknown, language: Language = "zh"): string {
  const t = (code: string, params?: Params) => render(language, msg(code, params));
  if (err instanceof GrammyError) {
    if (err.error_code === 409) return t("extension.telegramConflict");
    if (err.error_code === 401) return t("extension.tokenRevoked");
    return t("extension.telegramError", { description: err.description });
  }
  if (err instanceof HttpError) return t("extension.telegramOffline");
  return t("extension.telegramFailed");
}

interface Reply { update_id: number; chat_id: string; text: string; command_text: string; next_part: number; attempts: number }

export class DirectTelegram implements TelegramBridge {
  readonly sender: Sender;
  private readonly db: DB;
  private readonly persist: () => Promise<void>;
  private readonly active: () => boolean;
  private readonly lock: Mutex;
  private readonly polling = new Mutex();
  private readonly api: (token: string, timeoutSeconds?: number) => Api;

  constructor(db: DB, persist: () => Promise<void>, active: () => boolean, lock: Mutex, request?: typeof fetch) {
    this.db = db;
    this.persist = persist;
    this.active = active;
    this.lock = lock;
    this.api = (token, timeoutSeconds = 15) => new Api(token, { timeoutSeconds, ...(request ? { fetch: request } : {}) });
    this.sender = { send: async (token, chatId, text) => {
      if (!this.active() || !telegramEnabled(db)) throw new DeliveryError("cancelled", tr(db, "extension.localStopped"));
      if (!token || token !== getSetting(db, "telegram_token")) throw new DeliveryError("cancelled", tr(db, "extension.botChanged"));
      await this.api(token).sendMessage(chatId, text);
    } };
  }

  state() {
    const token = getSetting(this.db, "telegram_token");
    return { transport: "direct" as const, configured: Boolean(token), last4: token ? token.slice(-4) : null, botUsername: getSetting(this.db, "telegram_bot_username"), relayUrl: null, error: getSetting(this.db, "telegram_error"), cleanupWarning: null };
  }

  inviteStatus(key: string) { return inviteStatus(this.db, key); }

  async invite(key: string) {
    if (!getSetting(this.db, "telegram_bot_username")) throw localizedError(this.db, "extension.ownBotFirst");
    const invite = issueInvite(this.db, key);
    if (!invite.link) throw localizedError(this.db, "extension.ownBotFirst");
    return { contactKey: key, link: invite.link, expiresAt: invite.expiresAt };
  }

  async configure(token: string) {
    return this.lock.runExclusive(async () => {
      if (!this.active()) throw localizedError(this.db, "extension.botOnServer");
      let me;
      try { me = await this.api(token).getMe(); }
      catch (error) { throw new Error(telegramErrorText(error, languageOf(this.db)), { cause: error }); }
      if (!me.username) throw localizedError(this.db, "error.noBotUsername");
      const username = me.username;
      this.db.transaction(() => {
        if (token !== getSetting(this.db, "telegram_token")) {
          this.db.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL, tg_id = CASE WHEN tg_source = 'verified' THEN NULL ELSE tg_id END, tg_source = CASE WHEN tg_source = 'verified' THEN NULL ELSE tg_source END").run();
          this.db.prepare("DELETE FROM invites").run();
          this.db.prepare("UPDATE outbox SET status = 'cancelled', last_error = ? WHERE status = 'pending'").run(tr(this.db, "extension.botReplaced"));
          this.db.prepare("DELETE FROM telegram_replies").run();
          setSetting(this.db, "telegram_offset", null);
          setSetting(this.db, "bot_command_chats", null);
          setSetting(this.db, "telegram_command_plan", null);
        }
        setSetting(this.db, "telegram_token", token);
        setSetting(this.db, "telegram_bot_username", username);
        setSetting(this.db, "telegram_error", null);
      })();
      await this.persist();
      return { botUsername: username, last4: token.slice(-4) };
    });
  }

  private token() { return this.active() && telegramEnabled(this.db) ? getSetting(this.db, "telegram_token") : null; }

  /**
   * `wait` is the long-poll timeout in seconds. A call without it never queues behind a running poll: Telegram allows
   * one getUpdates consumer per token, and the running poll delivers the same updates.
   * The poll itself runs outside the monitor lock so a held request never blocks collection.
   */
  async sync({ wait = 0, signal }: { wait?: number; signal?: AbortSignal } = {}): Promise<number> {
    if (!this.token() || (!wait && this.polling.isLocked())) return 0;
    return this.polling.runExclusive(async () => {
      const token = this.token();
      if (!token) return 0;
      // Chrome stops an extension service worker whose fetch response takes over 30 s, so the request gives up first.
      const updates = await this.api(token, wait ? wait + 4 : undefined).getUpdates({ offset: Number(getSetting(this.db, "telegram_offset") ?? 0), timeout: wait, limit: 100, allowed_updates: ["message"] }, signal as Parameters<Api["getUpdates"]>[1]);
      await this.lock.runExclusive(async () => {
        if (this.token() !== token) return;
        const api = this.api(token);
        const groups = new Set<number>();
        this.db.transaction(() => {
          let offset = Number(getSetting(this.db, "telegram_offset") ?? 0);
          for (const update of updates) {
            if (update.update_id < offset) continue;
            const message = update.message;
            if (message?.chat.type === "group" || message?.chat.type === "supergroup") groups.add(message.chat.id);
            if (message?.chat.type === "private" && message.text && !this.db.prepare("SELECT 1 FROM telegram_replies WHERE update_id = ?").get(update.update_id)) {
              const reply = handleIncomingMessage(this.db, String(message.chat.id), message.text, now(), message.from?.username);
              this.db.prepare("INSERT INTO telegram_replies (update_id, chat_id, text, command_text) VALUES (?, ?, ?, ?)").run(update.update_id, String(message.chat.id), reply, message.text);
            }
            offset = update.update_id + 1;
          }
          setSetting(this.db, "telegram_offset", String(offset));
        })();
        // Telegram acknowledges the offset on the next poll; persist bindings and replies first.
        await this.persist();
        for (const chat of groups) await api.leaveChat(chat);
        await this.flushReplies(api);
        await this.commands(api);
      });
      return updates.length;
    });
  }

  async syncCommands() {
    await this.lock.runExclusive(async () => {
      const token = this.token();
      if (token) await this.commands(this.api(token));
    });
  }

  private async commands(api: Api) {
    if (!this.token()) return;
    const { set, reset } = commandPlan(this.db);
    const plan = JSON.stringify([...set]);
    if (plan === getSetting(this.db, "telegram_command_plan") && !reset.length) return;
    await api.deleteMyCommands();
    for (const [chat, cmds] of set) {
      if (!this.token()) return;
      await api.setMyCommands(cmds, { scope: { type: "chat", chat_id: Number(chat) } });
    }
    for (const chat of reset) {
      if (!this.token()) return;
      await api.deleteMyCommands({ scope: { type: "chat", chat_id: Number(chat) } });
    }
    setSetting(this.db, "bot_command_chats", JSON.stringify([...set.keys()]));
    setSetting(this.db, "telegram_command_plan", plan);
    await this.persist();
  }

  private async flushReplies(api: Api) {
    const rows = this.db.prepare("SELECT * FROM telegram_replies WHERE sent = 0 AND next_attempt_at <= ? ORDER BY update_id LIMIT 100").all(now()) as Reply[];
    for (const row of rows) {
      if (!this.token()) return;
      const start = /^\/start(?:@\w+)?(?:\s|$)/i.test(row.command_text.trim());
      // Replaying /remind on a retry could undo a later /remind; it already ran when received.
      const ran = start || /^\/remind(?:@\w+)?(?:\s|$)/i.test(row.command_text.trim());
      let text = row.text;
      if (!ran) text = handleIncomingMessage(this.db, row.chat_id, row.command_text);
      else if (start && isConnectedReply(text) && !this.db.prepare("SELECT 1 FROM contacts WHERE chat_id = ?").get(row.chat_id)) {
        this.db.prepare("UPDATE telegram_replies SET sent = 2 WHERE update_id = ?").run(row.update_id);
        await this.persist();
        continue;
      }
      if (text !== row.text) { row.next_part = 0; this.db.prepare("UPDATE telegram_replies SET text = ?, next_part = 0 WHERE update_id = ?").run(text, row.update_id); }
      try {
        const parts = splitMessage(text);
        for (let part = row.next_part; part < parts.length; part++) {
          if (!this.token()) return;
          await api.sendMessage(row.chat_id, parts[part], /^\/usage(?:@\w+)?(?:\s|$)/i.test(row.command_text.trim()) ? { entities: [{ type: "pre", offset: 0, length: parts[part].length }] } : {});
          this.db.prepare("UPDATE telegram_replies SET next_part = ? WHERE update_id = ?").run(part + 1, row.update_id);
          await this.persist();
        }
        this.db.prepare("UPDATE telegram_replies SET sent = 1, last_error = NULL WHERE update_id = ?").run(row.update_id);
      } catch (error) {
        const retry = error instanceof GrammyError && error.parameters.retry_after;
        this.db.prepare("UPDATE telegram_replies SET sent = ?, attempts = attempts + 1, next_attempt_at = ?, last_error = ? WHERE update_id = ?").run(classifyError(error) === "permanent" ? 3 : 0, now() + (retry || Math.min(30 * 2 ** row.attempts, 3600)), telegramErrorText(error, languageOf(this.db)), row.update_id);
        await this.persist();
        throw error;
      }
      await this.persist();
    }
  }
}
