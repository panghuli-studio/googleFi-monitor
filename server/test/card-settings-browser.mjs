/* global console, localStorage, document, innerWidth */
import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { chromium, webkit, firefox } from "playwright";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { writeLocale } from "../src/locale-store.ts";
import { currentVersion, loadConfig, saveConfig } from "../src/store.ts";
import { configuredDb, currentCycle, fakeFetcher, FIXTURE } from "./helpers.ts";

const db = configuredDb();
const svc = new Service({ db, dataDir: await mkdtemp(join(tmpdir(), "fi-card-settings-")), fetcher: fakeFetcher([currentCycle(FIXTURE)]), sender: { async send() { assert.fail("No real delivery in browser acceptance"); } }, telegram: true });
await svc.collectNow();
const initial = loadConfig(db); initial.cards[1].monthlyFeeCents = 2500; saveConfig(db, initial, currentVersion(db));
const server = serve({ fetch: createApp(svc, svc.login, createMetrics(db), resolve("web/out")).fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((done) => server.once("listening", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const output = resolve(".scratch/card-settings"); await mkdir(output, { recursive: true });
try {
  for (const [name, engine] of [["chromium", chromium], ["webkit", webkit], ["firefox", firefox]]) {
    const browser = await engine.launch();
    try {
      for (const width of [375, 1280]) for (const theme of ["light", "dark"]) {
        writeLocale(db, { preference: "zh", language: "zh" });
        const config = loadConfig(db); config.cards.find((c) => c.id === "data_a").contact = "c1"; saveConfig(db, config, currentVersion(db));
        const context = await browser.newContext({ locale: "zh-CN", viewport: { width, height: 1000 } });
        const page = await context.newPage(); page.setDefaultTimeout(10000); const errors = [];
        page.on("pageerror", (error) => errors.push({ message: error.message, stack: error.stack }));
        await page.addInitScript((theme) => { localStorage.setItem("googlefi-theme", theme); }, theme);
        await page.goto(origin);
        const fee = page.getByTestId("monthlyFeeCents-data_a"); await fee.waitFor();
        await fee.click();
        const editor = page.getByRole("textbox", { name: "美元月费", exact: true });
        await editor.fill("30.5"); await editor.press("ArrowUp");
        assert.equal(await editor.inputValue(), "30.5", "arrow keys must not step a fee");
        assert.equal(await editor.getAttribute("inputmode"), "decimal");
        if (width === 1280 && theme === "dark") await page.screenshot({ path: join(output, `${name}-manual-entry.png`), fullPage: true });
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => document.querySelector('[data-testid="monthlyFeeCents-data_a"]')?.textContent === "$30.5/月");
        assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a").monthlyFeeCents, 3050);
        await page.getByTestId("limitGb-data_a").click();
        await page.getByRole("textbox", { name: "流量限额（GB）", exact: true }).fill("20"); await page.keyboard.press("Enter");
        await page.waitForFunction(() => document.querySelector('[data-testid="limitGb-data_a"]')?.textContent === "20 GB");
        assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a").monthlyFeeCents, 3050);
        const payment = page.getByTestId("payment-data_a"); const before = await payment.getAttribute("aria-pressed"); await payment.click();
        await page.waitForFunction(({ before }) => document.querySelector('[data-testid="payment-data_a"]')?.getAttribute("aria-pressed") !== before, { before });
        await page.reload(); await fee.waitFor(); assert.equal(await fee.textContent(), "$30.5/月");
        const picker = page.getByTestId("contact-data_a"); await picker.click();
        const contactSaved = page.waitForResponse((response) => response.url().endsWith("/api/cards/data_a/settings") && response.request().method() === "PUT");
        await page.getByRole("option", { name: "管理员", exact: true }).click();
        assert.equal((await contactSaved).status(), 200);
        await page.waitForFunction(() => document.querySelector('[data-testid="contact-data_a"]')?.getAttribute("aria-label")?.includes("管理员"));
        assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a").contact, "admin");
        const language = page.locator("header").getByRole("button", { name: "语言", exact: true }); await language.click(); await page.getByRole("menuitemradio", { name: "English", exact: true }).click();
        await page.locator("header").getByRole("button", { name: "Language", exact: true }).waitFor();
        assert.equal(await fee.textContent(), "$30.5/mo");
        await fee.click(); await page.getByRole("textbox", { name: "Monthly fee (USD)", exact: true }).fill("99"); await page.keyboard.press("Escape"); assert.equal(await fee.textContent(), "$30.5/mo");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.mouse.move(0, 0); await page.keyboard.press("Tab");
        await page.screenshot({ path: join(output, `${name}-${width}-${theme}.png`), fullPage: true });
        assert.deepEqual(errors, [], `${name} ${width}px ${theme}`);
        await context.close();
      }
      const context = await browser.newContext({ locale: "zh-CN" });
      const page = await context.newPage(); const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/api/state", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "" }));
      await page.goto(origin);
      await page.getByRole("button", { name: /重试|Retry/, exact: true }).waitFor({ timeout: 5000 });
      assert.deepEqual(errors, [], `${name}: unreadable state JSON must remain a fetch error, never become empty application state`);
      await context.close();
    } finally { await browser.close(); }
  }
  console.log("Shared card settings: real API persistence, independent allowance/fees, contact picker, payment toggles and language parity passed");
} finally { await svc.stop(); server.closeAllConnections(); server.close(); db.close(); }
