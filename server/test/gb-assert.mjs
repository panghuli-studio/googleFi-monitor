/* global document */
import assert from "node:assert/strict";

// 概览与弹窗里每个账号：合计 GB + 各卡「用量 / 限额 GB」文本。弹窗的合计是账号标题行文字；概览没有大号合计，取周期用量进度条 aria-label 里的「已用」。
export function usageSnapshot(page) {
  return page.evaluate(() => [...document.querySelectorAll("section")].flatMap((section) => {
    const texts = [...section.querySelectorAll("p,span")].map((el) => (el.textContent ?? "").trim());
    const barLabel = section.querySelector("[data-testid=period-bar]")?.getAttribute("aria-label") ?? "";
    const total = texts.find((t) => /^\d+\.\d{2}\s*GB$/.test(t)) ?? barLabel.match(/^周期用量 (\d+\.\d{2}) \//)?.[1];
    if (!total) return [];
    return [{ total: total.replace(/\s*GB$/, ""), cards: texts.filter((t) => /^(\d+\.\d{2}|—) \/ [\d.]+ GB$/.test(t)).map((t) => t.split(" / ")[0]).filter((v) => v !== "—") }];
  }));
}

export function assertTotalsMatchCards(snapshot, label) {
  assert.ok(snapshot.length > 0, `${label}：没有读到任何账号合计`);
  for (const { total, cards } of snapshot) {
    assert.ok(cards.length > 0, `${label}：账号没有读到卡用量`);
    const cents = cards.reduce((sum, v) => sum + Math.round(Number(v) * 100), 0);
    assert.equal(total, (cents / 100).toFixed(2), `${label}：账号合计 ${total} 应等于各卡 ${cards.join(" + ")} 之和`);
  }
}

export function assertSameUsage(a, b, label) {
  assert.deepEqual(a.map((x) => x.total), b.map((x) => x.total), `${label}：账号合计应一致`);
  assert.deepEqual(a.map((x) => [...x.cards].sort()), b.map((x) => [...x.cards].sort()), `${label}：各卡用量字符串应一致`);
}
