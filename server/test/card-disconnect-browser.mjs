/* global document, console, process */
// All Fi actions in this UI regression use fixtures; external requests are forbidden.
import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mock } from "node:test";
import { URL } from "node:url";
import { serve } from "@hono/node-server";
import { chromium, firefox } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { createApp } from "../src/api.ts";
import { MockClient, UnavailableClient } from "../src/card-actions.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { configuredDb, CYCLE_START, fakeFetcher, FIXTURE, variant } from "./helpers.ts";

mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
const DISCONNECTED = variant((t) => t.replace('"Active"', '"Inactive"'));
const output = resolve(".scratch/card-disconnect");
await mkdir(output, { recursive: true });

async function start(client, { pages }) {
  const db = configuredDb();
  const svc = new Service({ db, dataDir: await mkdtemp(join(tmpdir(), "fi-card-disconnect-")), fetcher: fakeFetcher(pages), sender: { async send() { assert.fail("测试不应真实发送 Telegram"); } }, telegram: false, cardActions: client });
  await svc.collectNow();
  const app = createApp(svc, svc.login, createMetrics(db), resolve("web/out"));
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  await new Promise((r) => server.once("listening", r));
  return { svc, db, server, origin: `http://127.0.0.1:${server.address().port}` };
}

const browser = await (process.env.DISCONNECT_BROWSER === "firefox" ? firefox.launch({ headless: true }) : chromium.launch({ channel: "chromium", headless: true }));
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
    const env = await start(new UnavailableClient(), { pages: [FIXTURE] });
    const { context, page, calls } = await open(env);
    assert.equal(await page.getByRole("button", { name: /^断开 / }).count(), 3, "三张副卡各有一个插头，主卡没有");
    assert.equal(await page.getByRole("button", { name: "断开 Main Phone" }).count(), 0, "主卡行没有插头");
    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    await toast(page).getByText("功能未接入").waitFor();
    assert.equal(await page.getByRole("alertdialog").count(), 0, "未接入时不弹确认框");
    assert.equal(calls.length, 0, "未接入时不发请求");
    await context.close();
    env.server.close(); env.svc.stop();
  }
  {
    const client = new MockClient("success", 600);
    const env = await start(client, { pages: [FIXTURE, FIXTURE, DISCONNECTED] });
    const { context, page, calls, errors } = await open(env);
    await axe(page, "概览无障碍检查");
    const rows = page.locator("tbody tr");
    const countBadge = page.getByRole("button", { name: /^扫描 .+ 的 \d+ 张卡$/ });
    assert.equal(await rows.count(), 4);
    assert.match(await countBadge.getAttribute("aria-label"), / 4 张卡$/);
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
    await page.getByRole("button", { name: "编辑 Data SIM A" }).waitFor({ state: "detached" });
    assert.equal(await page.getByRole("button", { name: "断开 Data SIM A" }).count(), 0, "已断开后没有可点的插头，也没有恢复");
    assert.equal(await rows.count(), 3, "已断开的卡整行消失，不留空行");
    assert.equal(await rows.filter({ hasText: "Data SIM A" }).count(), 0);
    assert.match(await countBadge.getAttribute("aria-label"), / 3 张卡$/, "卡数只数显示的卡");
    assert.equal((await countBadge.textContent()).trim(), "3");
    assert.equal(await page.locator("main [role=alert]").count(), 0, "断开成功后没有错误提示");
    assert.equal(await page.locator("[data-sonner-toast][data-type=error]").count(), 0);
    assert.equal(await page.locator("svg.lucide-unplug").count(), 0, "概览不再有只读断开图标");
    assert.equal(await page.getByRole("button", { name: /恢复|连接 副卡/ }).count(), 0);
    assert.deepEqual(calls.map((c) => c.body), [{ confirm: true }]);
    assert.equal(client.calls.length, 1);
    assert.equal(await page.getByRole("button", { name: "断开 Data SIM B" }).count(), 1, "其他副卡不受影响");
    const plugBox = await page.getByRole("button", { name: "断开 Data SIM B" }).boundingBox();
    assert.ok(plugBox.width >= 36 && plugBox.height >= 36, `插头点击区不小于 36px，实测 ${plugBox.width}x${plugBox.height}`);
    await page.screenshot({ path: join(output, "done-1280-light.png") });
    await axe(page, "已断开状态无障碍检查");
    await page.getByRole("tab", { name: /^提醒记录/ }).click();
    await page.getByText("断开副卡已断开").first().waitFor();
    assert.deepEqual(errors, []);
    await context.close();

    const dark = await open(env, { colorScheme: "dark" });
    assert.equal(await dark.page.getByRole("button", { name: "编辑 Data SIM A" }).count(), 0, "重新打开后已断开的卡仍不显示");
    await dark.page.screenshot({ path: join(output, "done-1280-dark.png") });
    await dark.context.close();
    const narrow = await open(env, { viewport: { width: 375, height: 800 } });
    assert.equal(await narrow.page.getByRole("button", { name: "编辑 Data SIM A" }).count(), 0);
    await narrow.page.screenshot({ path: join(output, "done-375-light.png") });
    await narrow.context.close();
    env.server.close(); env.svc.stop();
  }
  for (const [outcome, label, shown] of [["failed", "断开失败", "断开失败"], ["unknown", "结果未知", "结果未知"]]) {
    const env = await start(new MockClient(outcome), { pages: [FIXTURE, FIXTURE, FIXTURE] });
    const { context, page, calls } = await open(env, { viewport: { width: 375, height: 800 }, colorScheme: outcome === "failed" ? "dark" : "light" });
    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "确认断开" }).click();
    await toast(page).waitFor();
    await page.getByRole("img", { name: label }).waitFor();
    assert.equal(await page.getByRole("button", { name: "断开 Data SIM A" }).isEnabled(), outcome === "failed", `${shown} must not allow an unknown action to be resent`);
    assert.equal(await page.getByRole("button", { name: "编辑 Data SIM A" }).count(), 1, `${shown}时这张卡仍在列表中`);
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
