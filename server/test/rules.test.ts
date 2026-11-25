import assert from "node:assert/strict";
import { test } from "node:test";
import { BYTES_PER_GB, isStale, levelFor, staleAfterSeconds } from "../src/rules.ts";

const t = (limitGb: number, warningPercent: number) => ({ limitGb, warningPercent });

test("default 90% warning, limit is the second level: below, equal and above", () => {
  const th = t(10, 90);
  assert.equal(levelFor(9 * BYTES_PER_GB - 1, th), "none");
  assert.equal(levelFor(9 * BYTES_PER_GB, th), "warning");
  assert.equal(levelFor(10 * BYTES_PER_GB - 1, th), "warning");
  assert.equal(levelFor(10 * BYTES_PER_GB, th), "action");
  assert.equal(levelFor(12 * BYTES_PER_GB, th), "action");
});

test("non-default 80% warning: only the limit makes it the second level", () => {
  const th = t(5, 80);
  assert.equal(levelFor(4 * BYTES_PER_GB - 1, th), "none");
  assert.equal(levelFor(4 * BYTES_PER_GB, th), "warning");
  assert.equal(levelFor(4.75 * BYTES_PER_GB, th), "warning");
  assert.equal(levelFor(5 * BYTES_PER_GB, th), "action");
});

test("a GB is 1024^3 bytes, matching how the Fi page displays totals", () => {
  assert.equal(BYTES_PER_GB, 1073741824);
  assert.equal((189246221 / BYTES_PER_GB).toFixed(2), "0.18");
  assert.equal((193378205 / BYTES_PER_GB).toFixed(2), "0.18");
});

test("staleness uses 2 × interval + timeout from the last success or first configuration", () => {
  assert.equal(staleAfterSeconds(6, 10), 12 * 3600 + 600);
  assert.equal(isStale(1000, 0, 1000 + 12 * 3600 + 600, 6, 10), false);
  assert.equal(isStale(1000, 0, 1000 + 12 * 3600 + 601, 6, 10), true);
  assert.equal(isStale(null, 5000, 5000 + 12 * 3600 + 601, 6, 10), true);
  assert.equal(isStale(null, 5000, 5000 + 3600, 6, 10), false);
});
