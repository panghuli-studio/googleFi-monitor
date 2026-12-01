/* global chrome, document, console */
// The header language menu: follows the browser by default, switches the page at once, is saved where
// Telegram messages are rendered, and survives a reload; the popup follows the same choice.
// Usage: npm run build:extension && node server/test/language-browser.mjs
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";

const extension = resolve("extension/dist/chrome-mv3");
const profile = await mkdtemp(join(tmpdir(), "fi-language-"));
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium", headless: true, locale: "en-US",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
context.setDefaultTimeout(5000);
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  await cutOffFi(worker);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/options.html`);
  await settleFiCheck(page);
  const header = page.locator("header").first();
  const saved = async () => (await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).data.locale;
  const lang = () => page.evaluate(() => document.documentElement.lang);
  const until = async (check, what) => {
    for (const end = Date.now() + 5000; Date.now() < end; await page.waitForTimeout(100)) if (await check()) return;
    assert.fail(what);
  };

  await header.getByRole("button", { name: "Language", exact: true }).waitFor();
  assert.equal(await lang(), "en", "an English browser gets English by default");
  await until(async () => (await saved()).language === "en", "with Match browser the resolved language is reported for Telegram messages");

  const menu = header.getByRole("button", { name: "Language", exact: true });
  await menu.click();
  await page.getByRole("menuitemradio").first().waitFor();
  assert.deepEqual(await page.getByRole("menuitemradio").allInnerTexts(), ["Match browser", "中文", "English"]);
  assert.equal(await page.getByRole("menuitemradio", { name: "Match browser" }).getAttribute("aria-checked"), "true");
  await page.getByRole("menuitemradio", { name: "中文" }).click();
  await header.getByRole("button", { name: "语言", exact: true }).waitFor();
  assert.equal(await lang(), "zh-CN");
  await until(async () => (await saved()).preference === "zh", "the choice is saved");
  assert.deepEqual(await saved(), { preference: "zh", language: "zh" });

  await page.reload();
  await header.getByRole("button", { name: "语言", exact: true }).waitFor();
  assert.equal(await lang(), "zh-CN", "the choice survives a reload");
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  assert.equal(await popup.evaluate(() => document.documentElement.lang), "zh-CN", "the popup follows the same choice");
  await popup.close();

  await header.getByRole("button", { name: "语言", exact: true }).click();
  assert.equal(await page.getByRole("menuitemradio", { name: "中文" }).getAttribute("aria-checked"), "true");
  await page.getByRole("menuitemradio", { name: "跟随浏览器" }).click();
  await header.getByRole("button", { name: "Language", exact: true }).waitFor();
  await until(async () => (await saved()).preference === "auto", "Match browser is saved");
  assert.deepEqual(await saved(), { preference: "auto", language: "en" });
  console.log("language menu: default, switch, save, reload, popup and back to Match browser all pass");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
