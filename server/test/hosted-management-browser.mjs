/* global chrome, indexedDB, document, innerWidth, URL, location, console */
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createServer } from "node:http";
import { chromium, firefox, webkit } from "playwright";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { createHostingApi } from "../../extension/src/hosting-api.ts";
import { openPortableDb } from "../../extension/src/database.ts";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { createRelayClient } from "../src/relay.ts";
import { Service } from "../src/service.ts";
import { setHostingEnabled } from "../src/hosting.ts";
import { currentVersion, setSetting } from "../src/store.ts";
import { configuredDb, fakeFetcher, FIXTURE } from "./helpers.ts";
import { runAxe } from "./axe.mjs";

async function checkContactLayout(page) {
  const problems = await page.locator("table").evaluateAll((tables) => tables.flatMap((table) => {
    const container = table.parentElement;
    const issues = container.scrollWidth > container.clientWidth + 1 ? ["contact table scrolls horizontally"] : [];
    for (const button of table.querySelectorAll("button[aria-label]")) {
      const rect = button.getBoundingClientRect();
      if (rect.width && (rect.left < 0 || rect.right > innerWidth)) issues.push(button.getAttribute("aria-label"));
    }
    return issues;
  }));
  assert.deepEqual(problems, []);
}

const directory = await mkdtemp(join(tmpdir(), "fi-hosted-management-"));
const extension = join(directory, "extension");
const output = resolve(".scratch/hosted-management");
await mkdir(output, { recursive: true });
await cp(resolve("extension/dist/chrome-mv3"), extension, { recursive: true });
const manifest = JSON.parse(await readFile(join(extension, "manifest.json"), "utf8"));
manifest.host_permissions.push("http://127.0.0.1/*");
await writeFile(join(extension, "manifest.json"), JSON.stringify(manifest));
await writeFile(join(extension, "seed.html"), '<!doctype html><html lang="en"><head><title>Test seed</title></head><body></body></html>');
const db = configuredDb();
setHostingEnabled(db, true);
setSetting(db, "telegram_token", "123456:FAKETOKENFORTESTSONLYTEST");
setSetting(db, "telegram_bot_username", "fixture_bot");
db.prepare("UPDATE contacts SET chat_id = '1002', connected_at = 1, tg_id = 'fixture_user', tg_source = 'verified' WHERE key = 'c1'").run();
db.prepare("INSERT INTO events (created_at, kind, title, detail) VALUES (?, 'cycle_start', 'Hosted history entry', 'Stored by the server')").run(Math.floor(Date.now() / 1000));
const service = new Service({ db, dataDir: directory, fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} }, telegram: true });
service.bot.syncCommands = async () => {};
const app = createApp(service, service.login, createMetrics(db), resolve("web/out"));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
if (!server.listening) await new Promise((r) => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const client = createRelayClient(db, "Isolated Chromium");
db.prepare("UPDATE relay_clients SET hosting = 1 WHERE id = ?").run(client.clientId);
const portable = await openPortableDb();
for (const [key, value] of Object.entries({ browser_hosting_enabled: "1", telegram_relay_url: origin, telegram_relay_client: client.clientId, telegram_relay_token: client.token })) setSetting(portable, key, value);
const bytes = Array.from(portable.export()); portable.close();
const profile = join(directory, "profile");
const launch = () => chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, locale: "zh-CN", reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
let context = await launch();
const stopServer = async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); };
let online = true;
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const seed = await context.newPage();
  await seed.goto(`chrome-extension://${id}/seed.html`);
  await seed.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  await worker.evaluate(() => chrome.alarms.clearAll());
  const cdp = await context.newCDPSession(seed);
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.stopAllWorkers");
  // Seed only after the worker stopped: an in-flight persist must not overwrite this fixture.
  await seed.evaluate(async (bytes) => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open("keyval-store"); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    await new Promise((resolve, reject) => { const tx = db.transaction("keyval", "readwrite"); tx.objectStore("keyval").put(new Uint8Array(bytes), "monitor-database:test"); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  }, bytes);
  await context.close();
  context = await launch();
  context.setDefaultTimeout(8000);
  await context.route("https://fi.google.com/**", (route) => route.abort());
  const page = await context.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const go = (tab) => page.goto(`chrome-extension://${id}/options.html#${tab}`);
  const refresh = () => page.getByRole("tabpanel", { name: "联系人", exact: true }).getByRole("button", { name: "同步服务器数据", exact: true }).click();
  const row = (name) => page.locator("tbody tr").filter({ hasText: name });
  const oldName = db.prepare("SELECT name FROM contacts WHERE key = 'c1'").get().name;
  await go("contacts"); await row(oldName).waitFor();
  assert.equal(await page.getByText("托管中的联系人请在网页版后台管理。", { exact: true }).count(), 0);
  await row(oldName).getByRole("button", { name: `编辑 ${oldName}`, exact: true }).click();
  await page.locator("#contact-name").fill("Updated from extension");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await row("Updated from extension").waitFor();
  assert.equal(db.prepare("SELECT name FROM contacts WHERE key = 'c1'").get().name, "Updated from extension");
  const changed = await app.request("/api/contacts/c1", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Updated from website", baseVersion: currentVersion(db) }) });
  assert.equal(changed.status, 200); await refresh(); await row("Updated from website").waitFor();
  await row("Updated from website").getByRole("button", { name: "编辑 Updated from website", exact: true }).click();
  await page.locator("#contact-name").fill("Unsaved draft");
  await app.request("/api/contacts/c1", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Newer website change", baseVersion: currentVersion(db) }) });
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByText("配置已在别处更新，请刷新页面后再保存", { exact: true }).waitFor();
  assert.equal(await page.locator("#contact-name").inputValue(), "Unsaved draft");
  await page.keyboard.press("Escape"); await refresh(); await row("Newer website change").waitFor();
  await page.getByRole("button", { name: "添加联系人", exact: true }).click();
  await page.locator("#contact-name").fill("New hosted contact");
  await page.locator('form button[type="submit"]').click();
  await page.getByRole("textbox", { name: "邀请链接", exact: true }).waitFor();
  await page.keyboard.press("Escape"); await row("New hosted contact").waitFor();
  const contact = db.prepare("SELECT key FROM contacts WHERE name = 'New hosted contact'").get(); assert.ok(contact);
  await row("New hosted contact").getByRole("button", { name: "删除 New hosted contact", exact: true }).click();
  await page.getByRole("alertdialog").waitFor();
  assert.equal(await page.getByRole("button", { name: "取消", exact: true }).evaluate((e) => e === document.activeElement), true);
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await row("New hosted contact").waitFor({ state: "detached" });
  assert.equal(db.prepare("SELECT key FROM contacts WHERE key = ?").get(contact.key), undefined);
  await go("events"); await page.getByText("Hosted history entry", { exact: true }).waitFor();
  for (const theme of ["light", "dark"]) for (const width of [375, 1280]) for (const tab of ["contacts", "events"]) {
    await page.emulateMedia({ colorScheme: theme }); await page.setViewportSize({ width, height: 1000 }); await go(tab);
    await page.locator(tab === "contacts" ? "tbody tr" : '[data-testid="event-row"]').first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tab} ${theme} ${width} overflow`);
    if (tab === "contacts") await checkContactLayout(page);
    await page.screenshot({ path: join(output, `${tab}-${theme}-${width}.png`), fullPage: true });
    await runAxe(page, `hosted ${tab} ${theme} ${width}`);
  }
  const bridgeDb = await openPortableDb(new Uint8Array(bytes));
  const bridgeMonitor = new BrowserMonitor(bridgeDb, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} });
  const bridge = createHostingApi(bridgeMonitor);
  const staticServer = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      if (path.includes("..")) { res.statusCode = 404; return res.end(); }
      const data = await readFile(join(extension, path));
      const type = path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".html") ? "text/html" : path.endsWith(".json") ? "application/json" : "application/octet-stream";
      res.setHeader("content-type", type); res.end(data);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise((resolve) => staticServer.listen(0, "127.0.0.1", resolve));
  try {
    for (const [name, engine] of [["firefox", firefox], ["webkit", webkit]]) {
      const browser = await engine.launch({ headless: true });
      try {
        const other = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce" });
        await other.exposeBinding("extensionRequest", async (_source, message) => {
          if (message.path === "/api/browser/status") return { status: 200, data: {} };
          const response = await bridge.request(message.path, { method: message.method ?? "GET", headers: { "content-type": "application/json" }, ...(message.body === undefined ? {} : { body: JSON.stringify(message.body) }) });
          return { status: response.status, data: await response.json() };
        });
        const view = await other.newPage(); const pageErrors = []; view.on("pageerror", (e) => pageErrors.push(e.message));
        await view.addInitScript(() => {
          const api = { runtime: { id: "management-test", getURL: (path) => `${location.origin}/${path}`, sendMessage: (message) => globalThis.extensionRequest(message) } };
          globalThis.chrome = api; globalThis.browser = api;
        });
        for (const theme of ["light", "dark"]) for (const width of [375, 1280]) for (const tab of ["contacts", "events"]) {
          await view.emulateMedia({ colorScheme: theme }); await view.setViewportSize({ width, height: 1000 });
          await view.goto(`http://127.0.0.1:${staticServer.address().port}/options.html#${tab}`);
          await view.locator(tab === "contacts" ? "tbody tr" : '[data-testid="event-row"]').first().waitFor();
          assert.ok(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${tab} ${theme} ${width} overflow`);
          if (tab === "contacts") await checkContactLayout(view);
          await view.screenshot({ path: join(output, `${name}-${tab}-${theme}-${width}.png`), fullPage: true });
          await runAxe(view, `${name} hosted ${tab} ${theme} ${width}`);
        }
        assert.deepEqual(pageErrors, []);
      } finally { await browser.close(); }
    }
  } finally { staticServer.closeAllConnections(); await new Promise((resolve) => staticServer.close(resolve)); bridgeDb.close(); }
  await go("contacts"); await row("Newer website change").waitFor();
  await stopServer(); online = false; await refresh();
  await page.getByText("无法连接服务器，显示上次结果；暂不能修改。", { exact: true }).waitFor();
  assert.equal(await row("Newer website change").getByRole("button", { name: "编辑 Newer website change", exact: true }).getAttribute("aria-disabled"), "true");
  await row("Newer website change").getByRole("button", { name: "编辑 Newer website change", exact: true }).click({ force: true });
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Hosted management passed: real extension/server reads and writes, website changes, conflict draft, invitation, confirmed delete, server history, offline cache, 24 screenshots and accessibility checks (Firefox/WebKit message bridge simulated; Chromium uses the real extension)");
} finally {
  await context.close(); if (online) await stopServer(); service.stop(); db.close(); await rm(directory, { recursive: true, force: true });
}
