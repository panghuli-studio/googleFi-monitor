import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { LoginFlow } from "../../extension/src/login-flow.ts";
import { LoginRequiredError } from "../src/parser.ts";
import { buildState } from "../src/api-core.ts";
import { FIXTURE } from "./helpers.ts";

async function setup(read: (authuser: number) => void = () => {}) {
  const db = await openPortableDb();
  const calls: number[] = [];
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
    async accountFetcher(authuser) {
      calls.push(authuser);
      read(authuser);
      return { html: FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } };
    },
  });
  const flow = new LoginFlow(svc, { async open() { assert.fail("detection must not open a login tab"); }, async returnTo() { assert.fail("detection must not switch tabs"); } });
  return { db, svc, flow, calls };
}

test("opening the popup detects an already signed-in Fi account without a pending login", async () => {
  const { db, svc, flow, calls } = await setup();
  assert.equal(buildState(svc).account.loginStored, false);
  assert.deepEqual(await flow.detect(["https://fi.google.com/account?authuser=1#plan"]), { connected: true });
  assert.deepEqual(calls, [1]);
  assert.equal(buildState(svc).account.loginOk, true);
  assert.equal(svc.authuser(), 1);
  assert.equal(flow.pending(), null);
  db.close();
});

test("session detection only uses Fi account URLs and reads each authuser once", async () => {
  const { db, flow, calls } = await setup();
  await flow.detect(["https://example.com/account?authuser=8", "https://fi.google.com/shop?authuser=7", "https://fi.google.com/account?authuser=1", "https://fi.google.com/account?authuser=1#plan"]);
  assert.deepEqual(calls, [1]);
  db.close();
});

test("a signed-out session invalidates the cached login marker", async () => {
  let expired = false;
  const { db, svc, flow } = await setup(() => { if (expired) throw new LoginRequiredError(); });
  await svc.useAccount(1);
  expired = true;
  assert.deepEqual(await flow.detect([]), { connected: false });
  assert.equal(buildState(svc).account.loginOk, false);
  db.close();
});

test("a closed Fi tab does not prevent checking the browser session", async () => {
  const { db, flow, calls } = await setup();
  assert.deepEqual(await flow.detect([]), { connected: true });
  assert.deepEqual(calls, [0]);
  db.close();
});

test("network errors do not turn a known account into a signed-out account", async () => {
  let offline = false;
  const { db, svc, flow } = await setup(() => { if (offline) throw new TypeError("Failed to fetch"); });
  await svc.useAccount(1);
  offline = true;
  await assert.rejects(flow.detect([]), /网络/);
  assert.equal(buildState(svc).account.loginOk, true);
  db.close();
});
