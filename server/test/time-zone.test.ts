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
import { msg, render } from "../src/i18n.ts";
import { readLocale } from "../src/locale-store.ts";
import { createMetrics } from "../src/metrics.ts";
import { createRelayApi, issueRelayPairing } from "../src/relay.ts";
import { Service } from "../src/service.ts";
import { getSetting, setSetting } from "../src/store.ts";
import { readTimeZone } from "../src/time-zone.ts";
import { configuredDb, fakeFetcher, FIXTURE, freshDb } from "./helpers.ts";

// 2026-11-19 08:50 UTC.
const AT = 1795596600 - 6 * 86400;

test("collection times render in the given zone without a zone label; Beijing time stays the default", () => {
  const message = msg("bot.collectedAt", { at: { beijingTime: AT } });
  assert.equal(render("zh", message), "数据采集于 11/19 16:50");
  assert.equal(render({ language: "zh", timeZone: "America/Los_Angeles" }, message), "数据采集于 11/19 00:50");
  assert.equal(render({ language: "en", timeZone: "Europe/Berlin" }, message), "Data read at 11/19, 09:50");
});

function server(db = freshDb()) {
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-tz-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} } });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  return { db, call };
}

test("the server keeps the zone a browser reports and rejects anything that is not one IANA zone", async () => {
  const { db, call } = server();
  const state = async () => ((await (await call("GET", "/api/state")).json()) as { timeZone: unknown }).timeZone;
  assert.equal(await state(), "Asia/Shanghai");
  assert.equal((await call("PUT", "/api/time-zone", { timeZone: "America/New_York" })).status, 200);
  assert.equal(await state(), "America/New_York");
  for (const body of [{}, { timeZone: "Mars/Olympus" }, { timeZone: 8 }, { timeZone: "UTC", extra: 1 }, "null", "not json"]) {
    assert.equal((await call("PUT", "/api/time-zone", body)).status, 400, JSON.stringify(body));
  }
  server(db);
  assert.equal(readTimeZone(db), "America/New_York", "survives a restart");
});

test("a hosting extension sends its zone with its language; a server without the route keeps the language push working", async (t) => {
  const hubDb = configuredDb();
  setSetting(hubDb, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(hubDb, "telegram_bot_username", "sample_bot");
  setHostingEnabled(hubDb, true);
  const hub = new Hono().route("/relay", createRelayApi(hubDb));
  let oldServer = false;
  const fetchMock = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (oldServer && String(input).endsWith("/relay/time-zone")) return new Response("404 Not Found", { status: 404 });
    return hub.request(String(input), init);
  });
  const db = await openPortableDb();
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, { fetcher: fakeFetcher([FIXTURE]) });
  const app = createHostingApi(svc).route("/", createApi(svc, { current: () => null, async start() { throw new Error("no login"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } }));
  const call = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  t.after(() => { fetchMock.mock.restore(); hubDb.close(); db.close(); });

  await svc.connection.pair("https://hub.example", issueRelayPairing(hubDb).code, { telegram: false });
  const client = await hub.request("https://hub.example/relay/time-zone", { method: "PUT", headers: { authorization: `Bearer ${getSetting(db, "telegram_relay_token")}`, "content-type": "application/json" }, body: JSON.stringify({ timeZone: "Europe/Paris" }) });
  assert.equal(client.status, 409, "a client that is not hosting cannot change the server's zone");

  assert.equal((await call("PUT", "/api/time-zone", { timeZone: "Europe/Berlin" })).status, 200, "saved locally before hosting");
  assert.equal(readTimeZone(hubDb), "Asia/Shanghai");
  assert.equal((await call("PUT", "/api/browser/hosting", { enabled: true })).status, 200);
  assert.equal(readTimeZone(hubDb), "Europe/Berlin", "turning hosting on hands the zone to the server");

  assert.equal((await call("PUT", "/api/time-zone", { timeZone: "America/Chicago" })).status, 200, "still editable while hosting");
  assert.equal(readTimeZone(hubDb), "America/Chicago");
  assert.equal((await call("PUT", "/api/time-zone", { timeZone: "Nowhere/Else" })).status, 400);

  oldServer = true;
  assert.equal((await call("PUT", "/api/locale", { preference: "en", language: "en" })).status, 200);
  assert.deepEqual(readLocale(hubDb), { preference: "en", language: "en" }, "the language still reaches a server that predates the zone route");
  assert.equal(getSetting(db, "locale_push_pending"), null, "a 404 for the zone is not retried forever");
});
