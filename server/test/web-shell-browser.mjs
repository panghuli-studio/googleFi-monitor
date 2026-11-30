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
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("测试不应真实发送 Telegram"); } } });
const state = buildState(service);
let hangState = false;
const app = new Hono();
// Self-hosted mode is what /auth/status announces; the login endpoints stand in for the remote browser.
let selfHosted = false;
let signedIn = false;
let finished = 0;
app.get("/auth/status", (c) => selfHosted ? c.json({ authenticated: true }) : c.notFound());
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
  const context = await browser.newContext({ viewport, colorScheme, reducedMotion: "reduce" });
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

try {
  // 「一切正常」不能和故障提示同时出现：它过去只看用量是否接近限额
  {
    const { context, page } = await open("light");
    const original = structuredClone({ cards: state.cards, incidents: state.incidents, accounts: state.accounts });
    const status = page.getByRole("region", { name: "状态" });
    const show = async (patch) => {
      Object.assign(state, structuredClone(original), { cards: original.cards.map((c) => ({ ...c, status: "ok" })) }, patch);
      await page.goto(origin);
      await page.getByRole("heading", { level: 1, name: "概览" }).waitFor();
      await page.getByRole("button", { name: "添加另一个 Fi 账号" }).waitFor();
    };
    assert.ok(original.cards.length > 0 && original.accounts.length > 0, "用例需要已配置的账号和卡");
    await show({});
    await status.getByText("一切正常").waitFor();
    for (const [name, patch] of [
      ["有故障事件", { incidents: [{ key: "login:x", type: "login", scope: "x", openedAt: 0, title: "Google 登录失效", detail: "示例" }] }],
      ["账号登录失效", { accounts: original.accounts.map((a) => ({ ...a, loginOk: false })) }],
      ["卡读取失败", { cards: original.cards.map((c) => ({ ...c, status: "unavailable" })) }],
      ["还没有读数", { cards: original.cards.map((c) => ({ ...c, status: "no_data" })) }],
    ]) {
      await show(patch);
      assert.equal(await page.getByText("一切正常").count(), 0, `${name}时不能显示一切正常`);
    }
    Object.assign(state, original);
    await context.close();
  }
  // Self-hosted: first use offers the Google sign-in once, an expired login offers it again, and it finishes by itself
  {
    const { context, page } = await open("light");
    const original = structuredClone({ cards: state.cards, incidents: state.incidents, accounts: state.accounts });
    selfHosted = true;
    Object.assign(state, { accounts: [], cards: [], incidents: [] });
    await page.goto(origin);
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "登录 Google" }).waitFor();
    // The remote screen holds keyboard focus, so Escape goes to it; the cancel button is how the dialog is closed.
    await dialog.getByRole("button", { name: "取消" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.reload();
    await page.getByRole("button", { name: "登录 Google Fi" }).waitFor();
    assert.equal(await dialog.count(), 0, "关掉后本次不再自动弹");
    Object.assign(state, structuredClone(original), { incidents: [{ key: "login:x", type: "login", scope: "x", openedAt: 0, title: "Google 登录失效", detail: "示例" }] });
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "重新登录", exact: true }).waitFor();
    assert.equal(await dialog.count(), 0, "登录失效不自动弹窗");
    await page.getByRole("button", { name: "重新登录", exact: true }).click();
    await dialog.getByRole("heading", { name: "登录 Google" }).waitFor();
    assert.equal(finished, 0);
    signedIn = true;
    await dialog.waitFor({ state: "detached" });
    assert.equal(finished, 1, "检测到登录后只完成一次");
    selfHosted = false;
    signedIn = false;
    Object.assign(state, original);
    await context.close();
  }
  {
    const { context, page } = await open("dark");
    await page.goto(origin);
    await page.getByRole("heading", { level: 1, name: "概览" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), true, "默认跟随系统：系统深色时页面深色");
    assert.ok(await brightness(page, "body", "backgroundColor") < 60, "深色页面背景");
    await axe(page, "深色概览页无障碍检查");

    await page.getByRole("button", { name: "扫描卡片", exact: true }).click();
    const toast = page.locator("[data-sonner-toast]").first();
    await toast.getByText("扫描失败").waitFor();
    assert.ok(await brightness(page, "[data-sonner-toast]", "backgroundColor") < 100, "深色主题下 toast 不能是白底");
    assert.equal(await toast.getAttribute("data-styled"), "true");

    await page.getByRole("button", { name: "外观", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "浅色", exact: true }).click();
    await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
    assert.equal(await page.evaluate(() => localStorage.getItem("googlefi-theme")), "light");
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "概览" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), false, "选择保存在本地，刷新后仍为浅色");
    assert.ok(await brightness(page, "body", "backgroundColor") > 200, "浅色页面背景");
    await page.getByRole("button", { name: "扫描卡片", exact: true }).click();
    await page.locator("[data-sonner-toast]").first().getByText("扫描失败").waitFor();
    assert.ok(await brightness(page, "[data-sonner-toast]", "backgroundColor") > 200, "浅色主题下 toast 为浅色");
    await axe(page, "浅色概览页无障碍检查");
    await context.close();
  }

  {
    const { context, page } = await open("light", { width: 375, height: 812 });
    await page.goto(origin);
    await page.getByRole("tab", { name: /^概览/ }).waitFor();
    const stats = page.locator("section").filter({ has: page.getByRole("heading", { name: "用量统计", exact: true }) });
    await stats.waitFor();
    const accountSelect = stats.getByRole("combobox", { name: "账号", exact: true });
    assert.equal(await accountSelect.count(), 1, "只有一个账号时账号下拉也显示");
    assert.equal(await accountSelect.isDisabled(), true, "只有一个账号时账号下拉禁用");
    assert.equal(await stats.getByRole("combobox", { name: "卡", exact: true }).isEnabled(), true);
    for (const name of [/^概览/, /^联系人/, /^提醒记录/]) {
      await page.getByRole("tab", { name }).click();
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
    }
    await axe(page, "375px 无障碍检查");
    await context.close();
  }

  {
    const { context, page } = await open("light");
    await page.goto(origin);
    const tabs = page.getByRole("tab");
    await tabs.first().focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await tabs.nth(1).getAttribute("aria-selected"), "true", "方向键加回车可切换导航标签");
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
    await axe(page, "加载超时无障碍检查");
    hangState = false;
    await page.getByRole("button", { name: "重试", exact: true }).click();
    await page.getByRole("tab", { name: /^概览/ }).waitFor();
    await page.getByRole("button", { name: "重试", exact: true }).waitFor({ state: "detached" });
    await context.close();
  }
  console.log("网页外壳验证通过：跟随系统与本地保存、toast 主题、加载超时重试、375px、无障碍、导航键盘操作。");
} finally {
  await browser.close();
  for (const socket of sockets) socket.destroy();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
