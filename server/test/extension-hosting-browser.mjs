/* global chrome, indexedDB, Response, console, document, location */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { createServer } from "node:http";
import { chromium, firefox } from "playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { hostingStatus } from "../src/hosting.ts";
import { configuredDb } from "./helpers.ts";
import { setSetting } from "../src/store.ts";
import { runAxe } from "./axe.mjs";

const source = configuredDb();
const t = Math.floor(Date.now() / 1000);
const starts = Array.from({ length: 30 }, (_, i) => t - 7 * 86400 + i * 86400);
for (const { id } of source.prepare("SELECT id FROM cards").all()) {
  source.prepare("INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily) VALUES (1, ?, ?, ?, ?, ?, ?, ?)").run(id, t, starts[0], starts[0] + 30 * 86400, 1.5 * 1024 ** 3, JSON.stringify(starts), JSON.stringify(starts.map(() => 0.2 * 1024 ** 3)));
  source.prepare("INSERT OR REPLACE INTO card_state (card_id, last_success_at) VALUES (?, ?)").run(id, t);
}
source.prepare("UPDATE cards SET display_name = '服务器卡' WHERE role = 'main'").run();
const snapshot = hostingStatus(source, t);
source.close();
const db = await openPortableDb();
setSetting(db, "telegram_relay_url", "https://googlefi.tail1eafd1.ts.net");
setSetting(db, "telegram_relay_token", "test-client");
setSetting(db, "telegram_relay_client", "test-client-id");
setSetting(db, "telegram_bot_username", "sample_bot");
const bytes = Array.from(db.export());
db.close();
const profile = await mkdtemp(join(tmpdir(), "fi-hosting-browser-"));
const output = resolve(".scratch/hosting");
await mkdir(output, { recursive: true });
const extension = resolve("extension/dist/chrome-mv3");
const launch = () => chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
let renderedState;
let context = await launch();
try {
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const warm = await context.newPage();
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
  await context.close();
  context = await launch();
  context.setDefaultTimeout(8000);
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate((snapshot) => {
    globalThis.hostOffline = false;
    globalThis.fiReads = 0;
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin === "https://fi.google.com") { globalThis.fiReads++; throw new Error("must not collect locally"); }
      if (url.origin === "https://googlefi.tail1eafd1.ts.net") {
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
  await page.goto(`chrome-extension://${id}/options.html#settings`);
  const toggle = page.getByRole("switch", { name: "使用服务器托管" });
  await toggle.click();
  await page.getByRole("button", { name: "开启托管", exact: true }).click();
  await page.getByText("服务器负责采集和告警，本机采集已停止。账号、卡片和联系人请在网页版管理。").waitFor();
  const request = (path, method = "GET", body) => page.evaluate(async ({ path, method, body }) => chrome.runtime.sendMessage({ type: "monitor:request", path, method, body }), { path, method, body });
  renderedState = (await request("/api/state")).data;
  assert.equal((await request("/api/scan", "POST")).status, 409);
  assert.equal((await request("/api/browser/detect", "POST")).status, 200);
  const alarm = await worker.evaluate(() => chrome.alarms.get("monitor:collect"));
  assert.equal(alarm, undefined);
  await page.getByRole("tab", { name: "概览", exact: true }).click();
  await page.getByText("服务器卡", { exact: true }).waitFor();
  await page.getByText("1.50 / 10 GB").first().waitFor();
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
  await popup.screenshot({ path: join(output, "popup-offline.png"), fullPage: true });
  assert.equal(await worker.evaluate(() => globalThis.fiReads), 0);
  await page.getByRole("tab", { name: /^基本设置/ }).click();
  await page.getByRole("switch", { name: "使用服务器托管" }).click();
  assert.equal((await request("/api/state")).data.hosting.enabled, false);
  assert.deepEqual(errors, []);
  console.log("托管浏览器验证通过：开启、服务器卡片和图表、离线缓存、弹窗、禁止本机读取、关闭，以及四组无障碍检查");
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
  const firefoxContext = await second.newContext({ reducedMotion: "reduce" });
  const page = await firefoxContext.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((state) => {
    const api = { runtime: { id: "hosting-test", getURL: (path) => `${location.origin}/${path}`, sendMessage: async (message) => ({ status: 200, data: message.path === "/api/state" ? state : {} }) } };
    globalThis.chrome = api;
    globalThis.browser = api;
  }, renderedState);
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
  console.log("Firefox 托管页面深浅色和两种宽度验证通过（模拟扩展消息接口，未验证 Firefox 扩展后台）");
} finally {
  await second.close();
  await new Promise((resolve) => staticServer.close(resolve));
}
