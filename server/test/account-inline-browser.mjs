/* global chrome, indexedDB, console, Response, document, KeyboardEvent, getComputedStyle */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { URL } from "node:url";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setLoginOk, setSetting } from "../src/store.ts";
import { bindChats, configuredDb } from "./helpers.ts";

const source = configuredDb();
const db = await openPortableDb();
const config = loadConfig(source);
saveConfig(db, config, currentVersion(db));
bindChats(db, config.contacts);
bindAccount(db, "100000000001");
setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
setLoginOk(db, true);
db.prepare("UPDATE cards SET disconnected = 1 WHERE id = ?").run("data_b");
setSetting(db, "telegram_bot_username", "sample_bot");
setSetting(db, "telegram_relay_url", "https://relay.example.test");
setSetting(db, "telegram_relay_token", "test-client-credential");
const bytes = Array.from(db.export());
source.close(); db.close();
const profile = await mkdtemp(join(tmpdir(), "fi-account-inline-"));
const extension = resolve("extension/dist/chrome-mv3");
const output = resolve(".scratch/account-inline");
await mkdir(output, { recursive: true });
const launch = () => chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
let context = await launch();
try {
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const warm = await context.newPage();
  await warm.goto(`chrome-extension://${id}/options.html`);
  assert.equal((await warm.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).status, 200);
  await warm.close();
  await worker.evaluate(async (bytes) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("keyval", "readwrite");
        transaction.objectStore("keyval").put(new Uint8Array(bytes), "monitor-database");
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
      request.onerror = () => reject(request.error);
    });
  }, bytes);
  await context.close();
  context = await launch();
  context.setDefaultTimeout(5000);
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate(() => {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin === "https://relay.example.test" && url.pathname === "/relay/snapshot") {
        const { contacts } = JSON.parse(init.body);
        return Response.json({ botUsername: "sample_bot", lastSyncedAt: Math.floor(Date.now() / 1000), contacts: contacts.map((c, i) => ({ key: c.key, chatId: String(1001 + i), connectedAt: 1, invitePending: false, inviteExpiresAt: null })) });
      }
      if (url.origin === "https://relay.example.test" && url.pathname === "/relay/messages") return Response.json({ status: "queued" });
      throw new Error("测试禁止访问真实 Google Fi 或 Telegram");
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`chrome-extension://${id}/options.html#accounts`);
  await page.getByRole("button", { name: "4 张卡", exact: true }).waitFor();
  const table = page.getByRole("tabpanel", { name: "账号管理", exact: true }).getByRole("table");
  await table.getByText("副卡 A", { exact: true }).waitFor();
  const state = () => page.evaluate(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" })).data);
  const before = await state();
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime);
    globalThis.inlineSaves = { calls: 0, disconnects: 0, hold: true, release: null };
    chrome.runtime.sendMessage = async (message) => {
      if (message.path === "/api/config" && message.method === "PUT") {
        globalThis.inlineSaves.calls++;
        if (globalThis.inlineSaves.hold) await new Promise((resolve) => { globalThis.inlineSaves.release = resolve; });
      }
      if (/\/api\/cards\/[^/]+\/disconnect$/.test(message.path)) globalThis.inlineSaves.disconnects++;
      return original(message);
    };
  });
  const limit = page.getByRole("spinbutton", { name: "副卡 A 限额（GB）", exact: true });
  await limit.fill("12.5");
  await limit.press("Enter");
  await page.waitForFunction(() => globalThis.inlineSaves.calls === 1);
  await limit.press("Enter");
  assert.equal(await page.evaluate(() => globalThis.inlineSaves.calls), 1, "请求未结束时回车不能重复保存");
  assert.equal(await limit.evaluate((input) => document.activeElement === input), true);
  await page.evaluate(() => { globalThis.inlineSaves.hold = false; globalThis.inlineSaves.release(); });
  await page.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" })).data.cards.find((c) => c.id === "data_a").limitGb === 12.5);
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") !== "副卡 A 限额（GB）");
  assert.equal(await limit.evaluate((input) => input.readOnly), false, "退出编辑通过实际失焦，不是永久只读");
  assert.equal((await state()).configVersion, before.configVersion + 1);
  const warn = page.getByRole("spinbutton", { name: "副卡 A 提醒（%）", exact: true });
  await warn.fill("85.5");
  await warn.press("Enter");
  await page.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" })).data.cards.find((c) => c.id === "data_a").warningPercent === 85.5);
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") !== "副卡 A 提醒（%）");
  await warn.fill("100");
  await warn.press("Enter");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-invalid") === "true");
  assert.equal(await warn.evaluate((input) => document.activeElement === input), true, "校验失败应保留编辑焦点");
  assert.equal(await warn.inputValue(), "100");
  assert.equal((await state()).cards.find((c) => c.id === "data_a").warningPercent, 85.5);
  await warn.fill("90");
  const saved = await page.evaluate(() => globalThis.inlineSaves.calls);
  const composingPrevented = await warn.evaluate((input) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(composingPrevented, true, "输入法组词中的回车不能触发表单默认提交");
  assert.equal(await page.evaluate(() => globalThis.inlineSaves.calls), saved);
  await warn.press("Enter");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") !== "副卡 A 提醒（%）");
  assert.equal(await table.getByRole("columnheader", { name: "删除", exact: true }).count(), 0);
  assert.equal(await table.getByRole("button", { name: /^删除 / }).count(), 0);
  assert.equal(await table.getByRole("row").count(), 5);
  assert.deepEqual(await table.locator("tbody tr").evaluateAll((rows) => rows.map((row) => row.cells.length)), [5, 5, 5, 5]);
  assert.equal((await state()).cards.length, 4);
  const verifyConnection = async (table, view) => {
    const beforeRequests = await page.evaluate(() => globalThis.inlineSaves.disconnects);
    await table.getByRole("img", { name: "副卡 B 已断开", exact: true }).waitFor();
  assert.equal(await table.getByRole("button", { name: "断开 主卡", exact: true }).count(), 0);
  assert.equal(await table.locator("tbody tr", { hasText: "主卡" }).first().locator("svg.lucide-plug").count(), 0, "主卡行连接格留空");
  assert.ok(await table.getByRole("button", { name: /^断开 副卡/ }).count() >= 1, "副卡行仍有连接按钮");
  const disconnect = table.getByRole("button", { name: "断开 副卡 A", exact: true });
  const tokenColor = async (name) => disconnect.evaluate((el, name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    el.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return { actual: getComputedStyle(el).color, expected };
  }, name);
  const connected = await tokenColor("--ok");
  assert.equal(connected.actual, connected.expected, "已连接副卡使用绿色状态图标");
  await page.screenshot({ path: join(output, `${view}-connection.png`), fullPage: true });
  await disconnect.hover();
  const hover = await tokenColor("--bad");
  assert.equal(hover.actual, hover.expected, "副卡连接图标悬停变红");
  await page.screenshot({ path: join(output, `${view}-connection-hover.png`), fullPage: true });
  await disconnect.click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("heading", { name: "断开 副卡 A？", exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent === "取消");
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  assert.equal(await page.evaluate(() => globalThis.inlineSaves.disconnects), beforeRequests);
  await disconnect.click();
  await dialog.getByRole("button", { name: "确认断开", exact: true }).click();
  await page.getByText("断开连接功能待实现", { exact: true }).last().waitFor();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => globalThis.inlineSaves.disconnects), beforeRequests, "确认待实现动作也不发出断开请求");
  const after = await state();
  assert.equal(after.cards.length, 4);
  assert.equal(after.cards.find((c) => c.id === "data_a").disconnected, false);
  await page.screenshot({ path: join(output, `${view}-disconnect-not-released.png`) });
  };
  await verifyConnection(table, "accounts");
  await page.getByRole("tab", { name: "概览", exact: true }).click();
  await page.getByRole("tabpanel", { name: "账号管理", exact: true }).waitFor({ state: "hidden" });
  await verifyConnection(page.getByRole("tabpanel", { name: "概览", exact: true }).getByRole("table"), "overview");
  const overviewAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  assert.deepEqual(overviewAxe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })), []);
  await page.getByRole("tab", { name: "账号管理", exact: true }).click();
  await page.getByRole("tabpanel", { name: "概览", exact: true }).waitFor({ state: "hidden" });
  const fold = page.getByRole("button", { name: "4 张卡", exact: true });
  await fold.waitFor();
  if (await fold.getAttribute("aria-expanded") !== "true") await fold.click();
  await table.getByText("副卡 A", { exact: true }).waitFor();
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: join(output, `accounts-${width}.png`), fullPage: true });
    if (width === 375) {
      assert.equal(await table.evaluate((el) => { const container = el.parentElement; container.scrollLeft = container.scrollWidth; return container.scrollLeft > 0; }), true, "窄屏表格剩余列可横向滚动访问");
      await page.screenshot({ path: join(output, "accounts-375-right.png"), fullPage: true });
    }
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    assert.deepEqual(axe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })), []);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(output, "accounts-dark.png"), fullPage: true });
  const darkAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  assert.deepEqual(darkAxe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })), []);
  assert.deepEqual(errors, []);
  console.log("账号表格回归通过：回车保存失焦、校验失败保留焦点、组词与重复回车保护、删除列移除且卡数不变、账号与概览复用连接状态、绿悬停红、取消不请求、主卡行无连接按钮、副卡待实现提示且无断开请求。");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
