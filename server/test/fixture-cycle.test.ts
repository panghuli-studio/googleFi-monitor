import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAccountHtml } from "../src/parser.ts";
import { currentCycle, CYCLE_END, CYCLE_START, FIXTURE } from "./helpers.ts";

for (const time of [Date.UTC(2026, 11, 22), Date.UTC(2030, 0, 1)]) {
  test(`browser fixture remains current at ${new Date(time).toISOString()}`, (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: time });
    const original = parseAccountHtml(FIXTURE);
    const shifted = parseAccountHtml(currentCycle());
    const start = Math.floor(time / 86_400_000) * 86400 - 86400;
    assert.equal(shifted.cycleStart, start);
    assert.equal(shifted.cycleEnd, start + CYCLE_END - CYCLE_START);
    assert.ok(shifted.cycleStart! <= time / 1000 && shifted.cycleEnd! > time / 1000);
    assert.equal(shifted.accountId, original.accountId);
    for (const [i, card] of shifted.cards.entries()) {
      assert.equal(card.fiDeviceId, original.cards[i].fiDeviceId);
      assert.equal(card.usageBytes, original.cards[i].usageBytes);
      assert.deepEqual(card.dayStarts, original.cards[i].dayStarts.map((day) => day + start - CYCLE_START));
    }
  });
}
