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
  const svc = new Service({ db, dataDir: await mkdtemp(join(tmpdir(), "fi-card-disconnect-")), fetcher: fakeFetcher(pages), sender: { async send() { assert.fail("test must not send real Telegram messages"); } }, telegram: false, cardActions: client });
  await svc.collectNow();
  const app = createApp(svc, svc.login, createMetrics(db), resolve("web/out"));
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  await new Promise((r) => server.once("listening", r));
  return { svc, db, server, origin: `http://127.0.0.1:${server.address().port}` };
}

const browser = await (process.env.DISCONNECT_BROWSER === "firefox" ? firefox.launch({ headless: true }) : chromium.launch({ channel: "chromium", headless: true }));
const external = [];
async function open(env, { colorScheme = "light", viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ locale: "zh-CN", viewport, colorScheme, reducedMotion: "reduce" });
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
    assert.equal(await page.getByRole("button", { name: /^断开 / }).count(), 3, "each of the three data SIMs has a plug; the main SIM has none");
    assert.equal(await page.getByRole("button", { name: "断开 Main Phone" }).count(), 0, "main SIM row has no plug");
    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    await toast(page).getByText("功能未接入").waitFor();
    assert.equal(await page.getByRole("alertdialog").count(), 0, "no confirmation dialog when the feature is not wired up");
    assert.equal(calls.length, 0, "no request when the feature is not wired up");
    await context.close();
    env.server.close(); env.svc.stop();
  }
  {
    const client = new MockClient("success", 600);
    const env = await start(client, { pages: [FIXTURE, FIXTURE, DISCONNECTED] });
    const { context, page, calls, errors } = await open(env);
    await axe(page, "overview accessibility check");
    const rows = page.locator("tbody tr");
    const countBadge = page.getByRole("button", { name: /^扫描 .+ 的 \d+ 张卡$/ });
    assert.equal(await rows.count(), 4);
    assert.match(await countBadge.getAttribute("aria-label"), / 4 张卡$/);
    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByText("断开 Data SIM A？").waitFor();
    assert.equal(await dialog.getByRole("button", { name: "取消" }).evaluate((el) => document.activeElement === el), true, "confirmation dialog focuses Cancel by default");
    await page.screenshot({ path: join(output, "confirm-1280-light.png") });
    await dialog.getByRole("button", { name: "取消" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(calls.length, 0, "cancel sends no request");
    assert.equal(client.calls.length, 0);

    await page.getByRole("button", { name: "断开 Data SIM A" }).click();
    await dialog.getByRole("button", { name: "确认断开" }).click();
    const busy = page.getByRole("button", { name: "断开 Data SIM A" });
    await page.waitForFunction(() => document.querySelector('[aria-label="断开 Data SIM A"]')?.getAttribute("aria-busy") === "true");
    assert.equal(await busy.isDisabled(), true, "cannot click again while disconnecting");
    await page.screenshot({ path: join(output, "busy-1280-light.png") });
    await toast(page).getByText("已断开 Data SIM A").waitFor();
    await page.getByRole("button", { name: "编辑 Data SIM A" }).waitFor({ state: "detached" });
    assert.equal(await page.getByRole("button", { name: "断开 Data SIM A" }).count(), 0, "after disconnecting there is no clickable plug and no restore");
    assert.equal(await rows.count(), 3, "disconnected card row disappears without leaving a blank row");
    assert.equal(await rows.filter({ hasText: "Data SIM A" }).count(), 0);
    assert.match(await countBadge.getAttribute("aria-label"), / 3 张卡$/, "card count only counts shown cards");
    assert.equal((await countBadge.textContent()).trim(), "3");
    assert.equal(await page.locator("main [role=alert]").count(), 0, "no error after a successful disconnect");
    assert.equal(await page.locator("[data-sonner-toast][data-type=error]").count(), 0);
    assert.equal(await page.locator("svg.lucide-unplug").count(), 0, "overview has no read-only disconnect icon");
    assert.equal(await page.getByRole("button", { name: /恢复|连接 副卡/ }).count(), 0);
    assert.deepEqual(calls.map((c) => c.body), [{ confirm: true }]);
    assert.equal(client.calls.length, 1);
    assert.equal(await page.getByRole("button", { name: "断开 Data SIM B" }).count(), 1, "other data SIMs are unaffected");
    const plugBox = await page.getByRole("button", { name: "断开 Data SIM B" }).boundingBox();
    assert.ok(plugBox.width >= 36 && plugBox.height >= 36, `plug hit area at least 36px, measured ${plugBox.width}x${plugBox.height}`);
    await page.screenshot({ path: join(output, "done-1280-light.png") });
    await axe(page, "disconnected state accessibility check");
    await page.getByRole("tab", { name: /^提醒记录/ }).click();
    await page.getByText("断开副卡已断开").first().waitFor();
    assert.deepEqual(errors, []);
    await context.close();

    const dark = await open(env, { colorScheme: "dark" });
    assert.equal(await dark.page.getByRole("button", { name: "编辑 Data SIM A" }).count(), 0, "disconnected card stays hidden after reopening");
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
    assert.equal(await page.getByRole("button", { name: "编辑 Data SIM A" }).count(), 1, `${shown}: the card stays in the list`);
    assert.equal(calls.length, 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "no horizontal scroll at 375 wide");
    await page.screenshot({ path: join(output, `${outcome}-375.png`) });
    await context.close();
    env.server.close(); env.svc.stop();
  }
  assert.deepEqual(external, [], "page must not request anything outside its own origin");
  console.log("card-disconnect-browser ok");
} finally {
  await browser.close();
}
