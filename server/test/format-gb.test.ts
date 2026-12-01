import assert from "node:assert/strict";
import { test } from "node:test";
import { BYTES_PER_GB, formatGb as formatServer } from "../src/rules.ts";

// Dynamic import: the web package is not ESM, so a static import under the root tsconfig fails as CJS.
const { formatGb: formatWeb } = (await import(new URL("../../web/src/lib/format-gb.ts", import.meta.url).href)) as { formatGb: (gb: number) => string };

test("web formatGb: half-up to two decimals, including float edges", () => {
  const cases: Array<[number, string]> = [
    [0, "0.00"],
    [0.004, "0.00"],
    [0.005, "0.01"],
    [0.77, "0.77"],
    [1.005, "1.01"],
    [10, "10.00"],
    [999.999, "1000.00"],
    [123456.789, "123456.79"],
    [0.1 + 0.2, "0.30"],
  ];
  for (const [gb, want] of cases) assert.equal(formatWeb(gb), want, String(gb));
});

test("server formatGb: bytes to two decimals, half-up", () => {
  assert.equal(formatServer(0), "0.00");
  assert.equal(formatServer(BYTES_PER_GB / 250), "0.00"); // 0.004 GB
  assert.equal(formatServer(0.125 * BYTES_PER_GB), "0.13"); // exact tie
  assert.equal(formatServer(0.745 * BYTES_PER_GB + 1), "0.75");
  assert.equal(formatServer(10 * BYTES_PER_GB), "10.00");
  assert.equal(formatServer(999.999 * BYTES_PER_GB), "1000.00");
});

test("server output is a fixed point of web formatGb over a sweep of byte counts", () => {
  for (let bytes = 0; bytes < 20 * BYTES_PER_GB; bytes += 7_654_321) {
    const shown = formatServer(bytes);
    assert.equal(formatWeb(Number(shown)), shown, String(bytes));
  }
});
