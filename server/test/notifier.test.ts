import assert from "node:assert/strict";
import { GrammyError, HttpError } from "grammy";
import { test } from "node:test";
import { openIncident } from "../src/events.ts";
import { collectRound } from "../src/collector.ts";
import { classifyError, flushOutbox, sendTestMessage } from "../src/notifier.ts";
import { allAdminContacts, currentVersion, loadConfig, saveConfig, setSetting } from "../src/store.ts";
import { ACCOUNT, configuredDb, DATA_A, fakeFetcher, GiB, outbox, withUsage } from "./helpers.ts";

const grammyError = (code: number) =>
  new GrammyError("Call to 'sendMessage' failed!", { ok: false, error_code: code, description: "x" }, "sendMessage", {});

async function dbWithPending() {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  return db;
}

test("without a token nothing is sent and messages stay pending", async () => {
  const db = await dbWithPending();
  let calls = 0;
  assert.equal(await flushOutbox(db, { send: async () => void calls++ }), 0);
  assert.equal(calls, 0);
  assert.deepEqual(outbox(db).map((x) => x.status), ["pending"]);
});

test("a sent message is never sent again", async () => {
  const db = await dbWithPending();
  setSetting(db, "telegram_token", "1:abc");
  let calls = 0;
  const sender = { send: async () => void calls++ };
  await flushOutbox(db, sender);
  await flushOutbox(db, sender);
  assert.equal(calls, 1);
});

test("temporary errors back off and retry", async () => {
  const db = await dbWithPending();
  setSetting(db, "telegram_token", "1:abc");
  await flushOutbox(db, { send: async () => { throw grammyError(429); } });
  assert.deepEqual(outbox(db).map((x) => x.status), ["pending"]);
  let calls = 0;
  await flushOutbox(db, { send: async () => void calls++ });
  assert.equal(calls, 0, "not retried before the backoff elapses");
  await flushOutbox(db, { send: async () => void calls++ }, Math.floor(Date.now() / 1000) + 3600);
  assert.equal(calls, 1);
});

test("a permanent error stops retrying and opens a notification incident for the admin", async () => {
  const db = await dbWithPending();
  setSetting(db, "telegram_token", "1:abc");
  const sent: string[] = [];
  await flushOutbox(db, {
    send: async (_t, chat) => {
      if (chat === "1002") throw grammyError(403);
      sent.push(chat);
    },
  });
  await flushOutbox(db, { send: async (_t, chat) => void sent.push(chat) });
  const rows = outbox(db);
  assert.equal(rows[0].status, "failed");
  assert.equal(rows[1].incident_key, "notify_failed:c1");
  assert.deepEqual(sent, ["1001"]);
  await sendTestMessage(db, "c1", { send: async () => {} });
  assert.equal(outbox(db).at(-1)?.kind, "incident_recover");
});

test("error classification", () => {
  assert.equal(classifyError(grammyError(429)), "temporary");
  assert.equal(classifyError(grammyError(502)), "temporary");
  assert.equal(classifyError(grammyError(400)), "permanent");
  assert.equal(classifyError(grammyError(403)), "permanent");
  assert.equal(classifyError(new HttpError("network", new Error("ECONNRESET"))), "temporary");
});


test("an admin who moved to another account cannot receive queued alerts from the old account", async () => {
  const db = configuredDb();
  setSetting(db, "telegram_token", "1:abc");
  openIncident(db, "login", ACCOUNT, "old account login expired", { accountId: ACCOUNT });
  const cfg = loadConfig(db);
  cfg.cards.push({ ...cfg.cards[0], id: "other_main", fiDeviceId: "device-other-main", accountId: "other-account" });
  cfg.cards.find((card) => card.id === "main")!.contact = "c1";
  cfg.adminContacts = ["c1", "admin"];
  saveConfig(db, cfg, currentVersion(db));
  assert.ok(allAdminContacts(db).includes("admin"));
  let sent = 0;
  await flushOutbox(db, { send: async () => { sent++; } });
  assert.equal(sent, 0);
  assert.equal(outbox(db)[0].status, "cancelled");
  db.close();
});
