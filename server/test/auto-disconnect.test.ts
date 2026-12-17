import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import { MockClient, cardActionState } from "../src/card-actions.ts";
import { Service } from "../src/service.ts";
import { listCards, setSetting } from "../src/store.ts";
import { collectRound } from "../src/collector.ts";
import { ACCOUNT, configuredDb, CYCLE_START, DATA_A, fakeFetcher, GiB, MAIN, variant, withUsage, withStatus } from "./helpers.ts";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
});
afterEach(() => mock.timers.reset());
const over = withUsage({ [DATA_A]: 10 * GiB });
const off = withStatus(DATA_A, "Inactive", over);
function setup(pages: (string | Error)[], client = new MockClient(), db = configuredDb()) {
  const dir = mkdtempSync(join(tmpdir(), "fi-auto-"));
  const fetcher = fakeFetcher(pages);
  const svc = new Service({ db, dataDir: dir, fetcher, sender: { send: async () => {} }, telegram: true, cardActions: client });
  afterEach(() => { svc.stop(); rmSync(dir, { recursive: true, force: true }); });
  return { svc, db, client, fetcher };
}

test("collection disconnects an at-limit secondary SIM and verifies its state", async () => {
  const { svc, db, client, fetcher } = setup([over, over, off]);
  assert.equal((await svc.collectNow()).ok, true);
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].fiDeviceId, DATA_A);
  assert.equal(fetcher.calls.length, 3);
  assert.equal(listCards(db).find(c => c.id === "data_a")?.disconnected, true);
  assert.equal(listCards(db).find(c => c.id === "main")?.disconnected, false);
  const messages = db.prepare("SELECT text FROM outbox").all() as { text: string }[];
  assert.ok(messages.some(m => /自动断开.*已断开/s.test(m.text)));
  assert.ok(messages.every(m => !m.text.includes("尚未上线")));
});

test("automatic scheduler also disconnects, even when alerts are disabled", async () => {
  const db = configuredDb(cfg => { cfg.cards[1].alertsEnabled = false; });
  const { svc, client } = setup([over, over, off], new MockClient(), db);
  await svc.collectAutomatic(ACCOUNT);
  assert.equal(client.calls.length, 1);
});

test("main SIMs, disabled cards and below-limit cards never send an action", async () => {
  const db = configuredDb(cfg => { cfg.cards[0].autoDisconnect = true; cfg.cards[1].autoDisconnect = false; });
  const { svc, client } = setup([withUsage({ [MAIN]: 20 * GiB, [DATA_A]: 20 * GiB })], new MockClient(), db);
  await svc.collectNow();
  assert.equal(client.calls.length, 0);
});

test("a failed collection cannot disconnect from an earlier over-limit reading", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([over]));
  const { svc, client } = setup([new Error("offline")], new MockClient(), db);
  assert.equal((await svc.collectNow()).ok, false);
  assert.equal(client.calls.length, 0);
});

test("fresh page must still show the same cycle at the limit", async () => {
  const { svc, client } = setup([over, withUsage({ [DATA_A]: GiB }), over]);
  await svc.collectNow();
  assert.equal(client.calls.length, 0);
});

test("unknown results are never resent on a later round or service restart", async () => {
  const client = new MockClient("unknown");
  const { svc, db } = setup([over], client);
  await svc.collectNow();
  assert.equal(client.calls.length, 1);
  assert.equal(cardActionState(db, "data_a")?.state, "unknown");
  await svc.collectNow();
  const restarted = setup([over], client, db);
  await restarted.svc.collectNow();
  assert.equal(client.calls.length, 1);
});

test("a failed action is not automatically retried in the same billing cycle", async () => {
  const { svc, client } = setup([over], new MockClient("failed"));
  await svc.collectNow();
  await svc.collectNow();
  assert.equal(client.calls.length, 1);
});

test("concurrent collection requests cannot send two disconnects", async () => {
  const { svc, client } = setup([over, over, off, off]);
  await Promise.all([svc.collectNow(), svc.collectNow()]);
  assert.equal(client.calls.length, 1);
});

test("identity mismatches on the fresh page cannot send an action", async () => {
  const wrong = variant(t => t.replaceAll(ACCOUNT, "999999999999"), over);
  const { svc, client } = setup([over, wrong]);
  await svc.collectNow();
  assert.equal(client.calls.length, 0);
});

test("a persisted in-flight action blocks automatic resending", async () => {
  const { svc, db, client } = setup([over]);
  setSetting(db, "card_action:data_a", JSON.stringify({ state: "disconnecting", at: CYCLE_START, message: null }));
  await svc.collectNow();
  assert.equal(client.calls.length, 0);
});

test("revoking opt-in during the fresh page read prevents the send", async () => {
  const { svc, db, client } = setup([over]);
  let reads = 0;
  const original = svc.fetcher;
  Object.defineProperty(svc, "fetcher", { value: async (...args: Parameters<typeof original>) => {
    if (++reads === 2) db.prepare("UPDATE cards SET auto_disconnect = 0 WHERE id = 'data_a'").run();
    return original(...args);
  } });
  await svc.collectNow();
  assert.equal(client.calls.length, 0);
});

test("a fresh new-cycle page cannot execute an old-cycle decision", async () => {
  const { shiftCycle } = await import("./helpers.ts");
  const { svc, client } = setup([over, shiftCycle(30 * 86400, over), over]);
  await svc.collectNow();
  assert.equal(client.calls.length, 0);
});

test("unavailable executors keep automatic disconnect unavailable", async () => {
  const { UnavailableClient } = await import("../src/card-actions.ts");
  const { buildState } = await import("../src/api-core.ts");
  const { svc, fetcher } = setup([over]);
  Object.defineProperty(svc, "cardActions", { value: new UnavailableClient() });
  await svc.collectNow();
  assert.equal(fetcher.calls.length, 1);
  assert.deepEqual(buildState(svc).autoDisconnect, { available: false, enabled: false });
});

test("server state advertises automatic disconnect when the executor is wired", async () => {
  const { buildState } = await import("../src/api-core.ts");
  const { svc } = setup([over]);
  assert.deepEqual(buildState(svc).autoDisconnect, { available: true, enabled: true });
});
