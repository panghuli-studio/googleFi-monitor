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

// The Telegram network is stubbed: getUpdates returns only messages queued by the test; real Telegram and Fi are never reached.
async function prepareTelegram(worker) {
  await worker.evaluate(() => {
    const original = globalThis.fetch;
    globalThis.telegramUpdates = [];
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin !== "https://api.telegram.org") throw new Error(`test must not reach ${url.origin}`);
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
const launch = () => chromium.launchPersistentContext(profile, { locale: "zh-CN", channel: "chromium", headless: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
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
    chrome.runtime.sendMessage = (message) => (globalThis.failInvite && message?.path === "/api/contacts/main/invite" ? Promise.reject(new Error("simulated invite generation failure")) : original(message));
  });
  const status = page.getByRole("button", { name: /^@shared_bot/ });
  await page.getByRole("button", { name: /^@shared_bot/ }).waitFor();
  await status.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "通知设置", exact: true }).waitFor();
  await dialog.getByRole("alert").getByText("无法生成链接").waitFor();
  assert.equal(await dialog.getByRole("link", { name: "前往 Telegram 确认", exact: true }).count(), 0, "no link shown when generation fails");
  await page.evaluate(() => { globalThis.failInvite = false; });
  await dialog.getByRole("button", { name: "重新生成链接", exact: true }).click();
  const anchor = dialog.getByRole("link", { name: "前往 Telegram 确认", exact: true });
  await anchor.waitFor();
  const first = await anchor.getAttribute("href");
  assert.match(first, /^https:\/\/t\.me\/shared_bot\?start=/);
  await page.screenshot({ path: join(output, "confirm-1280.png"), fullPage: true });
  await axe(page, "confirmation link dialog accessibility");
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
    assert.match(latest, /^https:\/\/t\.me\/shared_bot\?start=/, "reopening the dialog still gives a confirmation link");
  }

  await send(worker, "/start");
  await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/poll", method: "POST" }));
  await page.reload();
  await page.getByRole("button", { name: /^@shared_bot/ }).waitFor();
  assert.equal((await call("/api/state", undefined, "GET")).data.contacts.some((contact) => contact.connected), false, "bare /start does not bind");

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
  assert.equal(await mainDelete.getAttribute("aria-disabled"), "true", "main SIM contact delete is a dimmed icon");
  await mainDelete.click({ force: true });
  assert.equal(await mainRow.count(), 1, "clicking the dimmed delete does not delete the main SIM contact");
  assert.equal(await mainRow.getByRole("button", { name: /^邀请 / }).count(), 0, "main SIM contact shows no invite");
  assert.equal(await panel.getByRole("columnheader", { name: "昵称", exact: true }).count(), 1);
  assert.equal(await panel.getByRole("columnheader", { name: "Telegram", exact: true }).count(), 1);
  const connected = mainRow.getByRole("link", { name: "在 Telegram 中与 @verified_owner 聊天", exact: true });
  await connected.waitFor();
  assert.equal(await connected.getAttribute("href"), "https://t.me/verified_owner");
  const colors = await connected.evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--ok)";
    document.body.append(probe);
    const ok = getComputedStyle(probe).color;
    probe.remove();
    return { own: getComputedStyle(el).color, ok, name: getComputedStyle(el.closest("tr").querySelector("td span.font-semibold")).color };
  });
  assert.equal(colors.own, colors.ok, "connected username is green");
  assert.notEqual(colors.own, colors.name, "connected and unconnected colors differ");
  await page.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    globalThis.__testReplies = [];
    chrome.runtime.sendMessage = (message) => {
      const reply = send(message);
      if (message?.path === "/api/telegram/test") globalThis.__testReplies.push(reply.then((r) => ({ path: message.path, method: message.method, ok: Boolean(r) })));
      return reply;
    };
  });
  await connected.evaluate((link) => link.addEventListener("click", (event) => event.preventDefault(), { once: true }));
  await connected.click();
  const replies = await page.evaluate(() => Promise.all(globalThis.__testReplies));
  assert.deepEqual(replies, [], "clicking a connected username sends no bot test request");
  const cardsBefore = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  await mainRow.getByRole("cell").first().dblclick();
  const edit = page.getByRole("dialog");
  assert.equal(await edit.getByText("负责的卡", { exact: true }).count(), 0, "edit changes only the nickname");
  await edit.getByLabel("昵称", { exact: true }).fill("本人");
  await edit.getByRole("button", { name: "保存", exact: true }).click();
  await panel.getByText("本人", { exact: true }).waitFor();
  const after = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  assert.deepEqual(after.data.cards.map((c) => [c.id, c.contact]), cardsBefore.data.cards.map((c) => [c.id, c.contact]), "renaming does not change card assignments");
  await page.getByRole("tab", { name: "概览", exact: true }).click();
  await page.getByTestId("contact-main").and(page.locator('[aria-label*="本人"]')).waitFor();
  await axe(page, "overview accessibility");
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => localStorage.setItem("googlefi-theme", t), theme);
    await page.reload();
    await page.getByRole("tab", { name: "联系人", exact: true }).click();
    await page.getByRole("columnheader", { name: "Telegram", exact: true }).waitFor();
    await page.screenshot({ path: join(output, `contacts-${theme}.png`), fullPage: true });
    await axe(page, `contacts accessibility: ${theme}`);
  }
  assert.deepEqual(errors, []);
  console.log("Main SIM confirmation flow passed: set bot → pending → reopen dialog for a new link → bare /start does not bind → /start with payload → connected → nickname consistent in three places → light/dark, 375px, accessibility.");
  console.log(`Screenshots saved to ${output}`);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
