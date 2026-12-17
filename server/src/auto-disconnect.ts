import { cardActionState, disconnectCard, type CardActionDeps } from "./card-actions.ts";
import { enqueue, latestSample } from "./events.ts";
import { msg } from "./i18n.ts";
import { parseAccountHtml } from "./parser.ts";
import { levelFor } from "./rules.ts";
import { adminContact, getSetting, listAccounts, listCards, now, setSetting, type CardRow } from "./store.ts";

/** Called under the collection lock, using only successful samples from this collection. */
export async function disconnectOverLimit(deps: CardActionDeps, afterRound: number) {
  const { db, cardActions } = deps;
  if (!cardActions?.available) return;
  for (const card of listCards(db)) {
    const sample = latestSample(db, card.id);
    if (card.role !== "data_only" || !card.autoDisconnect || card.disconnected || !sample || sample.round_id <= afterRound || sample.cycle_start > now() || sample.cycle_end <= now() || levelFor(sample.usage_bytes, card) !== "action") continue;
    const round = db.prepare("SELECT ok FROM rounds WHERE id = ?").get(sample.round_id) as { ok: number } | undefined;
    if (round?.ok !== 1) continue;
    const previous = cardActionState(db, card.id);
    if (previous?.state === "unknown" || previous?.state === "disconnecting") continue;
    const key = `auto_disconnect:${card.id}`;
    const attempt = JSON.stringify({ accountId: card.accountId, fiDeviceId: card.fiDeviceId, cycleStart: sample.cycle_start });
    if (getSetting(db, key) === attempt) continue;
    // Persist before awaiting: a restart must not repeat a request whose outcome was lost.
    setSetting(db, key, attempt);
    const stillEligible = (current: CardRow | undefined) => current && current.role === "data_only" && current.autoDisconnect && !current.disconnected && current.accountId === card.accountId && current.fiDeviceId === card.fiDeviceId;
    const reply = await disconnectCard({
      ...deps,
      cardActions: {
        available: true,
        disconnect: async (target, page) => {
          const current = listCards(db).find(c => c.id === card.id);
          const parsed = parseAccountHtml(page.html, "https://fi.google.com/account");
          const device = parsed.cards.find(c => c.fiDeviceId === card.fiDeviceId);
          const account = listAccounts(db).find(a => a.id === card.accountId);
          if (!stillEligible(current) || account?.authuser !== target.authuser || parsed.accountId !== card.accountId || parsed.cycleStart !== sample.cycle_start || parsed.cycleEnd <= now() || !device || device.role !== "data_only" || levelFor(device.usageBytes, current!) !== "action") {
            return { outcome: "failed", message: msg("event.autoDisconnectChanged") };
          }
          return cardActions.disconnect(target, page);
        },
      },
    }, card.id, true);
    const event = db.prepare("SELECT id FROM events WHERE kind = 'card_disconnect' AND card_id = ? ORDER BY id DESC LIMIT 1").get(card.id) as { id: number } | undefined;
    if (!event) continue;
    const result = msg(reply.status === 200 ? "event.disconnectSuccess" : reply.body.state === "unknown" ? "event.disconnectUnknown" : "event.disconnectFailed");
    const message = msg("outbox.autoResult", { card: card.displayName, result, message: reply.body.error ? String(reply.body.error) : "" });
    const recipients = new Map<string, "contact" | "admin">();
    if (card.contact) recipients.set(card.contact, "contact");
    const admin = adminContact(db, card.accountId);
    if (admin && !recipients.has(admin)) recipients.set(admin, "admin");
    for (const [contact, kind] of recipients) enqueue(db, event.id, kind, contact, message, `auto:${event.id}:${contact}`);
  }
}
