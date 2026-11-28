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

async function mockFi(worker, pages) {
  await worker.evaluate((pages) => {
    globalThis.fiSessionReads = [];
    globalThis.fiSessionExpired = false;
    globalThis.relaySnapshots = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return originalFetch(input, init);
      if (url.origin === "https://relay.example.test") {
        if (url.pathname === "/relay/snapshot") {
          const { contacts } = JSON.parse(init.body);
          if (contacts.some((c) => !/^[a-f0-9]{64}$/.test(c.scopeKey) || Object.keys(c).sort().join(",") !== "isMain,key,name,scopeKey,usageText")) throw new Error("Invalid or overbroad relay snapshot in test");
          globalThis.relaySnapshots++;
          return Response.json({ botUsername: "sample_bot", lastSyncedAt: Math.floor(Date.now() / 1000), contacts: contacts.map((c, i) => ({ key: c.key, chatId: String(1001 + i), connectedAt: 1, invitePending: false, inviteExpiresAt: null })) });
        }
        if (url.pathname === "/relay/messages") return Response.json({ ok: true, status: "queued" });
        throw new Error("Unexpected relay request in test");
      }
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
  channel: "chromium", headless: true, reducedMotion: "reduce", hasTouch: true,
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
setSetting(db, "telegram_relay_url", "https://relay.example.test");
setSetting(db, "telegram_relay_token", "test-client-credential");
// 提醒记录页只该显示这几类；kind 为 threshold 的是旧版遗留类型，必须被过滤掉。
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
    await readyPage.goto(`chrome-extension://${id}/options.html`);
    await readyPage.getByRole("heading", { name: "概览", exact: true }).waitFor();
    assert.equal((await readyPage.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).status, 200);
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
  await pairingPage.getByRole("button", { name: "添加另一个 Fi 账号", exact: true }).waitFor();
  assert.equal(await pairingPage.getByRole("tab", { name: /^账号管理/ }).count(), 0, "不再有账号管理标签");
  assert.equal(await pairingPage.getByRole("tab", { name: "概览", exact: true }).getAttribute("aria-selected"), "true", "旧链接 #accounts 落到概览");
  await pairingPage.getByRole("table").getByText("Data SIM A", { exact: true }).waitFor();
  assert.equal(await pairingPage.getByRole("heading", { name: "开始使用", exact: true }).count(), 0, "未配对时仍显示账号卡片列表");
  assert.equal(await pairingPage.getByRole("dialog").count(), 0, "配置引导不自动弹出");
  await pairingPage.screenshot({ path: join(output, "accounts-before-pairing.png"), fullPage: true });
  await pairingPage.getByRole("tab", { name: /^基本设置/ }).click();
  assert.equal(await pairingPage.getByRole("spinbutton", { name: "更新间隔", exact: true }).inputValue(), "1", "新安装默认间隔数值为 1");
  assert.equal(await pairingPage.getByRole("combobox", { name: "单位", exact: true }).filter({ hasText: "小时" }).count(), 1, "新安装默认间隔单位为小时");
  assert.equal(await pairingPage.getByText(/自动更新流量/).count(), 0, "更新间隔没有重复的说明文字");
  await pairingPage.getByRole("button", { name: /，连接设置$/ }).click();
  await pairingPage.getByRole("dialog").getByRole("button", { name: "连接", exact: true }).waitFor();
  const telegramDialog = pairingPage.getByRole("dialog");
  await telegramDialog.getByRole("heading", { name: "连接 Telegram", exact: true }).waitFor();
  assert.equal(await telegramDialog.getByRole("table").count(), 0, "Telegram 弹窗不包含卡片表");
  assert.equal(await telegramDialog.getByRole("button", { name: /^删除 / }).count(), 0, "Telegram 弹窗不包含删卡入口");
  assert.equal(await telegramDialog.getByRole("heading", { name: "开始使用", exact: true }).count(), 0, "Telegram 弹窗没有步骤向导");
  await pairingPage.getByLabel("网页版地址", { exact: true }).fill("https://relay.example.test");
  await pairingPage.getByLabel("配对码", { exact: true }).fill("test-pairing-code");
  assert.equal(await pairingPage.getByRole("button", { name: "粘贴 token", exact: true }).count(), 0);
  await pairingPage.setViewportSize({ width: 375, height: 812 });
  await pairingPage.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await pairingPage.getByRole("button", { name: "连接", exact: true }).scrollIntoViewIfNeeded();
  await pairingPage.screenshot({ path: join(output, "relay-pairing-375.png") });
  await runAxe(pairingPage, "后台配对表单无障碍检查");
  await pairingPage.close();
  await fi.close();
  } finally {
    await context.close();
    await rm(detectionProfile, { recursive: true, force: true });
  }
}
{
  // 弹窗只检测到期的账号，且未接通 Telegram 的账号不算就绪：关闭通知并把后台时钟拨过一个采集周期，登录过期才会被读到。
  const expiredProfile = await mkdtemp(join(tmpdir(), "googlefi-expired-session-test-"));
  let context = await launch(expiredProfile);
  try {
    let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    const initPage = await context.newPage();
    await initPage.goto(`chrome-extension://${id}/options.html`);
    await initPage.getByRole("heading", { name: "概览", exact: true }).waitFor();
    await initPage.close();
    const quiet = await openPortableDb();
    setSetting(quiet, "telegram_enabled", "0");
    const quietBytes = Array.from(quiet.export());
    quiet.close();
    await worker.evaluate(async (data) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("keyval-store");
        request.onsuccess = () => {
          const transaction = request.result.transaction("keyval", "readwrite");
          transaction.objectStore("keyval").put(new Uint8Array(data), "monitor-database");
          transaction.oncomplete = () => resolve(undefined);
          transaction.onerror = () => reject(transaction.error);
        };
        request.onerror = () => reject(request.error);
      });
    }, quietBytes);
    await context.close();
    context = await launch(expiredProfile);
    worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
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
    await expiredPopup.getByRole("button", { name: "开始设置", exact: true }).waitFor();
    await expiredPopup.close();
    await fi.close();
  } finally {
    await context.close();
    await rm(expiredProfile, { recursive: true, force: true });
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
        transaction.objectStore("keyval").put(new Uint8Array(data), "monitor-database");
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
  assert.ok(await restoredWorker.evaluate(() => globalThis.relaySnapshots > 0), "插件已向中心同步带权限范围的脱敏摘要");
  assert.equal(state.data.accounts.length, 2);
  assert.equal(state.data.contacts.length, 3);
  assert.equal(state.data.cards.find((card) => card.id === "data_a").usageGb, 3.4);
  await options.getByRole("heading", { name: /Fi 账号 2/ }).waitFor();
  await options.getByRole("button", { name: "添加另一个 Fi 账号" }).waitFor();
  assert.equal(await options.getByRole("tab", { name: /^账号管理/ }).count(), 0, "不再有账号管理标签");
  const groups = await options.getByRole("tabpanel", { name: "概览", exact: true }).locator("section").filter({ has: options.getByRole("button", { name: /^重命名 / }) }).all();
  assert.ok(groups.length >= 2, "多账号场景每个账号一个分组");
  for (const group of groups) {
    await group.getByRole("button", { name: /^重命名 / }).waitFor();
    await group.getByRole("button", { name: /^(已登录|登录已失效)/ }).waitFor();
    await group.getByRole("button", { name: /^识别联系人/ }).waitFor();
    await group.getByRole("button", { name: /^自动扫描/ }).waitFor();
  }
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
    assert.equal(await bars.count(), periodState.accounts.filter((a) => a.cycle).length, "每个有账期的账号一条周期用量进度条");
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
      assert.equal(lines[0], `${used} / ${limit} GB（${pct}%）`, "tooltip 第一行：用量 / 限额（百分比）");
      assert.match(lines.slice(1).join(" "), new RegExp(`^\\d{1,2}/\\d{1,2}–\\d{1,2}/\\d{1,2} · ${left} 天$`), "tooltip 第二行：日期范围 · 剩余天数");
      assert.equal(await tip.locator("svg.lucide-calendar-days").count() + await tip.locator("svg.lucide-hourglass").count(), 2, "日历与沙漏图标");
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
      console.log(`周期用量进度条（1280）账号 ${i + 1}：${Math.round(box.width)}x${Math.round(box.height)}，${used} / ${limit} GB，${pct}%，剩余 ${left} 天`);
      assert.ok(box.width >= 160 && box.width <= 240, `进度条宽度 160–240px：${box.width}`);
    }
    const groupsNow = await options.getByRole("tabpanel", { name: "概览", exact: true }).locator("section").filter({ has: options.getByRole("button", { name: /^重命名 / }) }).all();
    assert.equal(await groupsNow[0].getByText(/本账期|还剩/).count(), 0, "头部不再有账期与剩余天数文字");
    const header = await groupsNow[0].evaluate((el) => {
      const r = (node) => { const b = node.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { name: r(el.querySelector("h2")), bar: r(el.querySelector("[data-testid=period-bar]")), login: r(el.querySelector("button[aria-label^='已登录'],button[aria-label^='登录已失效']")) };
    });
    assert.ok(Math.abs((header.name.y + header.name.h / 2) - (header.bar.y + header.bar.h / 2)) < 12, `1280px 进度条与账号名同一行：${JSON.stringify(header)}`);
    assert.ok(header.bar.x + header.bar.w <= header.login.x, "1280px 进度条在图标按钮左边");
    const columns = await options.locator("table").evaluateAll((tables) => tables.map((t) => [...t.querySelectorAll("th")].map((th) => Math.round(th.getBoundingClientRect().x))));
    assert.deepEqual(columns[1], columns[0], `多个账号的卡表列上下对齐：${JSON.stringify(columns)}`);
    await options.setViewportSize({ width: 375, height: 812 });
    await options.waitForFunction(() => getComputedStyle(document.querySelector("tbody tr")).display === "grid");
    await options.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
    const narrow = await groupsNow[0].evaluate((el) => {
      const r = (node) => { const b = node.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { section: r(el), name: r(el.querySelector("h2")), bar: r(el.querySelector("[data-testid=period-bar]")), login: r(el.querySelector("button[aria-label^='已登录'],button[aria-label^='登录已失效']")), scroll: document.documentElement.scrollWidth };
    });
    console.log(`周期用量进度条（375）：${JSON.stringify(narrow)}`);
    assert.ok(narrow.bar.y >= narrow.name.y + narrow.name.h, "375px 进度条独占头部第二行");
    assert.ok(narrow.login.y >= narrow.bar.y + narrow.bar.h - 1, "375px 图标按钮在进度条下一行");
    assert.ok(narrow.bar.w >= narrow.section.w - 48 - 2, `375px 进度条占满宽度：${narrow.bar.w} vs ${narrow.section.w - 48}`);
    assert.ok(narrow.scroll <= 375, "375px 无横向溢出");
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
    assert.equal((await alertState()).cards.find((c) => c.id === "data_b").status, "ok", "关闭告警的卡不再有警示状态");
    await strip.getByText("一切正常").waitFor();
    assert.equal(await strip.getByText(/Data SIM B/).count(), 0, "关闭告警的卡不进顶部提醒条");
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
    assert.equal(await options.getByRole("heading", { name: "每日用量（GB）" }).count(), 0, "旧标题已改名");
    const chart = options.locator("section").filter({ has: options.getByRole("heading", { name: "用量统计", exact: true }) });
    const frame = chart.getByTestId("daily-chart");
    await frame.waitFor();
    assert.match(await frame.getAttribute("aria-label"), /^用量统计折线图：/);
    assert.equal(await frame.getAttribute("role"), "img");
    assert.equal(await chart.getByTestId("daily-scope").count(), 0, "标题下的账号名小字已删除");
    assert.equal(await chart.getByTestId("daily-legend").count(), 0, "没有图例");
    assert.equal(await chart.locator("button[aria-pressed]").count(), 0, "没有显示/隐藏按钮");
    const lines = frame.locator("path.recharts-line-curve");
    assert.equal(await lines.count(), firstCards.length + 1, "每条线一条曲线");
    await frame.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = await frame.boundingBox();
    assert.ok(box.width > 0 && box.height >= 200, `图表容器有尺寸 ${box.width}x${box.height}`);
    // 在折线上取一个点（屏幕坐标）。
    const pointOn = (color, at) => options.evaluate(([c, f]) => {
      const p = document.querySelector(`[data-testid=daily-chart] path.recharts-line-curve[stroke="var(--color-${c})"]`);
      const m = p.getScreenCTM();
      const q = p.getPointAtLength(p.getTotalLength() * f);
      return { x: q.x * m.a + m.e, y: q.y * m.d + m.f };
    }, [color, at]);
    // 弹层关闭后滚动锁释放会让页面滚动位置变化，图表可能被推出视口：每次先滚到视口中央、重新取点再移动。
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

    // 悬停合计线：该线加粗、其余变淡；提示第一行是被悬停的线，其后是当天其余各线。
    const restWidth = Number(await lineAttr("total", "stroke-width"));
    const onTotal = await pointOn("total", 0.35);
    await options.mouse.move(onTotal.x, onTotal.y - 8);
    await tooltip.waitFor();
    const day = (await tooltip.locator("b").first().innerText()).trim();
    const row = rowOf(day);
    const dayTotal = firstCards.reduce((sum, c) => sum + (typeof row[c.id] === "number" ? row[c.id] : 0), 0);
    const firstRow = await options.getByTestId("daily-tooltip-first").innerText();
    assert.ok(firstRow.includes("全部卡合计") && firstRow.includes(`${dayTotal.toFixed(2)} GB`), `提示第一行是被悬停的线：${firstRow}`);
    const rest = await options.getByTestId("daily-tooltip-row").allInnerTexts();
    for (const c of firstCards) {
      if (typeof row[c.id] !== "number") continue;
      assert.ok(rest.some((t) => t.includes(c.displayName) && t.includes(`${row[c.id].toFixed(2)} GB`)), `其余行含 ${c.displayName}`);
    }
    const boldWidth = Number(await lineAttr("total", "stroke-width"));
    assert.ok(boldWidth > restWidth, `被悬停的线加粗：${restWidth} -> ${boldWidth}`);
    for (const c of firstCards) assert.equal(await lineAttr(c.id, "stroke-opacity"), "0.22", `${c.displayName} 变淡`);
    console.log(`图表悬停：线宽 ${restWidth} -> ${boldWidth}，其余线 stroke-opacity 0.22，提示日期 ${day}`);

    // 命中区约 10px：偏离 8px 仍命中，偏离 24px 不命中。
    await options.mouse.move(onTotal.x, onTotal.y - 24, { steps: 3 });
    await tooltip.waitFor({ state: "detached" });
    await options.mouse.move(onTotal.x, onTotal.y - 8);
    await tooltip.waitFor();
    // 悬停某张卡的线：提示第一行换成这张卡。
    const target = [...firstCards].sort((a, b) => first.daily.reduce((s, r) => s + (r[b.id] ?? 0), 0) - first.daily.reduce((s, r) => s + (r[a.id] ?? 0), 0))[0];
    await hoverLine(target.id, target.displayName);
    await options.mouse.move(2, 2);
    await tooltip.waitFor({ state: "detached" });

    // 键盘：Shift+Tab 聚焦即出提示；左右键换日期，上下键换折线，Esc 关闭。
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
    assert.ok(await frame.locator("xpath=following::ul[@class and contains(@class,'sr-only')][1]/li").count() > 0, "保留逐日数据列表");

    // 两个下拉：账号与卡；选单卡只画这一条线并只提示该卡；切换账号时卡重置为全部卡。
    const accountSelect = chart.getByRole("combobox", { name: "账号", exact: true });
    const cardSelect = chart.getByRole("combobox", { name: "卡", exact: true });
    assert.equal(await accountSelect.isEnabled(), dailyState.accounts.length > 1, "账号下拉在多账号时可用");
    await cardSelect.click();
    await options.getByRole("option", { name: "全部卡", exact: true }).waitFor();
    const optionNames = await options.getByRole("option").allInnerTexts();
    assert.deepEqual(optionNames.map((t) => t.trim()), ["全部卡", ...firstCards.map((c) => c.displayName)], "卡下拉：全部卡 + 该账号每张卡");
    await options.getByRole("option", { name: firstCards[1].displayName, exact: true }).click();
    await options.getByRole("listbox").waitFor({ state: "detached" });
    await options.waitForFunction((n) => document.querySelectorAll("[data-testid=daily-chart] path.recharts-line-curve").length === n, 1);
    await hoverLine(firstCards[1].id, firstCards[1].displayName);
    assert.equal(await options.getByTestId("daily-tooltip-row").count(), 0, "选单卡时提示只显示该卡");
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

    // 窄屏：两个下拉在标题下方，图高不小于 200px，X 轴 4 个刻度，Y 轴 3 个。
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
    assert.ok(narrow.selectTop >= narrow.headingBottom, `窄屏下拉在标题下方：标题底 ${narrow.headingBottom}，下拉顶 ${narrow.selectTop}`);
    console.log(`图表窄屏 375：图高 ${narrow.height}px，X 轴 4 刻度，Y 轴 3 刻度，下拉顶 ${narrow.selectTop} >= 标题底 ${narrow.headingBottom}`);
    await chart.screenshot({ path: join(output, "daily-375.png") });
    await options.setViewportSize({ width: 1280, height: 800 });
    await options.waitForFunction(() => document.querySelector("[data-testid=daily-chart]").querySelectorAll(".recharts-xAxis .recharts-cartesian-axis-tick").length > 4, null, { timeout: 5000 });
    await runAxe(options, "用量统计折线图无障碍检查");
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
    assert.equal(await contactsPanel.getByRole("heading").count(), 0, "联系人卡片内没有重复标题");
    const rows = contactsPanel.getByRole("row").filter({ has: options.getByRole("button", { name: /^编辑 / }) });
    assert.equal(await rows.count(), 3, "每个联系人一行");
    for (let i = 0; i < 3; i++) assert.equal(await rows.nth(i).getByRole("button", { name: /^编辑 / }).count(), 1, "每行一个编辑入口");
    const readContacts = async () => (await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).data.contacts;
    const waitContact = async (key, check) => { let c; for (let i = 0; i < 50; i++) { c = (await readContacts()).find((x) => x.key === key); if (check(c)) break; await options.waitForTimeout(100); } return c; };
    await contactsPanel.getByRole("row").filter({ hasText: "联系人 1" }).getByRole("button", { name: "编辑 联系人 1", exact: true }).click();
    const edit = options.getByRole("dialog");
    await edit.getByRole("textbox", { name: "Telegram", exact: true }).fill("@Typed_User");
    await edit.getByRole("button", { name: "保存", exact: true }).click();
    await edit.waitFor({ state: "hidden" });
    const typed = await waitContact("c1", (c) => c?.telegramUsername === "typed_user");
    assert.equal(typed.telegramUsername, "typed_user");
    assert.equal(typed.telegramSource, "manual", "手填用户名在扩展里标 manual");
    await contactsPanel.getByRole("row").filter({ hasText: "联系人 1" }).getByRole("button").filter({ hasText: "@typed_user" }).waitFor();
    await contactsPanel.getByRole("row").filter({ hasText: "联系人 1" }).getByRole("button", { name: "编辑 联系人 1", exact: true }).click();
    await edit.getByRole("textbox", { name: "Telegram", exact: true }).fill("");
    await edit.getByRole("button", { name: "保存", exact: true }).click();
    await edit.waitFor({ state: "hidden" });
    assert.equal((await waitContact("c1", (c) => c?.telegramUsername === null)).telegramSource, null, "清空后没有来源");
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
    assert.deepEqual(await options.getByRole("option").allTextContents(), ["管理员", "联系人 1", "联系人 2", "未知"], "副卡联系人下拉优先列出主卡联系人，并允许清空");
    await options.getByRole("option", { name: "管理员", exact: true }).click();
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    const saved = await waitCard((card) => card.contact === "admin" && card.limitGb === 12.5 && card.warningPercent === 85.5);
    assert.equal(saved.contact, "admin", "副卡联系人可设为主卡联系人");
    assert.equal(saved.limitGb, 12.5, "限额在卡弹窗里保存生效");
    assert.equal(saved.warningPercent, 85.5, "提醒在卡弹窗里保存生效");
    await dialog.waitFor({ state: "hidden" });
    await options.getByRole("tabpanel", { name: "概览", exact: true }).getByRole("combobox", { name: "联系人 Data SIM A", exact: true }).filter({ hasText: "管理员" }).waitFor();
  }
  await options.getByRole("button", { name: "添加另一个 Fi 账号", exact: true }).click();
  await options.getByRole("dialog").getByRole("button", { name: "前往 Google Fi 登录" }).waitFor();
  assert.equal(await options.getByRole("dialog").getByRole("spinbutton").count(), 0);
  await options.keyboard.press("Escape");
  await options.getByRole("tab", { name: /^基本设置/ }).click();
  const intervalInput = options.getByRole("spinbutton", { name: "更新间隔", exact: true });
  const unitSelect = options.getByRole("combobox", { name: "单位", exact: true });
  const chooseUnit = async (label) => {
    if (await unitSelect.filter({ hasText: label }).count()) return;
    await unitSelect.click();
    await options.getByRole("option", { name: label, exact: true }).click();
    await options.getByRole("combobox", { name: "单位", exact: true }).filter({ hasText: label }).waitFor();
  };
  await chooseUnit("小时");
  assert.equal(await intervalInput.inputValue(), "6", "已保存的 360 分钟回显为 6 小时");
  await chooseUnit("分钟");
  assert.equal(await intervalInput.inputValue(), "360", "切换单位时做等价换算：6 小时 → 360 分钟");
  await chooseUnit("小时");
  assert.equal(await intervalInput.inputValue(), "6", "360 分钟 → 6 小时");
  await options.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    globalThis.intervalSaveCount = 0;
    chrome.runtime.sendMessage = (message, ...args) => {
      const response = send(message, ...args);
      if (message?.type === "monitor:request" && message.path === "/api/config" && message.method === "PUT") {
        globalThis.intervalSaveCount++;
        globalThis.latestIntervalSave = response.then((reply) => ({ hours: message.body.config.intervalHours, status: reply.status, version: reply.data?.version }));
      }
      return response;
    };
  });
  await restoredWorker.evaluate(() => {
    globalThis.intervalAlarmTrace = [];
    const create = chrome.alarms.create.bind(chrome.alarms);
    chrome.alarms.create = async (name, info) => {
      const index = globalThis.intervalAlarmTrace.push({ name, requested: info.periodInMinutes }) - 1;
      await create(name, info);
      const applied = await chrome.alarms.get(name);
      globalThis.intervalAlarmTrace[index].applied = applied?.periodInMinutes;
    };
  });
  for (const [text, unit, minutes, enter] of [["7", "分钟", 7, true], ["5", "小时", 300, false], ["30", "分钟", 30, true], ["1.5", "小时", 90, false], ["1.2", "小时", 72, true], ["1", "分钟", 1, true]]) {
    await chooseUnit(unit);
    await intervalInput.fill(text);
    const savesBefore = await options.evaluate(() => globalThis.intervalSaveCount);
    if (enter) await intervalInput.press("Enter");
    else await options.getByRole("button", { name: "保存", exact: true }).click();
    // 同步谓词：保存请求已发出后再取 latestIntervalSave（它是 Promise，下面的 evaluate 会等它完成）。
    await options.waitForFunction((n) => globalThis.intervalSaveCount > n, savesBefore);
    const saved = await options.evaluate(() => globalThis.latestIntervalSave);
    assert.equal(saved.status, 200, "真实配置保存请求已成功完成");
    assert.equal(saved.hours, minutes / 60);
    const observed = await options.evaluate(async () => ({
      state: await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }),
      alarms: (await chrome.alarms.getAll()).filter((alarm) => alarm.name.startsWith("monitor:collect:")),
    }));
    const trace = await restoredWorker.evaluate(() => globalThis.intervalAlarmTrace);
    assert.equal(observed.state.data.intervalHours, minutes / 60, "已保存说明对应已持久化配置");
    assert.equal(observed.state.data.configVersion, saved.version, "读取到的是这次真实保存后的配置版本");
    assert.equal(observed.alarms.length, 2, `每个账号一个流量采集定时器：${JSON.stringify(trace)}`);
    assert.ok(observed.alarms.every((alarm) => alarm.periodInMinutes === minutes), `保存后更新真实 Chrome 流量采集定时器：${JSON.stringify(trace)}`);
  }
  assert.equal(workerStarts.length, 1, "配置保存过程中只使用一个扩展后台实例");
  console.log("定时器实测记录", await restoredWorker.evaluate(() => globalThis.intervalAlarmTrace));
  const savedInterval = await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  const savesBeforeInvalid = await options.evaluate(() => globalThis.intervalSaveCount);
  for (const [invalid, unit] of [["", "分钟"], ["0", "分钟"], ["1.5", "分钟"], ["1441", "分钟"], ["25", "小时"], ["1.0083", "小时"], ["1e20", "分钟"]]) {
    await chooseUnit(unit);
    await intervalInput.fill(invalid);
    await options.getByRole("button", { name: "保存", exact: true }).click();
    await options.getByText("间隔需为 1 分钟到 24 小时，且换算为整数分钟", { exact: true }).waitFor();
    assert.equal(await intervalInput.getAttribute("aria-invalid"), "true");
    const unchanged = await options.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
    assert.equal(unchanged.data.intervalHours, savedInterval.data.intervalHours, "非法分钟数不能覆盖已有间隔");
    assert.equal(unchanged.data.configVersion, savedInterval.data.configVersion, "非法分钟数不提交配置");
    assert.equal(await options.evaluate(() => globalThis.intervalSaveCount), savesBeforeInvalid, "非法分钟数不发出配置保存请求");
  }
  await chooseUnit("分钟");
  await intervalInput.fill("1");
  await options.setViewportSize({ width: 375, height: 812 });
  await options.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await options.setViewportSize({ width: 1280, height: 800 });
  {
    // 顶栏外观菜单：标题行右侧，点选立即换主题并写入 googlefi-theme；基本设置没有外观卡片。
    await options.getByRole("heading", { name: "流量更新间隔", exact: true }).waitFor();
    assert.equal(await options.getByRole("heading", { name: "外观", exact: true }).count(), 0, "基本设置没有外观卡片");
    assert.equal(await options.getByRole("combobox", { name: "颜色模式" }).count(), 0);
    const appearance = options.locator("header").first().getByRole("button", { name: "外观", exact: true });
    const box = await appearance.boundingBox();
    assert.ok(box.x + box.width / 2 > 600, `外观按钮在顶栏右侧：x=${box.x}`);
    await appearance.click();
    await options.getByRole("menuitemradio", { name: "深色", exact: true }).click();
    await options.waitForFunction(() => document.documentElement.classList.contains("dark"));
    assert.equal(await options.evaluate(() => localStorage.getItem("googlefi-theme")), "dark");
    await options.getByRole("menuitemradio").first().waitFor({ state: "detached" });
    await appearance.click();
    assert.equal(await options.getByRole("menuitemradio", { name: "深色", exact: true }).getAttribute("aria-checked"), "true");
    await options.getByRole("menuitemradio", { name: "跟随系统", exact: true }).click();
    await options.waitForFunction(() => localStorage.getItem("googlefi-theme") === null);
    for (const tab of ["概览", "联系人", "提醒记录", "基本设置"]) {
      await options.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
      assert.equal(await options.locator("header").first().getByRole("button", { name: "外观", exact: true }).count(), 1, `${tab}页顶栏有外观按钮`);
    }
  }
  let overviewUsage;
  for (const theme of ["light", "dark"]) {
    await options.evaluate((theme) => { localStorage.setItem("googlefi-theme", theme); }, theme);
    await options.reload();
    await options.getByRole("tab", { name: /^基本设置/ }).click();
    await options.getByRole("heading", { name: "流量更新间隔", exact: true }).waitFor();
    await options.screenshot({ path: join(output, `settings-${theme}-1280.png`), fullPage: true });
    await runAxe(options, `设置页无障碍检查：${theme}`);
    await options.getByRole("tab", { name: "概览", exact: true }).click();
    await options.getByRole("button", { name: "添加另一个 Fi 账号" }).waitFor();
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
      assert.ok(count > 0, "概览有卡用量行");
      for (let i = 0; i < count; i++) {
        const text = usageSpans.nth(i);
        const box = await text.boundingBox();
        const lineHeight = await text.evaluate((el) => parseFloat(globalThis.getComputedStyle(el).lineHeight));
        assert.ok(box && box.height < 2 * lineHeight, `${width}px 用量文字不换行：${await text.textContent()}`);
        assert.equal(await text.evaluate((el) => globalThis.getComputedStyle(el).whiteSpace), "nowrap", `${width}px 用量文字 nowrap`);
        const percentEl = text.locator("xpath=following-sibling::span[1]");
        if (await percentEl.count()) {
          const pbox = await percentEl.boundingBox();
          assert.ok(pbox && pbox.x >= box.x + box.width + 4, `${width}px 用量文字与百分比不重叠且有间隙：${box.x + box.width} vs ${pbox?.x}`);
        }
      }
    }
    await options.setViewportSize({ width: 375, height: 812 });
    await options.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 }); // 概览窄屏不应整页横向溢出
    await options.screenshot({ path: join(output, `overview-${theme}-375.png`), fullPage: true });
    await options.setViewportSize({ width: 1280, height: 900 });
    overviewUsage = await usageSnapshot(options);
    assertTotalsMatchCards(overviewUsage, `概览：${theme}`);
    await runAxe(options, `概览页无障碍检查：${theme}`);
    await options.getByRole("tab", { name: "提醒记录", exact: true }).click();
    await options.getByRole("region", { name: "提醒记录" }).waitFor();
    await options.getByTestId("event-row").first().waitFor();
    {
      const titles = (await options.getByTestId("event-row").locator("b").allInnerTexts()).map((t) => t.trim());
      assert.ok(titles.includes("提醒发不出去") && titles.includes("新账期开始（我的 Fi）") && titles.some((t) => t.startsWith("已恢复")), `提醒记录含异常、已恢复与新账期：${titles}`);
      assert.ok(titles.some((t) => t === "达到提醒阈值"), `阈值异常显示：${titles}`);
      assert.ok(!titles.includes("旧版类型不应显示"), "非异常、非恢复、非新账期的类型不显示");
      const measure = () => options.evaluate(() => [...document.querySelectorAll("[data-testid=event-row]")].map((li) => {
        const icon = li.querySelector("[data-testid=event-icon]").getBoundingClientRect();
        const title = li.querySelector("b").getBoundingClientRect();
        const lineHeight = parseFloat(getComputedStyle(li.querySelector("b")).lineHeight);
        return { w: icon.width, h: icon.height, iconX: icon.x, titleX: title.x, titleH: title.height, lineHeight };
      }));
      const assertAligned = (rows, label) => {
        assert.ok(rows.every((r) => Math.abs(r.w - 24) < 0.5 && Math.abs(r.h - 24) < 0.5), `${label} 图标均为 24px：${rows.map((r) => `${r.w}x${r.h}`)}`);
        assert.ok(rows.every((r) => Math.abs(r.titleX - rows[0].titleX) < 0.5 && Math.abs(r.iconX - rows[0].iconX) < 0.5), `${label} 文字起点一致：${rows.map((r) => r.titleX)}`);
        assert.ok(rows.every((r) => r.titleH <= r.lineHeight + 0.5), `${label} 标题一行`);
        console.log(`提醒记录 ${label}：${rows.length} 行，图标 ${rows[0].w}x${rows[0].h}，文字起点 x=${rows[0].titleX}（全部一致）`);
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
    await runAxe(options, `提醒记录页无障碍检查：${theme}`);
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
    assertTotalsMatchCards(popupUsage, `弹窗：${theme}`);
    assertSameUsage(popupUsage, overviewUsage, `弹窗与概览：${theme}`);
    assert.equal(await popup.evaluate(() => document.querySelector(".popup-shell").offsetHeight <= 600), true, "弹窗高度不超过 600px");
    await popup.screenshot({ path: join(output, `popup-${theme}.png`), fullPage: true });
    await runAxe(popup, `弹窗无障碍检查：${theme}`);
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
  console.log("扩展浏览器验证通过：重启恢复、卡片用量、联系人、登录弹层、深浅主题、375px 布局和无障碍检查。");
  console.log(`截图保存到 ${output}`);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
