import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createApp } from "../src/api.ts";
import { collectRound } from "../src/collector.ts";
import { flushOutbox } from "../src/notifier.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { configReadiness, getSetting, setSetting, telegramEnabled } from "../src/store.ts";
import { configuredDb, fakeFetcher, freshDb, FIXTURE, GiB, outbox, withUsage, DATA_A } from "./helpers.ts";

function serverSetup(db = freshDb(), telegram?: boolean) {
  const sent: string[] = [];
  const dataDir = mkdtempSync(join(tmpdir(), "gf-center-"));
  const svc = new Service({ db, dataDir, fetcher: fakeFetcher([FIXTURE]), sender: { send: async (_t, _c, text) => void sent.push(text) }, telegram });
  after(async () => { await svc.stop(); db.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, svc, call, sent };
}

test("the server is the Telegram center by default and reenables a database from the extension-only release", () => {
  const db = freshDb();
  setSetting(db, "telegram_enabled", "0");
  serverSetup(db);
  assert.equal(telegramEnabled(db), true);
  assert.equal(getSetting(db, "telegram_enabled"), "1");
});

test("the shared server still reports incomplete Telegram onboarding before scheduling collection", async () => {
  const { db, svc } = serverSetup();
  assert.equal((await svc.collectNow()).ok, true);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM samples").get() as { n: number }).n, 0);
  assert.equal(configReadiness(db).ready, false);
  assert.ok(configReadiness(db).missing.some((reason) => /Telegram|联系人/.test(reason)));
});

test("the server queues and sends its own web-account alerts through the shared bot", async () => {
  const { db, svc, sent } = serverSetup(configuredDb());
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  assert.ok(outbox(db).length > 0);
  assert.ok(await flushOutbox(db, svc.sender) > 0);
  assert.ok(sent.some((text) => text.includes("Data SIM A")));
});

test("the web state and contact endpoints remain available when the server owns the bot", async () => {
  const { db, svc, call } = serverSetup();
  await svc.collectNow();
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(db, "telegram_bot_username", "shared_bot");
  const state = (await (await call("GET", "/api/state")).json()) as { telegram: { enabled: boolean; configured: boolean } };
  assert.equal(state.telegram.enabled, true);
  assert.equal(state.telegram.configured, true);
  const main = await call("POST", "/api/contacts/main/invite", {});
  assert.equal(main.status, 200);
  assert.match(((await main.json()) as { link: string }).link, /^https:\/\/t.me\/shared_bot\?start=/);
  assert.equal((await call("POST", "/api/contacts", { name: "联系人", cardIds: [] })).status, 200);
});

test("an explicitly disabled server stays isolated from Telegram", async () => {
  const { db, svc, call, sent } = serverSetup(configuredDb(), false);
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  await svc.collectNow();
  assert.equal(telegramEnabled(db), false);
  assert.equal(configReadiness(db).ready, true);
  assert.equal(outbox(db).length, 0);
  assert.equal(await flushOutbox(db, svc.sender), 0);
  assert.deepEqual(sent, []);
  const response = await call("POST", "/api/contacts/main/invite", {});
  assert.equal(response.status, 409);
});
