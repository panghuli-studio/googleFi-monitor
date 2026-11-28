/* global chrome, indexedDB, console, Response, Headers, document, scrollTo, requestAnimationFrame */
// 重建 Chrome 商店截图（托管版，1280x800）。需要先构建：
//   npm --prefix web run build && npm run build:extension:production
// 扩展页面来自生产包（官方后台地址为生产域名），网站页面来自 web/out 加模拟接口；全部使用脱敏演示数据，不访问真实 Fi、Telegram 或后台。
import assert from "node:assert/strict";
import process from "node:process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { URL } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { chromium } from "playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { buildState } from "../src/api-core.ts";
import { hostingStatus } from "../src/hosting.ts";
import { Service } from "../src/service.ts";
import { setSetting } from "../src/store.ts";
import { configuredDb } from "./helpers.ts";

const origin = "https://googlefi.panghuli.tech";
const environment = { environment: "production", label: "生产环境", origin };
const output = resolve(process.env.STORE_ASSETS_DIR ?? "docs/store/assets");
await mkdir(output, { recursive: true });

const now = Math.floor(Date.now() / 1000);
const start = now - 7 * 86400;
const dayStarts = JSON.stringify(Array.from({ length: 30 }, (_, i) => start + i * 86400));
const sampleUsage = [["main", 1.25], ["data_a", 3.4], ["data_b", 0.5], ["data_c", 2.1]];
function demoDb() {
  const db = configuredDb();
  for (const [id, gb] of sampleUsage) {
    const daily = JSON.stringify(Array.from({ length: 7 }, (_, i) => Number((gb / 7 * (0.6 + (i % 3) * 0.4)).toFixed(4))));
    db.prepare("INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily) VALUES (1, ?, ?, ?, ?, ?, ?, ?)").run(id, now, start, start + 30 * 86400, Math.round(gb * 1024 ** 3), dayStarts, daily);
    db.prepare("INSERT OR REPLACE INTO card_state (card_id, last_success_at) VALUES (?, ?)").run(id, now);
  }
  db.prepare("UPDATE accounts SET plan_gb = 100").run();
  return db;
}

async function settle(page, path) {
  await page.evaluate(async () => { scrollTo(0, 0); await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
  await page.screenshot({ path });
}

// 网站：已登录的普通成员，官方机器人，一个已配对的插件。
{
  const db = demoDb();
  const dataDir = await mkdtemp(join(tmpdir(), "fi-store-web-"));
  const service = new Service({ db, dataDir, sender: { async send() { assert.fail("截图脚本不发送消息"); } } });
  const state = buildState(service);
  state.telegram = { ...state.telegram, enabled: true, configured: true, botUsername: "official_sample_bot", error: null };
  state.lastSuccessAt = state.now - 120;
  for (const a of state.accounts) a.loginOk = true;
  const usernames = { admin: "sample_admin", c1: "sample_friend_1", c2: "sample_friend_2" };
  for (const c of state.contacts) Object.assign(c, { connected: true, connectedAt: start, telegramUsername: usernames[c.key] ?? null, telegramSource: "verified" });
  const events = [
    { id: 4, createdAt: now - 3600, kind: "card_warning", cardId: "data_a", level: "warning", title: "副卡 A 已达提醒阈值", detail: "3.40 / 10 GB，已通知联系人 1", configVersion: 1, deliveries: "sent" },
    { id: 3, createdAt: now - 20 * 3600, kind: "incident_recover", cardId: null, level: null, title: "Google 登录已恢复", detail: "账号 …0001", configVersion: 1, deliveries: "sent" },
    { id: 2, createdAt: now - 22 * 3600, kind: "incident_open", cardId: null, level: null, title: "Google 登录失效", detail: "账号 …0001，请在网站重新登录 Google", configVersion: 1, deliveries: "sent" },
    { id: 1, createdAt: start, kind: "cycle_start", cardId: null, level: null, title: "新账期开始", detail: "账号 …0001，所有卡用量归零", configVersion: 1, deliveries: null },
  ];
  const app = new Hono();
  app.get("/platform/status", (c) => c.json({ configured: true, authenticated: true, environment, turnstileSiteKey: null, user: { id: "demo", email: "member@example.test", admin: false } }));
  app.get("/platform/me", (c) => c.json({ id: "demo", email: "member@example.test", admin: false }));
  app.get("/api/platform/bot", (c) => c.json({ mode: "official", configured: true, officialAvailable: true, officialBotUsername: "official_sample_bot", botUsername: "official_sample_bot" }));
  app.get("/api/state", (c) => c.json({ ...state, environment }));
  app.get("/api/hosting", (c) => c.json({ enabled: true }));
  app.get("/api/events", (c) => c.json(events));
  app.get("/api/telegram/relay/clients", (c) => c.json([{ id: "client-1", name: "Chrome 插件", lastSyncedAt: now - 60 }]));
  app.get("/api/*", (c) => c.json([]));
  app.use("/*", serveStatic({ root: resolve("web/out") }));
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light", reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await page.goto(base);
    await page.getByRole("tab", { name: /^联系人/ }).click();
    await page.getByText("联系人 1").first().waitFor();
    await settle(page, join(output, "contacts.png"));
    await page.getByRole("tab", { name: /^提醒记录/ }).click();
    await page.getByText("副卡 A 已达提醒阈值").waitFor();
    await settle(page, join(output, "events.png"));
    await page.getByRole("tab", { name: /^托管/ }).click();
    await page.getByText("Chrome 插件").first().waitFor();
    await settle(page, join(output, "hosting.png"));
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
    service.stop(); db.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}

// 扩展：生产包，经网站确认配对后进入托管模式。
{
  const source = demoDb();
  const snapshot = hostingStatus(source, now);
  source.close();
  const db = await openPortableDb();
  setSetting(db, "telegram_bot_username", "official_sample_bot");
  const bytes = Array.from(db.export());
  db.close();
  const profile = await mkdtemp(join(tmpdir(), "fi-store-ext-"));
  const extension = resolve("extension/dist/production/chrome-mv3");
  const launch = () => chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  let context = await launch();
  try {
    let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    const warm = await context.newPage();
    await warm.goto(`chrome-extension://${id}/options.html`);
    assert.equal((await warm.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).status, 200);
    await worker.evaluate(async (bytes) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("keyval-store");
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction("keyval", "readwrite");
          transaction.objectStore("keyval").put(new Uint8Array(bytes), "monitor-database:production");
          transaction.oncomplete = () => { database.close(); resolve(); };
          transaction.onerror = () => reject(transaction.error);
        };
        request.onerror = () => reject(request.error);
      });
    }, bytes);
    await context.close();
    context = await launch();
    context.setDefaultTimeout(8000);
    worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    await worker.evaluate(({ snapshot, origin, environment }) => {
      globalThis.pairOutcome = "pending";
      chrome.permissions.request = async () => true;
      chrome.tabs.create = async () => ({});
      const pairId = "a".repeat(48);
      const original = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input));
        if (url.protocol === "chrome-extension:") return original(input, init);
        if (url.origin !== origin) throw new Error("截图脚本禁止访问真实站点");
        if (url.pathname === "/relay/pair/start") return Response.json({ id: pairId, code: "4821", deviceSecret: "device-secret", expiresAt: Math.floor(Date.now() / 1000) + 600, intervalSeconds: 1, verificationUrl: `${origin}/#/pair?id=${pairId}`, environment });
        if (url.pathname === `/relay/pair/${pairId}`) {
          if (new Headers(init?.headers).get("authorization") !== "Device device-secret") return Response.json({ error: "bad device secret" }, { status: 404 });
          if (globalThis.pairOutcome === "pending") return Response.json({ status: "pending", intervalSeconds: 1 }, { status: 202 });
          return Response.json({ status: "approved", token: "hosted-token", clientId: "hosted-client", botUsername: "official_sample_bot", environment });
        }
        if (url.pathname === "/relay/hosting") return Response.json(snapshot);
        if (url.pathname === "/relay/client/hosting") return Response.json({ ok: true });
        if (url.pathname === "/relay/snapshot") return Response.json({ contacts: [], botUsername: "official_sample_bot" });
        throw new Error(`未模拟的后台请求：${url.pathname}`);
      };
    }, { snapshot, origin, environment });
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`chrome-extension://${id}/options.html`);
    const dialog = page.getByRole("dialog");
    await page.getByRole("switch", { name: "托管", exact: true }).click();
    await dialog.getByRole("button", { name: "连接", exact: true }).click();
    await dialog.getByLabel("核对码 4821").waitFor();
    await settle(page, join(output, "pairing.png"));
    await worker.evaluate(() => { globalThis.pairOutcome = "approved"; });
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("tab", { name: "概览", exact: true }).click();
    await page.getByText("1.25 / 10 GB").first().waitFor();
    await settle(page, join(output, "overview.png"));
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
}
console.log(`商店截图已生成：${output}，尺寸 1280×800，使用脱敏演示数据。`);
