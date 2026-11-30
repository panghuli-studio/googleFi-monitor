import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { LoginFlow } from "../../extension/src/login-flow.ts";
import { createApi } from "../src/api-core.ts";
import { boundAccountId, getSetting, primaryAccount, setSetting } from "../src/store.ts";
import { fakeFetcher, FIXTURE, variant } from "./helpers.ts";

test("the standalone extension reuses scan, direct Telegram binding, thresholds and durable history", async () => {
  const db = await openPortableDb();
  let persisted: Uint8Array = new Uint8Array();
  const updates: unknown[] = [];
  const requests: { method: string; body: Record<string, unknown> }[] = [];
  const svc = new BrowserMonitor(db, {
    async persist() { persisted = db.export(); },
    async alarm() {}, async clearAlarm() {}, async openFi() {},
  }, { fetcher: fakeFetcher([FIXTURE]), telegramFetch: async (url, init) => {
    assert.equal(new URL(String(url)).origin, "https://api.telegram.org");
    const method = new URL(String(url)).pathname.split("/").at(-1)!;
    const body = JSON.parse(String(init?.body));
    requests.push({ method, body });
    return Response.json({ ok: true, result: method === "getMe" ? { id: 123456, is_bot: true, first_name: "Test", username: "sample_bot" } : method === "getUpdates" ? updates.splice(0) : true });
  } });
  setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
  const app = createApi(svc, { current: () => null, async start() { throw new Error("browser login"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } });
  const call = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const scan = await (await call("POST", "/api/scan")).json() as { accountId: string; cards: { fiDeviceId: string; name: string; role: string }[] };
  assert.equal(scan.cards.length, 4);
  assert.equal((await call("POST", "/api/scan/apply", { baseVersion: 0, accountId: scan.accountId, cards: scan.cards })).status, 200);
  assert.equal((await call("PUT", "/api/telegram/token", { token: "123456:ABCDEFGHIJKLMNOPQRSTUVWX" })).status, 200);
  const invite = await (await call("POST", "/api/contacts/main/invite")).json() as { contactKey: string; link: string };
  assert.ok(invite.link.startsWith("https://t.me/sample_bot?start="));
  const message = (id: number, chat: number, text: string) => ({ update_id: id, message: { message_id: id, date: 0, from: { id: chat, is_bot: false, first_name: "Test", username: "owner_name" }, chat: { id: chat, type: "private", first_name: "Test" }, text } });
  updates.push(message(1, 1001, `/start ${new URL(invite.link).searchParams.get("start")}`));
  await svc.pollNow();
  const state = await (await call("GET", "/api/state")).json() as { telegram: { transport: string }; configVersion: number; cards: { id: string; role: string }[]; contacts: { isMain: boolean; connected: boolean; telegramUsername: string }[] };
  assert.equal(state.telegram.transport, "direct");
  assert.deepEqual(state.contacts.map((c) => [c.isMain, c.connected, c.telegramUsername]), [[true, true, "owner_name"]]);
  const dataCards = state.cards.filter((c) => c.role === "data_only").map((c) => c.id);
  const added = await (await call("POST", "/api/contacts", { name: "副卡联系人", cardIds: dataCards })).json() as { contactKey: string; link: string };
  updates.push(message(2, 1002, `/start ${new URL(added.link).searchParams.get("start")}`));
  await svc.pollNow();
  const result = await svc.collectNow();
  assert.equal(result.ok, true);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM samples").get() as { n: number }).n, 4);
  updates.push(message(3, 1001, "/usage"), message(4, 1002, "/usage"));
  await svc.pollNow();
  const owner = requests.filter((r) => r.method === "sendMessage" && r.body.chat_id === "1001").at(-1)!;
  const contact = requests.filter((r) => r.method === "sendMessage" && r.body.chat_id === "1002").at(-1)!;
  assert.match(String(owner.body.text), /Main Phone/);
  assert.doesNotMatch(String(contact.body.text), /Main Phone/);
  assert.doesNotMatch(JSON.stringify(requests), /storage_state|fiDeviceId|device-100000|cookies|ABCDEFGHIJKLMNOPQRSTUVWX/);
  const restored = await openPortableDb(persisted);
  assert.equal(boundAccountId(restored), scan.accountId);
  assert.equal((restored.prepare("SELECT COUNT(*) AS n FROM contacts").get() as { n: number }).n, 2);
  assert.equal((restored.prepare("SELECT COUNT(*) AS n FROM config_versions").get() as { n: number }).n >= 3, true);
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

test("account identity can be verified even when usage cannot be collected", async () => {
  const brokenUsage = variant((text) => {
    const data = JSON.parse(text);
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        if (Array.isArray(value[0]) && value[0][1] === "Daily") value[2][0][1] = [];
        value.forEach(visit);
      } else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    visit(data);
    return JSON.stringify(data);
  });
  const db = await openPortableDb();
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
    accountFetcher: async () => ({ html: brokenUsage, finalUrl: "https://fi.google.com/account?authuser=1", status: 200, storageState: { cookies: [], origins: [] } }),
  });
  const result = await svc.useAccount(1);
  assert.equal(result.ok, true);
  assert.equal(result.collectionOk, false);
  assert.equal(svc.authuser(), 1);
  assert.equal(primaryAccount(db)?.loginOk, true);
  await svc.syncTelegram();
  db.close();
});
