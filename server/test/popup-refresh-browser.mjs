/* global chrome, indexedDB, Response, console, setTimeout, document, getComputedStyle */
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { performance } from "node:perf_hooks";
import { chromium } from "playwright";
import { assertSameUsage, assertTotalsMatchCards, usageSnapshot } from "./gb-assert.mjs";
import { openPortableDb } from "../../extension/src/database.ts";
import { setSetting } from "../src/store.ts";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";
import { currentCycle } from "./helpers.ts";

const html = currentCycle(await readFile(new URL("./fixtures/account-2026-11.html", import.meta.url), "utf8"));
const names = ["Main Phone", "Data SIM A", "Data SIM B", "Data SIM C"];
const extension = resolve("extension/dist/chrome-mv3");

async function harness() {
  const profile = await mkdtemp(join(tmpdir(), "fi-popup-refresh-"));
  const launch = async () => {
    const launched = await chromium.launchPersistentContext(profile, {
      locale: "zh-CN", channel: "chromium", headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    launched.setDefaultTimeout(5000);
    return launched;
  };
  let context = await launch();
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const options = await context.newPage();
  await cutOffFi(worker);
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))?.status === 200);
  await settleFiCheck(options);
  await options.close();
  // An account without Telegram connected is not ready, so the per-account schedule skips it; turn notifications off so the popup checks by due time.
  const seed = await openPortableDb();
  setSetting(seed, "telegram_enabled", "0");
  const bytes = Array.from(seed.export());
  seed.close();
  await worker.evaluate(async (bytes) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onsuccess = () => {
        const transaction = request.result.transaction("keyval", "readwrite");
        transaction.objectStore("keyval").put(new Uint8Array(bytes), "monitor-database:test");
        transaction.oncomplete = () => resolve(undefined);
        transaction.onerror = () => reject(transaction.error);
      };
      request.onerror = () => reject(request.error);
    });
  }, bytes);
  await context.close();
  context = await launch();
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate((html) => {
    const original = globalThis.fetch;
    globalThis.popupFi = { html, holding: false, fail: false, reads: 0, completed: 0, waiting: [] };
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin !== "https://fi.google.com" || url.pathname !== "/account") throw new Error("test must not reach any other external address");
      const state = globalThis.popupFi;
      state.reads++;
      if (state.holding) await new Promise((release) => state.waiting.push(release));
      state.completed++;
      if (state.fail) throw new TypeError("simulated Google Fi network failure");
      const response = new Response(state.html, { status: 200 });
      Object.defineProperty(response, "url", { value: url.href });
      return response;
    };
  }, html);
  const fi = await context.newPage();
  await fi.route("https://fi.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>脱敏 Fi 测试页</title>" }));
  await fi.goto("https://fi.google.com/account?authuser=1");
  const open = async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    return popup;
  };
  // The popup only checks accounts that are due; advance the background clock past one collection interval so the next open really reads Fi.
  const advance = (hours) => worker.evaluate((hours) => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + hours * 3_600_000;
  }, hours);
  const hold = () => worker.evaluate(() => { globalThis.popupFi.holding = true; globalThis.popupFi.fail = false; });
  const release = (fail = false) => worker.evaluate((fail) => {
    const state = globalThis.popupFi;
    state.holding = false;
    state.fail = fail;
    for (const resolve of state.waiting.splice(0)) resolve();
  }, fail);
  const waitHeld = () => worker.evaluate(async () => {
    const deadline = Date.now() + 5000;
    while (!globalThis.popupFi.waiting.length) {
      if (Date.now() > deadline) throw new Error("popup did not start a background login check");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  });
  const cachedCards = async (popup) => {
    for (const name of names) await popup.getByText(name, { exact: true }).waitFor();
  };
  return { worker, context, id, open, advance, hold, release, waitHeld, cachedCards, async close() {
    await release();
    await context.close();
    await rm(profile, { recursive: true, force: true });
  } };
}

async function snapshot(page, name) {
  await mkdir(".scratch/popup-refresh", { recursive: true });
  await page.setViewportSize({ width: 392, height: 600 });
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    assert.equal(await page.locator("main.popup-shell").count(), 1);
    const layout = await page.evaluate(() => {
      const shell = document.querySelector("main.popup-shell");
      return {
        headerTop: shell.querySelector(":scope > header").getBoundingClientRect().top - shell.getBoundingClientRect().top,
        padding: parseFloat(getComputedStyle(shell).paddingTop),
        // Only meaningful while the content is shorter than Chrome's 600px popup limit.
        overflow: shell.scrollHeight < 600 ? shell.scrollHeight - shell.clientHeight : 0,
      };
    });
    assert.equal(layout.headerTop, layout.padding, `${name}: nothing may push the header down`);
    assert.equal(layout.overflow, 0, `${name}: a short popup must not scroll`);
    await page.locator("main.popup-shell").screenshot({ path: `.scratch/popup-refresh/${name}-${colorScheme}.png` });
  }
}

const cached = await harness();
try {
  const first = await cached.open();
  await cached.cachedCards(first);
  // One card with alerts off and one without a contact: check the popup's merged alert row, card names and the crossed-out bell.
  await first.evaluate(async () => {
    const send = (message) => chrome.runtime.sendMessage({ type: "monitor:request", ...message });
    const { data } = await send({ path: "/api/config/export" });
    for (const card of data.config.cards) {
      if (card.displayName === "Data SIM B") card.alertsEnabled = false;
      if (card.displayName === "Data SIM C") card.contact = null;
    }
    const saved = await send({ path: "/api/config", method: "PUT", body: { baseVersion: data.version, config: data.config } });
    if (saved.status !== 200) throw new Error(`saving config failed: ${saved.status}`);
  });
  await first.reload();
  await cached.cachedCards(first);
  await first.setViewportSize({ width: 392, height: 700 });
  const noContact = first.getByRole("button", { name: /张卡联系人未知/ });
  await noContact.waitFor();
  assert.match((await noContact.textContent()).replace(/\s/g, ""), /^[1-9]张卡联系人未知$/, "alert row copy");
  assert.equal(await first.getByText(/没有联系人|还没有联系人/).count(), 0, "old copy is gone");
  const strips = await first.evaluate(() => [...document.querySelectorAll("main.popup-shell > div.rounded-\\[10px\\]")].filter((el) => /联系人未知/.test(el.textContent)).length);
  assert.equal(strips, 1, "unknown contact and usage alert merge into one row; only one alert strip");
  const rowBox = await noContact.evaluate((el) => { const r = el.parentElement.getBoundingClientRect(); return { h: r.height, w: r.width }; });
  assert.ok(rowBox.h < 44, `alert row single-line height ${rowBox.h}px`);
  const bell = first.getByRole("img", { name: "告警已关闭", exact: true });
  assert.equal(await bell.count(), 1, "only the card with alerts off has a crossed-out bell");
  const rowOfBell = await bell.evaluate((el) => el.closest("div.grid[title]").textContent);
  assert.match(rowOfBell, /Data SIM B/);
  const geometry = await first.evaluate(() => [...document.querySelectorAll("main.popup-shell section[aria-label] div.grid[title]")].map((row) => {
    const name = row.querySelector(".truncate");
    const bar = row.querySelector("[role=progressbar]");
    return { text: name?.textContent, clipped: name ? name.scrollWidth - name.clientWidth : null, bar: bar?.getBoundingClientRect().width };
  }));
  assert.ok(geometry.length >= 4, "popup has one row per card");
  for (const row of geometry) {
    assert.ok(row.clipped <= 0, `card name is shown in full without truncation: ${row.text} overflows by ${row.clipped}px`);
    assert.ok(Math.abs(row.bar - 48) <= 1, `usage bar is 48px wide: ${row.bar}`);
  }
  await first.screenshot({ path: ".scratch/popup-merged-strip.png" });
  await first.close();
  await cached.advance(2);
  await cached.hold();
  const started = performance.now();
  const popup = await cached.open();
  await cached.waitHeld();
  const stateStarted = performance.now();
  const local = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  assert.equal(local.status, 200);
  assert.equal(local.data.cards.length, 4);
  console.log(`Local cache readable directly: ${Math.round(performance.now() - stateStarted)} ms, 4 cards; Fi response still held.`);
  await cached.cachedCards(popup);
  await popup.getByText("正在更新…", { exact: true }).waitFor();
  const cacheVisibleMs = Math.round(performance.now() - started);
  assert.equal(await cached.worker.evaluate(() => globalThis.popupFi.holding && globalThis.popupFi.waiting.length > 0), true,
    "the four cached cards must be visible while the Google Fi response is still held by the gate");
  await snapshot(popup, "cached-updating");
  await cached.release();
  await popup.getByText("正在更新…", { exact: true }).waitFor({ state: "hidden" });
  await popup.getByRole("status").filter({ hasText: /上次更新|用量已更新/ }).waitFor();
  await cached.cachedCards(popup);
  await popup.close();

  await cached.advance(2);
  await cached.hold();
  const failing = await cached.open();
  await cached.waitHeld();
  await cached.cachedCards(failing);
  await cached.release(true);
  await failing.getByRole("alert").filter({ hasText: "刷新失败" }).waitFor();
  await cached.cachedCards(failing);
  await failing.getByRole("button", { name: "重试", exact: true }).waitFor();
  await snapshot(failing, "refresh-failed");
  await cached.worker.evaluate(() => { globalThis.popupFi.fail = false; });
  await cached.advance(2);
  await failing.getByRole("button", { name: "重试", exact: true }).click();
  await failing.getByRole("alert").filter({ hasText: "刷新失败" }).waitFor({ state: "hidden" });
  await cached.cachedCards(failing);
  const overviewUrl = `chrome-extension://${cached.id}/options.html#overview`;
  const gear = (page) => page.getByRole("button", { name: "打开概览", exact: true });
  assert.equal(await failing.getByRole("button", { name: "设置", exact: true }).count(), 0);
  const popupUsage = await usageSnapshot(failing);
  assertTotalsMatchCards(popupUsage, "popup");
  const optionsOpened = cached.context.waitForEvent("page");
  await gear(failing).click();
  const opened = await optionsOpened;
  await opened.waitForURL(overviewUrl);
  await opened.getByRole("tab", { name: "概览", exact: true }).and(opened.locator("[aria-selected=true]")).waitFor();
  await opened.getByText(/ \/ [\d.]+ GB$/).first().waitFor();
  const overviewUsage = await usageSnapshot(opened);
  assertTotalsMatchCards(overviewUsage, "overview");
  assertSameUsage(popupUsage, overviewUsage, "popup vs overview");
  await opened.getByRole("tab", { name: /^联系人/ }).click();
  await opened.getByRole("tab", { name: /^联系人/ }).and(opened.locator("[aria-selected=true]")).waitFor();
  const pagesBefore = cached.context.pages().length;
  await gear(failing).click();
  await opened.getByRole("tab", { name: "概览", exact: true }).and(opened.locator("[aria-selected=true]")).waitFor();
  assert.equal(opened.url(), overviewUrl);
  assert.equal(cached.context.pages().length, pagesBefore, "an open options page is reused instead of opening a new one");
  console.log(`Popup cache regression passed: four cards shown before the Fi response is released (${cacheVisibleMs} ms, timing logged only); failure keeps the cards and allows retry.`);
} finally {
  await cached.close();
}

const empty = await harness();
try {
  await empty.hold();
  const popup = await empty.open();
  await empty.waitHeld();
  await popup.getByText("正在检查 Google Fi 登录状态…", { exact: true }).waitFor();
  assert.equal(await popup.getByText("还没有连接 Google Fi", { exact: true }).count(), 0);
  assert.equal(await popup.getByRole("button", { name: "登录 Google Fi", exact: true }).count(), 0);
  assert.equal(await empty.worker.evaluate(() => globalThis.popupFi.waiting.length > 0), true);
  await empty.release();
  await empty.cachedCards(popup);
  await popup.getByText("正在检查 Google Fi 登录状态…", { exact: true }).waitFor({ state: "hidden" });
  console.log("First open regression passed: shows check progress without a cache, then the four cards appear when the check finishes.");
} finally {
  await empty.close();
}
