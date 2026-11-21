import assert from "node:assert/strict";
import { test } from "node:test";
import { LoginRequiredError, parseAccountHtml, StructureError } from "../src/parser.ts";
import { CYCLE_END, CYCLE_START, DATA_A, DATA_B, DATA_C, FIXTURE, MAIN, variant, withUsage } from "./helpers.ts";

test("parses the sanitized account page", () => {
  const r = parseAccountHtml(FIXTURE);
  assert.equal(r.accountId, "100000000001");
  assert.equal(r.cycleStart, CYCLE_START);
  assert.equal(r.cycleEnd, CYCLE_END);
  assert.deepEqual(
    r.cards.map((c) => [c.fiDeviceId, c.name, c.role, c.statusText]),
    [
      [MAIN, "Main Phone", "main", null],
      [DATA_A, "Data SIM A", "data_only", "Active"],
      [DATA_B, "Data SIM B", "data_only", "Active"],
      [DATA_C, "Data SIM C", "data_only", "Active"],
    ],
  );
  const main = r.cards[0];
  assert.equal(main.usageBytes, 189246221);
  assert.equal(main.displayText, "0.18 GB");
  assert.equal(main.dayStarts.length, 30);
  assert.equal(main.deviceDaily[0], 189246221);
  assert.equal(main.tetheredDaily, null);
  for (const c of r.cards.slice(1)) {
    assert.equal(c.usageBytes, 0);
    assert.equal(c.displayText, "0 GB");
    assert.equal(c.tetheredDaily?.length, 30);
  }
  assert.equal(r.accountDaily?.allDevices[0], 193378205);
});

test("subscriptions in the device list are not cards", () => {
  assert.ok(FIXTURE.includes("sirius-7"));
  assert.ok(!parseAccountHtml(FIXTURE).cards.some((c) => !c.fiDeviceId.startsWith("device-")));
});

test("sums the daily Device series as the cycle usage", () => {
  const r = parseAccountHtml(withUsage({ [DATA_A]: 5_000_000_000 }));
  assert.equal(r.cards.find((c) => c.fiDeviceId === DATA_A)?.usageBytes, 5_000_000_000);
});

test("a redirect to the Google sign-in page is a login failure", () => {
  assert.throws(() => parseAccountHtml("<html></html>", "https://accounts.google.com/v3/signin/identifier?continue=x"), LoginRequiredError);
});

test("missing page data is a structure error, not zero usage", () => {
  assert.throws(() => parseAccountHtml("<html><body>Google Fi</body></html>"), StructureError);
});

test("a missing Daily series fails the whole parse", () => {
  const html = variant((t) => t.replaceAll('"Daily"', '"Weekly"'));
  assert.throws(() => parseAccountHtml(html), /Daily/);
});

test("usage arrays of the wrong length are rejected", () => {
  const html = variant((t) => t.replace("[189246221, 0, 0,", "[189246221, 0,"));
  assert.throws(() => parseAccountHtml(html), /长度/);
});

test("non-numeric usage values are rejected", () => {
  const html = variant((t) => t.replace("[189246221, 0,", '["189246221", 0,'));
  assert.throws(() => parseAccountHtml(html), StructureError);
});

test("a missing cycle end is rejected", () => {
  const html = variant((t) => t.replace("Cycle ends", "Cycle stops"));
  assert.throws(() => parseAccountHtml(html), /Cycle ends/);
});

test("inconsistent account ids are rejected", () => {
  const html = variant((t) => t.replace('"100000000001"]]]', '"999"]]]'));
  assert.throws(() => parseAccountHtml(html), /账号标识/);
});
