import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { LoginFlow } from "../../extension/src/login-flow.ts";
import { createApi, buildState } from "../src/api-core.ts";
import { accountCollectionAt, accountIntervalMinutes, dueAccountIds, cardIsStale } from "../src/account-schedule.ts";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { Service } from "../src/service.ts";
import { currentVersion, listAccounts, listCards, loadConfig, now, registerAccount, saveConfig, setAuthuser, setSetting } from "../src/store.ts";
import { ACCOUNT, configuredDb, FIXTURE, variant } from "./helpers.ts";

const SECOND = "200000000002";
const second = variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000"));
function addSecond(db: ReturnType<typeof configuredDb>) {
  const config = loadConfig(db);
  config.cards.push({ ...config.cards[0], id: "main_second", accountId: SECOND, fiDeviceId: "device-2000000000000000001", displayName: "Second" });
  saveConfig(db, config, currentVersion(db));
  setAuthuser(db, 0, ACCOUNT);
  setAuthuser(db, 1, SECOND);
}
function interval(db: ReturnType<typeof configuredDb>, id: string, minutes: number) {
  db.prepare("UPDATE accounts SET collect_interval_minutes=? WHERE id=?").run(minutes, id);
}
function attempt(db: ReturnType<typeof configuredDb>, id: string, at: number, ok = 1) {
  db.prepare("INSERT INTO rounds(started_at,finished_at,account_id,ok) VALUES (?,?,?,?)").run(at, at, id, ok);
}

test("migration preserves legacy six-hour and custom minute defaults; native and portable storage keep overrides", async () => {
  for (const minutes of [360, 7]) {
    const db = openDb(":memory:", MIGRATIONS.length - 1);
    registerAccount(db, ACCOUNT);
    setSetting(db, "interval_hours", String(minutes / 60));
    migrate(db);
    assert.equal(listAccounts(db)[0].refreshIntervalMinutes, null);
    assert.equal(accountIntervalMinutes(db, listAccounts(db)[0]), minutes);
    interval(db, ACCOUNT, 0);
    const portable = await openPortableDb(db.serialize());
    assert.equal(accountIntervalMinutes(portable, listAccounts(portable)[0]), null);
    interval(portable, ACCOUNT, 15);
    const reopened = await openPortableDb(portable.export());
    assert.equal(accountIntervalMinutes(reopened, listAccounts(reopened)[0]), 15);
    reopened.close(); portable.close(); db.close();
  }
});

test("per-account deadlines use attempts, preserve different intervals, and suppress disabled stale alarms", () => {
  const db = configuredDb(); addSecond(db);
  interval(db, ACCOUNT, 15); interval(db, SECOND, 360);
  const time = now();
  db.prepare("UPDATE cards SET first_configured_at=?").run(time - 99999);
  attempt(db, ACCOUNT, time - 901, 0); attempt(db, SECOND, time - 901);
  assert.deepEqual(dueAccountIds(db, time), [ACCOUNT]);
  assert.equal(accountCollectionAt(db, listAccounts(db)[0], time), time - 1);
  assert.equal(cardIsStale(db, listCards(db).find((card) => card.accountId === ACCOUNT)!, time - 2500, time), true);
  const other = listCards(db).find((card) => card.accountId === SECOND)!;
  assert.equal(cardIsStale(db, other, time - 2500, time), false);
  interval(db, ACCOUNT, 0);
  assert.deepEqual(dueAccountIds(db, time), []);
  assert.equal(cardIsStale(db, listCards(db).find((card) => card.accountId === ACCOUNT)!, time - 999999, time), false);
  db.close();
});

test("an unconnected main contact pauses no account; two main cards pause only their own", () => {
  const db = configuredDb(); addSecond(db);
  db.prepare("UPDATE cards SET contact='c1' WHERE account_id=?").run(SECOND);
  db.prepare("UPDATE contacts SET chat_id=NULL WHERE key='c1'").run();
  assert.deepEqual(dueAccountIds(db, now()), [ACCOUNT, SECOND]);
  const config = loadConfig(db);
  config.cards.push({ ...config.cards.find((card) => card.id === "main_second")!, id: "extra_main", fiDeviceId: "device-2000000000000000002", displayName: "Extra" });
  saveConfig(db, config, currentVersion(db), { allowIncomplete: true });
  assert.deepEqual(dueAccountIds(db, now()), [ACCOUNT]);
  db.close();
});

test("server automatic collection isolates failed accounts; disabled accounts remain manually collectible", async () => {
  const db = configuredDb(); addSecond(db);
  interval(db, ACCOUNT, 15); interval(db, SECOND, 30);
  const dir = mkdtempSync(join(tmpdir(), "fi-refresh-"));
  const calls: number[] = [];
  const svc = new Service({ db, dataDir: dir, telegram: false, sender: { requiresToken: false, async send() {} }, async fetcher(state, _timeout, authuser) {
    calls.push(authuser!);
    if (authuser === 0) throw new Error("offline");
    return { html: second, finalUrl: "https://fi.google.com/account", status: 200, storageState: state };
  } });
  try {
    assert.equal((await svc.collectAutomatic()).ok, false);
    assert.deepEqual(calls, [0, 1]);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM samples WHERE card_id='main_second'").get() as { n: number }).n, 1);
    await svc.collectAutomatic(); assert.deepEqual(calls, [0, 1]);
    interval(db, SECOND, 0);
    await svc.collectNow(SECOND); assert.deepEqual(calls, [0, 1, 1]);
  } finally { svc.stop(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("account API validates and persists intervals atomically and manual refresh reads only the selected account", async () => {
  const source = configuredDb(); addSecond(source);
  const db = await openPortableDb((source as ReturnType<typeof openDb>).serialize()); source.close();
  const calls: number[] = [];
  const alarms = new Map<string, number>();
  const svc = new BrowserMonitor(db, { async persist() {}, async openFi() {}, async alarm(name, period) { alarms.set(name, period); }, async clearAlarm(name) { alarms.delete(name); } }, {
    sender: { requiresToken: false, async send() {} }, async fetcher(state, _timeout, index) { calls.push(index!); return { html: index === 1 ? second : FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: state }; },
  });
  const app = createApi(svc, { current: () => null, async start() { throw new Error("unused"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } });
  const put = (body: unknown) => app.request(`/api/accounts/${ACCOUNT}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  for (const bad of [0, 7, -1, 15.5, "15", true]) {
    assert.equal((await put({ name: "must not save", collectIntervalMinutes: bad })).status, 400);
    assert.notEqual(listAccounts(db)[0].name, "must not save");
  }
  assert.equal((await put({ collectIntervalMinutes: null })).status, 200);
  assert.equal(buildState(svc).accounts[0].collectIntervalMinutes, null);
  assert.equal(alarms.has(`monitor:collect:${ACCOUNT}`), false);
  assert.equal((await app.request(`/api/accounts/${ACCOUNT}/collect`, { method: "POST" })).status, 200);
  assert.deepEqual(calls, [0]);
  await svc.collectAutomatic(ACCOUNT); assert.deepEqual(calls, [0]);
  assert.equal((await app.request("/api/accounts/missing/collect", { method: "POST" })).status, 404);
  for (const minutes of [15, 30, 60, 360]) {
    assert.equal((await put({ collectIntervalMinutes: minutes })).status, 200);
    assert.equal(alarms.get(`monitor:collect:${ACCOUNT}`), minutes);
  }
  setSetting(db, "interval_hours", "2");
  assert.equal(buildState(svc).accounts.find((account) => account.id === ACCOUNT)!.collectIntervalMinutes, 360);
  setSetting(db, "browser_hosting_enabled", "1");
  await svc.schedule(); assert.equal([...alarms.keys()].some((name) => name.startsWith("monitor:collect")), false);
  await svc.collectAutomatic(ACCOUNT); assert.deepEqual(calls, [0]);
  await assert.rejects(svc.collectNow(ACCOUNT), /请先连接网页版后台/);
  await assert.rejects(svc.useAccount(0), /托管/);
  const flow = new LoginFlow(svc, { async open() { assert.fail("no login tab"); }, async returnTo() {} });
  await assert.rejects(flow.detect([]), /请先连接网页版后台/);
  assert.deepEqual(calls, [0]);
  db.close();
});

test("server timer refreshes only the account whose deadline arrived", async (context) => {
  const db = configuredDb(); addSecond(db);
  interval(db, ACCOUNT, 15); interval(db, SECOND, 360);
  const at = now(); attempt(db, ACCOUNT, at - 899); attempt(db, SECOND, at - 899);
  const dir = mkdtempSync(join(tmpdir(), "fi-refresh-timer-"));
  const calls: number[] = [];
  let done!: () => void;
  const collected = new Promise<void>((resolve) => { done = resolve; });
  const svc = new Service({ db, dataDir: dir, telegram: false, sender: { requiresToken: false, async send() {} }, async fetcher(state, _timeout, authuser) {
    calls.push(authuser!); done();
    return { html: FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: state };
  } });
  context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  try {
    svc.schedule(); context.mock.timers.tick(1000); await collected;
    await svc.lock.waitForUnlock();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [0]);
  } finally { svc.stop(); context.mock.timers.reset(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("opening the popup never bypasses a known account's deadline or disabled collection", async () => {
  const source = configuredDb();
  const db = await openPortableDb((source as ReturnType<typeof openDb>).serialize()); source.close();
  let calls = 0;
  const svc = new BrowserMonitor(db, { async persist() {}, async openFi() {}, async alarm() {}, async clearAlarm() {} }, {
    sender: { requiresToken: false, async send() {} }, async accountFetcher() { calls++; return { html: FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } }; },
  });
  await svc.useAccount(0);
  const flow = new LoginFlow(svc, { async open() { assert.fail("no login tab"); }, async returnTo() {} });
  await flow.detect(["https://fi.google.com/account?authuser=0"]);
  assert.equal(calls, 1);
  interval(db, ACCOUNT, 0); db.prepare("UPDATE rounds SET started_at=0").run();
  await flow.detect([]); await svc.collectAutomatic(ACCOUNT);
  assert.equal(calls, 1);
  await svc.collectNow(ACCOUNT); assert.equal(calls, 2);
  db.close();
});

test("state marks an account as collecting while its page is being read, and says when the next read is due", async () => {
  const source = configuredDb();
  const db = await openPortableDb((source as ReturnType<typeof openDb>).serialize()); source.close();
  let during: boolean | undefined;
  const svc: BrowserMonitor = new BrowserMonitor(db, { async persist() {}, async openFi() {}, async alarm() {}, async clearAlarm() {} }, {
    sender: { requiresToken: false, async send() {} }, async fetcher(state) {
      during = buildState(svc).accounts[0].collecting;
      return { html: FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: state };
    },
  });
  setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
  interval(db, ACCOUNT, 15);
  await svc.collectNow(ACCOUNT);
  assert.equal(during, true);
  const account = buildState(svc).accounts[0];
  assert.equal(account.collecting, false);
  assert.equal(account.nextCollectAt, accountCollectionAt(db, listAccounts(db)[0], now()));
  interval(db, ACCOUNT, 0);
  assert.equal(buildState(svc).accounts[0].nextCollectAt, null);
  db.close();
});
