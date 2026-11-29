/* global console, document, getComputedStyle, innerWidth, localStorage, location, structuredClone */
// Web shell checks on the static export: theme follows system and persists, toast follows the theme, a stuck load times out with a retry, 375px, axe, keyboard nav.
import assert from "node:assert/strict";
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
app.get("/api/state", async (c) => {
  if (hangState) await new Promise(() => {});
  return c.json(state);
});
app.post("/api/scan", (c) => c.json({ error: "扫描失败" }, 500));
app.get("/api/*", (c) => c.json([]));
app.use("/*", serveStatic({ root: resolve("web/out") }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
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
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
