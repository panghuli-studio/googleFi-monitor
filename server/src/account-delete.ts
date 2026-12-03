import type { DB } from "./db.ts";
import { currentVersion, listAccounts, listCards, loadConfig, saveConfig, setSetting } from "./store.ts";

/** Set once the last account is deleted, so that automatic detection does not add it straight back. */
export const ACCOUNTS_REMOVED = "accounts_removed";

/** Removes an account with its cards, usage history and alerts. Contacts stay. */
export function deleteAccount(db: DB, id: string): boolean {
  return db.transaction(() => {
    if (!listAccounts(db).some((account) => account.id === id)) return false;
    const ownedCards = listCards(db).filter((card) => card.accountId === id);
    const devices = new Set([...ownedCards.map((card) => card.fiDeviceId), ...(db.prepare("SELECT fi_device_id FROM ignored_cards WHERE account_id = ?").all(id) as { fi_device_id: string }[]).map((card) => card.fi_device_id)]);
    for (const device of devices) db.prepare("DELETE FROM card_payments WHERE fi_device_id = ?").run(device);
    const cards = ownedCards.map((card) => card.id);
    const config = loadConfig(db);
    config.cards = config.cards.filter((card) => !cards.includes(card.id));
    saveConfig(db, config, currentVersion(db), { allowIncomplete: true });

    const events = new Set<number>();
    for (const card of cards) for (const row of db.prepare("SELECT id FROM events WHERE card_id = ?").all(card) as { id: number }[]) events.add(row.id);
    for (const row of db.prepare("SELECT e.id FROM events e JOIN incidents i ON i.key = e.incident_key WHERE i.account_id = ?").all(id) as { id: number }[]) events.add(row.id);
    for (const event of events) {
      db.prepare("DELETE FROM outbox WHERE event_id = ?").run(event);
      db.prepare("DELETE FROM events WHERE id = ?").run(event);
    }
    for (const card of cards) for (const table of ["samples", "card_state", "main_device_usage"]) db.prepare(`DELETE FROM ${table} WHERE card_id = ?`).run(card);
    for (const table of ["incidents", "rounds", "ignored_cards"]) db.prepare(`DELETE FROM ${table} WHERE account_id = ?`).run(id);
    db.prepare("DELETE FROM accounts WHERE id = ?").run(id);

    const remaining = listAccounts(db);
    if (!remaining.length) {
      // Otherwise the next collection would read the same session and bind the account again.
      setSetting(db, "storage_state", null);
      setSetting(db, ACCOUNTS_REMOVED, "1");
    } else {
      const session = db.prepare("SELECT storage_state FROM account_sessions WHERE account_id = ?").get(remaining[0].id) as { storage_state: string } | undefined;
      if (session) setSetting(db, "storage_state", session.storage_state);
    }
    return true;
  })();
}
