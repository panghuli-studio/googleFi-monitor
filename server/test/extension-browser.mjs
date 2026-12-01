/* global chrome, indexedDB, console, localStorage, document, innerWidth, Response, getComputedStyle */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";
import { runAxe } from "./axe.mjs";
import { assertSameUsage, assertTotalsMatchCards, usageSnapshot } from "./gb-assert.mjs";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setAuthuser, setLoginOk, setSetting } from "../src/store.ts";
import { ACCOUNT, bindChats, configuredDb, fakeFetcher, FIXTURE, GiB, MAIN, DATA_A, DATA_B, variant, withUsage } from "./helpers.ts";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";

async function mockFi(worker, pages) {
  await worker.evaluate((pages) => {
    globalThis.fiSessionReads = [];
    globalThis.fiSessionExpired = false;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return originalFetch(input, init);
      if (url.origin !== "https://fi.google.com") throw new Error("Unexpected external request in test");
      const authuser = url.searchParams.get("authuser");
      globalThis.fiSessionReads.push(authuser);
      const response = new Response(pages[authuser] ?? "", { status: 200 });
      Object.defineProperty(response, "url", { value: url.href });
      if (globalThis.fiSessionExpired || !pages[authuser]) Object.defineProperty(response, "type", { value: "opaqueredirect" });
      return response;
    };
  }, pages);
}

const output = resolve(".scratch/extension-visual");
await mkdir(output, { recursive: true });
const profile = await mkdtemp(join(tmpdir(), "googlefi-extension-test-"));
const extension = resolve("extension/dist/chrome-mv3");
const launch = (profilePath = profile) => chromium.launchPersistentContext(profilePath, {
  locale: "zh-CN", channel: "chromium", headless: true, reducedMotion: "reduce", hasTouch: true,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
const source = configuredDb();
const db = await openPortableDb();
const config = loadConfig(source);
const SECOND = "200000000002";
config.cards.push(
  { id: "main_x", accountId: SECOND, fiDeviceId: "device-2000000000000000001", displayName: "第二主卡", role: "main", limitGb: 10, warningPercent: 90, autoDisconnect: false, contact: "admin" },
  { id: "data_x", accountId: SECOND, fiDeviceId: "device-2000000000000000002", displayName: "第二副卡", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, contact: "c2" },
);
saveConfig(db, config, currentVersion(db));
setAuthuser(db, 1, SECOND);
bindChats(db, config.contacts);
source.close();
bindAccount(db, "100000000001");
setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
setLoginOk(db, true);
setSetting(db, "telegram_bot_username", "sample_bot");
const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
  fetcher: ((first, second) => (state, timeout, authuser) => (authuser === 1 ? second : first)(state, timeout))(
    fakeFetcher([withUsage({ [MAIN]: 1.25 * GiB, [DATA_A]: 3.4 * GiB, [DATA_B]: 9.1 * GiB }, undefined, true)]),
    fakeFetcher([variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000").replaceAll("Main Phone", "Second Main Phone").replaceAll("Data SIM", "Second Data SIM"))]),
  ),
});
assert.equal((await svc.collectNow()).ok, true);
const readyConfig = loadConfig(db);
for (const card of readyConfig.cards) card.contact ??= "c2";
saveConfig(db, readyConfig, currentVersion(db));
// The events page shows only these kinds; kind "threshold" is a legacy type and must be filtered out.
for (const [age, kind, title, detail] of [
  [60, "notify_blocked", "提醒发不出去", "Data SIM C：联系人未知"],
  [120, "incident_recover", "已恢复：Google 登录失效", "账户页已能正常读取。"],
  [180, "cycle_start", "新账期开始（我的 Fi）", "所有卡用量归零"],
  [240, "threshold", "旧版类型不应显示", "x"],
]) db.prepare("INSERT INTO events (created_at, kind, title, detail) VALUES (?, ?, ?, ?)").run(Math.floor(Date.now() / 1000) - age, kind, title, detail);
const bytes = Array.from(db.export());
db.close();
{
  const detectionProfile = await mkdtemp(join(tmpdir(), "googlefi-auto-scan-test-"));
  const context = await launch(detectionProfile);
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    const readyPage = await context.newPage();
    await cutOffFi(worker);
    await readyPage.goto(`chrome-extension://${id}/options.html`);
    await readyPage.getByRole("heading", { name: "概览", exact: true }).waitFor();
    assert.equal((await readyPage.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).status, 200);
    await settleFiCheck(readyPage);
    await readyPage.close();
  await mockFi(worker, { "1": FIXTURE });
  const fi = await context.newPage();
  await fi.route("https://fi.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fi test</title>" }));
  await fi.goto("https://fi.google.com/account?authuser=1#plan");
  const detectedPopup = await context.newPage();
  await detectedPopup.goto(`chrome-extension://${id}/popup.html`);
  await detectedPopup.getByText("Data SIM A", { exact: true }).waitFor();
  assert.equal(await detectedPopup.getByRole("button", { name: "扫描卡片", exact: true }).count(), 0);
  assert.equal(await detectedPopup.getByRole("button", { name: "连接 Google Fi", exact: true }).count(), 0);
  assert.deepEqual(await worker.evaluate(() => globalThis.fiSessionReads), ["1"]);
  await detectedPopup.screenshot({ path: join(output, "popup-detected-session.png") });
  await detectedPopup.close();
  const pairingPage = await context.newPage();
  await pairingPage.goto(`chrome-extension://${id}/options.html#accounts`);
  await pairingPage.getByRole("button", { name: "添加 Fi 账号", exact: true }).waitFor();
  assert.equal(await pairingPage.getByRole("tab", { name: /^账号管理/ }).count(), 0, "no account management tab any more");
  assert.equal(await pairingPage.getByRole("tab", { name: "概览", exact: true }).getAttribute("aria-selected"), "true", "old #accounts link lands on the overview");
  await pairingPage.getByRole("table").getByText("Data SIM A", { exact: true }).waitFor();
  assert.equal(await pairingPage.getByRole("heading", { name: "开始使用", exact: true }).count(), 0, "account card list still shows before pairing");
  assert.equal(await pairingPage.getByRole("dialog").count(), 0, "setup guide does not open by itself");
  await pairingPage.screenshot({ path: join(output, "accounts-before-pairing.png"), fullPage: true });
  await pairingPage.getByRole("switch", { name: "通知", exact: true }).click();
  const telegramDialog = pairingPage.getByRole("dialog");
  await telegramDialog.getByRole("heading", { name: "开启通知", exact: true }).waitFor();
  assert.equal(await telegramDialog.getByRole("radio").count(), 0, "no official bot option");
  await telegramDialog.getByLabel("机器人 token", { exact: true }).fill("123456:sample-token");
  assert.equal(await telegramDialog.getByLabel("网页版地址", { exact: true }).count(), 0);
  assert.equal(await telegramDialog.getByLabel("配对码", { exact: true }).count(), 0);
  await pairingPage.setViewportSize({ width: 375, height: 812 });
  await pairingPage.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await pairingPage.screenshot({ path: join(output, "notification-375.png") });
  await runAxe(pairingPage, "notification form accessibility check");
  await pairingPage.close();
  await fi.close();
  } finally {
    await context.close();
    await rm(detectionProfile, { recursive: true, force: true });
  }
}
{
  // Healthy accounts are read only when due; advance the background clock past one collection interval so the expired login gets read.
  const expiredProfile = await mkdtemp(join(tmpdir(), "googlefi-expired-session-test-"));
  const context = await launch(expiredProfile);
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    const initPage = await context.newPage();
    await cutOffFi(worker);
    await initPage.goto(`chrome-extension://${id}/options.html`);
    await initPage.getByRole("heading", { name: "概览", exact: true }).waitFor();
    await settleFiCheck(initPage);
    await initPage.close();
    await mockFi(worker, { "1": FIXTURE });
    const fi = await context.newPage();
    await fi.route("https://fi.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fi test</title>" }));
    await fi.goto("https://fi.google.com/account?authuser=1#plan");
    const detectedPopup = await context.newPage();
    await detectedPopup.goto(`chrome-extension://${id}/popup.html`);
    await detectedPopup.getByText("Data SIM A", { exact: true }).waitFor();
    await detectedPopup.close();
    await worker.evaluate(() => {
      const real = Date.now.bind(Date);
      Date.now = () => real() + 2 * 3_600_000;
      globalThis.fiSessionExpired = true;
    });
    const expiredPopup = await context.newPage();
    await expiredPopup.goto(`chrome-extension://${id}/popup.html`);
    await expiredPopup.getByRole("button", { name: "重新登录 Google Fi", exact: true }).waitFor();
    await expiredPopup.getByText("Data SIM A", { exact: true }).waitFor();
    const opening = context.waitForEvent("page");
    await expiredPopup.getByRole("button", { name: "重新登录 Google Fi", exact: true }).click();
    const guided = await opening;
    await guided.getByRole("dialog").getByRole("heading", { name: "连接 Google Fi", exact: true }).waitFor();
    assert.equal(await guided.getByRole("dialog").getByRole("heading", { name: "开启通知", exact: true }).count(), 0);
    await guided.close();
    // Signed in again outside the extension: the next open must notice without waiting for the schedule.
    await worker.evaluate(() => { globalThis.fiSessionExpired = false; });
    const recovered = await context.newPage();
    await recovered.goto(`chrome-extension://${id}/popup.html`);
    await recovered.getByRole("button", { name: "立即更新", exact: true }).waitFor();
    assert.equal(await recovered.getByRole("button", { name: /登录 Google Fi/ }).count(), 0);
    await recovered.close();
    await fi.close();
  } finally {
    await context.close();
    await rm(expiredProfile, { recursive: true, force: true });
  }
}
{
  const signedOutProfile = await mkdtemp(join(tmpdir(), "googlefi-signed-out-test-"));
  const context = await launch(signedOutProfile);
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    await mockFi(worker, { "0": FIXTURE });
    await worker.evaluate(() => { globalThis.fiSessionExpired = true; });
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    const signIn = popup.getByRole("button", { name: "登录 Google Fi", exact: true });
    await signIn.waitFor();
    await popup.screenshot({ path: join(output, "popup-signed-out.png") });
    const opening = context.waitForEvent("page");
    await signIn.click();
    const guided = await opening;
    await guided.getByRole("dialog").getByRole("heading", { name: "连接 Google Fi", exact: true }).waitFor();
    await guided.screenshot({ path: join(output, "options-sign-in.png") });
  } finally {
    await context.close();
    await rm(signedOutProfile, { recursive: true, force: true });
  }
}
let context = await launch();
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/options.html`);
  await page.getByRole("heading", { name: "概览", exact: true }).waitFor();
  assert.equal((await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).status, 200);
  await page.close();
  await worker.evaluate(async (data) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("keyval", "readwrite");
        transaction.objectStore("keyval").put(new Uint8Array(data), "monitor-database:test");
        transaction.oncomplete = () => { database.close(); resolve(undefined); };
        transaction.onerror = () => reject(transaction.error);
      };
      request.onerror = () => reject(request.error);
    });
  }, bytes);
  await context.close();
  context = await launch();
  const workerStarts = [...context.serviceWorkers()];
  context.on("serviceworker", (worker) => workerStarts.push(worker));
  const restoredWorker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await mockFi(restoredWorker, {
    "0": withUsage({ [MAIN]: 1.25 * GiB, [DATA_A]: 3.4 * GiB, [DATA_B]: 9.1 * GiB }, undefined, true),
    "1": variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000").replaceAll("Main Phone", "Second Main Phone").replaceAll("Data SIM", "Second Data SIM")),
  });
  const errors = [];
  const options = await context.newPage();
  options.on("pageerror", (error) => errors.push(error.message));
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.getByRole("button", { name: "编辑 Data SIM A", exact: true }).waitFor();
  const state = await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  assert.equal(state.data.cards.length, 8);
  assert.equal(state.data.accounts.length, 2);
  assert.equal(state.data.contacts.length, 3);
  assert.equal(state.data.cards.find((card) => card.id === "data_a").usageGb, 3.4);
  await options.getByRole("heading", { name: /Fi 账号 2/ }).waitFor();
  await options.getByRole("button", { name: "添加 Fi 账号" }).waitFor();
  assert.equal(await options.getByRole("tab", { name: /^账号管理/ }).count(), 0, "no account management tab any more");
  const groups = await options.getByRole("tabpanel", { name: "概览", exact: true }).locator("section").filter({ has: options.getByRole("button", { name: /^重命名 / }) }).all();
  assert.ok(groups.length >= 2, "one group per account with multiple accounts");
  for (const group of groups) {
    await group.getByRole("button", { name: /^重命名 / }).waitFor();
    await group.getByRole("button", { name: /^(已登录|登录已失效)/ }).waitFor();
    await group.getByRole("button", { name: /^识别联系人/ }).waitFor();
    await group.getByRole("button", { name: /^扫描 / }).waitFor();
  }
  await groups[0].getByRole("button", {name:/^扫描 /}).click();
  const scanDialog = options.getByRole("dialog");
  await scanDialog.getByRole("heading", {name:"扫描结果",exact:true}).waitFor();
  const autoScan = scanDialog.getByRole("checkbox", {name:"自动加入新卡",exact:true});
  const beforeAutoScan = (await options.evaluate(() => chrome.runtime.sendMessage({type:"monitor:request",path:"/api/state"}))).data.accounts[0].autoScan;
  await autoScan.setChecked(!beforeAutoScan);
  await options.waitForFunction((before) => chrome.runtime.sendMessage({type:"monitor:request",path:"/api/state"}).then((reply) => reply.data.accounts[0].autoScan !== before), beforeAutoScan);
  await options.keyboard.press("Escape");
  await scanDialog.waitFor({state:"hidden"});
  const firstFold = groups[0].getByRole("button", { name: /^(折叠|展开) / });
  const secondFold = groups[1].getByRole("button", { name: /^(折叠|展开) / });
  assert.equal(await firstFold.getAttribute("aria-expanded"), "true");
  assert.equal(await secondFold.getAttribute("aria-expanded"), "true");
  await firstFold.click();
  await groups[0].getByRole("table").waitFor({ state: "hidden" });
  await groups[1].getByRole("table").waitFor({ state: "visible" });
  await firstFold.click();
  await groups[0].getByRole("table").waitFor({ state: "visible" });
  assert.equal(await options.getByRole("button", { name: "删除 Data SIM C", exact: true }).count(), 0);
  {
    const periodState = (await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).data;
    const tip = options.locator("[data-slot=tooltip-content][data-open]");
    const bars = options.getByTestId("period-bar");
    assert.equal(await bars.count(), periodState.accounts.filter((a) => a.cycle).length, "one period usage bar per account with a billing period");
    for (const [i, account] of periodState.accounts.entries()) {
      const cards = periodState.cards.filter((c) => c.accountId === account.id);
      const cents = cards.reduce((sum, c) => sum + Math.round((c.usageGb ?? 0) * 100), 0);
      const limit = cards.reduce((sum, c) => sum + c.limitGb, 0);
      const used = (cents / 100).toFixed(2);
      const pct = Math.round(cents / 100 / limit * 100);
      const left = Math.max(0, Math.ceil((account.cycle.end - periodState.now) / 86400));
      const bar = bars.nth(i);
      assert.equal(await bar.getAttribute("role"), "progressbar");
      assert.equal(await bar.getAttribute("aria-valuenow"), String(Math.min(pct, 100)));
      assert.equal(await bar.getAttribute("aria-label"), `周期用量 ${used} / ${limit} GB，${pct}%，剩余 ${left} 天`);
      await bar.hover();
      await tip.filter({ hasText: `${used} / ${limit} GB（${pct}%）` }).waitFor();
      const lines = (await tip.innerText()).split("\n").map((t) => t.trim()).filter(Boolean);
      assert.equal(lines[0], `${used} / ${limit} GB（${pct}%）`, "tooltip first line: used / limit (percent)");
      assert.match(lines.slice(1).join(" "), new RegExp(`^\\d{1,2}/\\d{1,2}–\\d{1,2}/\\d{1,2} · ${left} 天$`), "tooltip second line: date range · days left");
      assert.equal(await tip.locator("svg.lucide-calendar-days").count() + await tip.locator("svg.lucide-hourglass").count(), 2, "calendar and hourglass icons");
      await options.mouse.move(0, 0);
      await tip.waitFor({ state: "hidden" });
      await groups[i].getByRole("button", { name: /^重命名 / }).focus();
      for (let n = 0; n < 4; n++) {
        await options.keyboard.press("Tab");
        if (await bar.evaluate((el) => el === document.activeElement)) break;
      }
      await bar.and(options.locator(":focus")).waitFor();
      await tip.filter({ hasText: `${used} / ${limit} GB（${pct}%）` }).waitFor();
      await options.keyboard.press("Escape");
      await tip.waitFor({ state: "hidden" });
      const box = await bar.boundingBox();
      console.log(`Period usage bar (1280) account ${i + 1}: ${Math.round(box.width)}x${Math.round(box.height)}, ${used} / ${limit} GB, ${pct}%, ${left} days left`);
      assert.ok(box.width >= 160 && box.width <= 240, `bar width 160–240px: ${box.width}`);
    }
    const groupsNow = await options.getByRole("tabpanel", { name: "概览", exact: true }).locator("section").filter({ has: options.getByRole("button", { name: /^重命名 / }) }).all();
    assert.equal(await groupsNow[0].getByText(/本账期|还剩/).count(), 0, "header no longer has billing period or days-left text");
    const header = await groupsNow[0].evaluate((el) => {
      const r = (node) => { const b = node.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { name: r(el.querySelector("h2")), bar: r(el.querySelector("[data-testid=period-bar]")), login: r(el.querySelector("button[aria-label^='已登录'],button[aria-label^='登录已失效']")) };
    });
    assert.ok(Math.abs((header.name.y + header.name.h / 2) - (header.bar.y + header.bar.h / 2)) < 12, `1280px bar shares a line with the account name: ${JSON.stringify(header)}`);
    assert.ok(header.bar.x + header.bar.w <= header.login.x, "1280px bar is left of the icon buttons");
    const columns = await options.locator("table").evaluateAll((tables) => tables.map((t) => [...t.querySelectorAll("th")].map((th) => Math.round(th.getBoundingClientRect().x))));
    assert.deepEqual(columns[1], columns[0], `card table columns align across accounts: ${JSON.stringify(columns)}`);
    await options.setViewportSize({ width: 375, height: 812 });
    await options.waitForFunction(() => getComputedStyle(document.querySelector("tbody tr")).display === "grid");
    await options.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
    const narrow = await groupsNow[0].evaluate((el) => {
      const r = (node) => { const b = node.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { section: r(el), name: r(el.querySelector("h2")), bar: r(el.querySelector("[data-testid=period-bar]")), login: r(el.querySelector("button[aria-label^='已登录'],button[aria-label^='登录已失效']")), scroll: document.documentElement.scrollWidth };
    });
    console.log(`Period usage bar (375): ${JSON.stringify(narrow)}`);
    assert.ok(narrow.bar.y >= narrow.name.y + narrow.name.h, "375px bar takes the second header line alone");
    assert.ok(narrow.login.y >= narrow.bar.y + narrow.bar.h - 1, "375px icon buttons sit on the line below the bar");
    assert.ok(narrow.bar.w >= narrow.section.w - 48 - 2, `375px bar fills the width: ${narrow.bar.w} vs ${narrow.section.w - 48}`);
    assert.ok(narrow.scroll <= 375, "375px has no horizontal overflow");
    await options.screenshot({ path: join(output, "period-bar-375.png"), fullPage: true });
    const reading = /^\d+\.\d{2} \/ \d+ GB（\d+%）/;
    await bars.nth(0).tap();
    await tip.filter({ hasText: reading }).waitFor();
    await bars.nth(0).tap();
    await tip.waitFor({ state: "hidden" });
    await bars.nth(0).tap();
    await tip.filter({ hasText: reading }).waitFor();
    await options.screenshot({ path: join(output, "period-bar-375-tip.png") });
    await options.touchscreen.tap(8, 400);
    await tip.waitFor({ state: "hidden" });
    await options.setViewportSize({ width: 1280, height: 800 });
    await options.waitForFunction(() => getComputedStyle(document.querySelector("tbody tr")).display !== "grid");
  }
  {
    const tip = options.locator("[data-slot=tooltip-content][data-open]");
    const strip = options.getByRole("region", { name: "状态", exact: true });
    await strip.getByText(/Data SIM B 已用/).waitFor();
    const alertState = async () => (await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).data;
    await options.getByTestId("alert-toggle-data_b").click();
    await options.locator("[data-testid=alert-toggle-data_b][aria-pressed=false]").waitFor();
    assert.equal((await alertState()).cards.find((c) => c.id === "data_b").status, "ok", "card with alerts off has no warning status");
    await strip.getByText("一切正常").waitFor();
    assert.equal(await strip.getByText(/Data SIM B/).count(), 0, "card with alerts off stays out of the top alert strip");
    await options.getByTestId("alert-toggle-data_b").click();
    await options.locator("[data-testid=alert-toggle-data_b][aria-pressed=true]").waitFor();
    await strip.getByText(/Data SIM B 已用/).waitFor();
    await options.mouse.move(0, 0);
    await tip.waitFor({ state: "hidden" });
  }
  {
    const dailyState = (await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).data;
    const first = dailyState.accounts.find((a) => a.daily.length);
    const firstCards = dailyState.cards.filter((c) => c.accountId === first.id);
    assert.equal(await options.getByRole("heading", { name: "每日用量（GB）" }).count(), 0, "old heading was renamed");
    const chart = options.locator("section").filter({ has: options.getByRole("heading", { name: "用量统计", exact: true }) });
    const frame = chart.getByTestId("daily-chart");
    await frame.waitFor();
    assert.match(await frame.getAttribute("aria-label"), /^用量统计折线图：/);
    assert.equal(await frame.getAttribute("role"), "img");
    assert.equal(await chart.getByTestId("daily-scope").count(), 0, "small account name under the heading is gone");
    assert.equal(await chart.getByTestId("daily-legend").count(), 0, "no legend");
    assert.equal(await chart.locator("button[aria-pressed]").count(), 0, "no show/hide buttons");
    const lines = frame.locator("path.recharts-line-curve");
    assert.equal(await lines.count(), firstCards.length + 1, "one curve per line");
    await frame.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = await frame.boundingBox();
    assert.ok(box.width > 0 && box.height >= 200, `chart container has a size ${box.width}x${box.height}`);
    // Pick a point on the line (screen coordinates).
    const pointOn = (color, at) => options.evaluate(([c, f]) => {
      const p = document.querySelector(`[data-testid=daily-chart] path.recharts-line-curve[stroke="var(--color-${c})"]`);
      const m = p.getScreenCTM();
      const q = p.getPointAtLength(p.getTotalLength() * f);
      return { x: q.x * m.a + m.e, y: q.y * m.d + m.f };
    }, [color, at]);
    // Releasing the scroll lock after a popover closes shifts the page scroll and can push the chart out of view: scroll it to the viewport center and re-pick the point before every move.
    const hoverLine = async (color, name) => {
      for (let attempt = 0; ; attempt++) {
        await frame.evaluate((el) => el.scrollIntoView({ block: "center" }));
        const p = await pointOn(color, 0.5);
        await options.mouse.move(p.x, p.y);
        try {
          await options.getByTestId("daily-tooltip-first").filter({ hasText: name }).waitFor({ timeout: 1500 });
          return;
        } catch (error) {
          if (attempt >= 4) throw error;
        }
      }
    };
    const lineAttr = (color, name) => frame.locator(`path.recharts-line-curve[stroke="var(--color-${color})"]`).getAttribute(name);
    const tooltip = options.getByTestId("daily-tooltip");
    const rowOf = (day) => first.daily.find((r) => r.day === day);

    // Hovering the total line: it thickens and the others fade; the tooltip's first row is the hovered line, followed by the other lines for that day.
    const restWidth = Number(await lineAttr("total", "stroke-width"));
    const onTotal = await pointOn("total", 0.35);
    await options.mouse.move(onTotal.x, onTotal.y - 8);
    await tooltip.waitFor();
    const day = (await tooltip.locator("b").first().innerText()).trim();
    const row = rowOf(day);
    const dayTotal = firstCards.reduce((sum, c) => sum + (typeof row[c.id] === "number" ? row[c.id] : 0), 0);
    const firstRow = await options.getByTestId("daily-tooltip-first").innerText();
    assert.ok(firstRow.includes("全部卡合计") && firstRow.includes(`${dayTotal.toFixed(2)} GB`), `tooltip first row is the hovered line: ${firstRow}`);
    const rest = await options.getByTestId("daily-tooltip-row").allInnerTexts();
    for (const c of firstCards) {
      if (typeof row[c.id] !== "number") continue;
      assert.ok(rest.some((t) => t.includes(c.displayName) && t.includes(`${row[c.id].toFixed(2)} GB`)), `other rows include ${c.displayName}`);
    }
    const boldWidth = Number(await lineAttr("total", "stroke-width"));
    assert.ok(boldWidth > restWidth, `hovered line thickens: ${restWidth} -> ${boldWidth}`);
    for (const c of firstCards) assert.equal(await lineAttr(c.id, "stroke-opacity"), "0.22", `${c.displayName} fades`);
    console.log(`Chart hover: line width ${restWidth} -> ${boldWidth}, other lines stroke-opacity 0.22, tooltip date ${day}`);

    // Hit area is about 10px: 8px off still hits, 24px off misses.
    await options.mouse.move(onTotal.x, onTotal.y - 24, { steps: 3 });
    await tooltip.waitFor({ state: "detached" });
    await options.mouse.move(onTotal.x, onTotal.y - 8);
    await tooltip.waitFor();
    // Hovering a card's line puts that card in the tooltip's first row.
    const target = [...firstCards].sort((a, b) => first.daily.reduce((s, r) => s + (r[b.id] ?? 0), 0) - first.daily.reduce((s, r) => s + (r[a.id] ?? 0), 0))[0];
    await hoverLine(target.id, target.displayName);
    await options.mouse.move(2, 2);
    await tooltip.waitFor({ state: "detached" });

    // Keyboard: focusing with Shift+Tab shows the tooltip; left/right change the day, up/down change the line, Esc closes.
    await frame.focus();
    await options.keyboard.press("Tab");
    await options.keyboard.press("Shift+Tab");
    await tooltip.waitFor();
    const kDay = (await tooltip.locator("b").first().innerText()).trim();
    await options.keyboard.press("ArrowLeft");
    await options.waitForFunction((d) => document.querySelector("[data-testid=daily-tooltip] b")?.textContent !== d, kDay);
    await options.keyboard.press("ArrowUp");
    await options.getByTestId("daily-tooltip-first").filter({ hasText: firstCards[0].displayName }).waitFor();
    await options.keyboard.press("Escape");
    await tooltip.waitFor({ state: "detached" });
    assert.ok(await frame.locator("xpath=following::ul[@class and contains(@class,'sr-only')][1]/li").count() > 0, "per-day data list is kept");

    // Two selects, account and card: a single card draws and tooltips only that line; switching accounts resets the card to all cards.
    const accountSelect = chart.getByRole("combobox", { name: "账号", exact: true });
    const cardSelect = chart.getByRole("combobox", { name: "卡", exact: true });
    assert.equal(await accountSelect.isEnabled(), dailyState.accounts.length > 1, "account select is enabled with multiple accounts");
    await cardSelect.click();
    await options.getByRole("option", { name: "全部卡", exact: true }).waitFor();
    const optionNames = await options.getByRole("option").allInnerTexts();
    assert.deepEqual(optionNames.map((t) => t.trim()), ["全部卡", ...firstCards.map((c) => c.displayName)], "card select: all cards plus each card of the account");
    await options.getByRole("option", { name: firstCards[1].displayName, exact: true }).click();
    await options.getByRole("listbox").waitFor({ state: "detached" });
    await options.waitForFunction((n) => document.querySelectorAll("[data-testid=daily-chart] path.recharts-line-curve").length === n, 1);
    await hoverLine(firstCards[1].id, firstCards[1].displayName);
    assert.equal(await options.getByTestId("daily-tooltip-row").count(), 0, "tooltip shows only the selected card");
    await options.mouse.move(2, 2);
    await tooltip.waitFor({ state: "detached" });
    if (dailyState.accounts.length > 1) {
      await accountSelect.click();
      await options.getByRole("option", { name: /Fi 账号 2/ }).click();
      await options.getByRole("listbox").waitFor({ state: "detached" });
      await cardSelect.filter({ hasText: "全部卡" }).waitFor();
      const second = dailyState.cards.filter((c) => c.accountId === dailyState.accounts[1].id);
      await options.waitForFunction((n) => document.querySelectorAll("[data-testid=daily-chart] path.recharts-line-curve").length === n, second.length + 1);
      await accountSelect.click();
      await options.getByRole("option", { name: /我的 Fi/ }).click();
      await options.getByRole("listbox").waitFor({ state: "detached" });
      await options.waitForFunction((n) => document.querySelectorAll("[data-testid=daily-chart] path.recharts-line-curve").length === n, firstCards.length + 1);
    }

    // Narrow screen: both selects below the heading, chart at least 200px tall, 4 X-axis ticks and 3 Y-axis ticks.
    await options.setViewportSize({ width: 375, height: 812 });
    await options.waitForFunction(() => {
      const f = document.querySelector("[data-testid=daily-chart]");
      return document.documentElement.scrollWidth <= innerWidth && f.getBoundingClientRect().height >= 200
        && f.querySelectorAll(".recharts-xAxis .recharts-cartesian-axis-tick").length === 4
        && f.querySelectorAll(".recharts-yAxis .recharts-cartesian-axis-tick").length === 3;
    }, null, { timeout: 5000 });
    const narrow = await options.evaluate(() => {
      const f = document.querySelector("[data-testid=daily-chart]").getBoundingClientRect();
      const h = [...document.querySelectorAll("h2")].find((n) => n.textContent === "用量统计").getBoundingClientRect();
      const s = document.querySelector("[data-testid=chart-account]").getBoundingClientRect();
      return { height: f.height, headingBottom: h.bottom, selectTop: s.top };
    });
    assert.ok(narrow.selectTop >= narrow.headingBottom, `narrow selects are below the heading: heading bottom ${narrow.headingBottom}, select top ${narrow.selectTop}`);
    console.log(`Chart narrow 375: height ${narrow.height}px, 4 X ticks, 3 Y ticks, select top ${narrow.selectTop} >= heading bottom ${narrow.headingBottom}`);
    await chart.screenshot({ path: join(output, "daily-375.png") });
    await options.setViewportSize({ width: 1280, height: 800 });
    await options.waitForFunction(() => document.querySelector("[data-testid=daily-chart]").querySelectorAll(".recharts-xAxis .recharts-cartesian-axis-tick").length > 4, null, { timeout: 5000 });
    await runAxe(options, "usage chart accessibility check");
  }
  await options.getByRole("tab", { name: "联系人", exact: true }).click();
  await options.getByRole("tabpanel", { name: "联系人" }).getByText("联系人 1", { exact: true }).waitFor();
  {
    const cardButton = options.getByRole("tabpanel", { name: "联系人" }).getByRole("button", { name: /^查看 / }).first();
    await cardButton.waitFor();
    await cardButton.focus();
    await options.keyboard.press("Enter");
    await options.getByRole("tab", { name: "概览", exact: true, selected: true }).waitFor();
    await options.locator("tr[id^='card-'][data-focused]").waitFor();
    await options.getByRole("tab", { name: "联系人", exact: true }).click();
  }
  {
    const contactsPanel = options.getByRole("tabpanel", { name: "联系人" });
    assert.equal(await contactsPanel.getByRole("heading").count(), 0, "no duplicate heading inside the contacts card");
    const rows = contactsPanel.getByRole("row").filter({ has: options.getByRole("button", { name: /^编辑 / }) });
    assert.equal(await rows.count(), 3, "one row per contact");
    for (let i = 0; i < 3; i++) assert.equal(await rows.nth(i).getByRole("button", { name: /^编辑 / }).count(), 1, "one edit entry per row");
    const readContacts = async () => (await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).data.contacts;
    const waitContact = async (key, check) => { let c; for (let i = 0; i < 50; i++) { c = (await readContacts()).find((x) => x.key === key); if (check(c)) break; await options.waitForTimeout(100); } return c; };
    await contactsPanel.getByRole("row").filter({ hasText: "联系人 1" }).getByRole("button", { name: "编辑 联系人 1", exact: true }).click();
    const edit = options.getByRole("dialog");
    await edit.getByRole("textbox", { name: "Telegram", exact: true }).fill("@Typed_User");
    await edit.getByRole("button", { name: "保存", exact: true }).click();
    await edit.waitFor({ state: "hidden" });
    const typed = await waitContact("c1", (c) => c?.telegramUsername === "typed_user");
    assert.equal(typed.telegramUsername, "typed_user");
    assert.equal(typed.telegramSource, "manual", "manually entered username is marked manual in the extension");
    await contactsPanel.getByRole("row").filter({ hasText: "联系人 1" }).getByRole("button").filter({ hasText: "@typed_user" }).waitFor();
    await contactsPanel.getByRole("row").filter({ hasText: "联系人 1" }).getByRole("button", { name: "编辑 联系人 1", exact: true }).click();
    await edit.getByRole("textbox", { name: "Telegram", exact: true }).fill("");
    await edit.getByRole("button", { name: "保存", exact: true }).click();
    await edit.waitFor({ state: "hidden" });
    assert.equal((await waitContact("c1", (c) => c?.telegramUsername === null)).telegramSource, null, "no source after clearing");
  }
  {
    const readCard = async () => (await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).data.cards.find((card) => card.id === "data_a");
    const waitCard = async (check) => { let card = await readCard(); for (let i = 0; i < 50 && !check(card); i++) { await options.waitForTimeout(100); card = await readCard(); } return card; };
    await options.getByRole("tab", { name: "概览", exact: true }).click();
    await options.getByRole("button", { name: "编辑 Data SIM A", exact: true }).click();
    const dialog = options.getByRole("dialog");
    await dialog.getByLabel("限额（GB）", { exact: true }).fill("12.5");
    await dialog.getByLabel("提醒 %", { exact: true }).fill("85.5");
    await dialog.getByRole("combobox", { name: "联系人", exact: true }).click();
    await options.getByRole("option", { name: "管理员", exact: true }).waitFor();
    assert.deepEqual(await options.getByRole("option").allTextContents(), ["管理员", "联系人 1", "联系人 2", "未知"], "data SIM contact select lists the main SIM contact first and allows clearing");
    await options.getByRole("option", { name: "管理员", exact: true }).click();
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    const saved = await waitCard((card) => card.contact === "admin" && card.limitGb === 12.5 && card.warningPercent === 85.5);
    assert.equal(saved.contact, "admin", "data SIM contact can be the main SIM contact");
    assert.equal(saved.limitGb, 12.5, "limit saved from the card dialog");
    assert.equal(saved.warningPercent, 85.5, "alert threshold saved from the card dialog");
    await dialog.waitFor({ state: "hidden" });
    await options.getByRole("tabpanel", { name: "概览", exact: true }).getByRole("combobox", { name: "联系人 Data SIM A", exact: true }).filter({ hasText: "管理员" }).waitFor();
  }
  await options.getByRole("button", { name: "添加 Fi 账号", exact: true }).click();
  await options.getByRole("dialog").getByRole("button", { name: "前往 Google Fi 登录" }).waitFor();
  assert.equal(await options.getByRole("dialog").getByRole("spinbutton").count(), 0);
  await options.keyboard.press("Escape");
  assert.equal(await options.getByRole("tab", { name: /^基本设置/ }).count(), 0);
  assert.equal(await options.getByRole("button", { name: /^自动更新间隔/ }).count(), 2);
  assert.equal(workerStarts.length, 1, "only one extension background instance is used");
  {
    // Appearance menu in the top bar, right of the title: picking switches the theme at once and writes googlefi-theme; settings has no appearance card.
    assert.equal(await options.getByRole("heading", { name: "外观", exact: true }).count(), 0, "settings has no appearance card");
    assert.equal(await options.getByRole("combobox", { name: "颜色模式" }).count(), 0);
    const appearance = options.locator("header").first().getByRole("button", { name: "外观", exact: true });
    const box = await appearance.boundingBox();
    assert.ok(box.x + box.width / 2 > 600, `appearance button is on the right of the top bar: x=${box.x}`);
    await appearance.click();
    await options.getByRole("menuitemradio", { name: "深色", exact: true }).click();
    await options.waitForFunction(() => document.documentElement.classList.contains("dark"));
    assert.equal(await options.evaluate(() => localStorage.getItem("googlefi-theme")), "dark");
    await options.getByRole("menuitemradio").first().waitFor({ state: "detached" });
    await appearance.click();
    assert.equal(await options.getByRole("menuitemradio", { name: "深色", exact: true }).getAttribute("aria-checked"), "true");
    await options.getByRole("menuitemradio", { name: "跟随系统", exact: true }).click();
    await options.waitForFunction(() => localStorage.getItem("googlefi-theme") === null);
    for (const tab of ["概览", "联系人", "提醒记录", "常见问题"]) {
      await options.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
      assert.equal(await options.locator("header").first().getByRole("button", { name: "外观", exact: true }).count(), 1, `${tab} page top bar has the appearance button`);
    }
  }
  let overviewUsage;
  for (const theme of ["light", "dark"]) {
    await options.evaluate((theme) => { localStorage.setItem("googlefi-theme", theme); }, theme);
    await options.reload();
    await options.getByRole("tab", { name: "概览", exact: true }).click();
    await options.getByRole("button", { name: "添加 Fi 账号" }).waitFor();
    await options.screenshot({ path: join(output, `overview-${theme}-1280.png`), fullPage: true });
    await options.setViewportSize({ width: 375, height: 812 });
    for (const width of [360, 375, 390]) {
      await options.setViewportSize({ width, height: 812 });
      await options.waitForFunction(() => {
        const text = [...document.querySelectorAll("tbody td span")].filter((el) => /^\d+\.\d{2} \/ [\d.]+ GB$/.test(el.textContent ?? ""));
        return text.length > 0 && text.every((el) => el.getBoundingClientRect().height < 2 * parseFloat(globalThis.getComputedStyle(el).lineHeight));
      }, null, { timeout: 5000 });
      const usageSpans = options.locator("tbody td span").filter({ hasText: /^\d+\.\d{2} \/ [\d.]+ GB$/ });
      const count = await usageSpans.count();
      assert.ok(count > 0, "overview has card usage rows");
      for (let i = 0; i < count; i++) {
        const text = usageSpans.nth(i);
        const box = await text.boundingBox();
        const lineHeight = await text.evaluate((el) => parseFloat(globalThis.getComputedStyle(el).lineHeight));
        assert.ok(box && box.height < 2 * lineHeight, `${width}px usage text does not wrap: ${await text.textContent()}`);
        assert.equal(await text.evaluate((el) => globalThis.getComputedStyle(el).whiteSpace), "nowrap", `${width}px usage text is nowrap`);
        const percentEl = text.locator("xpath=following-sibling::span[1]");
        if (await percentEl.count()) {
          const pbox = await percentEl.boundingBox();
          assert.ok(pbox && pbox.x >= box.x + box.width + 4, `${width}px usage text and percent do not overlap and have a gap: ${box.x + box.width} vs ${pbox?.x}`);
        }
      }
    }
    await options.setViewportSize({ width: 375, height: 812 });
    await options.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 }); // The narrow overview must not overflow horizontally.
    await options.screenshot({ path: join(output, `overview-${theme}-375.png`), fullPage: true });
    await options.setViewportSize({ width: 1280, height: 900 });
    overviewUsage = await usageSnapshot(options);
    assertTotalsMatchCards(overviewUsage, `overview: ${theme}`);
    await runAxe(options, `overview accessibility check: ${theme}`);
    await options.getByRole("tab", { name: "提醒记录", exact: true }).click();
    await options.getByRole("region", { name: "提醒记录" }).waitFor();
    await options.getByTestId("event-row").first().waitFor();
    {
      const titles = (await options.getByTestId("event-row").locator("b").allInnerTexts()).map((t) => t.trim());
      assert.ok(titles.includes("提醒发不出去") && titles.includes("新账期开始（我的 Fi）") && titles.some((t) => t.startsWith("已恢复")), `events include incident, recovered and new billing period: ${titles}`);
      assert.ok(titles.some((t) => t === "达到提醒阈值"), `threshold incident is shown: ${titles}`);
      assert.ok(!titles.includes("旧版类型不应显示"), "kinds other than incident, recovery and new billing period are hidden");
      const measure = () => options.evaluate(() => [...document.querySelectorAll("[data-testid=event-row]")].map((li) => {
        const icon = li.querySelector("[data-testid=event-icon]").getBoundingClientRect();
        const title = li.querySelector("b").getBoundingClientRect();
        const lineHeight = parseFloat(getComputedStyle(li.querySelector("b")).lineHeight);
        return { w: icon.width, h: icon.height, iconX: icon.x, titleX: title.x, titleH: title.height, lineHeight };
      }));
      const assertAligned = (rows, label) => {
        assert.ok(rows.every((r) => Math.abs(r.w - 24) < 0.5 && Math.abs(r.h - 24) < 0.5), `${label} icons are all 24px: ${rows.map((r) => `${r.w}x${r.h}`)}`);
        assert.ok(rows.every((r) => Math.abs(r.titleX - rows[0].titleX) < 0.5 && Math.abs(r.iconX - rows[0].iconX) < 0.5), `${label} text starts align: ${rows.map((r) => r.titleX)}`);
        assert.ok(rows.every((r) => r.titleH <= r.lineHeight + 0.5), `${label} titles are single-line`);
        console.log(`Events ${label}: ${rows.length} rows, icon ${rows[0].w}x${rows[0].h}, text start x=${rows[0].titleX} (all aligned)`);
      };
      assertAligned(await measure(), `${theme} 1280`);
      await options.setViewportSize({ width: 375, height: 812 });
      await options.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("[data-testid=event-row] b").getBoundingClientRect().width < 320, null, { timeout: 5000 });
      assertAligned(await measure(), `${theme} 375`);
      await options.setViewportSize({ width: 1280, height: 900 });
      await options.waitForFunction(() => document.querySelector("[data-testid=event-row] b").getBoundingClientRect().width > 320, null, { timeout: 5000 });
      const recovered = options.getByTestId("event-row").filter({ hasText: "已恢复" }).first().getByTestId("event-icon");
      assert.equal(await recovered.getAttribute("aria-label"), "已恢复");
      await recovered.hover();
      await options.locator("[data-slot=tooltip-content][data-open]").filter({ hasText: "已恢复" }).waitFor();
      await options.mouse.move(0, 0);
    }
    await options.screenshot({ path: join(output, `events-${theme}-1280.png`), fullPage: true });
    await runAxe(options, `events page accessibility check: ${theme}`);
    await options.getByRole("tab", { name: "联系人", exact: true }).click();
    await options.screenshot({ path: join(output, `contacts-${theme}-1280.png`), fullPage: true });
    await options.setViewportSize({ width: 375, height: 812 });
    await options.screenshot({ path: join(output, `contacts-${theme}-375.png`), fullPage: true });
    await options.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
    await options.setViewportSize({ width: 1280, height: 900 });
    const popup = await context.newPage();
    popup.on("pageerror", (error) => errors.push(error.message));
    await popup.setViewportSize({ width: 392, height: 700 });
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.getByText("3.40 / 12.5 GB", { exact: true }).waitFor();
    const popupUsage = await usageSnapshot(popup);
    assertTotalsMatchCards(popupUsage, `popup: ${theme}`);
    assertSameUsage(popupUsage, overviewUsage, `popup vs overview: ${theme}`);
    assert.equal(await popup.evaluate(() => document.querySelector(".popup-shell").offsetHeight <= 600), true, "popup height is at most 600px");
    await popup.screenshot({ path: join(output, `popup-${theme}.png`), fullPage: true });
    await runAxe(popup, `popup accessibility check: ${theme}`);
    await popup.close();
  }
  await options.reload();
  await options.getByRole("tab", { name: "概览", exact: true }).click();
  await options.getByRole("button", { name: "编辑 Data SIM C" }).first().click();
  assert.equal(await options.getByRole("dialog").getByLabel("显示名").count(), 0);
  await options.getByRole("button", { name: "删除 Data SIM C" }).click();
  await options.getByRole("alertdialog").getByRole("button", { name: "删除", exact: true }).click();
  await options.getByText("已删除「Data SIM C」").waitFor();
  await options.getByRole("button", { name: "恢复 Data SIM C" }).waitFor();
  const afterDelete = await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  assert.equal(afterDelete.data.cards.some((card) => card.id === "data_c"), false);
  assert.deepEqual(afterDelete.data.ignored.map((card) => card.name), ["Data SIM C"]);
  assert.deepEqual(errors, []);
  console.log("Extension browser checks passed: restart recovery, card usage, contacts, login dialog, light and dark themes, 375px layout and accessibility.");
  console.log(`Screenshots saved to ${output}`);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
