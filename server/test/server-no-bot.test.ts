import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createApp } from "../src/api.ts";
import { collectRound } from "../src/collector.ts";
import { flushOutbox } from "../src/notifier.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { configReadiness, getSetting, setSetting, telegramEnabled } from "../src/store.ts";
import { fakeFetcher, freshDb, FIXTURE, GiB, outbox, withUsage, DATA_A } from "./helpers.ts";

function serverSetup() {
  const db = freshDb();
  const sent: string[] = [];
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-nobot-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async (_t, _c, text) => void sent.push(text) } });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, svc, call, sent };
}

test("a server database has the bot switched off and an extension database has it on", () => {
  const { db } = serverSetup();
  assert.equal(telegramEnabled(db), false);
  assert.equal(telegramEnabled(freshDb()), true);
});

test("the server collects and is ready without any contact or Telegram connection", async () => {
  const { db, svc } = serverSetup();
  await svc.collectNow();
  assert.equal(configReadiness(db).ready, true, configReadiness(db).missing.join("；"));
});

test("the server never queues or sends alerts, even with a token saved", async () => {
  const { db, sent } = serverSetup();
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  assert.equal(outbox(db).length, 0);
  assert.equal(await flushOutbox(db), 0);
  assert.deepEqual(sent, []);
});

test("the bot endpoints answer that the bot belongs to the extension, and the state says so", async () => {
  const { call } = serverSetup();
  for (const [method, path, body] of [["PUT", "/api/telegram/token", { token: "123456:ABCDEFGHIJKLMNOPQRSTUVWX" }], ["POST", "/api/telegram/test", {}], ["POST", "/api/contacts", { name: "x", cardIds: [] }], ["POST", "/api/contacts/main/invite", {}]] as const) {
    const r = await call(method, path, body);
    assert.equal(r.status, 409, path);
    assert.match(((await r.json()) as { error: string }).error, /Chrome 扩展/);
  }
  const state = (await (await call("GET", "/api/state")).json()) as { telegram: { enabled: boolean }; pendingNotifications: number };
  assert.equal(state.telegram.enabled, false);
  assert.equal(state.pendingNotifications, 0);
  assert.equal(getSetting(freshDb(), "telegram_enabled"), null);
});
