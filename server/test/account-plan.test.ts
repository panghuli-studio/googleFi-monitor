import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { createApi } from "../src/api-core.ts";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { registerAccount } from "../src/store.ts";
import { fakeFetcher, FIXTURE } from "./helpers.ts";

test("the plan_gb migration adds a nullable column and leaves existing accounts empty", () => {
  const db = openDb(":memory:", MIGRATIONS.findIndex((sql) => sql.includes("ADD COLUMN plan_gb")));
  db.prepare("INSERT INTO accounts (id, created_at) VALUES ('100000000001', 1)").run();
  assert.ok(!(db.prepare("PRAGMA table_info(accounts)").all() as { name: string }[]).some((c) => c.name === "plan_gb"));
  migrate(db);
  assert.equal(db.pragma("user_version", { simple: true }), MIGRATIONS.length);
  assert.deepEqual(db.prepare("SELECT id, plan_gb FROM accounts").all(), [{ id: "100000000001", plan_gb: null }]);
});

async function setup() {
  const db = await openPortableDb();
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, { fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} } });
  const app = createApi(svc, { current: () => null, async start() { throw new Error("x"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } });
  const call = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const id = "100000000001";
  registerAccount(db, id);
  const plan = async () => ((await (await call("GET", "/api/state")).json()) as { accounts: { planGb: number | null }[] }).accounts[0].planGb;
  return { call, plan, id };
}

test("/api/state exposes planGb, empty by default", async () => {
  const { plan } = await setup();
  assert.equal(await plan(), null);
});

test("PUT /api/accounts/:id sets, changes and clears planGb", async () => {
  const { call, plan, id } = await setup();
  assert.equal((await call("PUT", `/api/accounts/${id}`, { planGb: 100 })).status, 200);
  assert.equal(await plan(), 100);
  assert.equal((await call("PUT", `/api/accounts/${id}`, { planGb: 10000 })).status, 200);
  assert.equal(await plan(), 10000);
  assert.equal((await call("PUT", `/api/accounts/${id}`, { planGb: 1 })).status, 200);
  assert.equal(await plan(), 1);
  assert.equal((await call("PUT", `/api/accounts/${id}`, { planGb: null })).status, 200);
  assert.equal(await plan(), null);
  await call("PUT", `/api/accounts/${id}`, { planGb: 50 });
  assert.equal((await call("PUT", `/api/accounts/${id}`, { planGb: "" })).status, 200);
  assert.equal(await plan(), null, "an empty string also clears it");
});

test("a request without planGb leaves it alone", async () => {
  const { call, plan, id } = await setup();
  await call("PUT", `/api/accounts/${id}`, { planGb: 100 });
  await call("PUT", `/api/accounts/${id}`, { name: "家里的 Fi", autoScan: false });
  assert.equal(await plan(), 100);
});

test("planGb outside 1–10000 or not an integer is a 400 and changes nothing, not even the name in the same request", async () => {
  const { call, plan, id } = await setup();
  await call("PUT", `/api/accounts/${id}`, { planGb: 100 });
  for (const bad of [0, -5, 10001, 1.5, 100.1, "abc", "100", true, {}]) {
    const res = await call("PUT", `/api/accounts/${id}`, { planGb: bad, name: "不该保存" });
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.match(((await res.json()) as { error: string }).error, /套餐流量.*1.*10000/);
  }
  assert.equal(await plan(), 100);
  const state = (await (await call("GET", "/api/state")).json()) as { accounts: { name: string | null }[] };
  assert.equal(state.accounts[0].name, null);
});
