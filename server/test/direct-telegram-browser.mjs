/* global chrome, Response, URL, console */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { chromium } from "playwright";
import { FIXTURE } from "./helpers.ts";

const profile = await mkdtemp(join(tmpdir(), "fi-direct-telegram-browser-"));
const extension = resolve("extension/dist/chrome-mv3");
const launch = () => chromium.launchPersistentContext(profile, { locale: "zh-CN", channel: "chromium", headless: true, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
async function prepare(context) {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate((html) => {
    const originalFetch = globalThis.fetch;
    globalThis.telegramCalls = [];
    globalThis.telegramUpdates = [];
    globalThis.telegramConflict = false;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return originalFetch(input, init);
      if (url.origin === "https://fi.google.com") {
        const response = new Response(html, { status: 200 });
        Object.defineProperty(response, "url", { value: url.href }); return response;
      }
      if (url.origin !== "https://api.telegram.org") throw new Error("Unexpected external request");
      const method = url.pathname.split("/").at(-1);
      const body = JSON.parse(init.body);
      globalThis.telegramCalls.push({ method, body });
      if (method === "getUpdates" && globalThis.telegramConflict) return Response.json({ ok: false, error_code: 409, description: "Conflict: another poller" });
      return Response.json({ ok: true, result: method === "getMe" ? { id: 123456, is_bot: true, first_name: "Test", username: "sample_bot" } : method === "getUpdates" ? globalThis.telegramUpdates.splice(0) : true });
    };
  }, FIXTURE);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  const call = (path, body, method = "POST") => page.evaluate(({ path, body, method }) => chrome.runtime.sendMessage({ type: "monitor:request", path, body, method }), { path, body, method });
  return { worker, page, call };
}
let context;
try {
  context = await launch();
  let s = await prepare(context);
  assert.equal((await s.call("/api/browser/account", { authuser: 0 }, "PUT")).status, 200);
  assert.equal((await s.call("/api/telegram/token", { token: "123456:ABCDEFGHIJKLMNOPQRSTUVWX" }, "PUT")).status, 200);
  const invitation = await s.call("/api/contacts/main/invite", {});
  assert.equal(invitation.status, 200);
  const code = new URL(invitation.data.link).searchParams.get("start");
  await s.worker.evaluate((code) => { globalThis.telegramUpdates.push({ update_id: 51, message: { message_id: 1, date: 0, from: { id: 1001, is_bot: false, first_name: "Test", username: "verified_owner" }, chat: { id: 1001, type: "private", first_name: "Test" }, text: `/start ${code}` } }); }, code);
  assert.equal((await s.call("/api/browser/poll", {})).status, 200);
  const state = await s.call("/api/state", undefined, "GET");
  assert.equal(state.data.telegram.transport, "direct");
  assert.ok(state.data.contacts.some((contact) => contact.connected && contact.telegramUsername === "verified_owner"));
  assert.equal(await s.worker.evaluate(() => globalThis.telegramCalls.filter((call) => call.method === "sendMessage").length), 1);
  await context.close();
  context = await launch();
  s = await prepare(context);
  assert.equal((await s.call("/api/browser/poll", {})).status, 200);
  assert.equal(await s.worker.evaluate(() => globalThis.telegramCalls.find((call) => call.method === "getUpdates").body.offset), 52);
  assert.equal(await s.worker.evaluate(() => globalThis.telegramCalls.filter((call) => call.method === "sendMessage").length), 0);
  await s.worker.evaluate(() => { globalThis.telegramConflict = true; });
  const conflict = await s.call("/api/browser/poll", {});
  assert.equal(conflict.status, 409);
  assert.match(conflict.data.error, /正被别处同时使用/);
  assert.equal((await s.call("/api/telegram/enabled", { enabled: false }, "PUT")).status, 200);
  assert.equal(await s.worker.evaluate(async () => Boolean(await chrome.alarms.get("monitor:telegram"))), false);
  const before = await s.worker.evaluate(() => globalThis.telegramCalls.length);
  await s.call("/api/browser/poll", {});
  assert.equal(await s.worker.evaluate(() => globalThis.telegramCalls.length), before);
  console.log("✓ Extension real message API: invite binding, progress restore after restart, 409 error and polling stop passed (Telegram network stubbed)");
} finally {
  if (context) await context.close();
  await rm(profile, { recursive: true, force: true });
}
