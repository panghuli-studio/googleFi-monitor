/* global document */
import assert from "node:assert/strict";

// Per account in the overview and popup: total GB plus each card's "used / limit GB" text. The popup total is the account heading text; the overview has no big total, so take the used value from the period bar's aria-label.
export function usageSnapshot(page) {
  return page.evaluate(() => [...document.querySelectorAll("section")].flatMap((section) => {
    const texts = [...section.querySelectorAll("p,span")].map((el) => (el.textContent ?? "").trim());
    const barLabel = section.querySelector("[data-testid=period-bar]")?.getAttribute("aria-label") ?? "";
    const total = texts.find((t) => /^\d+\.\d{2}\s*GB$/.test(t)) ?? barLabel.match(/^周期用量 (\d+\.\d{2}) \//)?.[1];
    if (!total) return [];
    return [{ total: total.replace(/\s*GB$/, ""), cards: [...section.querySelectorAll("p,span")].filter((el) => !el.closest("[data-testid=period-bar]")).map((el) => (el.textContent ?? "").trim()).filter((t) => /^(\d+\.\d{2}|—) \/ [\d.]+ GB$/.test(t)).map((t) => t.split(" / ")[0]).filter((v) => v !== "—") }];
  }));
}

export function assertTotalsMatchCards(snapshot, label) {
  assert.ok(snapshot.length > 0, `${label}: no account total found`);
  for (const { total, cards } of snapshot) {
    assert.ok(cards.length > 0, `${label}: no card usage found for the account`);
    const cents = cards.reduce((sum, v) => sum + Math.round(Number(v) * 100), 0);
    assert.equal(total, (cents / 100).toFixed(2), `${label}: account total ${total} should equal the sum of cards ${cards.join(" + ")}`);
  }
}

export function assertSameUsage(a, b, label) {
  assert.deepEqual(a.map((x) => x.total), b.map((x) => x.total), `${label}: account totals should match`);
  assert.deepEqual(a.map((x) => [...x.cards].sort()), b.map((x) => [...x.cards].sort()), `${label}: card usage strings should match`);
}
