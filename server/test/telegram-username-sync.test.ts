import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Hono } from "hono";
import { handleIncomingMessage } from "../src/bot.ts";
import { openDb } from "../src/db.ts";
import type { Invite } from "../src/contacts.ts";
import { createRelayApi, handleRelayMessage, issueRelayPairing } from "../src/relay.ts";
import type { RelayContactSnapshot, RelayPairResponse } from "../src/relay-protocol.ts";
import { setSetting } from "../src/store.ts";
import { bindChats, configuredDb } from "./helpers.ts";

/** Connects c1 with chat 2001 and a verified username, as a redeemed invite leaves it. */
function connected() {
  const db = configuredDb();
  bindChats(db, [{ key: "c1", chatId: "2001" }]);
  db.prepare("UPDATE contacts SET tg_id = 'old_name', tg_source = 'verified' WHERE key = 'c1'").run();
  const user = () => db.prepare("SELECT tg_id, tg_source FROM contacts WHERE key = 'c1'").get() as { tg_id: string | null; tg_source: string | null };
  return { db, user };
}

test("a connected contact's username follows their Telegram rename on the next message", () => {
  const { db, user } = connected();
  handleIncomingMessage(db, "2001", "/usage", undefined, "New_Name");
  assert.deepEqual(user(), { tg_id: "new_name", tg_source: "verified" });
  handleIncomingMessage(db, "2001", "hello", undefined, "newer_name");
  assert.deepEqual(user(), { tg_id: "newer_name", tg_source: "verified" }, "any message counts, not only commands");
  db.close();
});

test("a message without a valid username keeps the recorded one", () => {
  const { db, user } = connected();
  for (const username of [undefined, null, "", "x", "12345"]) handleIncomingMessage(db, "2001", "/usage", undefined, username);
  assert.deepEqual(user(), { tg_id: "old_name", tg_source: "verified" });
  db.close();
});

test("a new username another contact already uses is not taken over", (t) => {
  const { db, user } = connected();
  db.prepare("UPDATE contacts SET tg_id = 'taken_name', tg_source = 'manual' WHERE key = 'c2'").run();
  const warn = mock.method(console, "warn", () => {});
  t.after(() => warn.mock.restore());
  handleIncomingMessage(db, "2001", "/usage", undefined, "taken_name");
  assert.deepEqual(user(), { tg_id: "old_name", tg_source: "verified" });
  assert.equal((db.prepare("SELECT tg_id FROM contacts WHERE key = 'c2'").get() as { tg_id: string }).tg_id, "taken_name");
  assert.equal(warn.mock.callCount(), 1);
  assert.doesNotMatch(String(warn.mock.calls[0].arguments[0]), /taken_name/, "the log names the contact, not the username");
  db.close();
});

test("a chat that is not a connected contact changes nothing", () => {
  const { db, user } = connected();
  handleIncomingMessage(db, "9999", "/usage", undefined, "stranger_name");
  assert.deepEqual(user(), { tg_id: "old_name", tg_source: "verified" });
  db.close();
});

test("relay contacts' usernames follow a rename too, within the same extension only", async (t) => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(db, "telegram_bot_username", "shared_fi_bot");
  const app = new Hono().route("/relay", createRelayApi(db));
  const call = (method: string, path: string, body: unknown, token?: string) => app.request(`/relay${path}`, {
    method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
  });
  const pairing = issueRelayPairing(db);
  const client = await (await call("POST", "/pair", { code: pairing.code, name: "PC" })).json() as RelayPairResponse;
  const contact = (key: string): RelayContactSnapshot => ({ key, name: key, isMain: key === "main", scopeKey: (key === "main" ? "1" : "2").repeat(64), usageText: "usage" });
  assert.equal((await call("PUT", "/snapshot", { contacts: [contact("main"), contact("sub")] }, client.token)).status, 200);
  const connect = async (key: string, chat: string, username: string) => {
    const invite = await (await call("POST", "/invites", { contactKey: key }, client.token)).json() as Invite;
    handleRelayMessage(db, chat, `/start ${invite.token}`, undefined, username);
  };
  await connect("main", "3001", "relay_old");
  await connect("sub", "3002", "relay_sub");
  const username = (key: string) => (db.prepare("SELECT telegram_username FROM relay_contacts WHERE contact_key = ?").get(key) as { telegram_username: string | null }).telegram_username;

  handleIncomingMessage(db, "3001", "/usage", undefined, "relay_new");
  assert.equal(username("main"), "relay_new");
  handleIncomingMessage(db, "3001", "/usage", undefined, null);
  assert.equal(username("main"), "relay_new", "no username keeps the recorded one");
  const warn = mock.method(console, "warn", () => {});
  t.after(() => warn.mock.restore());
  handleIncomingMessage(db, "3001", "/usage", undefined, "relay_sub");
  assert.equal(username("main"), "relay_new", "a username another contact of the same extension uses is not taken over");
  assert.equal(username("sub"), "relay_sub");
});
