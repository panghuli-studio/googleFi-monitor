import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("the family account uses device-bound raw usage records rather than the empty chart template", () => {
  const html = readFileSync(new URL("./fixtures/account-family-2026-11.html", import.meta.url), "utf8");
  const r = parseAccountHtml(html);
  assert.equal(r.accountId, "100000000002");
  assert.equal(r.cycleStart, 1792911600);
  assert.equal(r.cycleEnd, 1795593600);
  assert.deepEqual(r.cards.map((c) => [c.fiDeviceId, c.role, c.usageBytes, c.displayText]), [
    ["device-sample-main", "main", 39159900, "0.04 GB"],
    ["device-sample-data", "data_only", 138361312, "0.13 GB"],
  ]);
  assert.equal(r.cards[0].dayStarts.length, 31);
  assert.equal(r.cards[0].dayStarts[8] - r.cards[0].dayStarts[7], 90000);
  assert.equal(r.cards[0].deviceDaily[30], 39159900);
  assert.equal(r.cards[0].tetheredDaily, null);
  assert.equal(r.accountDaily, null);
});

test("raw usage is rejected when a nonzero card record is missing, identities conflict, or totals and dates disagree", () => {
  const html = readFileSync(new URL("./fixtures/account-family-2026-11.html", import.meta.url), "utf8");
  const mutations: ((records: unknown[][]) => void)[] = [
    (records) => { records.pop(); },
    (records) => { records[0][5] = "other-account"; },
    (records) => { records[0][2] = [null, 1]; },
    (records) => { records[0][20] = [138361312]; },
    (records) => { records[0][11] = 1795680000; },
    (records) => {
      const conflicting = structuredClone(records[0]);
      conflicting[2] = [null, 31];
      conflicting[20] = Array(31).fill(1);
      records.push(conflicting);
    },
  ];
  for (const mutate of mutations) {
    const changed = variant((text) => {
      const data = JSON.parse(text);
      mutate(data.records);
      return JSON.stringify(data);
    }, html);
    assert.throws(() => parseAccountHtml(changed), StructureError);
  }
});

test("identical raw records embedded in several page blocks are not counted twice", () => {
  const html = readFileSync(new URL("./fixtures/account-family-2026-11.html", import.meta.url), "utf8");
  const duplicated = variant((text) => {
    const data = JSON.parse(text);
    data.copy = structuredClone(data.records);
    return JSON.stringify(data);
  }, html);
  assert.deepEqual(parseAccountHtml(duplicated), parseAccountHtml(html));
});

test("a newly activated SIM displaying zero has zero usage when Fi omits its raw record", () => {
  const html = readFileSync(new URL("./fixtures/account-family-new-sim-2026-11.html", import.meta.url), "utf8");
  const r = parseAccountHtml(html);
  const unused = r.cards.find((c) => c.fiDeviceId === "device-sample-new");
  assert.ok(unused);
  assert.equal(unused.role, "data_only");
  assert.equal(unused.usageBytes, 0);
  assert.equal(unused.displayText, "0 GB");
  assert.deepEqual(unused.dayStarts, r.cards[0].dayStarts);
  assert.deepEqual(unused.deviceDaily, Array(31).fill(0));
  assert.equal(r.cards[0].usageBytes, 39159900);
  assert.equal(r.cards[1].usageBytes, 138361312);
});

test("an unused card can be first in the list without losing the verified account cycle", () => {
  const html = readFileSync(new URL("./fixtures/account-family-new-sim-2026-11.html", import.meta.url), "utf8");
  const reordered = variant((text) => {
    const data = JSON.parse(text);
    data.devices.unshift(data.devices.pop());
    return JSON.stringify(data);
  }, html);
  const r = parseAccountHtml(reordered);
  assert.equal(r.cards[0].fiDeviceId, "device-sample-new");
  assert.equal(r.cards[0].usageBytes, 0);
  assert.equal(r.cycleStart, 1792911600);
  assert.equal(r.cycleEnd, 1795593600);
});

test("omitted usage cannot invent a billing cycle when no verified cycle exists", () => {
  const html = readFileSync(new URL("./fixtures/account-family-new-sim-2026-11.html", import.meta.url), "utf8");
  const noRecords = variant((text) => {
    const data = JSON.parse(text);
    data.records = [];
    return JSON.stringify(data);
  }, html);
  assert.throws(() => parseAccountHtml(noRecords), /找不到账期终点/);
});

test("inconsistent account ids are rejected", () => {
  const html = variant((t) => t.replace('"100000000001"]]]', '"999"]]]'));
  assert.throws(() => parseAccountHtml(html), /账号标识/);
});
