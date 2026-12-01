import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import { Hono } from "hono";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { openPortableDb } from "../../extension/src/database.ts";
import { createHostingApi } from "../../extension/src/hosting-api.ts";
import { createApi } from "../src/api-core.ts";
import { createApp } from "../src/api.ts";
import { setHostingEnabled } from "../src/hosting.ts";
import { resolveLanguage } from "../src/locale.ts";
import { readLocale } from "../src/locale-store.ts";
import { createMetrics } from "../src/metrics.ts";
import { createRelayApi, issueRelayPairing } from "../src/relay.ts";
import { Service } from "../src/service.ts";
import { getSetting, setSetting } from "../src/store.ts";
import { configuredDb, fakeFetcher, FIXTURE, freshDb } from "./helpers.ts";

test("auto follows the browser: zh* is Chinese, everything else English", () => {
  for (const ui of ["zh", "zh-CN", "zh-TW", "zh_Hans", "ZH-hk"]) assert.equal(resolveLanguage("auto", ui), "zh", ui);
  for (const ui of ["en-US", "ja", "fr-CA", "", null, undefined, "zhx"]) assert.equal(resolveLanguage("auto", ui), "en", String(ui));
  assert.equal(resolveLanguage("en", "zh-CN"), "en");
  assert.equal(resolveLanguage("zh", "en-US"), "zh");
});

function server(db = freshDb()) {
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-locale-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} } });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  return { db, call };
}

test("the server reports auto/Chinese until a client saves a language, then keeps it", async () => {
  const { db, call } = server();
  const state = async () => ((await (await call("GET", "/api/state")).json()) as { locale: unknown }).locale;
  assert.deepEqual(await state(), { preference: "auto", language: "zh" });
  assert.equal((await call("PUT", "/api/locale", { preference: "auto", language: "en" })).status, 200);
  assert.deepEqual(await state(), { preference: "auto", language: "en" });
  assert.equal((await call("PUT", "/api/locale", { preference: "zh", language: "zh" })).status, 200);
  server(db);
  assert.deepEqual(readLocale(db), { preference: "zh", language: "zh" }, "survives a restart");
});

test("the locale route rejects anything but a consistent preference and language", async () => {
  const { db, call } = server();
  const bad = [{}, { preference: "auto" }, { preference: "fr", language: "en" }, { preference: "auto", language: "fr" }, { preference: "zh", language: "en" }, { preference: "auto", language: "en", extra: 1 }, "null", "not json"];
  for (const body of bad) assert.equal((await call("PUT", "/api/locale", body)).status, 400, JSON.stringify(body));
  assert.deepEqual(readLocale(db), { preference: "auto", language: "zh" });
});

test("a hosting extension sends its language to the server, retrying after the server was unreachable", async (t) => {
  const hubDb = configuredDb();
  setSetting(hubDb, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(hubDb, "telegram_bot_username", "sample_bot");
  setHostingEnabled(hubDb, true);
  const hub = new Hono().route("/relay", createRelayApi(hubDb));
  let offline = false;
  const fetchMock = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (offline) throw new TypeError("offline");
    return hub.request(String(input), init);
  });
  const db = await openPortableDb();
  const host = { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} };
  const svc = new BrowserMonitor(db, host, { fetcher: fakeFetcher([FIXTURE]) });
  const app = createHostingApi(svc).route("/", createApi(svc, { current: () => null, async start() { throw new Error("no login"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } }));
  const call = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  t.after(() => { fetchMock.mock.restore(); hubDb.close(); db.close(); });

  await svc.connection.pair("https://hub.example", issueRelayPairing(hubDb).code, { telegram: false });
  const client = await hub.request("https://hub.example/relay/locale", { method: "PUT", headers: { authorization: `Bearer ${getSetting(db, "telegram_relay_token")}`, "content-type": "application/json" }, body: JSON.stringify({ preference: "en", language: "en" }) });
  assert.equal(client.status, 409, "a client that is not hosting cannot change the server's language");
  assert.deepEqual(readLocale(hubDb), { preference: "auto", language: "zh" });

  assert.equal((await call("PUT", "/api/locale", { preference: "auto", language: "en" })).status, 200, "saved locally before hosting");
  assert.deepEqual(readLocale(hubDb), { preference: "auto", language: "zh" }, "not hosting yet, so the server is not told");
  assert.equal((await call("PUT", "/api/browser/hosting", { enabled: true })).status, 200);
  assert.deepEqual(readLocale(hubDb), { preference: "auto", language: "en" }, "turning hosting on hands the language to the server");

  assert.equal((await call("PUT", "/api/locale", { preference: "zh", language: "zh" })).status, 200, "still editable while hosting");
  assert.deepEqual(readLocale(hubDb), { preference: "zh", language: "zh" });
  assert.equal((await call("PUT", "/api/locale", { preference: "zh", language: "en" })).status, 400);

  offline = true;
  assert.equal((await call("PUT", "/api/locale", { preference: "en", language: "en" })).status, 200, "the local choice applies even offline");
  assert.deepEqual(readLocale(db), { preference: "en", language: "en" });
  assert.deepEqual(readLocale(hubDb), { preference: "zh", language: "zh" });
  offline = false;
  await svc.collectNow();
  assert.deepEqual(readLocale(hubDb), { preference: "en", language: "en" }, "the next sync delivers it");
  assert.equal(getSetting(db, "locale_push_pending"), null);
});
