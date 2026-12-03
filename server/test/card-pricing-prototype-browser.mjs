/* global console */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, webkit } from "playwright";

const prototype = pathToFileURL(resolve("docs/design/mockups/extension/card-pricing.html")).href;
for (const [engine, driver] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await driver.launch();
  try {
    for (const width of [375, 1280]) for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      try {
        await page.goto(`${prototype}?set=lang:zh,theme:${theme}`);
        assert.equal(await page.locator(".contact-picker").count(), 7);
        assert.equal(await page.locator(".pricing-table td.hide-sm").count(), 0);
        assert.equal(await page.locator('[data-act="remove-card"]').count(), 5);
        assert.equal(await page.locator('tr[data-card="main"] [data-act="remove-card"]').count(), 0);
        const geometry = await page.locator('tr[data-card="b"]').evaluate(row => {
          const rect = selector => row.querySelector(selector).getBoundingClientRect();
          const name = rect(".cardlink"), contact = rect(".contact-control"), bar = rect(".usage-meter .bar"), percent = rect(".usage-meter > span");
          const actions = [...row.querySelectorAll(".usage-actions button")].map(el => el.getBoundingClientRect());
          return { usageHeight: rect(".usage-compact").height, meterTopGap: rect(".usage-meter").top - rect(".usage-compact > .row").bottom, centers: Math.abs(name.y + name.height / 2 - contact.y - contact.height / 2), meterGap: percent.x - bar.right, actionGap: actions[1].x - actions[0].right };
        });
        assert.ok(geometry.usageHeight <= 50, "normal usage display must stay compact");
        assert.equal(geometry.meterTopGap, 0, "meter must follow the value row without extra vertical margin");
        assert.ok(geometry.centers < 1, "card name and contact icon must share a vertical center");
        assert.equal(geometry.meterGap, 8, "percentage must sit beside the usage meter");
        assert.equal(geometry.actionGap, 0, "action hit areas must be adjacent without shrinking");
        assert.equal(await page.locator(".account-meter-details").count(), 2);
        assert.match(await page.locator(".account-meter-details").first().textContent(), /GB.*11\/20/);
        assert.equal(await page.locator(".pbar[data-tip-html]").count(), 0);
        const payment = page.locator('tr[data-card="a"] .payment-toggle');
        await payment.click();
        assert.equal(await payment.getAttribute("aria-pressed"), "true");
        const initialContact = await page.locator('tr[data-card="b"] .contact-picker').inputValue();
        await page.locator('[data-act="edit-card"][data-k="b"]').click();
        assert.equal(await page.locator("dialog[open] #ct").count(), 0);
        assert.equal(await page.locator("dialog[open] [data-del]").count(), 0);
        await page.locator('dialog[open] [value="ok"]').click();
        assert.equal(await page.locator('tr[data-card="b"] .contact-picker').inputValue(), initialContact);
        await page.locator('[data-act="remove-card"][data-k="b"]').click();
        assert.equal(await page.locator("dialog[open]").count(), 1);
        await page.locator('dialog[open] [value="cancel"]').click();
        assert.equal(await page.locator('tr[data-card="b"]').count(), 1);
        const allowance = page.locator('[data-edit="limit"][data-card="a"]');
        const fee = page.locator('[data-edit="price"][data-card="a"]');
        await allowance.click();
        await page.getByRole("spinbutton").fill("25");
        await page.keyboard.press("Enter");
        await fee.click();
        await page.getByRole("spinbutton").fill("30.5");
        await page.keyboard.press("Enter");
        for (const language of ["en", "zh", "en"]) {
          await page.locator(".langbtn").click();
          await page.locator(`[data-act="lang-set"][data-v="${language}"]`).click();
          assert.equal(await page.locator('[data-edit="price"]').count(), 7, `${engine}: language switch must retain fee editors`);
          assert.equal(await payment.getAttribute("aria-pressed"), "true");
          assert.equal(await allowance.textContent(), "25 GB");
          assert.equal(await fee.textContent(), language === "en" ? "$30.5/mo" : "$30.5/月");
          const notices = page.locator('[data-pricing-message="pricing.feeSaved"]');
          if (await notices.count()) assert.equal(await notices.last().textContent(), language === "en" ? "Monthly fee saved" : "月费已保存");
          await fee.click();
          assert.equal(await page.getByRole("spinbutton").inputValue(), "30.5");
          assert.equal(await page.getByRole("spinbutton").getAttribute("aria-label"), language === "en" ? "Monthly fee (USD)" : "月费（USD）");
          await page.getByRole("spinbutton").fill("99");
          await page.keyboard.press("Escape");
          assert.equal(await fee.textContent(), language === "en" ? "$30.5/mo" : "$30.5/月");
        }
        await page.locator(".themebtn").click();
        await page.locator(`[data-act="theme-set"][data-v="${theme === "light" ? "dark" : "light"}"]`).click();
        assert.equal(await page.locator('[data-edit="price"]').count(), 7);
        assert.equal(await fee.textContent(), "$30.5/mo");
        assert.equal(await allowance.textContent(), "25 GB");
        await allowance.click();
        await page.getByRole("spinbutton").fill("27");
        await page.evaluate(() => globalThis.S.set({ lang: "zh" }));
        assert.equal(await page.getByRole("spinbutton").inputValue(), "27", "language switch must retain an editor draft");
        await page.keyboard.press("Escape");
        assert.equal(await allowance.textContent(), "25 GB");
        await fee.click();
        await page.getByRole("spinbutton").fill("-1");
        await page.keyboard.press("Enter");
        assert.match(await page.locator(".inline-error").textContent(), /非负/);
        await page.evaluate(() => globalThis.S.set({ lang: "en" }));
        assert.match(await page.locator(".inline-error").textContent(), /non-negative/);
        assert.equal(await page.getByRole("spinbutton").inputValue(), "-1");
        await page.keyboard.press("Escape");
        assert.equal(await fee.textContent(), "$30.5/mo");
        await page.locator('[data-edit="price"][data-card="c"]').click();
        await page.getByRole("spinbutton").fill("0");
        await page.keyboard.press("Enter");
        assert.equal(await page.locator('[data-edit="price"][data-card="c"]').textContent(), "$0/mo");
        assert.match(await page.locator(".toast").last().textContent(), /Monthly fee saved/);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
}
console.log("Card pricing prototype: locale changes preserve values, drafts and editing behavior");
