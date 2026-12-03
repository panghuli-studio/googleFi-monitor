import { broadcastCommand } from "./broadcast.ts";
import { Bot, InputFile, type ApiClientOptions } from "grammy";
import { redeemInvite, refreshTelegramUsername } from "./contacts.ts";
import type { DB } from "./db.ts";
import { languageOf, msg, readerOf, render, tr } from "./i18n.ts";
import type { Language } from "./locale.ts";
import { accountLabel, latestSample, reevaluateAll } from "./events.ts";
import { REMINDER_DAYS } from "./payment-reminder.ts";
import { cycleDay, formatGb, percentOf } from "./rules.ts";
import { currentVersion, deriveAdmin, getSetting, listCards, loadConfig, now, saveConfig, setSetting, type CardRow } from "./store.ts";
import { handleRelayMessage, refreshRelayUsername } from "./relay.ts";


type Role = { kind: "main"; cardIds: Set<string> } | { kind: "contact"; cardIds: Set<string> } | { kind: "none" };

export function roleOf(db: DB, chatId: string): Role {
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

function visibleCards(db: DB, cardIds: Set<string> | null) {
  return listCards(db).filter((c) => cardIds === null || cardIds.has(c.id));
}

function collectedLine(db: DB, cards: CardRow[]): string[] {
  const last = Math.max(0, ...cards.map((card) => latestSample(db, card.id)?.collected_at ?? 0));
  return last ? [render(readerOf(db), msg("bot.collectedAt", { at: { beijingTime: last } }))] : [];
}

export function usageText(db: DB, cardIds: Set<string> | null): string {
  const cards = visibleCards(db, cardIds);
  const language = languageOf(db);
  if (!cards.length) return render(language, msg("bot.noCards"));
  const t = now();
  const accounts = new Map<string, CardRow[]>();
  for (const card of cards) {
    const group = accounts.get(card.accountId) ?? [];
    group.push(card);
    accounts.set(card.accountId, group);
  }
  return [...accounts.entries()].map(([accountId, group]) => {
    const cycles = new Map<string, string[]>();
    const unread: string[] = [];
    for (const card of group) {
      const s = latestSample(db, card.id);
      if (!s) {
        unread.push(render(language, msg("bot.noSample", { card: card.displayName })));
        continue;
      }
      const span = { start: { fiDate: s.cycle_start }, end: { fiDate: s.cycle_end - 1 } };
      const heading = render(language, s.cycle_end <= t ? msg("chart.previousPeriod", span) : msg("chart.period", { ...span, ...cycleDay(s.cycle_start, s.cycle_end, t) }));
      const lines = cycles.get(heading) ?? [heading];
      lines.push(render(language, msg("bot.usage", { card: card.displayName, used: formatGb(s.usage_bytes), limit: card.limitGb, pct: percentOf(s.usage_bytes, card.limitGb).toFixed(0) })));
      cycles.set(heading, lines);
    }
    const heading = accounts.size > 1 ? [render(language, accountLabel(db, accountId))] : [];
    return [...heading, ...[...cycles.values()].flat(), ...unread, ...collectedLine(db, group)].join("\n");
  }).join("\n\n");
}

export function dailyText(db: DB, cardIds: Set<string> | null): string {
  const cards = visibleCards(db, cardIds);
  const language = languageOf(db);
  if (!cards.length) return render(language, msg("bot.noCards"));
  const t = now();
  const periods = new Map<string, { heading: string; blocks: string[] }>();
  const unread: string[] = [];
  for (const card of cards) {
    const s = latestSample(db, card.id);
    if (!s) {
      unread.push(render(language, msg("bot.noSample", { card: card.displayName })));
      continue;
    }
    const starts = JSON.parse(s.day_starts) as number[];
    const values = JSON.parse(s.device_daily) as number[];
    // Some page layouts pad the cycle with future zero days; they are not readings yet.
    const days = starts.flatMap((start, i) => {
      const used = formatGb(values[i] ?? 0);
      return start <= s.collected_at && used !== "0.00" ? [render(language, msg("bot.dailyDay", { day: { fiDate: start }, used }))] : [];
    });
    const key = `${s.cycle_start}:${s.cycle_end}`;
    const period = periods.get(key) ?? {
      heading: render(language, msg(s.cycle_end <= t ? "chart.previousPeriod" : "bot.dailyPeriod", { start: { fiDate: s.cycle_start }, end: { fiDate: s.cycle_end - 1 } })),
      blocks: [],
    };
    period.blocks.push([
      render(language, msg("bot.dailyHead", { card: card.displayName })),
      ...days,
      render(language, msg("bot.dailyTotal", { used: formatGb(s.usage_bytes), limit: card.limitGb, pct: percentOf(s.usage_bytes, card.limitGb).toFixed(0) })),
    ].join("\n"));
    periods.set(key, period);
  }
  return [...[...periods.values()].map(({ heading, blocks }) => [heading, ...blocks].join("\n\n")), ...unread, ...collectedLine(db, cards)].join("\n\n");
}

/** Telegram rejects messages over 4096 characters; parts break at line ends so a day's line is never cut in two. */
export function splitMessage(text: string, limit = 4000): string[] {
  const parts: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    const joined = current ? `${current}\n${line}` : line;
    if (joined.length <= limit) { current = joined; continue; }
    if (current) parts.push(current);
    let rest = line;
    while (rest.length > limit) { parts.push(rest.slice(0, limit)); rest = rest.slice(limit); }
    current = rest;
  }
  if (current) parts.push(current);
  return parts;
}

function alertsReply(db: DB, chatId: string, args: string[]): string {
  const role = roleOf(db, chatId);
  if (role.kind === "none") return tr(db, "bot.notInvited");
  const keys = new Set((db.prepare("SELECT key FROM contacts WHERE chat_id = ?").all(chatId) as { key: string }[]).map((c) => c.key));
  const cards = listCards(db).filter((card) => !card.disconnected && (role.cardIds.has(card.id) || (card.contact !== null && keys.has(card.contact))));
  if (!cards.length) return tr(db, "bot.noCards");
  if (args.length) {
    const index = args[1] === undefined && cards.length === 1 ? 0 : /^\d+$/.test(args[1] ?? "") ? Number(args[1]) - 1 : -1;
    if (!["on", "off"].includes(args[0]) || args.length > 2 || !cards[index]) return tr(db, "bot.alertsUsage");
    const config = loadConfig(db);
    config.cards.find((card) => card.id === cards[index].id)!.alertsEnabled = args[0] === "on";
    saveConfig(db, config, currentVersion(db), { allowIncomplete: true });
    reevaluateAll(db);
  }
  const current = new Map(listCards(db).map((card) => [card.id, card.alertsEnabled]));
  return [tr(db, "bot.alertsHead"), ...cards.map((card, i) => tr(db, "bot.alertsCard", { n: i + 1, card: card.displayName, state: msg(current.get(card.id) ? "bot.alertsOn" : "bot.alertsOff") })), tr(db, "bot.alertsUsage")].join("\n");
}

function helpText(language: Language, role: Role, disconnectAvailable = false): string {
  const lines = role.kind === "main" ? ["bot.helpHead", "bot.helpUsageAll", "bot.helpDailyAll", disconnectAvailable ? "bot.helpDisconnectReady" : "bot.helpDisconnect", "bot.helpAlerts", "broadcast.help", "bot.helpRemind", "bot.helpHelp"] : ["bot.helpHead", "bot.helpUsageMine", "bot.helpDailyMine", "bot.helpAlerts", "bot.helpRemind", "bot.helpHelp"];
  return lines.map((code) => render(language, msg(code, { days: REMINDER_DAYS }))).join("\n");
}

export type Command = { command: string; description: string };

/** The command menu Telegram shows each chat; replies still re-check the role, the menu is only a hint. */
export function commandsFor(role: Role["kind"], language: Language = "zh", disconnectAvailable = false): Command[] {
  if (role === "none") return [];
  const t = (code: string) => render(language, msg(code));
  const cmds = [
    { command: "usage", description: t(role === "main" ? "bot.menuUsageAll" : "bot.menuUsageMine") },
    { command: "daily", description: t(role === "main" ? "bot.menuDailyAll" : "bot.menuDailyMine") },
  ];
  if (role === "main") cmds.push({ command: "disconnect", description: t(disconnectAvailable ? "bot.menuDisconnectReady" : "bot.menuDisconnect") });
  cmds.push({ command: "alerts", description: t("bot.menuAlerts") });
  if (role === "main") cmds.push({ command: "broadcast", description: t("broadcast.menu") });
  cmds.push({ command: "remind", description: t("bot.menuRemind") });
  cmds.push({ command: "help", description: t("bot.menuHelp") });
  return cmds;
}

const RELAY_COMMANDS = new Set(["usage", "disconnect", "help"]);

/** Desired per-chat menus, plus chats that had one before and must be reset. */
export function commandPlan(db: DB, disconnectAvailable = false): { set: Map<string, Command[]>; reset: string[] } {
  const chats = (db.prepare("SELECT DISTINCT chat_id FROM contacts WHERE chat_id IS NOT NULL").all() as { chat_id: string }[]).map((r) => r.chat_id);
  const set = new Map<string, Command[]>();
  for (const chat of chats) {
    const cmds = commandsFor(roleOf(db, chat).kind, languageOf(db), disconnectAvailable);
    if (cmds.length) set.set(chat, cmds);
  }
  const remote = db.prepare("SELECT c.chat_id, MAX(c.is_main) AS main FROM relay_contacts c JOIN relay_clients p ON p.id = c.client_id WHERE c.chat_id IS NOT NULL AND p.hosting = 0 GROUP BY c.chat_id").all() as { chat_id: string; main: number }[];
  for (const chat of remote) {
    const local = roleOf(db, chat.chat_id).kind;
    const cmds = commandsFor(chat.main || local === "main" ? "main" : "contact", languageOf(db), local !== "none" && disconnectAvailable);
    // Extension snapshots carry only the /usage summary, so a relay-only chat is offered just what the relay answers.
    set.set(chat.chat_id, local === "none" ? cmds.filter((c) => RELAY_COMMANDS.has(c.command)) : cmds);
  }
  const before = JSON.parse(getSetting(db, "bot_command_chats") ?? "[]") as string[];
  return { set, reset: before.filter((c) => !set.has(c)) };
}

function remindReply(db: DB, chatId: string, arg: string | undefined): string {
  const keys = (db.prepare(
    "SELECT DISTINCT ct.key FROM contacts ct JOIN cards c ON c.contact = ct.key WHERE ct.chat_id = ?",
  ).all(chatId) as { key: string }[]).map((r) => r.key);
  if (!keys.length) return tr(db, "bot.remindNoCard");
  const setTo = (on: number) => { for (const key of keys) db.prepare("UPDATE contacts SET payment_reminder = ? WHERE key = ?").run(on, key); };
  const option = arg?.toLowerCase();
  if (option === "on") { setTo(1); return tr(db, "bot.remindOn", { days: REMINDER_DAYS }); }
  if (option === "off") { setTo(0); return tr(db, "bot.remindOff"); }
  if (option) return tr(db, "bot.remindUsage");
  const on = keys.some((key) => (db.prepare("SELECT payment_reminder FROM contacts WHERE key = ?").get(key) as { payment_reminder: number }).payment_reminder === 1);
  return on ? tr(db, "bot.remindIsOn", { days: REMINDER_DAYS }) : tr(db, "bot.remindIsOff");
}

const START_REPLY: Record<"invalid" | "expired" | "used" | "wrong_account", string> = {
  invalid: "bot.startInvalid",
  expired: "bot.startExpired",
  used: "bot.startUsed",
  wrong_account: "bot.startWrongAccount",
};

/** Replies to one incoming text message. Pure apart from the database so it can be tested without Telegram. */
export function handleMessage(db: DB, chatId: string, text: string, nowSec = now(), username?: string | null, disconnectAvailable = false): string {
  const [rawCmd, ...args] = text.trim().split(/\s+/);
  const cmd = rawCmd.replace(/@\w+$/, "").toLowerCase();
  if (cmd === "/start" && args[0]) {
    const r = redeemInvite(db, args[0], chatId, nowSec, username);
    if (!r.ok) return tr(db, START_REPLY[r.reason]);
    const role = roleOf(db, chatId);
    return tr(db, "bot.connected", { name: r.name, who: msg(role.kind === "main" ? "bot.mainContact" : "bot.dataContact"), help: helpText(languageOf(db), role, disconnectAvailable) });
  }
  const role = roleOf(db, chatId);
  if (role.kind === "none") return tr(db, "bot.notInvited");
  switch (cmd) {
    case "/usage":
      return usageText(db, role.cardIds);
    case "/daily":
      return dailyText(db, role.cardIds);
    case "/disconnect":
      return tr(db, role.kind === "main" ? "bot.disconnectNotReleased" : "bot.noPermission");
    case "/broadcast":
      return broadcastCommand(db, chatId, text.trim().replace(/^\/broadcast(?:@\w+)?\s*/i, ""), nowSec).text;
    case "/alerts":
      return alertsReply(db, chatId, args);
    case "/remind":
      return remindReply(db, chatId, args[0]);
    default:
      return helpText(languageOf(db), role, disconnectAvailable);
  }
}

export function handleIncomingMessage(db: DB, chatId: string, text: string, nowSec = now(), username?: string | null, disconnectAvailable = false): string {
  refreshTelegramUsername(db, chatId, username);
  refreshRelayUsername(db, chatId, username);
  // Relay contacts cannot subscribe, so a chat that is also a local contact only answers for its local SIMs.
  if (/^\/(?:remind|alerts)(?:@\w+)?(?:\s|$)/i.test(text.trim()) && roleOf(db, chatId).kind !== "none") return handleMessage(db, chatId, text, nowSec, username, disconnectAvailable);
  const remote = handleRelayMessage(db, chatId, text, nowSec, username);
  if (remote === null) return handleMessage(db, chatId, text, nowSec, username, disconnectAvailable);
  if (!/^\/(?:usage|daily)(?:@\w+)?(?:\s|$)/i.test(text.trim()) || roleOf(db, chatId).kind === "none") return remote;
  return [...new Set([handleMessage(db, chatId, text, nowSec, username, disconnectAvailable), remote])].join("\n\n");
}

/**
 * The reply to one incoming message as the bot sends it: for /usage from a chat with its own SIMs, a chart of them,
 * followed by text only for usage relayed from other extensions; otherwise the text reply alone.
 */
export type UsageChart = (db: DB, cards: CardRow[], t: number) => Buffer | null;

export function incomingReply(db: DB, chatId: string, text: string, nowSec = now(), username?: string | null, drawChart?: UsageChart, disconnectAvailable = false): { chart: Buffer | null; text: string | null } {
  const reply = handleIncomingMessage(db, chatId, text, nowSec, username, disconnectAvailable);
  if (!/^\/usage(?:@\w+)?(?:\s|$)/i.test(text.trim())) return { chart: null, text: reply };
  const role = roleOf(db, chatId);
  if (role.kind === "none" || !drawChart) return { chart: null, text: reply };
  let chart: Buffer | null;
  try {
    chart = drawChart(db, visibleCards(db, role.cardIds), nowSec);
  } catch (err) {
    // A missing font or renderer must not leave the chat without an answer; the text says the same.
    console.error("Failed to draw the usage chart", err instanceof Error ? err.message : err);
    return { chart: null, text: reply };
  }
  if (!chart) return { chart: null, text: reply };
  const relayed = reply.replace(usageText(db, role.cardIds), "").trim();
  return { chart, text: relayed || null };
}

/** A redeemed invite's reply; stored replies may predate a language change, so both languages are recognized. */
export const isConnectedReply = (text: string) => (["zh", "en"] as const).some((language) => text.startsWith(render(language, msg("bot.connectedPrefix"))));

export type DisconnectHandler = (chatId: string, text: string) => Promise<string | null>;

/** Long-polling bot. It is the only getUpdates consumer: Telegram allows one at a time per token. */
export class BotRunner {
  private bot: Bot | null = null;
  private token: string | null = null;
  private retry: NodeJS.Timeout | null = null;
  private lastUpdate = 0;
  private readonly db: DB;
  private readonly client?: ApiClientOptions;
  private readonly drawChart?: UsageChart;
  private readonly disconnect?: DisconnectHandler;

  // The chart renderer is passed in: the extension bundles this module and cannot load the server's native renderer.
  constructor(db: DB, client?: ApiClientOptions, drawChart?: UsageChart, disconnect?: DisconnectHandler) {
    this.db = db;
    this.client = client;
    this.drawChart = drawChart;
    this.disconnect = disconnect;
  }

  async restart(token: string | null) {
    if (token === this.token && this.bot) return;
    await this.stop();
    if (token !== this.token) this.lastUpdate = 0;
    this.token = token;
    if (!token) return;
    const bot = new Bot(token, { client: this.client });
    bot.use((ctx, next) => { this.lastUpdate = ctx.update.update_id; return next(); });
    bot.on("message", async (ctx, next) => {
      // A group chat_id bound by an invite would leak usage to every member, so the bot only talks in private chats.
      if (ctx.chat.type === "private") return next();
      if (ctx.chat.type === "group" || ctx.chat.type === "supergroup") await ctx.leaveChat().catch(() => undefined);
    });
    bot.on("callback_query:data", async (ctx) => {
      if (ctx.chat?.type !== "private" || String(ctx.from.id) !== String(ctx.chat.id)) { await ctx.answerCallbackQuery(); return; }
      const match = /^broadcast:(confirm|cancel):([a-zA-Z0-9-]{1,50})$/.exec(ctx.callbackQuery.data);
      if (!match) return;
      const reply = broadcastCommand(this.db, String(ctx.from.id), `${match[1]} ${match[2]}`);
      await ctx.answerCallbackQuery();
      await ctx.editMessageText(reply.text);
    });
    bot.on("message:text", async (ctx) => {
      if (/^\/broadcast(?:@\w+)?(?:\s|$)/i.test(ctx.message.text.trim())) {
        refreshTelegramUsername(this.db, String(ctx.chat.id), ctx.from.username);
        const reply = broadcastCommand(this.db, String(ctx.chat.id), ctx.message.text.trim().replace(/^\/broadcast(?:@\w+)?\s*/i, ""));
        await ctx.reply(reply.text, reply.draftId ? { reply_markup: { inline_keyboard: [[{ text: tr(this.db, "broadcast.confirm"), callback_data: `broadcast:confirm:${reply.draftId}` }, { text: tr(this.db, "broadcast.cancel"), callback_data: `broadcast:cancel:${reply.draftId}` }]] } } : {});
        return;
      }

      if (this.disconnect && /^\/disconnect(?:@\w+)?(?:\s|$)/i.test(ctx.message.text.trim())) {
        refreshTelegramUsername(this.db, String(ctx.chat.id), ctx.from.username);
        refreshRelayUsername(this.db, String(ctx.chat.id), ctx.from.username);
        const action = await this.disconnect(String(ctx.chat.id), ctx.message.text);
        if (action !== null) {
          for (const part of splitMessage(action)) await ctx.reply(part);
          return;
        }
      }
      const reply = incomingReply(this.db, String(ctx.chat.id), ctx.message.text, now(), ctx.from.username, this.drawChart, !!this.disconnect);
      if (reply.chart) await ctx.replyWithPhoto(new InputFile(reply.chart, "usage.png"));
      for (const part of reply.text ? splitMessage(reply.text) : []) await ctx.reply(part);
      if (ctx.message.text.startsWith("/start")) void this.syncCommands();
    });
    bot.catch((err) => console.error("Telegram bot failed to handle a message", err.message));
    this.bot = bot;
    void this.syncCommands();
    void bot.start({ drop_pending_updates: false, allowed_updates: ["message", "callback_query"] }).catch((err: unknown) => {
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
      const { set, reset } = commandPlan(this.db, !!this.disconnect);
      // Strangers get an empty default menu; only invited chats see commands.
      await bot.api.deleteMyCommands();
      for (const [chat, cmds] of set) await bot.api.setMyCommands(cmds, { scope: { type: "chat", chat_id: Number(chat) } });
      for (const chat of reset) await bot.api.deleteMyCommands({ scope: { type: "chat", chat_id: Number(chat) } }).catch(() => undefined);
      setSetting(this.db, "bot_command_chats", JSON.stringify([...set.keys()]));
    } catch (err) {
      console.error("Failed to sync the Telegram command menu", err instanceof Error ? err.message : err);
    }
  }

  /**
   * Stops polling for good and returns the offset the next consumer of this bot starts from (0 when nothing was received).
   * grammY's stop acknowledges every update it began handling, so the next consumer neither misses nor repeats one.
   */
  async release() {
    await this.stop();
    this.token = null;
    return this.lastUpdate ? this.lastUpdate + 1 : 0;
  }

  async stop() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const bot = this.bot;
    this.bot = null;
    if (bot?.isRunning()) await bot.stop();
  }
}
