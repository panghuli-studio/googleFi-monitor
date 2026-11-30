import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { createApp } from "../src/api.ts";
import { disconnectCard, MockClient, UnavailableClient, type FiCardActionClient } from "../src/card-actions.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { now, setSetting } from "../src/store.ts";
import { configuredDb, CYCLE_START, fakeFetcher, FIXTURE, variant } from "./helpers.ts";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
});

/** Data SIM A reads "Inactive" instead of "Active". */
const DISCONNECTED = variant((t) => t.replace('"Active"', '"Inactive"'));

function setup(client: FiCardActionClient | undefined, pages: (string | Error)[]) {
  const db = configuredDb();
  const fetcher = fakeFetcher(pages);
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-disc-")), fetcher, sender: { send: async () => {} }, telegram: true, cardActions: client });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const post = (id: string, body: unknown = { confirm: true }) => call("POST", `/api/cards/${id}/disconnect`, body);
  const events = () => db.prepare("SELECT kind, card_id, title, detail FROM events WHERE kind = 'card_disconnect' ORDER BY id").all() as { kind: string; card_id: string; title: string; detail: string }[];
  const card = async (id: string) => ((await (await call("GET", "/api/state")).json()) as { cards: { id: string; disconnected: boolean; action: { state: string } | null }[] }).cards.find((c) => c.id === id)!;
  return { db, svc, fetcher, call, post, events, card };
}

test("without an executor the API answers 409 and sends nothing", async () => {
  const { post, fetcher, events, call } = setup(new UnavailableClient(), [FIXTURE]);
  const r = await post("data_a");
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "功能未接入" });
  assert.equal(fetcher.calls.length, 0);
  assert.equal(events().length, 0);
  const state = (await (await call("GET", "/api/state")).json()) as { cardControl: unknown };
  assert.deepEqual(state.cardControl, { available: false });
});

test("the default real client refuses missing page credentials without a successful action", async () => {
  const { post, card } = setup(undefined, [FIXTURE, FIXTURE]);
  assert.equal((await post("data_a")).status, 409);
  assert.equal((await card("data_a")).disconnected, false);
});

test("the main line is refused even with an executor and a confirmation", async () => {
  const mockClient = new MockClient();
  const { post, fetcher, events } = setup(mockClient, [FIXTURE, DISCONNECTED]);
  const r = await post("main");
  assert.equal(r.status, 403);
  assert.equal(mockClient.calls.length, 0);
  assert.equal(fetcher.calls.length, 0);
  assert.equal(events().length, 0);
  assert.equal((await post("nope")).status, 404);
});

test("refused without confirm", async () => {
  const mockClient = new MockClient();
  const { post, fetcher, db } = setup(mockClient, [FIXTURE, DISCONNECTED]);
  for (const body of [{}, { confirm: false }, { confirm: "true" }]) assert.equal((await post("data_a", body)).status, 400);
  assert.equal(mockClient.calls.length, 0);
  assert.equal(fetcher.calls.length, 0);
  assert.equal((db.prepare("SELECT disconnected FROM cards WHERE id = 'data_a'").get() as { disconnected: number }).disconnected, 0);
});

test("success is reported only after the second page read shows the change; the action is recorded and idempotent", async () => {
  const mockClient = new MockClient("success");
  const { db, post, fetcher, events, card } = setup(mockClient, [FIXTURE, DISCONNECTED]);
  const r = await post("data_a");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, state: "disconnected" });
  assert.equal(fetcher.calls.length, 2, "one read before and one after");
  assert.equal(mockClient.calls.length, 1);
  assert.equal(mockClient.calls[0].cardId, "data_a");
  assert.equal((await card("data_a")).disconnected, true);
  assert.equal((await card("data_b")).disconnected, false);
  const [e] = events();
  assert.equal(e.card_id, "data_a");
  assert.match(e.title, /已断开/);
  assert.doesNotMatch(JSON.stringify(e), /SID|cookie|token|device-1000/i);

  const again = await post("data_a");
  assert.equal(again.status, 200);
  assert.equal(((await again.json()) as { already?: boolean }).already, true);
  assert.equal(mockClient.calls.length, 1, "no second request");
  assert.equal(fetcher.calls.length, 2);
  assert.equal(events().length, 1);
  const metricText = await createMetrics(db).render();
  assert.match(metricText, /googlefi_action_state\{card_id="data_a",role="data_only",state="confirmed"\} 1/);
});

test("a failed executor leaves the card connected and records the failure", async () => {
  const mockClient = new MockClient("failed");
  const { post, events, card } = setup(mockClient, [FIXTURE, FIXTURE]);
  const r = await post("data_a");
  assert.equal(r.status, 409);
  assert.equal(((await r.json()) as { state: string }).state, "failed");
  const c = await card("data_a");
  assert.equal(c.disconnected, false);
  assert.equal(c.action?.state, "failed");
  assert.match(events()[0].title, /失败/);
});

test("unknown outcomes are never shown as success", async () => {
  const cases: [string, MockClient, (string | Error)[]][] = [
    ["executor says unknown, page unchanged", new MockClient("unknown"), [FIXTURE, FIXTURE]],
    ["executor says success, page still shows connected", new MockClient("success"), [FIXTURE, FIXTURE]],
    ["executor times out", new MockClient("timeout"), [FIXTURE, FIXTURE]],
    ["executor throws", new MockClient("throw"), [FIXTURE, FIXTURE]],
    ["executor says success, page cannot be read afterwards", new MockClient("success"), [FIXTURE, new Error("net")]],
    ["executor says failed but the page changed", new MockClient("failed"), [FIXTURE, DISCONNECTED]],
  ];
  for (const [label, client, pages] of cases) {
    const { post, card, events } = setup(client, pages);
    const r = await post("data_a");
    assert.equal(r.status, 502, label);
    assert.equal(((await r.json()) as { state: string }).state, "unknown", label);
    const c = await card("data_a");
    assert.equal(c.disconnected, false, label);
    assert.equal(c.action?.state, "unknown", label);
    assert.match(events()[0].title, /结果未知/, label);
  }
});

test("a card that is not shown as connected before the action is not touched", async () => {
  const mockClient = new MockClient();
  const { post, card } = setup(mockClient, [DISCONNECTED]);
  const r = await post("data_a");
  assert.equal(r.status, 409);
  assert.equal(mockClient.calls.length, 0);
  assert.equal((await card("data_a")).action?.state, "failed");

  const unreadable = setup(new MockClient(), [new Error("net")]);
  assert.equal((await unreadable.post("data_a")).status, 409);
  assert.equal(unreadable.card && (await unreadable.card("data_a")).action?.state, "failed");
});

test("concurrent requests are serialized: the second one sees the card already disconnected", async () => {
  const mockClient = new MockClient("success", 30);
  const { post, fetcher, events } = setup(mockClient, [FIXTURE, DISCONNECTED]);
  const [a, b] = await Promise.all([post("data_a"), post("data_a")]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(mockClient.calls.length, 1);
  assert.equal(fetcher.calls.length, 2);
  assert.equal(events().length, 1);
});

test("a hanging executor times out as unknown", async () => {
  const mockClient = new MockClient("hang");
  const { svc, db, fetcher } = setup(mockClient, [FIXTURE, FIXTURE]);
  const reply = await disconnectCard(svc, "data_a", true, 20);
  assert.equal(reply.status, 502);
  assert.equal(reply.body.state, "unknown");
  assert.equal(fetcher.calls.length, 2);
  assert.equal((db.prepare("SELECT disconnected FROM cards WHERE id = 'data_a'").get() as { disconnected: number }).disconnected, 0);
});

test("a half-finished action that was never completed shows as unknown, not as running", async () => {
  const { db, card } = setup(new MockClient(), [FIXTURE]);
  setSetting(db, "card_action:data_a", JSON.stringify({ state: "disconnecting", message: null, at: 1 }));
  assert.equal((await card("data_a")).action?.state, "unknown");
});

test("an unknown result cannot send a second disconnect request", async () => {
  const client = new MockClient("unknown");
  const { post } = setup(client, [FIXTURE, FIXTURE]);
  assert.equal((await post("data_a")).status, 502);
  assert.equal((await post("data_a")).status, 502);
  assert.equal(client.calls.length, 1);
});

test("a recently interrupted action cannot be resent after a worker restart", async () => {
  const client = new MockClient("success");
  const { db, post, fetcher } = setup(client, [FIXTURE, DISCONNECTED]);
  setSetting(db, "card_action:data_a", JSON.stringify({ state: "disconnecting", message: null, at: now() }));
  assert.equal((await post("data_a")).status, 502);
  assert.equal(client.calls.length, 0);
  assert.equal(fetcher.calls.length, 0);
});
