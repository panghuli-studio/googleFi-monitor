/* global console, document, getComputedStyle, innerWidth, localStorage, structuredClone */
// Web build (static export + mocked API): the top-bar appearance menu, the hosting switch in the overview toolbar,
// alert strip copy, the sign-in dialog, the notification dialogs opened from the switch and the bot chip, and page titles.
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
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("test must not send real Telegram messages"); } } });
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
let clients = [{ id: "a", name: "插件 A", lastSyncedAt: 1 }, { id: "b", name: "插件 B", lastSyncedAt: 2 }];
app.get("/api/telegram/relay/clients", (c) => c.json(clients));
app.delete("/api/telegram/relay/clients/:id", (c) => {
  requests.push({ method: "DELETE", path: c.req.path });
  clients = clients.filter((x) => x.id !== c.req.param("id"));
  return c.json({ ok: true });
});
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
  const context = await browser.newContext({ locale: "zh-CN", viewport, colorScheme, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  return { context, page };
};
const noOverflow = (page) => page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
const overview = async (page) => {
  await page.goto(origin);
  await page.getByRole("tab", { name: /^概览/ }).waitFor();
};

try {
  // 1. Top-bar appearance menu: on the right of the top bar on every page, switches the theme at once and persists
  {
    const { context, page } = await open("light");
    await overview(page);
    const header = page.locator("header").first();
    const trigger = header.getByRole("button", { name: "外观", exact: true });
    await trigger.waitFor();
    const box = await trigger.boundingBox();
    assert.ok(box && box.x + box.width / 2 > 1000, `appearance button is on the right of the top bar: x=${box?.x}`);
    await trigger.click();
    await page.getByRole("menuitemradio").first().waitFor();
    assert.deepEqual(await page.getByRole("menuitemradio").allTextContents(), ["跟随系统", "浅色", "深色"]);
    assert.equal(await page.getByRole("menuitemradio", { name: "跟随系统" }).getAttribute("aria-checked"), "true", "system is the default selection");
    await page.getByRole("menuitemradio", { name: "深色" }).click();
    await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
    assert.equal(await page.evaluate(() => localStorage.getItem("googlefi-theme")), "dark");
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
    await header.getByRole("button", { name: "外观", exact: true }).click();
    assert.equal(await page.getByRole("menuitemradio", { name: "深色" }).getAttribute("aria-checked"), "true", "dark is still selected after reload");
    await page.keyboard.press("Escape");
    for (const tab of [/^联系人/, /^提醒记录/, /^常见问题/]) {
      await page.getByRole("tab", { name: tab }).click();
      assert.equal(await header.getByRole("button", { name: "外观", exact: true }).count(), 1, "every page's top bar has the appearance button");
    }
    assert.equal(await page.getByRole("combobox", { name: "颜色模式" }).count(), 0, "no separate appearance control in the content");
    await context.close();
  }

  // 2. Hosting switch in the overview toolbar: off shows this server's address to enter in the extension (turning it on
  //    happens by approving an extension); on lists the connected extensions, each can be disconnected, and turning off asks first
  for (const scheme of ["light", "dark"]) {
    const { context, page } = await open(scheme);
    hosting = false;
    clients = [{ id: "a", name: "插件 A", lastSyncedAt: 1 }, { id: "b", name: "插件 B", lastSyncedAt: 2 }];
    requests.length = 0;
    await overview(page);
    const toggle = page.getByRole("switch", { name: "托管", exact: true });
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute("aria-checked"), "false", "off by default");
    await toggle.click();
    let dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "开启托管", exact: true }).waitFor();
    assert.equal(await dialog.getByRole("textbox", { name: "服务器地址" }).inputValue(), origin, "shows this server's own address");
    await dialog.getByRole("button", { name: "复制地址", exact: true }).waitFor();
    await page.screenshot({ path: join(output, `hosting-off-${scheme}.png`) });
    if (scheme === "light") await runAxe(page, "hosting off dialog accessibility check");
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(requests.filter((r) => r.method === "PUT"), [], "the switch alone never turns hosting on");

    hosting = true;
    await overview(page);
    await page.getByRole("switch", { name: "托管", exact: true }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll("[role=switch]")].find((el) => el.getAttribute("aria-label") === "托管")?.getAttribute("aria-checked") === "true");
    await page.getByRole("switch", { name: "托管", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "关闭托管？", exact: true }).waitFor();
    await dialog.getByText("插件 A", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "断开连接 插件 A", exact: true }).click();
    await dialog.getByText("插件 A", { exact: true }).waitFor({ state: "detached" });
    assert.deepEqual(requests.filter((r) => r.method === "DELETE"), [{ method: "DELETE", path: "/api/telegram/relay/clients/a" }]);
    await dialog.getByText("插件 B", { exact: true }).waitFor();
    await page.screenshot({ path: join(output, `hosting-on-${scheme}.png`) });
    await dialog.getByRole("button", { name: "关闭托管", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(requests.filter((r) => r.method === "PUT"), [{ method: "PUT", path: "/api/hosting", body: { enabled: false } }]);
    await page.waitForFunction(() => [...document.querySelectorAll("[role=switch]")].find((el) => el.getAttribute("aria-label") === "托管")?.getAttribute("aria-checked") === "false");
    await context.close();
  }

  // 3. 375px: top bar and overview toolbar do not overflow
  {
    const { context, page } = await open("light", { width: 375, height: 812 });
    hosting = true;
    await overview(page);
    await page.locator("header").first().getByRole("button", { name: "外观", exact: true }).waitFor();
    await page.getByRole("switch", { name: "托管", exact: true }).waitFor();
    await noOverflow(page);
    await page.screenshot({ path: join(output, "overview-375.png"), fullPage: true });
    await runAxe(page, "375px overview accessibility check");
    await context.close();
  }

  // 4. Alert strip copy: the count is on the strip, the consequence only in its tip
  {
    const { context, page } = await open("light");
    state = structuredClone(state);
    const card = state.cards.find((c) => c.role === "data_only");
    card.contact = null;
    card.alertsEnabled = true;
    await overview(page);
    await page.getByText("1 张卡联系人未知", { exact: true }).waitFor();
    assert.equal(await page.getByText(/提醒发不出去/).count(), 0, "consequence copy is not on the strip");
    await page.getByText("1 张卡联系人未知", { exact: true }).focus();
    await page.getByText("提醒发不出去", { exact: true }).waitFor();
    await context.close();
  }

  // 5. Google sign-in dialog from 「添加 Fi 账号」: only the title, the screen, and the Cancel and Done icon buttons
  {
    const { context, page } = await open("light");
    await overview(page);
    await page.getByRole("button", { name: "添加 Fi 账号", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "登录 Google", exact: true }).waitFor();
    assert.equal(await dialog.locator("[data-slot=dialog-description]").count(), 0, "no description text");
    for (const name of ["取消", "登录完成"]) assert.equal((await dialog.getByRole("button", { name, exact: true }).textContent()).trim(), "", "buttons are icon-only");
    assert.equal(await dialog.getByRole("textbox").count(), 0, "no separate input; paste straight into the screen");
    await page.screenshot({ path: join(output, "login-dialog.png") });
    await runAxe(page, "login dialog accessibility check");
    await context.close();
  }

  // 6. Notification dialogs: turning notifications on asks for a bot token; the bot chip opens the Telegram connect states
  {
    const { context, page } = await open("light");
    state = structuredClone(state);
    state.telegram = { ...state.telegram, configured: false, botUsername: null };
    main().connected = false;
    await overview(page);
    const toggle = page.getByRole("switch", { name: "通知", exact: true });
    assert.equal(await toggle.getAttribute("aria-checked"), "false", "off without a bot");
    await toggle.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "开启通知", exact: true }).waitFor();
    await dialog.getByLabel("机器人 token").waitFor();
    await dialog.getByRole("link", { name: /BotFather/ }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "开启", exact: true }).isDisabled(), true, "nothing to save without a token");
    await page.screenshot({ path: join(output, "notify-on.png") });
    await runAxe(page, "notifications on dialog accessibility check");
    await context.close();
  }
  {
    const { context, page } = await open("light");
    state = structuredClone(state);
    state.telegram = { ...state.telegram, configured: true, botUsername: "fixture_bot", error: null };
    main().connected = false;
    main().invitePending = true;
    requests.length = 0;
    await overview(page);
    await page.getByRole("button", { name: "@fixture_bot", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "通知设置", exact: true }).waitFor();
    await dialog.getByRole("button", { name: "前往 Telegram 确认", exact: true }).click();
    await dialog.getByRole("button", { name: "复制链接", exact: true }).waitFor();
    await dialog.getByRole("button", { name: "重新生成链接", exact: true }).waitFor();
    assert.equal(await dialog.getByText("点“开始”", { exact: true }).count(), 1);
    assert.deepEqual(requests.filter((r) => r.method === "POST"), [{ method: "POST", path: "/api/contacts/main/invite" }]);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(output, "tg-pending.png") });
    await runAxe(page, "Telegram pending dialog accessibility check");
    await context.close();
  }
  {
    // Connected but the last send failed: the chip opens the settings instead of sending a test
    const { context, page } = await open("dark");
    state = structuredClone(state);
    state.telegram = { ...state.telegram, configured: true, botUsername: "fixture_bot", error: "Telegram 连不上" };
    main().connected = true;
    main().invitePending = false;
    await overview(page);
    await page.getByRole("button", { name: "@fixture_bot", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("@fixture_bot", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "发送测试消息", exact: true }).waitFor();
    await dialog.getByRole("button", { name: "更换机器人", exact: true }).waitFor();
    await page.screenshot({ path: join(output, "tg-connected-dark.png") });
    await context.close();
  }
  // 7. Page titles are document structure only: exactly one visually hidden h1 per page, no visible heading repeating the nav label,
  //    no title placeholder at the top of the content (FAQ is left out: its 「常见问题」 section heading matches the mockup)
  for (const [width, height] of [[1280, 900], [375, 812]]) {
    const { context, page } = await open("light", { width, height });
    hosting = true;
    state = structuredClone(state);
    state.telegram = { ...state.telegram, error: null };
    for (const a of state.accounts) a.loginOk = true;
    await overview(page);
    for (const label of ["概览", "联系人", "提醒记录"]) {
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
      assert.equal(info.count, 1, `${label} (${width}px) has exactly one h1`);
      assert.equal(info.text, label, `${label}: h1 text is the page name`);
      assert.ok(info.w <= 1 && info.h <= 1, `${label} (${width}px) h1 is visually hidden: ${info.w}x${info.h}`);
      assert.equal(info.same, 0, `${label} (${width}px) no visible text repeats the nav label`);
      assert.ok(info.gap <= 4, `${label} (${width}px) no title placeholder at the top of the content: ${info.gap}px`);
      await runAxe(page, `${label} ${width}px h1 accessibility check`);
    }
    await context.close();
  }
  console.log("Shell and hosting passed: top-bar appearance menu and persistence, toolbar hosting switch and its dialogs, alert strip copy, sign-in dialog, notification and Telegram dialog states, page titles, 375px and accessibility.");
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
