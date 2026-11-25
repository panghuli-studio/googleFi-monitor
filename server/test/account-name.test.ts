import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { createApi } from "../src/api-core.ts";
import { registerAccount } from "../src/store.ts";
import { fakeFetcher, FIXTURE } from "./helpers.ts";

test("an account can be renamed, and an empty name goes back to the default", async () => {
  const db = await openPortableDb();
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, { fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} } });
  const app = createApi(svc, { current: () => null, async start() { throw new Error("x"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } });
  const call = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const names = async () => ((await (await call("GET", "/api/state")).json()) as { accounts: { name: string | null }[] }).accounts.map((a) => a.name);
  registerAccount(db, "100000000001");
  assert.deepEqual(await names(), [null]);
  const id = ((await (await call("GET", "/api/state")).json()) as { accounts: { id: string }[] }).accounts[0].id;
  assert.equal((await call("PUT", `/api/accounts/${id}`, { name: "  家里的 Fi  " })).status, 200);
  assert.deepEqual(await names(), ["家里的 Fi"]);
  await call("PUT", `/api/accounts/${id}`, { name: "" });
  assert.deepEqual(await names(), [null]);
});
