import { randomBytes } from "node:crypto";
import { roleOf } from "./bot.ts";
import { cardActionState, disconnectCard, type CardActionDeps } from "./card-actions.ts";
import { msg, tr } from "./i18n.ts";
import { getSetting, listAccounts, listCards, now, setSetting } from "./store.ts";

const CONFIRM_SECONDS = 300;
interface Confirmation {
  token: string;
  expires: number;
  cardId: string;
  accountId: string;
  fiDeviceId: string;
  displayName: string;
}

class ConfirmationRejected extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

function targetError(deps: CardActionDeps, chatId: string, pending: Confirmation): string | null {
  if (pending.expires <= now()) return "bot.disconnectExpired";
  const role = roleOf(deps.db, chatId);
  if (role.kind !== "main" || !role.cardIds.has(pending.cardId)) return "bot.noPermission";
  const card = listCards(deps.db).find((c) => c.id === pending.cardId);
  if (!card || card.accountId !== pending.accountId || card.fiDeviceId !== pending.fiDeviceId || card.displayName !== pending.displayName) return "bot.disconnectExpired";
  return card.role === "data_only" ? null : "disconnect.mainRefused";
}

export async function handleBotDisconnect(deps: CardActionDeps, chatId: string, text: string, t = now()): Promise<string | null> {
  const match = /^\/disconnect(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!match) return null;
  const db = deps.db;
  const role = roleOf(db, chatId);
  if (role.kind === "none") return null;
  if (role.kind !== "main") return tr(db, "bot.noPermission");
  const key = `bot_disconnect:${chatId}`;
  const arg = match[1]?.trim() ?? "";
  if (arg === "cancel") {
    if (!getSetting(db, key)) return tr(db, "bot.disconnectNoPending");
    setSetting(db, key, null);
    return tr(db, "bot.disconnectCancelled");
  }
  const confirmation = /^confirm ([0-9a-f]{16})$/.exec(arg);
  if (confirmation) {
    const pending = db.transaction(() => {
      const raw = getSetting(db, key);
      if (!raw) return null;
      const stored = JSON.parse(raw) as Confirmation;
      if (stored.expires <= t) { setSetting(db, key, null); return null; }
      if (stored.token !== confirmation[1]) return null;
      // Consume before acquiring the action lock: replayed updates cannot execute a second request.
      setSetting(db, key, null);
      return stored;
    })();
    if (!pending) return tr(db, "bot.disconnectExpired");
    const invalid = targetError(deps, chatId, pending);
    if (invalid) return tr(db, invalid);
    const client = deps.cardActions;
    if (!client?.available) return tr(db, "disconnect.unavailable");
    try {
      const reply = await disconnectCard({
        db,
        fetcher: deps.fetcher,
        loginStorageState: (accountId) => deps.loginStorageState(accountId),
        exclusive: (fn) => deps.exclusive(() => {
          const changed = targetError(deps, chatId, pending);
          if (changed) throw new ConfirmationRejected(changed);
          return fn();
        }),
        cardActions: {
          available: true,
          disconnect: (target, page) => {
            // Permissions and identity can change while the fresh account page is being read.
            const changed = targetError(deps, chatId, pending);
            return changed ? Promise.resolve({ outcome: "failed" as const, message: msg(changed) }) : client.disconnect(target, page);
          },
        },
      }, pending.cardId, true);
      return reply.status === 200 ? tr(db, "bot.disconnectDone", { card: pending.displayName }) : String(reply.body.error);
    } catch (error) {
      if (error instanceof ConfirmationRejected) return tr(db, error.code);
      throw error;
    }
  }
  const accounts = listAccounts(db);
  const accountName = (accountId: string) => {
    const index = accounts.findIndex((account) => account.id === accountId);
    return accounts[index]?.name || tr(db, "bot.disconnectAccount", { index: index + 1 });
  };
  const cards = listCards(db).filter((c) => role.cardIds.has(c.id));
  const eligible = cards.filter((c) => c.role === "data_only" && !c.disconnected);
  if (!arg) return tr(db, "bot.disconnectUsage", { cards: eligible.map((c) => `${accountName(c.accountId)} · ${c.displayName} (${c.id}): /disconnect ${c.id}`).join("\n") || tr(db, "bot.disconnectNone") });
  const matches = cards.filter((c) => c.id === arg || c.displayName === arg);
  if (matches.length !== 1) return tr(db, matches.length ? "bot.disconnectAmbiguous" : "disconnect.cardMissing");
  const card = matches[0];
  if (card.role !== "data_only") return tr(db, "disconnect.mainRefused");
  if (card.disconnected) return tr(db, "bot.disconnectDone", { card: card.displayName });
  const previous = cardActionState(db, card.id);
  if (previous?.state === "unknown" || previous?.state === "disconnecting") return tr(db, "disconnect.previousUnknown");
  if (!deps.cardActions?.available) return tr(db, "disconnect.unavailable");
  const token = randomBytes(8).toString("hex");
  const pending: Confirmation = { token, expires: t + CONFIRM_SECONDS, cardId: card.id, accountId: card.accountId, fiDeviceId: card.fiDeviceId, displayName: card.displayName };
  setSetting(db, key, JSON.stringify(pending));
  return tr(db, "bot.disconnectConfirm", { card: card.displayName, account: accountName(card.accountId), id: card.id, command: `/disconnect confirm ${token}` });
}
