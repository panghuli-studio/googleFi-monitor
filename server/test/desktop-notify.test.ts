import assert from "node:assert/strict";
import { test } from "node:test";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { openPortableDb } from "../../extension/src/database.ts";
import { openIncident } from "../src/events.ts";
import { bindAccount, listAccounts } from "../src/store.ts";
import { fakeFetcher, FIXTURE } from "./helpers.ts";

async function monitor() {
  const db = await openPortableDb();
  const shown: [string, string, string][] = [];
  const svc = new BrowserMonitor(db, {
    async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {},
    async notify(id, title, message) { shown.push([id, title, message]); },
  }, { fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} } });
  return { db, svc, shown };
}

test("desktop notifications skip events from before the first check and show each new alert once", async () => {
  const { db, svc, shown } = await monitor();
  bindAccount(db, "100000000001");
  openIncident(db, "login", "100000000001", "旧告警");
  await svc.flush();
  assert.deepEqual(shown, []);
  openIncident(db, "inventory", "100000000001", "卡列表核验失败了");
  await svc.flush();
  await svc.flush();
  assert.deepEqual(shown.map((s) => [s[1], s[2]]), [["卡列表核验失败", "卡列表核验失败了"]]);
});

test("a second Google Fi account is registered instead of rejected", async () => {
  const { db, svc } = await monitor();
  bindAccount(db, "200000000002");
  const page = FIXTURE;
  (svc as unknown as { accountFetcher: unknown }).accountFetcher = async (_a: number, _t: number) => ({ html: page, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } });
  const r = await svc.useAccount(2);
  assert.equal(r.ok, true);
  assert.deepEqual(listAccounts(db).map((a) => [a.id, a.authuser]).sort(), [["100000000001", 2], ["200000000002", null]]);
});
