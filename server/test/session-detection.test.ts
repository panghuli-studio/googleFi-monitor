import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, mock, test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { LoginFlow } from "../../extension/src/login-flow.ts";
import { LoginRequiredError } from "../src/parser.ts";
import { buildState } from "../src/api-core.ts";
import { CYCLE_START, ACCOUNT, FIXTURE, variant } from "./helpers.ts";
import { currentVersion, listAccounts, loadConfig, registerAccount, saveConfig, setSetting } from "../src/store.ts";

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 }));
afterEach(() => mock.timers.reset());

async function setup(read: (authuser: number) => void = () => {}, html = FIXTURE) {
  const db = await openPortableDb();
  const calls: number[] = [];
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
    async accountFetcher(authuser) {
      calls.push(authuser);
      read(authuser);
      return { html, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } };
    },
  });
  const flow = new LoginFlow(svc, { async open() { assert.fail("detection must not open a login tab"); }, async returnTo() { assert.fail("detection must not switch tabs"); } });
  return { db, svc, flow, calls };
}

test("opening the popup detects an already signed-in Fi account without a pending login", async () => {
  const { db, svc, flow, calls } = await setup();
  assert.equal(buildState(svc).account.loginStored, false);
  assert.deepEqual(await flow.detect(["https://fi.google.com/account?authuser=1#plan"]), { connected: true });
  assert.deepEqual(calls, [1, 0]);
  assert.equal(buildState(svc).account.loginOk, true);
  assert.equal(buildState(svc).cards.length, 4);
  assert.ok(buildState(svc).cards.every((card) => card.usageBytes !== null));
  assert.equal(svc.authuser(), 1);
  assert.equal(flow.pending(), null);
  db.close();
});

test("session detection synchronizes a signed-in account on the first day of a new billing cycle", async () => {
  const fixture = readFileSync(new URL("./fixtures/account-family-2026-11.html", import.meta.url), "utf8");
  const html = variant((text) => {
    const data = JSON.parse(text);
    data.history = structuredClone(data.records);
    for (const record of data.records) {
      record[10] = 1795593600;
      record[11] = 1798185600;
      record[20] = [record[2][1]];
    }
    return JSON.stringify(data);
  }, fixture);
  const { db, svc, flow, calls } = await setup(() => {}, html);
  try {
    assert.deepEqual(await flow.detect(["https://fi.google.com/account?authuser=1"]), { connected: true });
    assert.deepEqual(calls, [1, 0]);
    const state = buildState(svc);
    assert.equal(state.account.loginOk, true);
    assert.equal(state.cards.length, 2);
    assert.ok(state.cards.every((card) => card.status !== "unavailable"));
    assert.equal(state.accounts[0].cycle?.start, 1795593600);
    assert.equal(state.accounts[0].cycle?.end, 1798185600);
    assert.equal(state.accounts[0].daily.length, 1);
  } finally { db.close(); }
});

test("automatic detection respects disabled auto-scan and does not restore manually deleted cards", async () => {
  const { db, svc, flow, calls } = await setup();
  registerAccount(db, "100000000001", 1);
  db.prepare("UPDATE accounts SET auto_scan = 0").run();
  await flow.detect([]);
  assert.equal(loadConfig(db).cards.length, 0);
  db.prepare("UPDATE accounts SET auto_scan = 1").run();
  await svc.useAccount(1);
  const cfg = loadConfig(db);
  assert.equal(cfg.cards.length, 4);
  const removed = cfg.cards.pop()!;
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  await flow.detect([]);
  assert.equal(loadConfig(db).cards.length, 3);
  assert.ok(!loadConfig(db).cards.some((card) => card.fiDeviceId === removed.fiDeviceId));
  assert.deepEqual(calls, [1, 1]);
  db.close();
});

test("session detection only uses Fi account URLs and reads each authuser once", async () => {
  const { db, flow, calls } = await setup();
  await flow.detect(["https://example.com/account?authuser=8", "https://fi.google.com/shop?authuser=7", "https://fi.google.com/account?authuser=1", "https://fi.google.com/account?authuser=1#plan"]);
  assert.deepEqual(calls, [1, 0]);
  db.close();
});

test("a signed-out session invalidates the cached login marker", async () => {
  let expired = false;
  const { db, svc, flow } = await setup(() => { if (expired) throw new LoginRequiredError(); });
  await svc.useAccount(1);
  expired = true;
  setSetting(db, "telegram_enabled", "0");
  db.prepare("UPDATE rounds SET started_at=started_at-99999").run();
  assert.deepEqual(await flow.detect([]), { connected: false });
  assert.equal(buildState(svc).account.loginOk, false);
  db.close();
});

test("a closed Fi tab does not prevent checking the browser session", async () => {
  const { db, flow, calls } = await setup();
  assert.deepEqual(await flow.detect([]), { connected: true });
  assert.deepEqual(calls, [0, 1]);
  db.close();
});

test("network errors do not turn a known account into a signed-out account", async () => {
  let offline = false;
  const { db, svc, flow } = await setup(() => { if (offline) throw new TypeError("Failed to fetch"); });
  await svc.useAccount(1);
  offline = true;
  setSetting(db, "telegram_enabled", "0");
  db.prepare("UPDATE rounds SET started_at=started_at-99999").run();
  await assert.rejects(flow.detect([]), /网络/);
  assert.equal(buildState(svc).account.loginOk, true);
  db.close();
});

test("the reason a signed-in account cannot be read is shown instead of a generic network message", async () => {
  const { db, flow } = await setup(() => { throw new Error("账户页返回 HTTP 403"); });
  await assert.rejects(flow.detect([]), /登录状态：账户页返回 HTTP 403/);
  db.close();
});

test("a remembered sign-out is re-checked at once, even though the account is not due", async () => {
  let expired = false;
  const { db, svc, flow, calls } = await setup(() => { if (expired) throw new LoginRequiredError(); });
  await svc.useAccount(1);
  expired = true;
  await svc.collectNow();
  expired = false;
  calls.length = 0;
  assert.deepEqual(await flow.detect([]), { connected: true });
  assert.deepEqual(calls, [1]);
  assert.equal(buildState(svc).account.loginOk, true);
  db.close();
});

test("first use finds a Fi account that is not the browser's first Google account", async () => {
  const { db, flow, calls } = await setup((authuser) => { if (authuser < 2) throw new Error("not a Fi account"); });
  assert.deepEqual(await flow.detect([]), { connected: true });
  assert.deepEqual(calls, [0, 1, 2, 3]);
  db.close();
});

test("first use stops probing when offline, but reads past redirects up to the signed-in limit", async () => {
  {
    const { db, flow, calls } = await setup(() => { throw new TypeError("Failed to fetch"); });
    await flow.detect([]).catch(() => undefined);
    assert.deepEqual(calls, [0]);
    db.close();
  }
  {
    const { db, flow, calls } = await setup(() => { throw new LoginRequiredError(); });
    assert.deepEqual(await flow.detect([]), { connected: false });
    assert.deepEqual(calls, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    db.close();
  }
});

test("usage is collected on schedule without any Telegram setup", async () => {
  const { db, svc, flow, calls } = await setup();
  await flow.detect([]);
  db.prepare("UPDATE rounds SET started_at=started_at-99999").run();
  calls.length = 0;
  assert.equal((await svc.collectAutomatic()).cards, 4);
  assert.deepEqual(calls, [0]);
  assert.deepEqual(buildState(svc).readiness.missing, []);
  db.close();
});

function unreachableTelegram() {
  const waiting: (() => void)[] = [];
  const request = (async () => { await new Promise<void>((resolve) => waiting.push(resolve)); throw new TypeError("unreachable"); }) as typeof fetch;
  return { request, waiting };
}

async function setupWithTelegram() {
  const db = await openPortableDb();
  const telegram = unreachableTelegram();
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
    async accountFetcher() { return { html: FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } }; },
    telegramFetch: telegram.request,
  });
  await svc.useAccount(0);
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  return { db, svc, telegram };
}

test("the popup check answers without waiting for an unreachable Telegram", async () => {
  const { db, svc } = await setupWithTelegram();
  const flow = new LoginFlow(svc, { async open() { return {}; }, async returnTo() {} });
  const result = await Promise.race([flow.detect([]), new Promise((resolve) => setTimeout(resolve, 1000, "still waiting"))]);
  assert.deepEqual(result, { connected: true });
  db.close();
});

test("overlapping Telegram syncs share one request instead of queueing", async () => {
  const { db, svc, telegram } = await setupWithTelegram();
  const syncs = Array.from({ length: 5 }, () => svc.syncTelegram());
  while (!telegram.waiting.length) await new Promise((resolve) => setImmediate(resolve));
  telegram.waiting.shift()!();
  await Promise.race([Promise.all(syncs), new Promise((_, reject) => setTimeout(reject, 1000, new Error("a second request was queued")))]);
  assert.equal(telegram.waiting.length, 0);
  db.close();
});

const SECOND_ACCOUNT = "200000000002";
const secondPage = variant((text) => text.replaceAll(ACCOUNT, SECOND_ACCOUNT).replaceAll("device-1000000000000000", "device-2000000000000000"));

function browserWith(pages: Record<number, string>, redirected: number[] = []) {
  return (authuser: number) => {
    if (authuser >= 8 || redirected.includes(authuser)) throw new LoginRequiredError();
    if (!(authuser in pages)) throw new Error("not a Fi account");
  };
}

async function setupPages(pages: Record<number, string>, redirected: number[] = []) {
  const db = await openPortableDb();
  const calls: number[] = [];
  const present = browserWith(pages, redirected);
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
    async accountFetcher(authuser) {
      calls.push(authuser);
      present(authuser);
      return { html: pages[authuser]!, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } };
    },
  });
  const flow = new LoginFlow(svc, { async open() { assert.fail("detection must not open a login tab"); }, async returnTo() { assert.fail("detection must not switch tabs"); } });
  return { db, svc, flow, calls };
}

test("first use adds every Fi account signed in to the browser, not just the first", async () => {
  const { db, flow } = await setupPages({ 1: FIXTURE, 6: secondPage });
  assert.deepEqual(await flow.detect([]), { connected: true });
  assert.deepEqual(listAccounts(db).map((account) => [account.id, account.authuser]).sort(), [[ACCOUNT, 1], [SECOND_ACCOUNT, 6]]);
  db.close();
});

test("adding a Fi account lists every signed-in Fi account, marks added ones and adds nothing by itself", async () => {
  const { db, svc, flow, calls } = await setupPages({ 1: FIXTURE, 6: secondPage });
  await svc.useAccount(1);
  calls.length = 0;
  const { accounts } = await flow.signedIn();
  assert.deepEqual(accounts.map((a) => [a.authuser, a.accountId, a.added]), [[1, ACCOUNT, true], [6, SECOND_ACCOUNT, false]]);
  assert.equal(listAccounts(db).length, 1);
  assert.deepEqual(await flow.addSignedIn([{ authuser: 6, accountId: SECOND_ACCOUNT }]), { added: 1 });
  assert.deepEqual(listAccounts(db).map((account) => [account.id, account.authuser]).sort(), [[ACCOUNT, 1], [SECOND_ACCOUNT, 6]]);
  db.close();
});

test("listing stops when an index serves an account already listed", async () => {
  const { db, flow, calls } = await setupPages({ 1: FIXTURE, 2: FIXTURE, 3: secondPage });
  const { accounts } = await flow.signedIn();
  assert.deepEqual(accounts.map((a) => a.authuser), [1]);
  assert.deepEqual(calls, [0, 1, 2]);
  db.close();
});

test("adding refuses an index that no longer serves the picked account", async () => {
  const { db, flow } = await setupPages({ 1: FIXTURE, 6: secondPage });
  await assert.rejects(flow.addSignedIn([{ authuser: 1, accountId: SECOND_ACCOUNT }]), /顺序/);
  assert.equal(listAccounts(db).length, 0);
  db.close();
});

test("listing while offline reports the network instead of an empty list", async () => {
  const db = await openPortableDb();
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, { async accountFetcher() { throw new TypeError("Failed to fetch"); } });
  const flow = new LoginFlow(svc, { async open() { return {}; }, async returnTo() {} });
  await assert.rejects(flow.signedIn(), /网络/);
  db.close();
});

test("a Google account without Fi that redirects does not hide the Fi accounts after it", async () => {
  const { db, flow } = await setupPages({ 1: FIXTURE, 2: secondPage }, [0]);
  assert.deepEqual(await flow.detect([]), { connected: true });
  assert.deepEqual(listAccounts(db).map((account) => account.authuser).sort(), [1, 2]);
  const { accounts } = await flow.signedIn();
  assert.deepEqual(accounts.map((a) => [a.authuser, a.added]), [[1, true], [2, true]]);
  db.close();
});
