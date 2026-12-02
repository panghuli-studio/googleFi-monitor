// Checks out/ before upload. Serves it the way the Worker does (/ → index.html, /privacy → privacy.html)
// and, for each page at 375 and 1280 px in light and dark and in Chinese and English, checks the title,
// horizontal overflow, requests to other origins, and axe (WCAG 2.2 AA) violations; then the self-hosted video.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import assert from "node:assert/strict";

const out = resolve(import.meta.dirname, "out");
const axeSource = await readFile(resolve(import.meta.dirname, "node_modules/axe-core/axe.min.js"), "utf8");
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".mp4": "video/mp4" };

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const name = path === "/" ? "index.html" : extname(path) ? path.slice(1) : `${path.slice(1)}.html`;
  const file = resolve(out, name);
  try {
    if (!file.startsWith(out + sep)) throw new Error("outside out/");
    const body = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

const pages = [
  { path: "/", titles: { zh: "Usage Monitor for Google Fi™：逐卡监控 Google Fi 流量", en: "Usage Monitor for Google Fi™: data usage for each SIM" } },
  { path: "/privacy", titles: { zh: "Usage Monitor for Google Fi™ Privacy Policy", en: "Usage Monitor for Google Fi™ Privacy Policy" } },
];

const browser = await chromium.launch({ headless: true });
const failures = [];
let runs = 0;
try {
  for (const { path, titles } of pages) for (const width of [375, 1280]) for (const colorScheme of ["light", "dark"]) for (const lang of ["zh", "en"]) {
    const label = `${path} ${width} ${colorScheme} ${lang}`;
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme, locale: lang === "zh" ? "zh-CN" : "en-US", reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const foreign = [];
    const broken = [];
    page.on("request", (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith("data:")) foreign.push(r.url()); });
    page.on("response", (r) => { if (r.status() >= 400) broken.push(`${r.status()} ${r.url()}`); });
    page.on("pageerror", (e) => broken.push(String(e)));
    try {
      await page.goto(`${origin}${path}`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      // Scroll through once so lazy images load and count towards requests.
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); } scrollTo(0, 0); });
      await page.waitForLoadState("networkidle");
      assert.equal(await page.title(), titles[lang], "title");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "horizontal overflow");
      assert.deepEqual(foreign, [], "requests to other origins");
      assert.deepEqual(broken, [], "failed requests or page errors");
      await page.addScriptTag({ content: axeSource });
      const violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } }))
        .violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`));
      assert.deepEqual(violations, [], "axe violations");
      runs++;
    } catch (e) {
      failures.push(`${label}: ${e.message.split("\n")[0]}${e.actual ? ` ${JSON.stringify(e.actual)}` : ""}`);
    } finally {
      await context.close();
    }
  }
  // Header menus open 8 px under their button, right edges aligned, at least 8 px inside the viewport.
  for (const width of [375, 1280, 1920]) for (const [locale, lang] of [["zh-CN", "zh"], ["en-US", "en"]]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale });
    const page = await context.newPage();
    await page.goto(`${origin}/`, { waitUntil: "load" });
    await page.evaluate(() => scrollTo(0, 1500));
    for (const id of ["lang-menu", "nav-menu"]) {
      const button = page.locator(`button[popovertarget="${id}"]`);
      if (!(await button.isVisible())) continue;
      await button.click();
      await page.locator(`#${id}[data-placed]`).waitFor({ timeout: 5000 }).catch(() => {});
      const m = await page.evaluate((id) => {
        const b = document.querySelector(`button[popovertarget="${id}"]`).getBoundingClientRect(), p = document.getElementById(id).getBoundingClientRect();
        return { gap: p.top - b.bottom, right: p.right - b.right, left: p.left, margin: document.documentElement.clientWidth - p.right };
      }, id);
      if (Math.abs(m.gap - 8) > 1 || (Math.abs(m.right) > 1 && m.margin > 8.5) || m.left < 7.5 || m.margin < 7.5) failures.push(`${id} ${width} ${lang}: menu not under its button ${JSON.stringify(m)}`);
      await page.keyboard.press("Escape");
    }
    await context.close();
  }
  // Footer rows (name, trademark note) are centered on the viewport, line by line.
  for (const width of [375, 1280]) for (const [locale, lang] of [["zh-CN", "zh"], ["en-US", "en"]]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale });
    const page = await context.newPage();
    await page.goto(`${origin}/`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const off = await page.evaluate(() => {
      const cx = document.documentElement.clientWidth / 2;
      const rows = [".foot .brand", ".foot-tm"].map((sel) => document.querySelector(sel)).filter((el) => el && el.getClientRects().length);
      return rows.flatMap((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        // Boxes on one visual line (an icon, text, padded links) differ in top; group by vertical overlap instead.
        const lines = [];
        for (const r of [...range.getClientRects()].filter((r) => r.width).sort((a, b) => a.top - b.top)) {
          const mid = (r.top + r.bottom) / 2;
          const line = lines.find((g) => mid >= g.top && mid <= g.bottom);
          if (line) { line.rects.push(r); line.top = Math.min(line.top, r.top); line.bottom = Math.max(line.bottom, r.bottom); } else lines.push({ top: r.top, bottom: r.bottom, rects: [r] });
        }
        return lines.map(({ rects: g }) => ({ row: el.className || el.tagName, off: (Math.min(...g.map((r) => r.left)) + Math.max(...g.map((r) => r.right))) / 2 - cx }));
      });
    });
    for (const o of off) if (Math.abs(o.off) > 1) failures.push(`footer ${width} ${lang}: ${o.row} off center by ${o.off.toFixed(1)} px`);
    if (off.length < 2) failures.push(`footer ${width} ${lang}: expected the name and trademark rows, found ${off.length}`);
    await context.close();
  }
  // Donation links live in the header navigation and the narrow-screen menu; an empty address removes both copies,
  // the last one is the menu's last item, and each opens in a new tab.
  const landingJs = await readFile(resolve(out, "landing.js"), "utf8");
  const current = landingJs.match(/const SUPPORT = (\{[^}]*\});/)?.[1];
  if (!current) failures.push("landing.js: SUPPORT constant not found");
  const shown = (support) => Object.entries(JSON.parse(support.replace(/([{,]\s*)(\w+):/g, '$1"$2":'))).filter(([, v]) => v).map(([k]) => k);
  for (const support of [current, '{ sponsors: "", kofi: "" }', '{ sponsors: "https://example.com/s", kofi: "" }', '{ sponsors: "", kofi: "https://example.com/k" }']) {
    if (!support) continue;
    const expected = shown(support);
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.route(`${origin}/landing.js`, (route) => route.fulfill({ contentType: "text/javascript", body: landingJs.replace(/const SUPPORT = \{[^}]*\};/, `const SUPPORT = ${support};`) }));
    await page.goto(`${origin}/`, { waitUntil: "load" });
    const r = await page.evaluate(() => {
      const pick = (sel) => [...document.querySelectorAll(`${sel} a[data-support]`)].map((a) => ({ key: a.dataset.support, href: a.getAttribute("href"), target: a.target, rel: a.rel, visible: !!a.getClientRects().length }));
      const menu = [...document.querySelectorAll("#nav-menu a")];
      return { nav: pick(".nav"), menu: pick("#nav-menu"), menuLastIsSupport: menu.length ? menu[menu.length - 1].hasAttribute("data-support") : false };
    });
    const ok = (list, needVisible) => list.length === expected.length && list.every((l, i) => l.key === expected[i] && l.href && l.target === "_blank" && l.rel.includes("noopener") && (!needVisible || l.visible));
    if (!ok(r.nav, true) || !ok(r.menu, false) || (expected.length > 0) !== r.menuLastIsSupport) failures.push(`donation links with ${support}: ${JSON.stringify(r)}`);
    await context.close();
  }
  // Video: served from this site; nothing is downloaded before play, and each language gets its own clip and poster.
  for (const [locale, lang] of [["zh-CN", "zh"], ["en-US", "en"]]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale });
    const page = await context.newPage();
    const fetched = [];
    page.on("request", (r) => /\.mp4$/.test(new URL(r.url()).pathname) && fetched.push(r.url()));
    await page.goto(`${origin}/`, { waitUntil: "networkidle" });
    if (!(await page.locator("#video video").isVisible())) failures.push(`video ${lang}: section hidden`);
    const v = await page.locator("#video video").evaluate((el) => ({ src: el.getAttribute("src"), poster: el.getAttribute("poster"), preload: el.preload, controls: el.controls }));
    if (v.src !== `assets/video/promo-${lang}.mp4` || v.poster !== `assets/video-poster-${lang}.webp` || v.preload !== "none" || !v.controls) failures.push(`video ${lang}: unexpected ${JSON.stringify(v)}`);
    if (fetched.length) failures.push(`video ${lang}: downloaded before play ${fetched.join(", ")}`);
    const res = await page.request.get(`${origin}/${v.src}`);
    if (!res.ok() || !(res.headers()["content-type"] ?? "").startsWith("video/mp4")) failures.push(`video ${lang}: ${res.status()} ${res.headers()["content-type"]}`);
    await context.close();
  }
  // The privacy page must keep its contact link. The landing page has no address today; any mailto link added
  // later must be wrapped too, so Cloudflare's e-mail obfuscation never injects its script.
  const privacy = await readFile(resolve(out, "privacy.html"), "utf8");
  if (!privacy.includes('<!--email_off--><a href="mailto:googlefi@panghuli.tech"')) failures.push("privacy.html: contact link missing or not wrapped in email_off");
  const landing = await readFile(resolve(out, "index.html"), "utf8");
  for (const m of landing.matchAll(/<a [^>]*href="mailto:/g)) if (!landing.slice(Math.max(0, m.index - 16), m.index).endsWith("<!--email_off-->")) failures.push("index.html: mailto link not wrapped in email_off");
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`${runs} runs pass: landing and privacy pages at 375/1280, light/dark, zh/en — title, no overflow, no other-origin requests, no axe (WCAG 2.2 AA) violations; header menus under their buttons; footer centered; donation links in the header follow SUPPORT; video served locally, nothing loaded before play`);
