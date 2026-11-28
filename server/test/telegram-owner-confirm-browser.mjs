/* global chrome, indexedDB, console, document, getComputedStyle, innerWidth, localStorage, URL, Response */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { runAxe } from "./axe.mjs";
import { openPortableDb } from "../../extension/src/database.ts";
import { currentVersion, loadConfig, saveConfig, bindAccount } from "../src/store.ts";
import { ACCOUNT, configuredDb } from "./helpers.ts";

// Telegram 网络是替身：getUpdates 只返回测试排入的消息，不访问真实 Telegram 与 Fi。
async function prepareTelegram(worker) {
  await worker.evaluate(() => {
    const original = globalThis.fetch;
    globalThis.telegramUpdates = [];
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin !== "https://api.telegram.org") throw new Error(`测试中不应访问 ${url.origin}`);
      const method = url.pathname.split("/").at(-1);
      const result = method === "getMe" ? { id: 123456, is_bot: true, first_name: "Test", username: "shared_bot" } : method === "getUpdates" ? globalThis.telegramUpdates.splice(0) : true;
      return Response.json({ ok: true, result });
    };
  });
}
const send = (worker, text) => worker.evaluate((text) => {
  globalThis.telegramUpdates.push({ update_id: Date.now(), message: { message_id: 1, date: 0, from: { id: 1001, is_bot: false, first_name: "Test", username: "verified_owner" }, chat: { id: 1001, type: "private", first_name: "Test" }, text } });
}, text);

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
  await prepareTelegram(worker);

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${id}/options.html#overview`);
  const call = (path, body, method = "POST") => page.evaluate(({ path, body, method }) => chrome.runtime.sendMessage({ type: "monitor:request", path, body, method }), { path, body, method });
  assert.equal((await call("/api/telegram/token", { token: "123456:ABCDEFGHIJKLMNOPQRSTUVWX" }, "PUT")).status, 200);
  await page.reload();
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime);
    globalThis.failInvite = true;
    chrome.runtime.sendMessage = (message) => (globalThis.failInvite && message?.path === "/api/contacts/main/invite" ? Promise.reject(new Error("模拟生成失败")) : original(message));
  });
  const status = page.getByRole("button", { name: /^@shared_bot/ });
  await page.getByRole("button", { name: /^@shared_bot/ }).waitFor();
  await status.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "通知设置", exact: true }).waitFor();
  await dialog.getByRole("alert").getByText("无法生成链接").waitFor();
  assert.equal(await dialog.getByRole("link", { name: "前往 Telegram 确认", exact: true }).count(), 0, "生成失败时不显示链接");
  await page.evaluate(() => { globalThis.failInvite = false; });
  await dialog.getByRole("button", { name: "重新生成链接", exact: true }).click();
  const anchor = dialog.getByRole("link", { name: "前往 Telegram 确认", exact: true });
  await anchor.waitFor();
  const first = await anchor.getAttribute("href");
  assert.match(first, /^https:\/\/t\.me\/shared_bot\?start=/);
  await page.screenshot({ path: join(output, "confirm-1280.png"), fullPage: true });
  await axe(page, "确认链接弹窗无障碍");
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /^@shared_bot/ }).waitFor();
  await status.click();

  let latest = first;
  for (let i = 0; i < 3; i++) {
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await status.click();
    await dialog.getByRole("link", { name: "前往 Telegram 确认", exact: true }).waitFor();
    latest = await anchor.getAttribute("href");
    assert.match(latest, /^https:\/\/t\.me\/shared_bot\?start=/, "重新打开弹窗仍给出确认链接");
  }

  await send(worker, "/start");
  await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/poll", method: "POST" }));
  await page.reload();
  await page.getByRole("button", { name: /^@shared_bot/ }).waitFor();
  assert.equal((await call("/api/state", undefined, "GET")).data.contacts.some((contact) => contact.connected), false, "裸 /start 不绑定");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: /^@shared_bot/ }).click();
  await anchor.waitFor();
  latest = await anchor.getAttribute("href");
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await page.screenshot({ path: join(output, "confirm-375.png"), fullPage: true });
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1280, height: 900 });

  const token = new URL(latest).searchParams.get("start");
  await send(worker, `/start ${token}`);
  await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/poll", method: "POST" }));
  await page.reload();
  await page.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" })).data.contacts.some((contact) => contact.isMain && contact.connected));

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
  console.log("主卡确认链路验证通过：设置机器人→待确认→重开弹窗换新链接→裸 /start 不绑定→带参数 /start→已连接→昵称三处一致→深浅主题、375px、无障碍。");
  console.log(`截图保存到 ${output}`);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
