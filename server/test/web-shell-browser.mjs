/* global console, document, getComputedStyle, innerWidth, localStorage, location, sessionStorage, structuredClone */
// Web shell checks on the static export: theme follows system and persists, toast follows the theme, a stuck load times out with a retry, 375px, axe, keyboard nav.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { chromium } from "playwright";
import { runAxe } from "./axe.mjs";
import { buildState } from "../src/api-core.ts";
import { Service } from "../src/service.ts";
import { configuredDb } from "./helpers.ts";

const dataDir = await mkdtemp(join(tmpdir(), "fi-web-shell-"));
const db = configuredDb();
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("test must not send real Telegram messages"); } } });
const state = buildState(service);
let hangState = false;
const app = new Hono();
// The login endpoints stand in for the remote browser.
let signedIn = false;
let finished = 0;
app.get("/auth/status", (c) => c.json({ authenticated: true }));
app.post("/api/login/start", (c) => c.json({ id: "x", wsPath: "/api/login/vnc" }));
app.post("/api/login/cancel", (c) => c.json({ ok: true }));
app.post("/api/login/finish", (c) => { finished++; return c.json({ ok: true }); });
app.get("/api/login/status", (c) => c.json({ signedIn }));
app.post("/api/collect", (c) => c.json({ ok: true, cards: 4 }));
app.get("/api/state", async (c) => {
  if (hangState) await new Promise(() => {});
  return c.json(state);
});
app.post("/api/scan", (c) => c.json({ error: "扫描失败" }, 500));
app.get("/api/*", (c) => c.json([]));
app.use("/*", serveStatic({ root: resolve("web/out") }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
// Accept the remote-screen socket and leave it open, so the sign-in dialog stays ready without a VNC server.
const sockets = new Set();
server.on("upgrade", (req, socket) => {
  const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  sockets.add(socket);
  socket.on("error", () => {});
});
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chromium", headless: true });
const axe = (page, label) => runAxe(page, label);
const open = async (colorScheme, viewport = { width: 1280, height: 900 }) => {
  const context = await browser.newContext({ locale: "zh-CN", viewport, colorScheme, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  return { context, page };
};
const brightness = async (page, selector, prop) => {
  const value = await page.evaluate(([s, p]) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    canvas.fillStyle = getComputedStyle(document.querySelector(s))[p];
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
    return (r + g + b) / 3;
  }, [selector, prop]);
  return value;
};

const scanNow = (page) => page.getByRole("button", { name: /^扫描 .* 张卡$/ }).first().click();

try {
  // "All good" must never show next to a fault: it used to only check whether usage was near the limit.
  {
    const { context, page } = await open("light");
    const original = structuredClone({ cards: state.cards, incidents: state.incidents, accounts: state.accounts });
    const status = page.getByRole("region", { name: "状态" });
    const show = async (patch) => {
      Object.assign(state, structuredClone(original), { cards: original.cards.map((c) => ({ ...c, status: "ok" })) }, patch);
      await page.goto(origin);
      await page.getByRole("heading", { level: 1, name: "概览" }).waitFor();
      await page.getByRole("button", { name: "添加 Fi 账号" }).waitFor();
    };
    assert.ok(original.cards.length > 0 && original.accounts.length > 0, "case needs a configured account and cards");
    await show({});
    await status.getByText("一切正常").waitFor();
    for (const [name, patch] of [
      ["open incident", { incidents: [{ key: "login:x", type: "login", scope: "x", openedAt: 0, title: "Google 登录失效", detail: "示例" }] }],
      ["account login expired", { accounts: original.accounts.map((a) => ({ ...a, loginOk: false })) }],
      ["card read failed", { cards: original.cards.map((c) => ({ ...c, status: "unavailable" })) }],
      ["no reading yet", { cards: original.cards.map((c) => ({ ...c, status: "no_data" })) }],
    ]) {
      await show(patch);
      assert.equal(await page.getByText("一切正常").count(), 0, `${name}: must not show all good`);
    }
    Object.assign(state, original);
    await context.close();
  }
  // First use offers the Google sign-in once, an expired login offers it again, and it finishes by itself
  {
    const { context, page } = await open("light");
    const original = structuredClone({ cards: state.cards, incidents: state.incidents, accounts: state.accounts });
    Object.assign(state, { accounts: [], cards: [], incidents: [] });
    await page.goto(origin);
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "登录 Google" }).waitFor();
    // The remote screen holds keyboard focus, so Escape goes to it; the cancel button is how the dialog is closed.
    await dialog.getByRole("button", { name: "取消" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.reload();
    await page.getByRole("button", { name: "登录 Google Fi" }).waitFor();
    assert.equal(await dialog.count(), 0, "after closing, it does not pop up again this session");
    Object.assign(state, structuredClone(original), { incidents: [{ key: "login:x", type: "login", scope: "x", openedAt: 0, title: "Google 登录失效", detail: "示例" }] });
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "重新登录", exact: true }).waitFor();
    assert.equal(await dialog.count(), 0, "expired login does not open the dialog by itself");
    await page.getByRole("button", { name: "重新登录", exact: true }).click();
    await dialog.getByRole("heading", { name: "登录 Google" }).waitFor();
    assert.equal(finished, 0);
    signedIn = true;
    await dialog.waitFor({ state: "detached" });
    assert.equal(finished, 1, "finishes only once after the login is detected");
    signedIn = false;
    Object.assign(state, original);
    await context.close();
  }
  {
    const { context, page } = await open("dark");
    await page.goto(origin);
    await page.getByRole("heading", { level: 1, name: "概览" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), true, "follows the system by default: dark system means dark page");
    assert.ok(await brightness(page, "body", "backgroundColor") < 60, "dark page background");
    await axe(page, "dark overview accessibility check");

    await scanNow(page);
    const toast = page.locator("[data-sonner-toast]").first();
    await toast.getByText("扫描失败").waitFor();
    assert.ok(await brightness(page, "[data-sonner-toast]", "backgroundColor") < 100, "toast must not be white in the dark theme");
    assert.equal(await toast.getAttribute("data-styled"), "true");

    await page.getByRole("button", { name: "外观", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "浅色", exact: true }).click();
    await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
    assert.equal(await page.evaluate(() => localStorage.getItem("googlefi-theme")), "light");
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "概览" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), false, "choice is stored locally, still light after reload");
    assert.ok(await brightness(page, "body", "backgroundColor") > 200, "light page background");
    await scanNow(page);
    await page.locator("[data-sonner-toast]").first().getByText("扫描失败").waitFor();
    assert.ok(await brightness(page, "[data-sonner-toast]", "backgroundColor") > 200, "toast is light in the light theme");
    await axe(page, "light overview accessibility check");
    await context.close();
  }

  {
    const { context, page } = await open("light", { width: 375, height: 812 });
    await page.goto(origin);
    await page.getByRole("tab", { name: /^概览/ }).waitFor();
    const stats = page.locator("section").filter({ has: page.getByRole("heading", { name: "用量统计", exact: true }) });
    await stats.waitFor();
    const accountSelect = stats.getByRole("combobox", { name: "账号", exact: true });
    assert.equal(await accountSelect.count(), 1, "account select shows even with a single account");
    assert.equal(await accountSelect.isDisabled(), true, "account select is disabled with a single account");
    assert.equal(await stats.getByRole("combobox", { name: "卡", exact: true }).isEnabled(), true);
    const overlap = await page.evaluate(() => {
      const header = document.querySelector("header");
      const firstButton = header.querySelector("button").getBoundingClientRect().left;
      return Math.max(...[...header.querySelector("div").children].map((el) => el.getBoundingClientRect().right)) - firstButton;
    });
    assert.ok(overlap <= 0, `the product name and version must not run under the header buttons at 375px (overlap ${overlap}px)`);
    for (const name of [/^概览/, /^联系人/, /^提醒记录/]) {
      await page.getByRole("tab", { name }).click();
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
    }
    await axe(page, "375px accessibility check");
    await context.close();
  }

  {
    const { context, page } = await open("light");
    await page.goto(origin);
    const tabs = page.getByRole("tab");
    await tabs.first().focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await tabs.nth(1).getAttribute("aria-selected"), "true", "arrow keys plus Enter switch nav tabs");
    assert.equal(await page.evaluate(() => location.hash), "#contacts");
    await context.close();
  }

  {
    const { context, page } = await open("light");
    hangState = true;
    await page.goto(origin);
    await page.getByRole("status").getByText("正在加载").waitFor({ state: "attached" });
    await page.getByRole("button", { name: "重试", exact: true }).waitFor({ timeout: 20_000 });
    await page.getByText("加载超时").waitFor();
    await axe(page, "load timeout accessibility check");
    hangState = false;
    await page.getByRole("button", { name: "重试", exact: true }).click();
    await page.getByRole("tab", { name: /^概览/ }).waitFor();
    await page.getByRole("button", { name: "重试", exact: true }).waitFor({ state: "detached" });
    await context.close();
  }
  console.log("Web shell passed: follow system and local save, toast theme, load timeout retry, 375px, accessibility, keyboard nav.");
} finally {
  await browser.close();
  for (const socket of sockets) socket.destroy();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
