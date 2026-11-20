import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, mock, test } from "node:test";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { CYCLE_START, DATA_A, fakeFetcher, FIXTURE, freshDb, GiB, withUsage } from "./helpers.ts";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
});

function setup(pages = [FIXTURE]) {
  const db = freshDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-api-")), fetcher: fakeFetcher(pages), sender: { send: async () => {} } });
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, svc, call };
}

test("cross-site writes are rejected", async () => {
  const { call } = setup();
  const r = await call("POST", "/api/collect", {}, { origin: "https://evil.example" });
  assert.equal(r.status, 403);
});

test("first-run flow: scan, apply, contacts, save, then the state shows real cards", async () => {
  const { call, svc } = setup([withUsage({ [DATA_A]: 9.5 * GiB })]);
  const scan = (await (await call("POST", "/api/scan", {}, { origin: "http://gf.local" })).json()) as {
    accountId: string;
    cards: { fiDeviceId: string; name: string; role: "main" | "data_only" }[];
  };
  assert.equal(scan.cards.length, 4);
  const applied = await call("POST", "/api/scan/apply", { baseVersion: 0, accountId: scan.accountId, cards: scan.cards });
  assert.equal(applied.status, 200);
  let state = (await (await call("GET", "/api/state")).json()) as { configVersion: number; readiness: { ready: boolean }; cards: { id: string; limitGb: number; contact: string | null }[] };
  assert.equal(state.readiness.ready, false);
  assert.deepEqual(state.cards.map((c) => c.limitGb), [10, 10, 10, 10]);

  const cfg = (await (await call("GET", "/api/config/export")).json()) as { version: number; config: { adminContact: string | null; contacts: unknown[]; cards: { contact: string | null }[] } };
  cfg.config.contacts = [{ key: "admin", name: "管理员", chatId: "1001" }];
  cfg.config.adminContact = "admin";
  for (const c of cfg.config.cards) c.contact = "admin";
  const saved = await call("PUT", "/api/config", { baseVersion: cfg.version, config: cfg.config });
  assert.equal(saved.status, 200);
  const stale = await call("PUT", "/api/config", { baseVersion: cfg.version, config: cfg.config });
  assert.equal(stale.status, 409);

  await svc.collectNow();
  state = (await (await call("GET", "/api/state")).json()) as typeof state & { cards: { status: string; usageGb: number }[] };
  assert.equal(state.readiness.ready, true);
  const a = (state.cards as unknown as { fiDeviceId: string; status: string; usageGb: number }[]).find((c) => c.fiDeviceId === DATA_A);
  assert.equal(a?.status, "warning");
  assert.equal(a?.usageGb, 9.5);
  svc.stop();
});

test("disconnect endpoints report the feature as not released", async () => {
  const { call } = setup();
  assert.equal((await call("PUT", "/api/auto-disconnect", { enabled: true })).status, 409);
  assert.equal((await call("POST", "/api/cards/data_a/disconnect", {})).status, 409);
});
