import assert from "node:assert/strict";
import { test } from "node:test";
import { broadcastAudience, broadcastCommand } from "../src/broadcast.ts";
import { flushOutbox } from "../src/notifier.ts";
import { currentVersion, loadConfig, saveConfig, registerAccount, setSetting } from "../src/store.ts";
import { configuredDb } from "./helpers.ts";

const pending = (db: ReturnType<typeof configuredDb>) => (db.prepare("SELECT COUNT(*) AS n FROM outbox").get() as { n: number }).n;

test("broadcast previews deduplicated linked secondary contacts and sends only after the same owner confirms once", async () => {
  const db = configuredDb();
  try {
    const audience = broadcastAudience(db, "1001");
    assert.equal(audience.recipients.length, 2);
    assert.equal(pending(db), 0);
    const draft = broadcastCommand(db, "1001", "A fixture announcement", 100);
    assert.ok(draft.draftId); assert.equal(pending(db), 0);
    broadcastCommand(db, "1002", `confirm ${draft.draftId}`, 101);
    assert.equal(pending(db), 0);
    broadcastCommand(db, "1001", `confirm ${draft.draftId}`, 101);
    broadcastCommand(db, "1001", `confirm ${draft.draftId}`, 102);
    assert.equal(pending(db), 2);
    const sent: { chat: string; text: string }[] = [];
    await flushOutbox(db, { requiresToken: false, async send(_token, chat, text) { sent.push({ chat, text }); } }, 102);
    assert.deepEqual(sent.map((r) => r.chat).sort(), ["1002", "1003"]);
    assert.ok(sent.every((r) => r.text === "A fixture announcement"));
    await flushOutbox(db, { requiresToken: false, async send(_token, chat, text) { sent.push({ chat, text }); } }, 103);
    assert.equal(sent.length, 3); assert.equal(sent[2].chat, "1001"); assert.match(sent[2].text, /成功 2 人/);
    await flushOutbox(db, { requiresToken: false, async send() { assert.fail("no duplicate receipt"); } }, 104);
  } finally { db.close(); }
});

test("cancelled, expired and changed broadcast previews cannot enqueue messages", () => {
  const db = configuredDb();
  try {
    let draft = broadcastCommand(db, "1001", "A", 100);
    broadcastCommand(db, "1001", `cancel ${draft.draftId}`, 101);
    broadcastCommand(db, "1001", `confirm ${draft.draftId}`, 102);
    assert.equal(pending(db), 0);
    draft = broadcastCommand(db, "1001", "B", 100);
    broadcastCommand(db, "1001", `confirm ${draft.draftId}`, 701);
    assert.equal(pending(db), 0);
    draft = broadcastCommand(db, "1001", "C", 100);
    const cfg = loadConfig(db); cfg.cards[1].contact = null;
    saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
    assert.match(broadcastCommand(db, "1001", `confirm ${draft.draftId}`, 101).text, /变化/);
    assert.equal(pending(db), 0);
    assert.equal(broadcastCommand(db, "1002", "No access").draftId, undefined);
  } finally { db.close(); }
});

test("delivery rechecks ownership and fixed private-chat identities; another account is never targeted", async () => {
  const db = configuredDb();
  try {
    registerAccount(db, "other-account");
    db.prepare("UPDATE cards SET account_id = ?, role = 'main' WHERE id = 'data_b'").run("other-account");
    db.prepare("UPDATE cards SET account_id = ? WHERE id = 'data_c'").run("other-account");
    assert.deepEqual(broadcastAudience(db, "1001").recipients.map((r) => r.chatId), ["1002"]);
    const draft = broadcastCommand(db, "1001", "Only my account", 100);
    broadcastCommand(db, "1001", `confirm ${draft.draftId}`, 101);
    db.prepare("UPDATE contacts SET chat_id = '9999' WHERE key = 'c1'").run();
    await flushOutbox(db, { requiresToken: false, async send() { assert.fail("rebound chat must not receive the earlier message"); } }, 102);
    assert.equal((db.prepare("SELECT status FROM outbox ORDER BY id LIMIT 1").get() as { status: string }).status, "cancelled");
    setSetting(db, "notify_enabled", "0");
  } finally { db.close(); }
});
