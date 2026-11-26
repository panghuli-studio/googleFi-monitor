import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Hono } from "hono";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { LoginFlow } from "../../extension/src/login-flow.ts";
import { createApi } from "../src/api-core.ts";
import { createRelayApi, handleRelayMessage, issueRelayPairing } from "../src/relay.ts";
import { boundAccountId, getSetting, primaryAccount, setSetting } from "../src/store.ts";
import { fakeFetcher, FIXTURE, freshDb } from "./helpers.ts";

test("the extension reuses scan, central Telegram binding, thresholds and durable history", async (t) => {
  const hubDb = freshDb();
  setSetting(hubDb, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(hubDb, "telegram_bot_username", "sample_bot");
  const hub = new Hono().route("/relay", createRelayApi(hubDb));
  const requests: string[] = [];
  const transport = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    assert.ok(String(input).startsWith("https://hub.example/relay/"));
    if (init?.body) requests.push(String(init.body));
    return hub.request(String(input), init);
  });
  t.after(() => { transport.mock.restore(); hubDb.close(); });
  const db = await openPortableDb();
  let persisted: Uint8Array = new Uint8Array();
  const svc = new BrowserMonitor(db, {
    async persist() { persisted = db.export(); },
    async alarm() {}, async clearAlarm() {}, async openFi() {},
  }, { fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} } });
  setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
  const app = createApi(svc, { current: () => null, async start() { throw new Error("browser login"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } });
  const call = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const scan = await (await call("POST", "/api/scan")).json() as { accountId: string; cards: { fiDeviceId: string; name: string; role: string }[] };
  assert.equal(scan.cards.length, 4);
  assert.equal((await call("POST", "/api/scan/apply", { baseVersion: 0, accountId: scan.accountId, cards: scan.cards })).status, 200);
  await svc.telegram.pair("https://hub.example", issueRelayPairing(hubDb).code);
  assert.equal(getSetting(db, "telegram_token"), null);
  const invite = await (await call("POST", "/api/contacts/main/invite")).json() as { contactKey: string; link: string };
  assert.ok(invite.link.startsWith("https://t.me/sample_bot?start="));
  await svc.bot.syncCommands();
  assert.match(handleRelayMessage(hubDb, "1001", `/start ${new URL(invite.link).searchParams.get("start")}`)!, /已连接/);
  await svc.telegram.sync();
  const state = await (await call("GET", "/api/state")).json() as { configVersion: number; cards: { id: string; role: string }[]; contacts: { isMain: boolean; connected: boolean }[] };
  assert.deepEqual(state.contacts.map((c) => [c.isMain, c.connected]), [[true, true]]);
  const dataCards = state.cards.filter((c) => c.role === "data_only").map((c) => c.id);
  const added = await (await call("POST", "/api/contacts", { name: "副卡联系人", cardIds: dataCards })).json() as { contactKey: string; link: string };
  await svc.bot.syncCommands();
  assert.match(handleRelayMessage(hubDb, "1002", `/start ${new URL(added.link).searchParams.get("start")}`)!, /已连接/);
  await svc.telegram.sync();
  const result = await svc.collectNow();
  assert.equal(result.ok, true);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM samples").get() as { n: number }).n, 4);
  await svc.telegram.sync();
  assert.match(handleRelayMessage(hubDb, "1001", "/usage")!, /Main Phone/);
  assert.doesNotMatch(requests.join("\n"), /storage_state|fiDeviceId|device-100000|cookies|ABCDEFGHIJKLMNOPQRSTUVWX/);
  const restored = await openPortableDb(persisted);
  assert.equal(boundAccountId(restored), scan.accountId);
  assert.equal((restored.prepare("SELECT COUNT(*) AS n FROM contacts").get() as { n: number }).n, 2);
  assert.ok((restored.prepare("SELECT COUNT(*) AS n FROM config_versions").get() as { n: number }).n >= 3);
  assert.equal((restored.prepare("SELECT COUNT(*) AS n FROM samples").get() as { n: number }).n, 4);
  assert.equal((await call("POST", "/api/cards/main_01/disconnect")).status, 403);
  db.close(); restored.close();
});

test("portable SQLite transactions roll back and preserve changes and insert ids", async () => {
  const db = await openPortableDb();
  assert.throws(db.transaction(() => { setSetting(db, "test", "value"); throw new Error("stop"); }), /stop/);
  assert.equal(getSetting(db, "test"), null);
  const result = db.prepare("INSERT INTO rounds (started_at) VALUES (?)").run(123);
  assert.equal(result.changes, 1);
  assert.equal(result.lastInsertRowid, 1);
  db.close();
});

test("Google Fi login follows the chosen account and returns to settings after verification", async () => {
  const db = await openPortableDb();
  const accounts: number[] = [];
  const opened: string[] = [];
  const returned: (number | null)[] = [];
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
    async accountFetcher(authuser) {
      accounts.push(authuser);
      return { html: FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } };
    },
  });
  const tabs = { async open(url: string) { opened.push(url); return { id: 7 }; }, async returnTo(tabId: number | null) { returned.push(tabId); } };
  await new LoginFlow(svc, tabs).begin(3);
  assert.deepEqual(opened, ["https://fi.google.com/account"]);
  const resumed = new LoginFlow(svc, tabs);
  await resumed.updated(8, "https://fi.google.com/account?authuser=1");
  await resumed.updated(7, "https://accounts.google.com/signin");
  assert.deepEqual(accounts, []);
  await resumed.updated(7, "https://fi.google.com/account?authuser=1#plan");
  assert.deepEqual(accounts, [1]);
  assert.deepEqual(returned, [3]);
  assert.equal(svc.authuser(), 1);
  assert.equal(resumed.pending(), null);
  assert.equal(primaryAccount(db)?.loginOk, true);
  db.close();
});

test("an incomplete Fi login stays on the Google page and reports the next step", async () => {
  const db = await openPortableDb();
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
    async accountFetcher() { throw new Error("not signed in"); },
  });
  let returned = false;
  const flow = new LoginFlow(svc, { async open() { return { id: 7 }; }, async returnTo() { returned = true; } });
  await flow.begin(3);
  await flow.updated(7, "https://fi.google.com/account");
  assert.equal(returned, false);
  assert.notEqual(flow.pending(), null);
  assert.match(getSetting(db, "browser_login_error")!, /完成登录/);
  assert.equal(primaryAccount(db)?.loginOk ?? null, null);
  db.close();
});
