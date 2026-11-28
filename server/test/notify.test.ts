import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createApp } from "../src/api.ts";
import { enqueue, insertEvent } from "../src/events.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { notifyEnabled } from "../src/store.ts";
import { fakeFetcher, FIXTURE, freshDb, outbox } from "./helpers.ts";

function setup(db = freshDb()) {
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-notify-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} } });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  return { db, call };
}

test("notifications default to on and the switch is reported in the state", async () => {
  const { call } = setup();
  assert.equal(((await (await call("GET", "/api/state")).json()) as { telegram: { notify: boolean } }).telegram.notify, true);
});

test("the notify switch rejects anything but a boolean", async () => {
  const { call, db } = setup();
  for (const body of [{}, { enabled: "no" }, { enabled: 0 }, "null", "not json"]) {
    assert.equal((await call("PUT", "/api/notify", body)).status, 400, JSON.stringify(body));
  }
  assert.equal(notifyEnabled(db), true);
});

test("turning notifications off persists across a service restart and stops new alerts", async () => {
  const { call, db } = setup();
  assert.deepEqual(await (await call("PUT", "/api/notify", { enabled: false })).json(), { enabled: false });
  assert.equal(((await (await call("GET", "/api/state")).json()) as { telegram: { notify: boolean } }).telegram.notify, false);
  setup(db);
  assert.equal(notifyEnabled(db), false);
  const event = insertEvent(db, { kind: "incident_open", title: "t", detail: "d", dedupKey: "notify-test" });
  enqueue(db, event!, "admin", "main", "text", "notify-test");
  assert.equal(outbox(db).length, 0);
  assert.deepEqual(await (await call("PUT", "/api/notify", { enabled: true })).json(), { enabled: true });
  enqueue(db, event!, "admin", "main", "text", "notify-test");
  assert.equal(outbox(db).length, 1);
});
