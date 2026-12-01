import { Bot } from "grammy";
import { redeemInvite, refreshTelegramUsername } from "./contacts.ts";
import type { DB } from "./db.ts";
import { languageOf, msg, render, tr } from "./i18n.ts";
import type { Language } from "./locale.ts";
import { latestSample } from "./events.ts";
import { formatGb, percentOf } from "./rules.ts";
import { deriveAdmin, getSetting, listCards, now, setSetting } from "./store.ts";
import { handleRelayMessage, refreshRelayUsername } from "./relay.ts";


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

export function usageText(db: DB, cardIds: Set<string> | null): string {
  const cards = listCards(db).filter((c) => cardIds === null || cardIds.has(c.id));
  const language = languageOf(db);
  if (!cards.length) return render(language, msg("bot.noCards"));
  const t = now();
  const lines = cards.map((card) => {
    const s = latestSample(db, card.id);
    if (!s) return render(language, msg("bot.noSample", { card: card.displayName }));
    return render(language, msg("bot.usage", {
      card: card.displayName,
      old: s.cycle_end <= t ? msg("bot.previousCycle") : "",
      used: formatGb(s.usage_bytes),
      limit: card.limitGb,
      pct: percentOf(s.usage_bytes, card.limitGb).toFixed(0),
      start: { fiDate: s.cycle_start },
      end: { fiDate: s.cycle_end - 1 },
    }));
  });
  const last = Math.max(0, ...cards.map((card) => latestSample(db, card.id)?.collected_at ?? 0));
  if (last) lines.push(render(language, msg("bot.collectedAt", { at: { beijingTime: last } })));
  return lines.join("\n");
}

function helpText(language: Language, role: Role): string {
  const lines = role.kind === "main" ? ["bot.helpHead", "bot.helpUsageAll", "bot.helpDisconnect", "bot.helpHelp"] : ["bot.helpHead", "bot.helpUsageMine", "bot.helpHelp"];
  return lines.map((code) => render(language, msg(code))).join("\n");
}

export type Command = { command: string; description: string };

/** The command menu Telegram shows each chat; replies still re-check the role, the menu is only a hint. */
export function commandsFor(role: Role["kind"], language: Language = "zh"): Command[] {
  if (role === "none") return [];
  const t = (code: string) => render(language, msg(code));
  const cmds = [{ command: "usage", description: t(role === "main" ? "bot.menuUsageAll" : "bot.menuUsageMine") }];
  if (role === "main") cmds.push({ command: "disconnect", description: t("bot.menuDisconnect") });
  cmds.push({ command: "help", description: t("bot.menuHelp") });
  return cmds;
}

/** Desired per-chat menus, plus chats that had one before and must be reset. */
export function commandPlan(db: DB): { set: Map<string, Command[]>; reset: string[] } {
  const chats = (db.prepare("SELECT DISTINCT chat_id FROM contacts WHERE chat_id IS NOT NULL").all() as { chat_id: string }[]).map((r) => r.chat_id);
  const set = new Map<string, Command[]>();
  for (const chat of chats) {
    const cmds = commandsFor(roleOf(db, chat).kind, languageOf(db));
    if (cmds.length) set.set(chat, cmds);
  }
  const remote = db.prepare("SELECT c.chat_id, MAX(c.is_main) AS main FROM relay_contacts c JOIN relay_clients p ON p.id = c.client_id WHERE c.chat_id IS NOT NULL AND p.hosting = 0 GROUP BY c.chat_id").all() as { chat_id: string; main: number }[];
  for (const chat of remote) {
    const isMain = chat.main || roleOf(db, chat.chat_id).kind === "main";
    set.set(chat.chat_id, commandsFor(isMain ? "main" : "contact", languageOf(db)));
  }
  const before = JSON.parse(getSetting(db, "bot_command_chats") ?? "[]") as string[];
  return { set, reset: before.filter((c) => !set.has(c)) };
}

const START_REPLY: Record<"invalid" | "expired" | "used" | "wrong_account", string> = {
  invalid: "bot.startInvalid",
  expired: "bot.startExpired",
  used: "bot.startUsed",
  wrong_account: "bot.startWrongAccount",
};

/** Replies to one incoming text message. Pure apart from the database so it can be tested without Telegram. */
export function handleMessage(db: DB, chatId: string, text: string, nowSec = now(), username?: string | null): string {
  const [rawCmd, ...args] = text.trim().split(/\s+/);
  const cmd = rawCmd.replace(/@\w+$/, "").toLowerCase();
  if (cmd === "/start" && args[0]) {
    const r = redeemInvite(db, args[0], chatId, nowSec, username);
    if (!r.ok) return tr(db, START_REPLY[r.reason]);
    const role = roleOf(db, chatId);
    return tr(db, "bot.connected", { name: r.name, who: msg(role.kind === "main" ? "bot.mainContact" : "bot.dataContact"), help: helpText(languageOf(db), role) });
  }
  const role = roleOf(db, chatId);
  if (role.kind === "none") return tr(db, "bot.notInvited");
  switch (cmd) {
    case "/usage":
      return usageText(db, role.cardIds);
    case "/disconnect":
      return tr(db, role.kind === "main" ? "bot.disconnectNotReleased" : "bot.noPermission");
    default:
      return helpText(languageOf(db), role);
  }
}

export function handleIncomingMessage(db: DB, chatId: string, text: string, nowSec = now(), username?: string | null): string {
  refreshTelegramUsername(db, chatId, username);
  refreshRelayUsername(db, chatId, username);
  const remote = handleRelayMessage(db, chatId, text, nowSec, username);
  if (remote === null) return handleMessage(db, chatId, text, nowSec, username);
  if (!/^\/usage(?:@\w+)?(?:\s|$)/i.test(text.trim()) || roleOf(db, chatId).kind === "none") return remote;
  return [...new Set([handleMessage(db, chatId, text, nowSec), remote])].join("\n\n");
}

/** A redeemed invite's reply; stored replies may predate a language change, so both languages are recognized. */
export const isConnectedReply = (text: string) => (["zh", "en"] as const).some((language) => text.startsWith(render(language, msg("bot.connectedPrefix"))));

/** Long-polling bot. It is the only getUpdates consumer: Telegram allows one at a time per token. */
export class BotRunner {
  private bot: Bot | null = null;
  private token: string | null = null;
  private retry: NodeJS.Timeout | null = null;
  private readonly db: DB;

  constructor(db: DB) {
    this.db = db;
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
      const reply = handleIncomingMessage(this.db, String(ctx.chat.id), ctx.message.text, now(), ctx.from.username);
      // Multiple sources can exceed Telegram's per-message limit.
      for (let offset = 0; offset < reply.length; offset += 4000) await ctx.reply(reply.slice(offset, offset + 4000));
      if (ctx.message.text.startsWith("/start")) void this.syncCommands();
    });
    bot.catch((err) => console.error("Telegram bot failed to handle a message", err.message));
    this.bot = bot;
    void this.syncCommands();
    void bot.start({ drop_pending_updates: false, allowed_updates: ["message"] }).catch((err: unknown) => {
      console.error("Telegram bot long polling stopped", err instanceof Error ? err.message : err);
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
      const { set, reset } = commandPlan(this.db);
      // Strangers get an empty default menu; only invited chats see commands.
      await bot.api.deleteMyCommands();
      for (const [chat, cmds] of set) await bot.api.setMyCommands(cmds, { scope: { type: "chat", chat_id: Number(chat) } });
      for (const chat of reset) await bot.api.deleteMyCommands({ scope: { type: "chat", chat_id: Number(chat) } }).catch(() => undefined);
      setSetting(this.db, "bot_command_chats", JSON.stringify([...set.keys()]));
    } catch (err) {
      console.error("Failed to sync the Telegram command menu", err instanceof Error ? err.message : err);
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
