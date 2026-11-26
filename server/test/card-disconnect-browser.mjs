/* global document, console */
// 副卡断开的网页界面：确认框、取消不发请求、确认后调用、断开中、已断开、失败与结果未知；全程不得访问 fi.google.com。
import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mock } from "node:test";
import { URL } from "node:url";
import { serve } from "@hono/node-server";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { createApp } from "../src/api.ts";
import { MockClient, UnavailableClient } from "../src/card-actions.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { setSetting } from "../src/store.ts";
import { configuredDb, CYCLE_START, fakeFetcher, FIXTURE, variant } from "./helpers.ts";

mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
const DISCONNECTED = variant((t) => t.replace('"Active"', '"Inactive"'));
const output = resolve(".scratch/card-disconnect");
await mkdir(output, { recursive: true });

async function start(client, { enabled, pages }) {
  const db = configuredDb();
  const svc = new Service({ db, dataDir: await mkdtemp(join(tmpdir(), "fi-card-disconnect-")), fetcher: fakeFetcher(pages), sender: { async send() { assert.fail("测试不应真实发送 Telegram"); } }, telegram: false, cardActions: client });
  if (enabled) setSetting(db, "card_disconnect_enabled", "1");
  await svc.collectNow();
  const app = createApp(svc, svc.login, createMetrics(db), resolve("web/out"));
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  await new Promise((r) => server.once("listening", r));
  return { svc, db, server, origin: `http://127.0.0.1:${server.address().port}` };
}

const browser = await chromium.launch({ channel: "chromium", headless: true });
const external = [];
async function open(env, { colorScheme = "light", viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, colorScheme, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const calls = [];
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => { if (r.url().endsWith("/disconnect")) calls.push({ url: r.url(), body: r.postDataJSON() }); });
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === env.origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto(env.origin);
  await page.getByRole("button", { name: "断开 Data SIM B" }).waitFor();
  return { context, page, calls, errors };
}
const toast = (page) => page.locator("[data-sonner-toast]").first();
const axe = async (page, label) => {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  assert.deepEqual(result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })), [], label);
};

try {
  {
    const env = await start(new UnavailableClient(), { enabled: false, pages: [FIXTURE] });
    const { context, page, calls } = await open(env);
    assert.equal(await page.getByRole("button", { name: /^断开 / }).count(), 3, "三张副卡各有一个插头，主卡没有");
    assert.equal(await page.getByRole("button", { name: "断开 Main Phone" }).count(), 0, "主卡行没有插头");
    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    await toast(page).getByText("功能未接入").waitFor();
    assert.equal(await page.getByRole("alertdialog").count(), 0, "未接入时不弹确认框");
    assert.equal(calls.length, 0, "未接入时不发请求");
    await page.getByRole("tab", { name: /^基本设置/ }).click();
    assert.equal(await page.getByText("副卡断开", { exact: true }).count(), 0, "未接入时设置里没有总开关");
    await context.close();
    env.server.close(); env.svc.stop();
  }
  {
    const env = await start(new MockClient("success"), { enabled: false, pages: [FIXTURE] });
    const { context, page, calls } = await open(env);
    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    await toast(page).getByText("断开功能未开启").waitFor();
    assert.equal(calls.length, 0);
    await page.getByRole("tab", { name: /^基本设置/ }).click();
    const sw = page.getByRole("switch", { name: "副卡断开" });
    assert.equal(await sw.getAttribute("aria-checked"), "false", "总开关默认关");
    await sw.click();
    await page.getByRole("switch", { name: "副卡断开", checked: true }).waitFor();
    await context.close();
    env.server.close(); env.svc.stop();
  }
  {
    const client = new MockClient("success", 600);
    const env = await start(client, { enabled: true, pages: [FIXTURE, FIXTURE, DISCONNECTED] });
    const { context, page, calls, errors } = await open(env);
    await axe(page, "概览无障碍检查");
    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByText("断开 Data SIM A？").waitFor();
    assert.equal(await dialog.getByRole("button", { name: "取消" }).evaluate((el) => document.activeElement === el), true, "确认框默认聚焦取消");
    await page.screenshot({ path: join(output, "confirm-1280-light.png") });
    await dialog.getByRole("button", { name: "取消" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(calls.length, 0, "取消不发请求");
    assert.equal(client.calls.length, 0);

    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    await dialog.getByRole("button", { name: "确认断开" }).click();
    const busy = page.getByRole("button", { name: "断开 Data SIM A" });
    await page.waitForFunction(() => document.querySelector('[aria-label="断开 Data SIM A"]')?.getAttribute("aria-busy") === "true");
    assert.equal(await busy.isDisabled(), true, "断开中不可再点");
    await page.screenshot({ path: join(output, "busy-1280-light.png") });
    await toast(page).getByText("已断开 Data SIM A").waitFor();
    await page.getByRole("img", { name: "Data SIM A 已断开" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "断开 Data SIM A" }).count(), 0, "已断开后没有可点的插头，也没有恢复");
    assert.equal(await page.getByRole("button", { name: /恢复|连接 副卡/ }).count(), 0);
    assert.deepEqual(calls.map((c) => c.body), [{ confirm: true }]);
    assert.equal(client.calls.length, 1);
    assert.equal(await page.getByRole("button", { name: "断开 Data SIM B" }).count(), 1, "其他副卡不受影响");
    const doneBox = await page.getByRole("img", { name: "Data SIM A 已断开" }).boundingBox();
    const plugBox = await page.getByRole("button", { name: "断开 Data SIM B" }).boundingBox();
    assert.ok(plugBox.width >= 36 && plugBox.height >= 36, `插头点击区不小于 36px，实测 ${plugBox.width}x${plugBox.height}`);
    assert.ok(Math.abs(doneBox.x + doneBox.width / 2 - (plugBox.x + plugBox.width / 2)) <= 1, "已断开图标与插头同一列居中");
    await page.screenshot({ path: join(output, "done-1280-light.png") });
    await axe(page, "已断开状态无障碍检查");
    await page.getByRole("tab", { name: /^提醒记录/ }).click();
    await page.getByText("断开副卡已断开").first().waitFor();
    assert.deepEqual(errors, []);
    await context.close();

    const dark = await open(env, { colorScheme: "dark" });
    await dark.page.getByRole("img", { name: "Data SIM A 已断开" }).waitFor();
    await dark.page.screenshot({ path: join(output, "done-1280-dark.png") });
    await dark.context.close();
    const narrow = await open(env, { viewport: { width: 375, height: 800 } });
    await narrow.page.getByRole("img", { name: "Data SIM A 已断开" }).waitFor();
    await narrow.page.screenshot({ path: join(output, "done-375-light.png") });
    await narrow.context.close();
    env.server.close(); env.svc.stop();
  }
  for (const [outcome, label, shown] of [["failed", "断开失败", "断开失败"], ["unknown", "结果未知", "结果未知"]]) {
    const env = await start(new MockClient(outcome), { enabled: true, pages: [FIXTURE, FIXTURE, FIXTURE] });
    const { context, page, calls } = await open(env, { viewport: { width: 375, height: 800 }, colorScheme: outcome === "failed" ? "dark" : "light" });
    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "确认断开" }).click();
    await toast(page).waitFor();
    await page.getByRole("img", { name: label }).waitFor();
    assert.equal(await page.getByRole("button", { name: "断开 Data SIM A" }).isEnabled(), true, `${shown}后卡仍按已连接处理`);
    assert.equal(await page.getByRole("img", { name: "Data SIM A 已断开" }).count(), 0, `${shown}不得显示为已断开`);
    assert.equal(calls.length, 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "375 宽无横向滚动");
    await page.screenshot({ path: join(output, `${outcome}-375.png`) });
    await context.close();
    env.server.close(); env.svc.stop();
  }
  assert.deepEqual(external, [], "页面不得请求同源以外的任何地址");
  console.log("card-disconnect-browser ok");
} finally {
  await browser.close();
}
