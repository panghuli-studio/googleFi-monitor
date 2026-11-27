import { Api, GrammyError, HttpError } from "grammy";
import { Mutex } from "async-mutex";
import type { TelegramBridge } from "../../server/src/api-core.ts";
import { commandPlan, handleIncomingMessage } from "../../server/src/bot.ts";
import { hashToken, inviteStatus, issueInvite } from "../../server/src/contacts.ts";
import type { DB } from "../../server/src/db.ts";
import { DeliveryError, classifyError, type Sender } from "../../server/src/notifier.ts";
import { getSetting, loadConfig, now, setSetting, telegramEnabled } from "../../server/src/store.ts";

export function telegramErrorText(err: unknown): string {
  if (err instanceof GrammyError) {
    if (err.error_code === 409) return "这个机器人正被别处同时使用（比如还在运行的旧服务器、另一个浏览器里的扩展，或设置过 webhook），消息被抢走了。请停掉那一处，再回来点开始。";
    if (err.error_code === 401) return "机器人 token 无效或已被撤销，请到 BotFather 重新获取并更换。";
    return `Telegram 返回错误：${err.description}`;
  }
  if (err instanceof HttpError) return "连不上 Telegram，请检查浏览器网络或代理。邀请会在连接恢复后继续处理。";
  return "Telegram 连接失败，请检查机器人设置和浏览器网络。";
}

interface Reply { update_id: number; chat_id: string; text: string; command_text: string; next_part: number; attempts: number }

export class DirectTelegram implements TelegramBridge {
  readonly sender: Sender;
  private readonly db: DB;
  private readonly persist: () => Promise<void>;
  private readonly active: () => boolean;
  private readonly lock: Mutex;
  private readonly api: (token: string) => Api;

  constructor(db: DB, persist: () => Promise<void>, active: () => boolean, lock: Mutex, request?: typeof fetch) {
    this.db = db;
    this.persist = persist;
    this.active = active;
    this.lock = lock;
    this.api = (token) => new Api(token, { timeoutSeconds: 15, ...(request ? { fetch: request } : {}) });
    this.sender = { send: async (token, chatId, text) => {
      if (!this.active() || !telegramEnabled(db)) throw new DeliveryError("cancelled", "本机通知已停止");
      if (!token || token !== getSetting(db, "telegram_token")) throw new DeliveryError("cancelled", "机器人配置已更换");
      await this.api(token).sendMessage(chatId, text);
    } };
  }

  state() {
    const token = getSetting(this.db, "telegram_token");
    return { transport: "direct" as const, configured: Boolean(token), last4: token ? token.slice(-4) : null, botUsername: getSetting(this.db, "telegram_bot_username"), relayUrl: null, error: getSetting(this.db, "telegram_error"), cleanupWarning: null };
  }

  inviteStatus(key: string) { return inviteStatus(this.db, key); }

  // Contact routes already hold the monitor mutex; acquiring it again would deadlock.
  async invite(key: string) {
    if (!this.active()) throw new Error("托管期间请在平台配置机器人");
    const username = getSetting(this.db, "telegram_bot_username");
    if (!username) throw new Error("请先设置自己的 Telegram bot token");
    const owner = loadConfig(this.db).adminContacts.includes(key);
    const cached = owner ? getSetting(this.db, "direct_owner_invite") : null;
    if (cached) {
      const saved = JSON.parse(cached) as { contactKey: string; link: string; expiresAt: number };
      const token = new URL(saved.link).searchParams.get("start");
      const valid = token && this.db.prepare("SELECT 1 FROM invites WHERE contact_key=? AND token_hash=? AND used_at IS NULL AND expires_at>?").get(key, hashToken(token), now());
      if (saved.contactKey === key && new URL(saved.link).pathname === `/${username}` && valid) return saved;
    }
    const invite = issueInvite(this.db, key);
    if (!invite.link) throw new Error("请先设置自己的 Telegram bot token");
    const result = { contactKey: key, link: invite.link, expiresAt: invite.expiresAt };
    if (owner) setSetting(this.db, "direct_owner_invite", JSON.stringify(result));
    await this.persist();
    return result;
  }

  async configure(token: string) {
    return this.lock.runExclusive(async () => {
      if (!this.active()) throw new Error("托管期间请在平台配置机器人");
      let me;
      try { me = await this.api(token).getMe(); }
      catch (error) { throw new Error(telegramErrorText(error), { cause: error }); }
      if (!me.username) throw new Error("Telegram 未返回机器人用户名");
      const username = me.username;
      this.db.transaction(() => {
        if (token !== getSetting(this.db, "telegram_token")) {
          this.db.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL, tg_id = CASE WHEN tg_source = 'verified' THEN NULL ELSE tg_id END, tg_source = CASE WHEN tg_source = 'verified' THEN NULL ELSE tg_source END").run();
          this.db.prepare("DELETE FROM invites").run();
          this.db.prepare("UPDATE outbox SET status = 'cancelled', last_error = '机器人已更换' WHERE status = 'pending'").run();
          this.db.prepare("DELETE FROM telegram_replies").run();
          setSetting(this.db, "direct_owner_invite", null);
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

  async sync() {
    await this.lock.runExclusive(async () => {
      const token = this.token();
      if (!token) return;
      const api = this.api(token);
      const updates = await api.getUpdates({ offset: Number(getSetting(this.db, "telegram_offset") ?? 0), timeout: 0, limit: 100, allowed_updates: ["message"] });
      if (this.token() !== token) return;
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
      let text = row.text;
      if (!start) text = handleIncomingMessage(this.db, row.chat_id, row.command_text);
      else if (text.startsWith("已接通") && !this.db.prepare("SELECT 1 FROM contacts WHERE chat_id = ?").get(row.chat_id)) {
        this.db.prepare("UPDATE telegram_replies SET sent = 2 WHERE update_id = ?").run(row.update_id);
        await this.persist();
        continue;
      }
      if (text !== row.text) { row.next_part = 0; this.db.prepare("UPDATE telegram_replies SET text = ?, next_part = 0 WHERE update_id = ?").run(text, row.update_id); }
      try {
        for (let part = row.next_part; part * 4000 < text.length; part++) {
          if (!this.token()) return;
          await api.sendMessage(row.chat_id, text.slice(part * 4000, (part + 1) * 4000));
          this.db.prepare("UPDATE telegram_replies SET next_part = ? WHERE update_id = ?").run(part + 1, row.update_id);
          await this.persist();
        }
        this.db.prepare("UPDATE telegram_replies SET sent = 1, last_error = NULL WHERE update_id = ?").run(row.update_id);
      } catch (error) {
        const retry = error instanceof GrammyError && error.parameters.retry_after;
        this.db.prepare("UPDATE telegram_replies SET sent = ?, attempts = attempts + 1, next_attempt_at = ?, last_error = ? WHERE update_id = ?").run(classifyError(error) === "permanent" ? 3 : 0, now() + (retry || Math.min(30 * 2 ** row.attempts, 3600)), telegramErrorText(error), row.update_id);
        await this.persist();
        throw error;
      }
      await this.persist();
    }
  }
}
