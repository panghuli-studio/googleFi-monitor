import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createApp } from "../src/api.ts";
import { Service } from "../src/service.ts";
import { createMetrics } from "../src/metrics.ts";
import { currentVersion, loadConfig } from "../src/store.ts";
import { CYCLE_START, configuredDb, fakeFetcher, FIXTURE, CYCLE_END } from "./helpers.ts";

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 }));
afterEach(() => mock.timers.reset());

test("card settings and next-cycle payment API validate writes, preserve unrelated settings and reject stale versions", async () => {
  const db = configuredDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "fi-card-api-")), fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} }, telegram: false });
  try {
    await svc.collectNow();
    const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
    const put = (path: string, body: unknown, origin?: string) => app.request(path, { method: "PUT", headers: { "content-type": "application/json", host: "fi.local", ...(origin ? { origin } : {}) }, body: JSON.stringify(body) });
    const settings = "/api/cards/data_a/settings";
    assert.equal((await put(settings, null)).status, 400);
    assert.equal((await put(settings, { baseVersion: currentVersion(db), settings: { monthlyFeeCents: 1.5 } })).status, 400);
    assert.equal((await put(settings, { baseVersion: currentVersion(db), settings: { accountId: "other" } })).status, 400);
    const version = currentVersion(db);
    assert.equal((await put(settings, { baseVersion: version, settings: { monthlyFeeCents: 3050, limitGb: 20, contact: "c2" } })).status, 200);
    assert.equal((await put(settings, { baseVersion: version, settings: { monthlyFeeCents: 100 } })).status, 409);
    assert.equal((await put(settings, { baseVersion: currentVersion(db), settings: { limitGb: 5 } }, "https://evil.example")).status, 403);
    assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a")?.monthlyFeeCents, 3050);
    const payment = "/api/cards/data_a/payment";
    assert.equal((await put(payment, null)).status, 400);
    assert.equal((await put(payment, { baseVersion: currentVersion(db), cycleStart: CYCLE_END + 1, received: true })).status, 400);
    assert.equal((await put(payment, { baseVersion: currentVersion(db), cycleStart: CYCLE_END, received: true })).status, 200);
    assert.equal((await put(payment, { baseVersion: version, cycleStart: CYCLE_END, received: false })).status, 409);
  } finally { await svc.stop(); db.close(); }
});
