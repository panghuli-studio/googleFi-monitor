/* global chrome, indexedDB, console, document, getComputedStyle, innerWidth, localStorage, URL */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { chromium } from "playwright";
import { runAxe } from "./axe.mjs";
import { openPortableDb } from "../../extension/src/database.ts";
import { handleIncomingMessage } from "../src/bot.ts";
import { createRelayApi, issueRelayPairing } from "../src/relay.ts";
import { currentVersion, loadConfig, saveConfig, bindAccount, setSetting } from "../src/store.ts";
import { ACCOUNT, configuredDb } from "./helpers.ts";

// 中心是真实的中继服务（内存库）；插件后台把 https://googlefi.tail1eafd1.ts.net 的请求转到它。无真实 Telegram 网络、无真实 Fi。
const hub = configuredDb();
setSetting(hub, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
setSetting(hub, "telegram_bot_username", "shared_bot");
const relayRequests = [];
let failInvite = false;
const app = new Hono();
app.get("/relay/environment", (c) => c.json({ environment: "test", label: "测试环境", origin: "https://googlefi.tail1eafd1.ts.net" }, 200, { "access-control-allow-origin": "*" }));
app.use("/relay/*", async (c, next) => {
  relayRequests.push(`${c.req.method} ${new URL(c.req.url).pathname}`);
  if (failInvite && c.req.method === "POST" && c.req.path === "/relay/invites") return c.json({ error: "模拟生成失败" }, 503, { "access-control-allow-origin": c.req.header("origin") ?? "*" });
  await next();
});
app.route("/relay", createRelayApi(hub));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
const hubUrl = `http://127.0.0.1:${server.address().port}`;
const invites = () => relayRequests.filter((r) => r === "POST /relay/invites").length;

const source = await openPortableDb();
const cfg = loadConfig(configuredDb());
for (const c of cfg.contacts) c.chatId = null;
saveConfig(source, cfg, currentVersion(source));
bindAccount(source, ACCOUNT);
source.prepare("UPDATE contacts SET chat_id = NULL, connected_at = NULL").run();
const bytes = Array.from(source.export());
source.close();

const output = resolve(".scratch/telegram-owner-confirm");
await mkdir(output, { recursive: true });
const profile = await mkdtemp(join(tmpdir(), "fi-owner-confirm-"));
const extension = resolve("extension/dist/chrome-mv3");
const launch = () => chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
let context = await launch();
const axe = (page, label) => runAxe(page, label);
try {
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  await worker.evaluate(async (data) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onsuccess = () => {
        const tx = request.result.transaction("keyval", "readwrite");
        tx.objectStore("keyval").put(new Uint8Array(data), "monitor-database:test");
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });
  }, bytes);
  await context.close();
  context = await launch();
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate((hubUrl) => {
    // 浏览器自动化里没有权限弹窗，直接放行；并把演示域名转到本机中心。
    chrome.permissions.request = async () => true;
    const original = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(String(input));
      if (url.origin === "https://googlefi.tail1eafd1.ts.net") return original(`${hubUrl}${url.pathname}${url.search}`, init);
      if (url.protocol === "chrome-extension:") return original(input, init);
      throw new Error(`测试中不应访问 ${url.origin}`);
    };
  }, hubUrl);

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${id}/options.html#settings`);
  const status = page.getByRole("button", { name: /，连接设置$/ });
  await page.getByRole("button", { name: /未连接后台，连接设置$/ }).waitFor();
  await status.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "连接 Telegram", exact: true }).waitFor();
  const pair = async () => {
    assert.equal(await dialog.getByLabel("网页版地址", { exact: true }).inputValue(), "https://googlefi.tail1eafd1.ts.net");
    await dialog.getByLabel("配对码", { exact: true }).fill(issueRelayPairing(hub).code);
    await dialog.getByRole("button", { name: "连接", exact: true }).click();
  };
  failInvite = true;
  await pair();
  await dialog.getByRole("alert").getByText("无法生成链接").waitFor();
  assert.equal(await dialog.getByRole("link", { name: "前往 Telegram 确认", exact: true }).count(), 0, "生成失败时不显示链接");
  const failedPairs = relayRequests.filter((r) => r === "POST /relay/pair").length;
  failInvite = false;
  await dialog.getByRole("button", { name: "重新生成链接", exact: true }).click();
  const anchor = dialog.getByRole("link", { name: "前往 Telegram 确认", exact: true });
  await anchor.waitFor();
  assert.equal(relayRequests.filter((r) => r === "POST /relay/pair").length, failedPairs, "重试只重新生成链接，不重新配对");
  const first = await anchor.getAttribute("href");
  assert.match(first, /^https:\/\/t\.me\/shared_bot\?start=r_/);
  const generated = invites();
  await page.screenshot({ path: join(output, "confirm-1280.png"), fullPage: true });
  await axe(page, "确认链接弹窗无障碍");
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /待 Telegram 确认，连接设置$/ }).waitFor();
  await status.click();

  for (let i = 0; i < 3; i++) {
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await status.click();
    await dialog.getByRole("link", { name: "前往 Telegram 确认", exact: true }).waitFor();
    assert.equal(await anchor.getAttribute("href"), first, "重新打开弹窗复用同一链接");
  }
  assert.equal(invites(), generated, "重复打开不再生成链接");

  handleIncomingMessage(hub, "1001", "/start");
  await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/poll", method: "POST" }));
  await page.reload();
  await page.getByRole("button", { name: /待 Telegram 确认，连接设置$/ }).waitFor();
  assert.equal((hub.prepare("SELECT COUNT(*) AS n FROM relay_contacts WHERE chat_id IS NOT NULL").get()).n, 0, "裸 /start 不绑定插件");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: /，连接设置$/ }).click();
  await anchor.waitFor();
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await page.screenshot({ path: join(output, "confirm-375.png"), fullPage: true });
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1280, height: 900 });

  const token = new URL(first).searchParams.get("start");
  assert.match(handleIncomingMessage(hub, "1001", `/start ${token}`), /已连接/);
  await page.reload();
  await page.getByRole("button", { name: /已连接，发送测试消息$/ }).waitFor();

  await page.getByRole("tab", { name: "联系人", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "联系人" });
  const mainRow = panel.getByRole("row").filter({ hasText: "管理员" });
  await mainRow.waitFor();
  const mainDelete = mainRow.getByRole("button", { name: /^删除 管理员/ });
  assert.equal(await mainDelete.getAttribute("aria-disabled"), "true", "主卡联系人删除是置灰图标");
  await mainDelete.click({ force: true });
  assert.equal(await mainRow.count(), 1, "点置灰的删除不会删掉主卡联系人");
  assert.equal(await mainRow.getByRole("button", { name: /^邀请 / }).count(), 0, "主卡联系人不显示邀请");
  assert.equal(await panel.getByRole("columnheader", { name: "昵称", exact: true }).count(), 1);
  assert.equal(await panel.getByRole("columnheader", { name: "Telegram", exact: true }).count(), 1);
  const connected = mainRow.getByRole("button", { name: /发测试消息给 管理员$/ });
  await connected.waitFor();
  const colors = await connected.evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--ok)";
    document.body.append(probe);
    const ok = getComputedStyle(probe).color;
    probe.remove();
    return { own: getComputedStyle(el).color, ok, name: getComputedStyle(el.closest("tr").querySelector("td span.font-semibold")).color };
  });
  assert.equal(colors.own, colors.ok, "已联通用户名为绿色");
  assert.notEqual(colors.own, colors.name, "已联通与未联通颜色不同");
  await page.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    globalThis.__testReplies = [];
    chrome.runtime.sendMessage = (message) => {
      const reply = send(message);
      if (message?.path === "/api/telegram/test") globalThis.__testReplies.push(reply.then((r) => ({ path: message.path, method: message.method, ok: Boolean(r) })));
      return reply;
    };
  });
  await connected.click();
  await page.waitForFunction(() => globalThis.__testReplies.length > 0);
  const replies = await page.evaluate(() => Promise.all(globalThis.__testReplies));
  assert.deepEqual(replies.map((r) => [r.path, r.method]), [["/api/telegram/test", "POST"]], "点击已联通用户名发出测试消息请求");
  const cardsBefore = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  await mainRow.getByRole("button", { name: "编辑 管理员", exact: true }).click();
  const edit = page.getByRole("dialog");
  assert.equal(await edit.getByText("负责的卡", { exact: true }).count(), 0, "编辑只改昵称");
  await edit.getByLabel("昵称", { exact: true }).fill("本人");
  await edit.getByRole("button", { name: "保存", exact: true }).click();
  await panel.getByText("本人", { exact: true }).waitFor();
  const after = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  assert.deepEqual(after.data.cards.map((c) => [c.id, c.contact]), cardsBefore.data.cards.map((c) => [c.id, c.contact]), "改昵称不改卡片绑定");
  await page.getByRole("tab", { name: "概览", exact: true }).click();
  await page.getByRole("table").first().getByText("本人", { exact: true }).first().waitFor();
  await page.getByText("本人", { exact: true }).first().waitFor();
  await axe(page, "概览无障碍");
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => localStorage.setItem("googlefi-theme", t), theme);
    await page.reload();
    await page.getByRole("tab", { name: "联系人", exact: true }).click();
    await page.getByRole("columnheader", { name: "Telegram", exact: true }).waitFor();
    await page.screenshot({ path: join(output, `contacts-${theme}.png`), fullPage: true });
    await axe(page, `联系人无障碍：${theme}`);
  }
  assert.deepEqual(errors, []);
  console.log("主卡确认链路验证通过：配对→待确认→链接复用→裸 /start 不绑定→带参数 /start→已连接→昵称三处一致→深浅主题、375px、无障碍。");
  console.log(`截图保存到 ${output}`);
} finally {
  await context.close();
  await new Promise((r) => server.close(r));
  hub.close();
  await rm(profile, { recursive: true, force: true });
}
