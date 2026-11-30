import { Bot } from "grammy";
import { redeemInvite } from "./contacts.ts";
import type { DB } from "./db.ts";
import { latestSample } from "./events.ts";
import { formatGb, percentOf } from "./rules.ts";
import { deriveAdmin, getSetting, listCards, now, setSetting } from "./store.ts";
import { handleRelayMessage } from "./relay.ts";

export const NOT_INVITED = "请使用邀请链接接通本机器人。";
export const DISCONNECT_NOT_RELEASED = "下线功能尚未上线。";

type Role = { kind: "main"; cardIds: Set<string> } | { kind: "contact"; cardIds: Set<string> } | { kind: "none" };

function roleOf(db: DB, chatId: string): Role {
  const keys = (db.prepare("SELECT key FROM contacts WHERE chat_id = ?").all(chatId) as { key: string }[]).map((r) => r.key);
  if (!keys.length) return { kind: "none" };
  const cards = listCards(db);
  const administered = new Set(
    [...new Set(cards.map((c) => c.accountId))].filter((id) => {
      const admin = deriveAdmin(cards, id);
      return admin !== null && keys.includes(admin);
    }),
  );
  if (administered.size) return { kind: "main", cardIds: new Set(cards.filter((c) => administered.has(c.accountId)).map((c) => c.id)) };
  const cardIds = new Set(cards.filter((c) => c.contact && keys.includes(c.contact)).map((c) => c.id));
  return { kind: "contact", cardIds };
}

const fmtDate = (sec: number) => new Date(sec * 1000).toLocaleDateString("zh-CN", { timeZone: "America/Los_Angeles", month: "numeric", day: "numeric" });

export function usageText(db: DB, cardIds: Set<string> | null): string {
  const cards = listCards(db).filter((c) => cardIds === null || cardIds.has(c.id));
  if (!cards.length) return "没有关联的卡。";
  const t = now();
  const lines = cards.map((card) => {
    const s = latestSample(db, card.id);
    if (!s) return `${card.displayName}：暂无采样`;
    const old = s.cycle_end <= t ? "（上一账期）" : "";
    const pct = percentOf(s.usage_bytes, card.limitGb).toFixed(0);
    return `${card.displayName}${old}：${formatGb(s.usage_bytes)} / ${card.limitGb} GB（${pct}%），账期 ${fmtDate(s.cycle_start)}–${fmtDate(s.cycle_end - 1)}`;
  });
  const last = Math.max(0, ...cards.map((card) => latestSample(db, card.id)?.collected_at ?? 0));
  if (last) lines.push(`数据采集于 ${new Date(last * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}（北京时间）`);
  return lines.join("\n");
}

function helpText(role: Role): string {
  if (role.kind === "main") return ["可用命令：", "/usage 查看所有卡的用量", "/disconnect <卡名> 下线副卡（尚未上线）", "/help 显示本帮助"].join("\n");
  return ["可用命令：", "/usage 查看你关联的卡的用量", "/help 显示本帮助"].join("\n");
}

export type Command = { command: string; description: string };

/** The command menu Telegram shows each chat; replies still re-check the role, the menu is only a hint. */
export function commandsFor(role: Role["kind"]): Command[] {
  if (role === "none") return [];
  const cmds = [{ command: "usage", description: role === "main" ? "查看所有卡的用量" : "查看你关联的卡的用量" }];
  if (role === "main") cmds.push({ command: "disconnect", description: "下线副卡（尚未上线）" });
  cmds.push({ command: "help", description: "显示可用命令" });
  return cmds;
}

/** Desired per-chat menus, plus chats that had one before and must be reset. */
export function commandPlan(db: DB): { set: Map<string, Command[]>; reset: string[] } {
  const chats = (db.prepare("SELECT DISTINCT chat_id FROM contacts WHERE chat_id IS NOT NULL").all() as { chat_id: string }[]).map((r) => r.chat_id);
  const set = new Map<string, Command[]>();
  for (const chat of chats) {
    const cmds = commandsFor(roleOf(db, chat).kind);
    if (cmds.length) set.set(chat, cmds);
  }
  const remote = db.prepare("SELECT c.chat_id, MAX(c.is_main) AS main FROM relay_contacts c JOIN relay_clients p ON p.id = c.client_id WHERE c.chat_id IS NOT NULL AND p.hosting = 0 GROUP BY c.chat_id").all() as { chat_id: string; main: number }[];
  for (const chat of remote) {
    const isMain = chat.main || roleOf(db, chat.chat_id).kind === "main";
    set.set(chat.chat_id, commandsFor(isMain ? "main" : "contact"));
  }
  const before = JSON.parse(getSetting(db, "bot_command_chats") ?? "[]") as string[];
  return { set, reset: before.filter((c) => !set.has(c)) };
}

const START_REPLY: Record<"invalid" | "expired" | "used" | "wrong_account", string> = {
  invalid: "邀请链接无效，请向管理员索取新的链接。",
  expired: "邀请链接已过期，请向管理员索取新的链接。",
  used: "邀请链接已被使用，请向管理员索取新的链接。",
  wrong_account: "这个邀请链接是发给另一个 Telegram 账号的，没有接通。请由本人打开；账号有变化请联系管理员。",
};

/** Replies to one incoming text message. Pure apart from the database so it can be tested without Telegram. */
export function handleMessage(db: DB, chatId: string, text: string, nowSec = now(), username?: string | null): string {
  const [rawCmd, ...args] = text.trim().split(/\s+/);
  const cmd = rawCmd.replace(/@\w+$/, "").toLowerCase();
  if (cmd === "/start" && args[0]) {
    const r = redeemInvite(db, args[0], chatId, nowSec, username);
    if (!r.ok) return START_REPLY[r.reason];
    const role = roleOf(db, chatId);
    const who = role.kind === "main" ? "主卡联系人" : "副卡联系人";
    return `已接通：你是「${r.name}」（${who}），之后的流量通知会发到这里。\n\n${helpText(role)}`;
  }
  const role = roleOf(db, chatId);
  if (role.kind === "none") return NOT_INVITED;
  switch (cmd) {
    case "/usage":
      return usageText(db, role.cardIds);
    case "/disconnect":
      return role.kind === "main" ? DISCONNECT_NOT_RELEASED : "你没有权限使用 /disconnect。";
    default:
      return helpText(role);
  }
}

export function handleIncomingMessage(db: DB, chatId: string, text: string, nowSec = now(), username?: string | null): string {
  const remote = handleRelayMessage(db, chatId, text, nowSec, username);
  if (remote === null) return handleMessage(db, chatId, text, nowSec, username);
  if (!/^\/usage(?:@\w+)?(?:\s|$)/i.test(text.trim()) || roleOf(db, chatId).kind === "none") return remote;
  return [...new Set([handleMessage(db, chatId, text, nowSec), remote])].join("\n\n");
}

/** Long-polling bot. It is the only getUpdates consumer: Telegram allows one at a time per token. */
export interface BotController { restart(token: string | null): Promise<void>; syncCommands(): Promise<void>; stop(): Promise<void> }

export class BotRunner implements BotController {
  private bot: Bot | null = null;
  private token: string | null = null;
  private retry: NodeJS.Timeout | null = null;
  private readonly db: DB;
  private readonly handle: typeof handleIncomingMessage;
  private readonly plan: () => ReturnType<typeof commandPlan>;

  constructor(db: DB, options: { handle?: typeof handleIncomingMessage; plan?: () => ReturnType<typeof commandPlan> } = {}) {
    this.db = db;
    this.handle = options.handle ?? handleIncomingMessage;
    this.plan = options.plan ?? (() => commandPlan(db));
  }

  async restart(token: string | null) {
    if (token === this.token && this.bot) return;
    await this.stop();
    this.token = token;
    if (!token) return;
    const bot = new Bot(token);
    bot.on("message", async (ctx, next) => {
      // A group chat_id bound by an invite would leak usage to every member, so the bot only talks in private chats.
      if (ctx.chat.type === "private") return next();
      if (ctx.chat.type === "group" || ctx.chat.type === "supergroup") await ctx.leaveChat().catch(() => undefined);
    });
    bot.on("message:text", async (ctx) => {
      const reply = this.handle(this.db, String(ctx.chat.id), ctx.message.text, now(), ctx.from.username);
      // Multiple sources can exceed Telegram's per-message limit.
      for (let offset = 0; offset < reply.length; offset += 4000) await ctx.reply(reply.slice(offset, offset + 4000));
      if (ctx.message.text.startsWith("/start")) void this.syncCommands();
    });
    bot.catch((err) => console.error("Telegram 机器人处理消息失败", err.message));
    this.bot = bot;
    void this.syncCommands();
    void bot.start({ drop_pending_updates: false, allowed_updates: ["message"] }).catch((err: unknown) => {
      console.error("Telegram 机器人长轮询停止", err instanceof Error ? err.message : err);
      if (this.bot !== bot) return;
      this.bot = null;
      // A second poller (e.g. the old pod during a rollout) makes Telegram answer 409; retry instead of staying deaf.
      this.retry = setTimeout(() => void this.restart(token), 30_000);
    });
  }

  /** Pushes each chat's command menu to Telegram; call after anything that changes who holds which role. */
  async syncCommands() {
    const bot = this.bot;
    if (!bot) return;
    try {
      const { set, reset } = this.plan();
      // Strangers get an empty default menu; only invited chats see commands.
      await bot.api.deleteMyCommands();
      for (const [chat, cmds] of set) await bot.api.setMyCommands(cmds, { scope: { type: "chat", chat_id: Number(chat) } });
      for (const chat of reset) await bot.api.deleteMyCommands({ scope: { type: "chat", chat_id: Number(chat) } }).catch(() => undefined);
      setSetting(this.db, "bot_command_chats", JSON.stringify([...set.keys()]));
    } catch (err) {
      console.error("同步 Telegram 命令菜单失败", err instanceof Error ? err.message : err);
    }
  }

  async stop() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const bot = this.bot;
    this.bot = null;
    if (bot?.isRunning()) await bot.stop();
  }
}
