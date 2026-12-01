/* global console, document, innerWidth */
// FAQ regression on the static web build and a second engine; all external requests are blocked.
/* global process */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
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

const dataDir = await mkdtemp(join(tmpdir(), "fi-web-shell-"));
const db = configuredDb();
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("test must not send real Telegram messages"); } } });
const state = buildState(service);
const app = new Hono();
app.get("/api/state", async (c) => {
  return c.json(state);
});
app.post("/api/scan", (c) => c.json({ error: "扫描失败" }, 500));
app.get("/api/*", (c) => c.json([]));
app.use("/*", serveStatic({ root: resolve("web/out") }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const engine = process.env.FAQ_BROWSER === "firefox" ? firefox : chromium;
const browser = await engine.launch({ headless: true });

const open = async (colorScheme, viewport = { width: 1280, height: 900 }) => {
  const context = await browser.newContext({ locale: "zh-CN", viewport, colorScheme, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  return { context, page };
};
try {
  for (const width of [1280, 375]) {
    const { context, page } = await open("light", { width, height: 900 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${origin}/#/faq/tgsrc`);
    const faq = page.getByRole("tabpanel", { name: "常见问题", exact: true });
    const question = faq.getByRole("button", { name: "手动填写和已验证的用户名有什么区别？", exact: true });
    await question.waitFor();
    assert.equal(await question.getAttribute("aria-expanded"), "true");
    await runAxe(page, `FAQ ${width}`);
    await question.focus();
    await page.keyboard.press("Enter");
    assert.equal(await question.getAttribute("aria-expanded"), "false");
    await page.goto(`${origin}/#/faq/hosting`);
    assert.equal(await page.getByRole("button", { name: "什么是托管？", exact: true }).getAttribute("aria-expanded"), "true");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log(`FAQ web ${engine.name()}: 375/1280, deep links, keyboard collapse, hosting FAQ deep link, axe passed`);
} finally {
  await browser.close();
  server.close();
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
