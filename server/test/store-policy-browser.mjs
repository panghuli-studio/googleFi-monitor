/* global console, document, innerWidth */
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { chromium, firefox } from "playwright";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { runAxe } from "./axe.mjs";
const app = new Hono();
app.use("/*", serveStatic({ root: ".scratch/store-public" }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((resolve) => server.once("listening", resolve));
await mkdir(".scratch/privacy", { recursive: true });
try {
  for (const engine of [chromium, firefox]) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const width of [375, 1280]) for (const colorScheme of ["light", "dark"]) {
        const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme });
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${server.address().port}/privacy.html`);
        await page.getByRole("heading", { level: 1, name: "Usage Monitor for Google Fi™ 隐私政策" }).waitFor();
        assert.equal(await page.getByRole("link", { name: "googlefi@panghuli.tech" }).getAttribute("href"), "mailto:googlefi@panghuli.tech");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await runAxe(page, `隐私政策 ${engine.name()} ${width} ${colorScheme}`);
        if (engine === chromium) await page.screenshot({ path: `.scratch/privacy/${width}-${colorScheme}.png`, fullPage: true });
        await context.close();
      }
      console.log(`隐私政策 ${engine.name()}：375/1280 深浅主题、邮箱链接、无溢出及 axe 通过`);
    } finally { await browser.close(); }
  }
} finally { server.close(); }
