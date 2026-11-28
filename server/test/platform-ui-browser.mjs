/* global console, document, innerWidth */
import assert from "node:assert/strict";
import process from "node:process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { chromium, firefox } from "playwright";
import { runAxe } from "./axe.mjs";
import { buildState } from "../src/api-core.ts";
import { Service } from "../src/service.ts";
import { configuredDb } from "./helpers.ts";

const dataDir = await mkdtemp(join(tmpdir(), "fi-platform-ui-"));
const db = configuredDb();
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("测试禁止真实发送消息"); } } });
const state = buildState(service);
const environment = { environment: "test", label: "测试环境", origin: "https://googlefi.tail000000.ts.net" };
const operator = { id: "operator", email: "operator@example.test", admin: true };
let status = { configured: false, authenticated: false, environment, turnstileSiteKey: null };
let entries = [{ email: operator.email, admin: true, source: "environment", createdAt: 1, nickname: "", tgId: "", tags: [] }, { email: "friend@example.test", admin: false, source: "database", createdAt: 2, nickname: "朋友", tgId: "200300400", tags: ["测试"] }];
let sessionSettings = { idleDays: 7, maxDays: 30 };
let bot = { mode: "official", configured: true, officialAvailable: true, officialBotUsername: "official_sample_bot", botUsername: "official_sample_bot" };
let businessReads = 0;
const app = new Hono();
app.get("/platform/status", (c) => c.json(status));
app.get("/platform/allowlist", (c) => c.json({ entries }));
app.post("/platform/allowlist", async (c) => { const { email, nickname = "", tgId = "", tags = [] } = await c.req.json(); entries.push({ email, admin: false, source: "database", createdAt: 3, nickname, tgId, tags }); return c.json({ ok: true }); });
app.patch("/platform/allowlist/:email", async (c) => { const body = await c.req.json(); entries = entries.map((e) => (e.email === c.req.param("email") ? { ...e, ...body } : e)); return c.json({ ok: true }); });
app.get("/platform/settings", (c) => c.json(sessionSettings));
app.put("/platform/settings", async (c) => { sessionSettings = await c.req.json(); return c.json(sessionSettings); });
app.delete("/platform/allowlist/:email", (c) => { entries = entries.filter((e) => e.email !== c.req.param("email")); return c.json({ ok: true }); });
app.get("/api/platform/bot", (c) => c.json(bot));
app.put("/api/platform/bot", async (c) => { const { mode } = await c.req.json(); bot = { ...bot, mode, botUsername: mode === "custom" ? "own_sample_bot" : "official_sample_bot" }; return c.json(bot); });
app.get("/api/state", (c) => { businessReads++; return c.json({ ...state, environment }); });
app.get("/api/hosting", (c) => c.json({ enabled: false }));
app.get("/api/*", (c) => c.json([]));
app.use("/*", serveStatic({ root: resolve("web/out") }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const output = resolve(".scratch/platform-ui");
await mkdir(output, { recursive: true });
try {
  for (const [name, engine] of [["chromium", chromium], ["firefox", firefox]]) {
    if (process.env.PLATFORM_BROWSER && process.env.PLATFORM_BROWSER !== name) continue;
    const browser = await engine.launch({ headless: true, ...(name === "chromium" ? { channel: "chromium" } : {}) });
    try {
      for (const colorScheme of ["light", "dark"]) for (const width of [375, 1280]) {
        const context = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme, reducedMotion: "reduce" });
        const page = await context.newPage();
        page.setDefaultTimeout(6000);
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        status = { configured: false, authenticated: false, environment, turnstileSiteKey: null };
        bot = { mode: "official", configured: true, officialAvailable: true, officialBotUsername: "official_sample_bot", botUsername: "official_sample_bot" };
        const before = businessReads;
        await page.goto(origin);
        await page.getByText("托管平台尚未配置", { exact: true }).waitFor();
        assert.equal(businessReads, before, "未登录时不读取业务数据");
        await runAxe(page, `${name} 未配置 ${colorScheme} ${width}`);
        await page.screenshot({ path: join(output, `${name}-unconfigured-${colorScheme}-${width}.png`) });
        status = { configured: true, authenticated: false, environment, turnstileSiteKey: "1x00000000000000000000AA" };
        await page.reload();
        const google = page.getByRole("button", { name: "使用 Google 登录", exact: true });
        await google.waitFor();
        assert.equal(await google.isEnabled(), true, "第一段只有 Google 按钮，不被验证码卡住");
        assert.equal(businessReads, before);
        await runAxe(page, `${name} 未登录 ${colorScheme} ${width}`);
        await google.click();
        await page.getByRole("heading", { name: "安全验证", exact: true }).waitFor();
        assert.equal(businessReads, before, "验证前不读取业务数据");
        status = { ...status, authenticated: true, user: operator };
        await page.goto(`${origin}/#admin`);
        await page.reload();
        const row = (text) => page.locator("li", { hasText: text }).first();
        await page.getByRole("region", { name: "白名单", exact: true }).waitFor();
        await row("friend@example.test").waitFor();
        await runAxe(page, `${name} 管理员 ${colorScheme} ${width}`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.screenshot({ path: join(output, `${name}-admin-${colorScheme}-${width}.png`), fullPage: true });
        // Axe分析和Firefox弹层交互使用独立文档；无axe对照确认两者共用文档会触发页面崩溃。
        await page.reload();
        await page.getByRole("region", { name: "白名单", exact: true }).waitFor();
        await page.getByRole("button", { name: "添加成员", exact: true }).click();
        await page.getByLabel("邮箱", { exact: true }).fill("new@example.test");
        await page.getByRole("button", { name: "保存", exact: true }).click();
        await row("new@example.test").waitFor();
        await row("new@example.test").getByRole("button", { name: "添加标签", exact: true }).click();
        await page.keyboard.type("家人");
        await page.keyboard.press("Enter");
        await page.keyboard.press("Escape");
        await row("new@example.test").getByRole("button", { name: "移除标签 家人", exact: true }).waitFor();
        assert.deepEqual(entries.find((e) => e.email === "new@example.test").tags, ["家人"], "行内添加的标签保存到服务端");
        await row("new@example.test").getByRole("button", { name: "移除标签 家人", exact: true }).click();
        await row("new@example.test").getByRole("button", { name: "移除标签 家人", exact: true }).waitFor({ state: "hidden" });
        assert.deepEqual(entries.find((e) => e.email === "new@example.test").tags, [], "行内移除的标签保存到服务端");
        await page.getByRole("button", { name: "移除 new@example.test", exact: true }).click();
        await page.getByRole("button", { name: "移除", exact: true }).click();
        await row("new@example.test").waitFor({ state: "hidden" });
        await page.goto(`${origin}/#admin-settings`);
        await page.reload();
        await page.getByRole("heading", { name: "登录", exact: true }).first().waitFor();
        await page.getByRole("button", { name: /^复制平台地址/ }).waitFor();
        status = { ...status, user: { id: "member", email: "member@example.test", admin: false } };
        await page.reload();
        await page.getByRole("switch", { name: "通知", exact: true }).click();
        await page.getByRole("dialog").getByRole("heading", { name: "开启通知", exact: true }).waitFor();
        assert.equal(await page.getByRole("heading", { name: "内测白名单", exact: true }).count(), 0);
        assert.deepEqual(errors, []);
        await context.close();
      }
      console.log(`${name} 平台界面：未配置、未登录、管理员和普通用户、两段式登录、白名单增删与行内标签、平台设置、375/1280深浅色通过`);
    } finally { await browser.close(); }
  }
} finally {
  service.stop(); db.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
}
