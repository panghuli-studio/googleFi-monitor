/* global chrome, indexedDB, Response, Headers, console, document, location */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { createServer } from "node:http";
import { setTimeout } from "node:timers/promises";
import { chromium, firefox } from "playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { hostingStatus } from "../src/hosting.ts";
import { configuredDb } from "./helpers.ts";
import { setSetting } from "../src/store.ts";
import { runAxe } from "./axe.mjs";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";

const source = configuredDb();
const t = Math.floor(Date.now() / 1000);
const starts = Array.from({ length: 30 }, (_, i) => t - 7 * 86400 + i * 86400);
for (const { id } of source.prepare("SELECT id FROM cards").all()) {
  source.prepare("INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily) VALUES (1, ?, ?, ?, ?, ?, ?, ?)").run(id, t, starts[0], starts[0] + 30 * 86400, 1.5 * 1024 ** 3, JSON.stringify(starts), JSON.stringify(starts.map(() => 0.2 * 1024 ** 3)));
  source.prepare("INSERT OR REPLACE INTO card_state (card_id, last_success_at) VALUES (?, ?)").run(id, t);
}
source.prepare("UPDATE cards SET display_name = '服务器卡' WHERE role = 'main'").run();
const snapshot = hostingStatus(source, t);
for (let i = 0; i < 5; i++) snapshot.cards.push({ ...snapshot.cards[0], id: `disconnected-${i}`, name: `Disconnected SIM ${i}`, disconnected: true, stale: true, usageBytes: 11 * 1024 ** 3 });
source.close();
const db = await openPortableDb();
setSetting(db, "telegram_bot_username", "sample_bot");
const bytes = Array.from(db.export());
db.close();
const profile = await mkdtemp(join(tmpdir(), "fi-hosting-browser-"));
const output = resolve(".scratch/hosting");
await mkdir(output, { recursive: true });
const extension = resolve("extension/dist/chrome-mv3");
const launch = () => chromium.launchPersistentContext(profile, { locale: "zh-CN", channel: "chromium", headless: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
let renderedState;
let context = await launch();
try {
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const warm = await context.newPage();
  await cutOffFi(worker);
  await warm.goto(`chrome-extension://${id}/options.html`);
  await warm.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  await worker.evaluate(async (bytes) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("keyval", "readwrite");
        tx.objectStore("keyval").put(new Uint8Array(bytes), "monitor-database:test");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, bytes);
  await settleFiCheck(warm);
  await context.close();
  context = await launch();
  context.setDefaultTimeout(8000);
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate((snapshot) => {
    globalThis.hostOffline = false;
    globalThis.fiReads = 0;
    globalThis.pairStarts = 0;
    globalThis.pairOutcome = "pending";
    globalThis.openedTabs = [];
    chrome.permissions.request = async () => true;
    chrome.tabs.create = async (options) => { globalThis.openedTabs.push(options.url); return {}; };
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin === "https://fi.google.com") { globalThis.fiReads++; throw new Error("must not collect locally"); }
      if (url.origin === "https://fi.example.net") {
        if (url.pathname === "/relay/info") return Response.json({ app: "googlefi-monitor", devicePairing: 1 });
        if (url.pathname === "/relay/pair/start") {
          globalThis.pairStarts++;
          return Response.json({ id: "a".repeat(48), code: "4821", deviceSecret: "device-secret", expiresAt: Math.floor(Date.now() / 1000) + 600, intervalSeconds: 1, verificationUrl: `${url.origin}/#/pair?id=${"a".repeat(48)}` });
        }
        if (url.pathname === `/relay/pair/${"a".repeat(48)}`) {
          if (new Headers(init?.headers).get("authorization") !== "Device device-secret") return Response.json({ error: "bad device secret" }, { status: 404 });
          const outcome = globalThis.pairOutcome;
          if (outcome === "pending") return Response.json({ status: "pending", intervalSeconds: 1 }, { status: 202 });
          if (outcome === "approved") return Response.json({ status: "approved", token: "hosted-token", clientId: "hosted-client", botUsername: "sample_bot" });
          return Response.json({ status: outcome });
        }
        if (url.pathname === "/relay/hosting") {
          if (globalThis.hostOffline) throw new TypeError("offline");
          return Response.json(snapshot);
        }
        if (url.pathname === "/relay/client/hosting") return Response.json({ ok: true });
        if (url.pathname === "/relay/snapshot") return Response.json({ contacts: [], botUsername: "sample_bot" });
      }
      throw new Error(`Unexpected external request: ${url.origin}`);
    };
  }, snapshot);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().startsWith("Base UI:")) errors.push(message.text());
  });
  await page.goto(`chrome-extension://${id}/options.html`);
  const request = (path, method = "GET", body) => page.evaluate(async ({ path, method, body }) => chrome.runtime.sendMessage({ type: "monitor:request", path, method, body }), { path, method, body });
  const toggle = page.getByRole("switch", { name: "托管", exact: true });
  const dialog = page.getByRole("dialog");
  const setOutcome = (outcome) => worker.evaluate((value) => { globalThis.pairOutcome = value; }, outcome);
  await toggle.click();
  await dialog.getByRole("heading", { name: "开启托管", exact: true }).waitFor();
  const address = dialog.getByRole("textbox", { name: "服务器地址" });
  await address.fill("http://fi.example.net");
  await dialog.getByRole("button", { name: "连接", exact: true }).click();
  await dialog.getByText("请填 https:// 开头的地址，内网地址可以用 http://").waitFor();
  assert.equal(await worker.evaluate(() => globalThis.pairStarts), 0, "public plain-HTTP address sends no request");
  await address.fill("https://fi.example.net");
  await dialog.getByRole("button", { name: "连接", exact: true }).click();
  await dialog.getByRole("textbox", { name: "配对码", exact: true }).waitFor();
  assert.deepEqual(await worker.evaluate(() => globalThis.openedTabs), [`https://fi.example.net/#/pair?id=${"a".repeat(48)}`]);
  await dialog.getByRole("button", { name: "复制配对码", exact: true }).click();
  await dialog.getByRole("button", { name: "已复制", exact: true }).waitFor();
  assert.equal(await dialog.getByRole("textbox", { name: "配对码", exact: true }).inputValue(), "4821");
  assert.equal(await dialog.getByRole("button", { name: "前往网站", exact: true }).getAttribute("href"), `https://fi.example.net/#/pair?id=${"a".repeat(48)}`);
  console.log("Pair dialog geometry", await dialog.evaluate((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; }));
  await page.screenshot({ path: join(output, "pair-waiting.png") });
  await runAxe(page, "hosting pairing wait dialog");
  await setOutcome("denied");
  await dialog.getByText("已在网页上拒绝这次连接").waitFor();
  assert.equal((await request("/api/state")).data.hosting.enabled, false, "hosting stays off after denial");
  await setOutcome("expired");
  await dialog.getByRole("button", { name: "连接", exact: true }).click();
  await dialog.getByText("连接请求已过期，请重新连接").waitFor();
  await setOutcome("pending");
  await dialog.getByRole("button", { name: "连接", exact: true }).click();
  await dialog.getByRole("textbox", { name: "配对码", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal((await request("/api/state")).data.hosting.paired, false, "no credential saved after cancel");
  await toggle.click();
  await address.fill("https://fi.example.net");
  await dialog.getByRole("button", { name: "连接", exact: true }).click();
  await dialog.getByRole("textbox", { name: "配对码", exact: true }).waitFor();
  await setOutcome("approved");
  await dialog.waitFor({ state: "detached" });
  // Before pairing this fresh profile checks the browser's own Fi session; from here on it must not read Fi.
  await worker.evaluate(() => { globalThis.fiReads = 0; });
  renderedState = (await request("/api/state")).data;
  const pairedBefore = await worker.evaluate(() => globalThis.pairStarts);
  await setOutcome("pending");
  await page.getByRole("button", { name: "更换服务器", exact: true }).click();
  await dialog.getByRole("button", { name: "连接", exact: true }).click();
  await dialog.getByRole("textbox", { name: "配对码", exact: true }).waitFor();
  assert.equal(await worker.evaluate(() => globalThis.pairStarts), pairedBefore + 1);
  await page.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" });
  assert.equal((await request("/api/state")).data.hosting.enabled, true, "cancelling a new request preserves existing hosting");
  assert.equal((await request("/api/scan", "POST")).status, 409);
  assert.equal((await request("/api/browser/detect", "POST")).status, 200);
  const alarm = await worker.evaluate(() => chrome.alarms.get("monitor:collect"));
  assert.equal(alarm, undefined);
  await page.getByRole("tab", { name: "概览", exact: true }).click();
  await page.getByText("服务器卡", { exact: true }).waitFor();
  await page.getByText("1.50 / 10 GB").first().waitFor();
  assert.deepEqual(errors, [], "hosted settings must not log Base UI component errors");
  const serverLink = page.getByRole("link", { name: "fi.example.net", exact: true });
  assert.equal(await serverLink.getAttribute("href"), "https://fi.example.net");
  await serverLink.focus();
  assert.equal(await serverLink.evaluate((element) => element === document.activeElement), true);
  for (const theme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.reload();
      await page.getByText("服务器卡", { exact: true }).waitFor();
      await page.screenshot({ path: join(output, `overview-${theme}-${width}.png`), fullPage: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false, "no horizontal overflow");
      await runAxe(page, `hosting ${theme} ${width}`);
    }
  }
  const online = await context.newPage();
  online.on("pageerror", (e) => errors.push(e.message));
  online.on("console", (message) => {
    if (message.type() === "error" && message.text().startsWith("Base UI:")) errors.push(message.text());
  });
  await online.setViewportSize({ width: 392, height: 700 });
  await online.goto(`chrome-extension://${id}/popup.html`);
  await online.getByText("服务器卡", { exact: true }).waitFor();
  await worker.evaluate(() => chrome.alarms.create("test:badge", { when: Date.now() + 100 }));
  await setTimeout(1000);
  assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "", "disconnected stale and over-limit SIMs must not contribute to the badge");
  const installedVersion = await worker.evaluate(() => chrome.runtime.getManifest().version);
  assert.ok((await page.locator("header").innerText()).includes(installedVersion), "settings show the installed manifest version");
  assert.ok((await online.locator("body").innerText()).includes(`V ${installedVersion}`), "popup shows the installed manifest version");
  const autoSync = online.getByRole("button", { name: "自动同步", exact: true });
  assert.equal(await autoSync.getAttribute("aria-pressed"), "true", "auto sync is on by default");
  assert.equal(await online.getByRole("button", { name: "同步用量" }).count(), 0, "the popup no longer has a manual sync button");
  assert.match(await online.getByRole("link", { name: "打开网页版", exact: true }).getAttribute("href"), /^https:\/\/fi\.example\.net/);
  assert.deepEqual(errors, [], "hosted popup must not log Base UI component errors");
  await autoSync.click();
  await online.waitForFunction(() => document.querySelector("[aria-label='自动同步']")?.getAttribute("aria-pressed") === "false");
  assert.equal((await request("/api/state")).data.hosting.autoSync, false);
  await autoSync.click();
  await online.waitForFunction(() => document.querySelector("[aria-label='自动同步']")?.getAttribute("aria-pressed") === "true");
  for (const theme of ["light", "dark"]) {
    await online.emulateMedia({ colorScheme: theme });
    await online.mouse.move(0, 0);
    await autoSync.hover();
    const tip = online.locator("[data-slot=tooltip-content][data-open]");
    await tip.waitFor();
    assert.match(await tip.innerText(), /自动同步已开启 · 最近同步/);
    await online.screenshot({ path: join(output, `popup-${theme}.png`), fullPage: true });
    await runAxe(online, `hosting popup ${theme}`);
  }
  await online.close();
  await worker.evaluate(() => { globalThis.hostOffline = true; });
  assert.equal((await request("/api/collect", "POST")).status, 503);
  await page.reload();
  await page.getByText(/以下为上次同步缓存/).waitFor();
  await page.getByText("服务器卡", { exact: true }).waitFor();
  await page.screenshot({ path: join(output, "offline-375.png"), fullPage: true });
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByText("服务器卡", { exact: true }).waitFor();
  await popup.getByText(/以下为上次同步缓存/).waitFor();
  await popup.getByRole("button", { name: "自动同步", exact: true }).hover();
  const offlineTip = popup.locator("[data-slot=tooltip-content][data-open]");
  await offlineTip.waitFor();
  assert.match(await offlineTip.innerText(), /同步失败 · 最近同步/);
  await popup.screenshot({ path: join(output, "popup-offline.png"), fullPage: true });
  assert.equal(await worker.evaluate(() => globalThis.fiReads), 0);
  await page.getByRole("switch", { name: "托管", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "关闭托管", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal((await request("/api/state")).data.hosting.enabled, false);
  assert.deepEqual(errors, []);
  console.log("Hosting browser checks passed: enable, server cards and chart, offline cache, popup, local reads blocked, disable, and four accessibility checks");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}

const staticServer = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    const body = await readFile(join(extension, path));
    res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html");
    res.end(body);
  } catch { res.statusCode = 404; res.end(); }
});
await new Promise((resolve) => staticServer.listen(0, "127.0.0.1", resolve));
const second = await firefox.launch({ headless: true });
try {
  const firefoxContext = await second.newContext({ locale: "zh-CN", reducedMotion: "reduce" });
  const page = await firefoxContext.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { version } = JSON.parse(await readFile(join(extension, "manifest.json"), "utf8"));
  await page.addInitScript(({ state, version }) => {
    const api = { runtime: { id: "hosting-test", getManifest: () => ({ version }), getURL: (path) => `${location.origin}/${path}`, sendMessage: async (message) => ({ status: 200, data: message.path === "/api/state" ? state : {} }) } };
    globalThis.chrome = api;
    globalThis.browser = api;
  }, { state: renderedState, version });
  for (const theme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`http://127.0.0.1:${staticServer.address().port}/options.html`);
      await page.getByText("服务器卡", { exact: true }).waitFor();
      await page.screenshot({ path: join(output, `firefox-${theme}-${width}.png`), fullPage: true });
      await runAxe(page, `Firefox hosting ${theme} ${width}`);
    }
  }
  assert.deepEqual(errors, []);
  console.log("Firefox hosting page passed in light/dark and two widths (extension message API simulated; Firefox extension background not verified)");
} finally {
  await second.close();
  await new Promise((resolve) => staticServer.close(resolve));
}
