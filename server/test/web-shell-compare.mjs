/* global document, getComputedStyle, innerWidth, console, process */
// Measures the page shell (header, nav, title, content box, colors) of the static web export and the extension options page; prints every difference.
// Usage: npm --prefix web run build && npm run build:extension && node server/test/web-shell-compare.mjs
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { chromium } from "playwright";
import { buildState } from "../src/api-core.ts";
import { Service } from "../src/service.ts";
import { configuredDb } from "./helpers.ts";

const extension = resolve("extension/dist/chrome-mv3");
const dataDir = await mkdtemp(join(tmpdir(), "fi-shell-compare-"));
const service = new Service({ db: configuredDb(), dataDir, sender: { async send() {} } });
const state = buildState(service);
const app = new Hono();
app.get("/api/state", (c) => c.json(state));
app.get("/api/*", (c) => c.json([]));
app.use("/*", serveStatic({ root: resolve("web/out") }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const PROBES = {
  header: ["header", ["height", "paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "borderBottomWidth", "backgroundColor"]],
  brandIcon: [".brand-icon", ["width", "height", "borderRadius", "backgroundColor", "color", "fontSize"]],
  brandName: ["header strong", ["fontSize", "fontWeight", "color"]],
  navList: ["[role=tablist]", ["width", "rowGap", "paddingLeft", "backgroundColor"]],
  navItem: ["[data-slot=tabs-trigger]", ["height", "paddingLeft", "paddingRight", "columnGap", "fontSize", "fontWeight", "borderRadius", "color", "justifyContent"]],
  navItemActive: ["[data-slot=tabs-trigger][data-active]", ["backgroundColor", "color"]],
  content: ["main", ["width", "paddingLeft", "color"]],
  page: ["body", ["fontSize", "lineHeight", "fontFamily", "backgroundColor", "color"]],
};
const measure = (probes) => {
  const out = {};
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (value) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = "#000";
    canvas.fillStyle = value;
    canvas.fillRect(0, 0, 1, 1);
    return `rgba(${canvas.getImageData(0, 0, 1, 1).data.join(",")})`;
  };
  for (const [name, [selector, props]] of Object.entries(probes)) {
    const el = document.querySelector(selector);
    out[`${name}.present`] = el ? "yes" : "no";
    if (!el) continue;
    const css = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    for (const p of props) out[`${name}.${p}`] = p === "height" || p === "width" ? `${Math.round(box[p])}px` : /olor/.test(p) ? rgba(css[p]) : css[p];
    if (name === "navList" || name === "content") out[`${name}.x`] = `${Math.round(box.x)}px`;
    if (name === "pageTitle") out[`${name}.top`] = `${Math.round(box.top)}px`;
  }
  out["navItemCount"] = String(document.querySelectorAll("[data-slot=tabs-trigger]").length);
  out["horizontalOverflow"] = String(document.documentElement.scrollWidth > innerWidth);
  return out;
};

const dir = await mkdtemp(join(tmpdir(), "googlefi-shell-"));
const context = await chromium.launchPersistentContext(dir, {
  locale: "zh-CN", channel: "chromium", headless: true, reducedMotion: "reduce",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
const id = new URL(worker.url()).host;
let diffs = 0;
try {
  for (const [label, width, scheme] of [["1100 light", 1100, "light"], ["1100 dark", 1100, "dark"], ["375 light", 375, "light"]]) {
    const run = async (url, settings) => {
      const page = await context.newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);
      await page.getByRole("tab", { name: settings }).click();
      await page.locator("main h1").waitFor({ timeout: 3000 }).catch(() => {});
      const got = await page.evaluate(measure, PROBES);
      await page.close();
      return got;
    };
    const want = await run(`chrome-extension://${id}/options.html`, /^基本设置/);
    const got = await run(origin, /^(基本)?设置/);
    for (const key of new Set([...Object.keys(want), ...Object.keys(got)])) {
      if (want[key] !== got[key]) { console.log(`✗ [${label}] ${key}: extension ${want[key]}, web ${got[key]}`); diffs++; }
    }
  }
} finally {
  await context.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
  await rm(dataDir, { recursive: true, force: true });
}
console.log(`Differences: ${diffs}`);
process.exit(diffs ? 1 : 0);
