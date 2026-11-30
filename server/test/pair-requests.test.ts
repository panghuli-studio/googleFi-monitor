import assert from "node:assert/strict";
import { test } from "node:test";
import { PairError, PairRequests } from "../src/pair-requests.ts";

const status = (expected: number) => (e: unknown) => e instanceof PairError && e.status === expected;

test("a connection request belongs to the first browser session that reads it, and its credential is handed out once", () => {
  const pairs = new PairRequests();
  const started = pairs.start("Chrome");
  assert.throws(() => pairs.begin(started.id, "first", { code: started.code, confirmed: true }, true), status(409), "must be read before it can be approved");
  pairs.read(started.id, "first");
  assert.throws(() => pairs.read(started.id, "second"), status(403));
  assert.throws(() => pairs.begin(started.id, "second", { code: started.code, confirmed: true }, true), status(403));
  assert.throws(() => pairs.begin(started.id, "first", { code: started.code }, true), status(400), "approval needs an explicit confirmation");
  pairs.approve(pairs.begin(started.id, "first", { code: started.code, confirmed: true }, true), { token: "token", clientId: "client" });
  assert.throws(() => pairs.poll(started.id, "wrong secret"), status(404));
  assert.deepEqual(pairs.poll(started.id, started.deviceSecret), { status: "approved", token: "token", clientId: "client" });
  assert.throws(() => pairs.poll(started.id, started.deviceSecret), status(404));
});

test("expired requests and unusable device names never yield a credential", () => {
  let now = 0;
  const pairs = new PairRequests(() => now);
  for (const label of ["", "  ", "a".repeat(81), "bad\u0007", 5]) assert.throws(() => pairs.start(label), status(400));
  const started = pairs.start("Chrome");
  pairs.read(started.id, "admin");
  now = 10 * 60_000;
  assert.equal(pairs.read(started.id, "admin").status, "expired");
  assert.throws(() => pairs.begin(started.id, "admin", { code: started.code, confirmed: true }, true), status(410));
  assert.deepEqual(pairs.poll(started.id, started.deviceSecret), { status: "expired" });
});
