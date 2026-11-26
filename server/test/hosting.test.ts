import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { issueRelayPairing } from "../src/relay.ts";
import { Service } from "../src/service.ts";
import { setSetting } from "../src/store.ts";
import { CYCLE_START, configuredDb, fakeFetcher, FIXTURE } from "./helpers.ts";

function setup() {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
  const db = configuredDb();
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(db, "telegram_bot_username", "shared_fi_bot");
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-hosting-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} }, telegram: true });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const pair = async () => {
    const { code } = issueRelayPairing(db);
    return (await (await call("POST", "/relay/pair", { code, name: "测试插件" })).json()) as { token: string };
  };
  return { db, call, pair };
}

test("hosting status is off by default, even for a paired client", async () => {
  const { call, pair } = setup();
  assert.deepEqual(await (await call("GET", "/api/hosting")).json(), { enabled: false });
  const client = await pair();
  assert.equal((await call("GET", "/relay/hosting", undefined, client.token)).status, 404);
});

test("hosting status requires a client credential", async () => {
  const { call } = setup();
  await call("PUT", "/api/hosting", { enabled: true });
  assert.equal((await call("GET", "/relay/hosting")).status, 401);
  assert.equal((await call("GET", "/relay/hosting", undefined, "wrong")).status, 401);
});

test("enabled hosting status is read-only and carries no account, device or contact identifiers", async () => {
  const { call, pair, db } = setup();
  const client = await pair();
  assert.equal((await call("PUT", "/api/hosting", { enabled: "yes" })).status, 400);
  assert.deepEqual(await (await call("PUT", "/api/hosting", { enabled: true })).json(), { enabled: true });
  const response = await call("GET", "/relay/hosting", undefined, client.token);
  assert.equal(response.status, 200);
  const text = await response.text();
  const status = JSON.parse(text) as { enabled: boolean; ready: boolean; accounts: unknown[]; cards: { id: string; name: string; usageBytes: number | null }[] };
  assert.equal(status.enabled, true);
  assert.ok(status.cards.length > 0);
  for (const secret of [/device-\d+/, /"chatId"/, /"authuser"/, /storage_state/, /123456:ABC/]) assert.doesNotMatch(text, secret);
  assert.equal(status.accounts.length, 1);
  assert.equal((await call("POST", "/relay/hosting", {}, client.token)).status, 404);
  await call("PUT", "/api/hosting", { enabled: false });
  assert.equal((await call("GET", "/relay/hosting", undefined, client.token)).status, 404);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='hosting_enabled'").get(), undefined);
});
