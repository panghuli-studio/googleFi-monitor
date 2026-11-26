/* global console, document, getComputedStyle, innerWidth, localStorage, structuredClone */
// 全局顶栏外观菜单、基本设置托管卡片、提醒条文案、登录与连接 Telegram 弹窗各状态（网页版，静态导出 + mock 接口）。
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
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

const dataDir = await mkdtemp(join(tmpdir(), "fi-shell-hosting-"));
const db = configuredDb();
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("测试不应真实发送 Telegram"); } } });
let state = buildState(service);
state.telegram = { ...state.telegram, enabled: true, configured: true, botUsername: "fixture_bot", error: null };
const main = () => state.contacts.find((c) => c.isMain);
main().connected = true;
state.lastSuccessAt = state.now - 120;
for (const a of state.accounts) a.loginOk = true;

let hosting = false;
const requests = [];
const app = new Hono();
app.get("/api/state", (c) => c.json(state));
app.get("/api/hosting", (c) => c.json({ enabled: hosting }));
app.put("/api/hosting", async (c) => {
  const body = await c.req.json();
  requests.push({ method: "PUT", path: "/api/hosting", body });
  hosting = body.enabled;
  return c.json({ enabled: hosting });
});
app.get("/api/telegram/relay/clients", (c) => c.json([{ id: "a", name: "插件 A", lastSyncedAt: 1 }, { id: "b", name: "插件 B", lastSyncedAt: 2 }]));
app.post("/api/contacts/main/invite", (c) => {
  requests.push({ method: "POST", path: c.req.path });
  return c.json({ contactKey: "admin", link: "https://t.me/fixture_bot?start=fixture", expiresAt: Math.floor(Date.now() / 1000) + 86400 });
});
app.post("/api/login/start", (c) => c.json({ wsPath: "/websockify" }));
app.post("/api/login/cancel", (c) => c.json({ ok: true }));
app.get("/api/*", (c) => c.json([]));
app.use("/*", serveStatic({ root: resolve("web/out") }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chromium", headless: true });
const output = resolve(".scratch/shell-hosting");
await mkdir(output, { recursive: true });
const open = async (colorScheme, viewport = { width: 1280, height: 900 }) => {
  const context = await browser.newContext({ viewport, colorScheme, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  return { context, page };
};
const settings = async (page) => {
  await page.goto(origin);
  await page.getByRole("tab", { name: /^基本设置/ }).click();
  await page.getByRole("heading", { level: 1, name: "基本设置" }).waitFor();
};
const noOverflow = (page) => page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
const switchOn = (page, value) => page.waitForFunction((v) => document.querySelector("[role=switch]")?.getAttribute("aria-checked") === v, value);

try {
  // 1. 顶栏外观菜单：所有页面可用，立即换主题并持久
  {
    const { context, page } = await open("light");
    await page.goto(origin);
    const header = page.locator("header").first();
    const trigger = header.getByRole("button", { name: "外观", exact: true });
    await trigger.waitFor();
    const box = await trigger.boundingBox();
    assert.ok(box && box.x + box.width / 2 > 1000, `外观按钮在顶栏右侧：x=${box?.x}`);
    await trigger.click();
    await page.getByRole("menuitemradio").first().waitFor();
    assert.deepEqual(await page.getByRole("menuitemradio").allTextContents(), ["跟随系统", "浅色", "深色"]);
    assert.equal(await page.getByRole("menuitemradio", { name: "跟随系统" }).getAttribute("aria-checked"), "true", "默认当前项为跟随系统");
    await page.getByRole("menuitemradio", { name: "深色" }).click();
    await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
    assert.equal(await page.evaluate(() => localStorage.getItem("googlefi-theme")), "dark");
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
    await header.getByRole("button", { name: "外观", exact: true }).click();
    assert.equal(await page.getByRole("menuitemradio", { name: "深色" }).getAttribute("aria-checked"), "true", "刷新后当前项仍为深色");
    await page.keyboard.press("Escape");
    for (const tab of [/^联系人/, /^提醒记录/, /^基本设置/]) {
      await page.getByRole("tab", { name: tab }).click();
      assert.equal(await header.getByRole("button", { name: "外观", exact: true }).count(), 1, "每个页面顶栏都有外观按钮");
    }
    await page.getByRole("heading", { level: 1, name: "基本设置" }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "外观", exact: true }).count(), 0, "基本设置没有外观卡片");
    assert.equal(await page.getByRole("combobox", { name: "颜色模式" }).count(), 0);
    await context.close();
  }

  // 2. 托管卡片：关闭只有开关，开启调用 /api/hosting 并显示三项状态
  for (const scheme of ["light", "dark"]) {
    const { context, page } = await open(scheme);
    hosting = false;
    requests.length = 0;
    await settings(page);
    const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "托管", exact: true }) });
    const toggle = card.getByRole("switch", { name: "托管" });
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute("aria-checked"), "false", "默认关闭");
    assert.equal(await card.getByRole("button", { name: /Google 登录/ }).count(), 0, "关闭时没有状态行");
    const headings = await page.getByRole("tabpanel").getByRole("heading", { level: 2 }).allTextContents();
    assert.deepEqual(headings.slice(0, 3), ["托管", "告警设置", "流量更新间隔"], "三张卡的顺序");
    await page.screenshot({ path: join(output, `hosting-off-${scheme}.png`), fullPage: true });
    await toggle.click();
    await switchOn(page, "true");
    assert.deepEqual(requests.filter((r) => r.method === "PUT"), [{ method: "PUT", path: "/api/hosting", body: { enabled: true } }]);
    const shield = card.getByRole("button", { name: /Google 登录/ });
    await shield.waitFor();
    assert.match(await shield.getAttribute("aria-label"), /已登录/);
    await card.getByRole("img", { name: /最近采集成功.*2 分钟前/ }).waitFor();
    await card.getByRole("img", { name: /已配对插件 2 个/ }).waitFor();
    assert.equal((await card.getByRole("img", { name: /已配对插件/ }).textContent()).trim(), "2");
    await page.screenshot({ path: join(output, `hosting-on-${scheme}.png`), fullPage: true });
    if (scheme === "light") await runAxe(page, "托管开启无障碍检查");
    await page.reload();
    await page.getByRole("tab", { name: /^基本设置/ }).click();
    await page.getByRole("switch", { name: "托管" }).waitFor();
    assert.equal(await page.getByRole("switch", { name: "托管" }).getAttribute("aria-checked"), "true", "刷新后状态来自服务端");
    // 登录失效：盾牌变红，点击打开登录弹窗
    state = structuredClone(state);
    state.accounts[0].loginOk = false;
    await page.reload();
    await page.getByRole("tab", { name: /^基本设置/ }).click();
    await page.getByRole("button", { name: /Google 登录.*失效/ }).click();
    await page.getByRole("dialog").getByRole("heading", { name: "登录 Google", exact: true }).waitFor();
    state.accounts[0].loginOk = true;
    await context.close();
    const second = await open(scheme);
    await settings(second.page);
    await second.page.getByRole("switch", { name: "托管" }).click();
    await switchOn(second.page, "false");
    assert.deepEqual(requests.at(-1).body, { enabled: false });
    assert.equal(await second.page.getByRole("img", { name: /已配对插件/ }).count(), 0, "关闭后状态行消失");
    await second.context.close();
  }

  // 3. 375px：顶栏外观按钮与托管卡片不溢出
  {
    const { context, page } = await open("light", { width: 375, height: 812 });
    hosting = true;
    await settings(page);
    await page.locator("header").first().getByRole("button", { name: "外观", exact: true }).waitFor();
    await noOverflow(page);
    await page.screenshot({ path: join(output, "settings-375.png"), fullPage: true });
    await runAxe(page, "375px 托管无障碍检查");
    await context.close();
  }

  // 4. 提醒条文案
  {
    const { context, page } = await open("light");
    state = structuredClone(state);
    const card = state.cards.find((c) => c.role === "data_only");
    card.contact = null;
    card.alertsEnabled = true;
    await page.goto(origin);
    await page.getByText("1 张卡联系人未知", { exact: true }).waitFor();
    assert.equal(await page.getByText(/提醒发不出去/).count(), 0, "后果文案不在条上");
    await page.getByText("1 张卡联系人未知", { exact: true }).focus();
    await page.getByText("提醒发不出去", { exact: true }).waitFor();
    await context.close();
  }

  // 5. 登录 Google 弹窗：只有标题、画面和取消与完成两个图标按钮
  {
    const { context, page } = await open("light");
    await page.goto(origin);
    await page.getByRole("button", { name: "添加另一个 Fi 账号", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "登录 Google", exact: true }).waitFor();
    assert.equal(await dialog.locator("[data-slot=dialog-description]").count(), 0, "没有说明文字");
    assert.equal(await dialog.getByText(/像平时一样登录/).count(), 0);
    for (const name of ["取消", "登录完成"]) assert.equal((await dialog.getByRole("button", { name, exact: true }).textContent()).trim(), "", "按钮只有图标");
    assert.equal(await dialog.getByRole("textbox").count(), 0, "默认没有输入框");
    await dialog.getByRole("button", { name: "输入文字", exact: true }).click();
    await dialog.getByRole("textbox", { name: "要输入到远程浏览器的文字" }).waitFor();
    await page.screenshot({ path: join(output, "login-dialog.png") });
    await runAxe(page, "登录弹窗无障碍检查");
    await context.close();
  }

  // 6. 连接 Telegram 弹窗各状态
  const tgDialog = async (page) => {
    await settings(page);
    await page.getByRole("button", { name: /(^|，)连接设置$/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "连接 Telegram", exact: true }).waitFor();
    return dialog;
  };
  {
    const { context, page } = await open("light");
    state = structuredClone(state);
    state.telegram.configured = false;
    state.telegram.botUsername = null;
    main().connected = false;
    const dialog = await tgDialog(page);
    await dialog.getByRole("button", { name: "粘贴 token", exact: true }).waitFor();
    await dialog.getByRole("link", { name: /BotFather/ }).waitFor();
    assert.equal(await dialog.locator("p").count(), 1, "只有一行小字");
    await page.screenshot({ path: join(output, "tg-token.png") });
    await runAxe(page, "Telegram 未配对弹窗无障碍检查");
    await context.close();
  }
  {
    const { context, page } = await open("light");
    state = structuredClone(state);
    state.telegram.configured = true;
    state.telegram.botUsername = "fixture_bot";
    main().connected = false;
    main().invitePending = true;
    const dialog = await tgDialog(page);
    await dialog.getByRole("button", { name: "前往 Telegram 确认", exact: true }).click();
    await dialog.getByRole("button", { name: "复制链接", exact: true }).waitFor();
    await dialog.getByRole("button", { name: "重新生成链接", exact: true }).waitFor();
    assert.equal(await dialog.getByText("点“开始”", { exact: true }).count(), 1);
    assert.equal(await dialog.locator("p").count(), 1);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(output, "tg-pending.png") });
    await runAxe(page, "Telegram 待确认弹窗无障碍检查");
    await context.close();
  }
  {
    const { context, page } = await open("dark");
    state = structuredClone(state);
    main().connected = true;
    main().invitePending = false;
    const dialog = await tgDialog(page);
    await dialog.getByText("@fixture_bot", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "发送测试消息", exact: true }).waitFor();
    await dialog.getByRole("button", { name: "更换机器人", exact: true }).waitFor();
    assert.equal(await dialog.locator("p").count(), 1);
    await page.screenshot({ path: join(output, "tg-connected-dark.png") });
    await context.close();
  }
  // 7. 页标题只作文档结构：每页恰有一个视觉隐藏的 h1，可见区没有与导航标签重复的标题，内容区顶部不留标题占位
  for (const [width, height] of [[1280, 900], [375, 812]]) {
    const { context, page } = await open("light", { width, height });
    hosting = true;
    state = structuredClone(state);
    for (const a of state.accounts) a.loginOk = true;
    await page.goto(origin);
    for (const label of ["概览", "联系人", "提醒记录", "基本设置"]) {
      await page.getByRole("tab", { name: new RegExp(`^${label}`) }).click();
      await page.getByRole("tabpanel", { name: label, exact: true }).waitFor();
      await page.waitForFunction(() => !document.querySelector("main [role=tabpanel][inert]"));
      const info = await page.evaluate((label) => {
        const h1s = [...document.querySelectorAll("h1")];
        const box = h1s[0]?.getBoundingClientRect();
        const visibleSame = [...document.querySelectorAll("main *")].filter((el) => el.tagName !== "H1" && el.children.length === 0 && el.textContent.trim() === label && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
        const main = document.querySelector("main");
        const panel = document.querySelector("main [role=tabpanel]:not([inert])");
        const first = [...panel.querySelectorAll("*")].find((el) => el.getBoundingClientRect().height > 0);
        return { count: h1s.length, text: h1s[0]?.textContent, w: box?.width, h: box?.height, same: visibleSame.length, gap: Math.round(first.getBoundingClientRect().top - main.getBoundingClientRect().top - parseFloat(getComputedStyle(main).paddingTop)) };
      }, label);
      assert.equal(info.count, 1, `${label}（${width}px）恰有一个 h1`);
      assert.equal(info.text, label, `${label}：h1 文字就是页名`);
      assert.ok(info.w <= 1 && info.h <= 1, `${label}（${width}px）h1 视觉隐藏：${info.w}x${info.h}`);
      assert.equal(info.same, 0, `${label}（${width}px）可见区没有与导航标签重复的文字`);
      assert.ok(info.gap <= 4, `${label}（${width}px）内容区顶部没有标题占位：${info.gap}px`);
      await runAxe(page, `${label} ${width}px h1 无障碍检查`);
    }
    await context.close();
  }
  console.log("外壳与托管验证通过：顶栏外观菜单与持久、基本设置无外观卡片、托管开关与状态行、提醒条文案、登录与 Telegram 弹窗各状态、375px 与无障碍。");
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
