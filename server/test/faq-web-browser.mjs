/* global console, document, innerWidth */
// FAQ 的静态网页版与第二内核回归，所有外部请求均拦截。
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
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("测试不应真实发送 Telegram"); } } });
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
  const context = await browser.newContext({ viewport, colorScheme, reducedMotion: "reduce" });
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
    const diag = await page.evaluate(() => {
      const out = { scrollWidth: document.documentElement.scrollWidth, innerWidth, offenders: [] };
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect();
        if (r.right > innerWidth + 0.5 && r.width > 0) {
          const cs = getComputedStyle(el);
          out.offenders.push({ tag: el.tagName, cls: String(el.className).slice(0, 120), right: Math.round(r.right), width: Math.round(r.width), ws: cs.whiteSpace, font: cs.fontFamily.slice(0, 60), text: (el.textContent || "").trim().slice(0, 60) });
        }
      }
      out.offenders = out.offenders.slice(-25);
      return out;
    });
    console.log("DIAG", width, JSON.stringify(diag, null, 1));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
    for (const sel of ["h1", "h2", "button", "p"]) {
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: sel }).catch(() => ({ nodeId: 0 }));
      if (nodeId) console.log("DIAG font", sel, JSON.stringify((await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts));
    }
    await page.screenshot({ path: `.scratch/diag-faq-${width}.png`, fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log(`FAQ 网页版 ${engine.name()}：375/1280、深链接、键盘折叠、托管问答深链接、axe 通过`);
} finally {
  await browser.close();
  server.close();
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
