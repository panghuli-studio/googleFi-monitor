import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { LoginFlow } from "../../extension/src/login-flow.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { buildState, createApi } from "../src/api-core.ts";
import { getSetting, listAccounts, listCards, registerAccount } from "../src/store.ts";
import { ACCOUNT, FIXTURE, variant } from "./helpers.ts";

const SECOND = "200000000002";
const second = variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000"));

async function setup() {
  const db = await openPortableDb();
  let reads = 0;
  const svc = new BrowserMonitor(db, { async persist() {}, async openFi() {}, async alarm() {}, async clearAlarm() {} }, {
    sender: { requiresToken: false, async send() {} },
    async accountFetcher(authuser) { reads++; return { html: authuser === 1 ? second : FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } }; },
  });
  const app = createApi(svc, { current: () => null, async start() { throw new Error("unused"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } });
  const flow = new LoginFlow(svc, { async open() { return {}; }, async returnTo() {} });
  const remove = (id: string) => app.request(`/api/accounts/${id}`, { method: "DELETE" });
  const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { db, svc, flow, remove, count, reads: () => reads };
}

test("deleting an account removes its cards and history and leaves the other account alone", async () => {
  const { db, svc, remove, count } = await setup();
  await svc.useAccount(0); await svc.useAccount(1);
  const kept = listCards(db).filter((c) => c.accountId === SECOND).length;
  const contacts = count("contacts");
  assert.equal((await remove(ACCOUNT)).status, 200);
  assert.deepEqual(listAccounts(db).map((a) => a.id), [SECOND]);
  assert.deepEqual(listCards(db).map((c) => c.accountId), Array(kept).fill(SECOND));
  for (const table of ["samples", "card_state"]) assert.equal(count(table), kept, table);
  assert.equal(count("ignored_cards"), 0, "a deleted account's cards are not remembered as ignored");
  assert.equal(count("contacts"), contacts);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM rounds WHERE account_id = ?").get(ACCOUNT) as { n: number }).n, 0);
  assert.ok(getSetting(db, "storage_state"));
  assert.equal((await remove("missing")).status, 404);
  await new Promise((resolve) => setTimeout(resolve, 20));
  db.close();
});

test("after the last account is deleted nothing brings it back until the user adds it again", async () => {
  const { db, svc, flow, remove, reads } = await setup();
  await svc.useAccount(0);
  assert.equal((await remove(ACCOUNT)).status, 200);
  assert.equal(getSetting(db, "storage_state"), null);
  const before = reads();
  assert.deepEqual(await flow.detect(["https://fi.google.com/account?authuser=0"]), { connected: false });
  await svc.collectAutomatic();
  await svc.collectNow();
  assert.equal(reads(), before);
  assert.deepEqual(buildState(svc).accounts, []);
  await svc.useAccount(0);
  assert.deepEqual(listAccounts(db).map((a) => a.id), [ACCOUNT]);
  assert.ok(listCards(db).length > 0);
  await new Promise((resolve) => setTimeout(resolve, 20));
  db.close();
});

test("the unidentified placeholder account can be deleted too", async () => {
  const { db, remove } = await setup();
  db.prepare("INSERT INTO accounts (id, created_at) VALUES ('unbound', 0)").run();
  registerAccount(db, ACCOUNT);
  db.prepare("INSERT INTO accounts (id, created_at) VALUES ('unbound', 0)").run();
  assert.equal((await remove("unbound")).status, 200);
  assert.deepEqual(listAccounts(db).map((a) => a.id), [ACCOUNT]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  db.close();
});
