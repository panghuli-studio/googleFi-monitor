// Checks out/ before upload. Serves it the way the Worker does (/ → index.html, /privacy → privacy.html)
// and, for each page at 375 and 1280 px in light and dark and in Chinese and English, checks the title,
// horizontal overflow, requests to other origins, and axe (WCAG 2.2 AA) violations; then the self-hosted video.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import assert from "node:assert/strict";

const out = resolve(import.meta.dirname, "out");
const axeSource = await readFile(resolve(import.meta.dirname, "node_modules/axe-core/axe.min.js"), "utf8");
const types = { ".vtt": "text/vtt; charset=utf-8", ".txt": "text/plain", ".xml": "application/xml", ".ico": "image/x-icon", ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".mp4": "video/mp4" };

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
  // /zh stays Chinese whatever the browser language.
  { path: "/zh", titles: { zh: "Usage Monitor for Google Fi™：逐卡监控 Google Fi 流量", en: "Usage Monitor for Google Fi™：逐卡监控 Google Fi 流量" } },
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
    const languageErrors = [];
    page.on("pageerror", (error) => languageErrors.push(error.message));
    await page.locator('input[name="lang"]').first().evaluate((input) => {
      input.value = "invalid";
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.deepEqual(languageErrors, []);
    if (!(await page.locator("#video video").isVisible())) failures.push(`video ${lang}: section hidden`);
    const v = await page.locator("#video video").evaluate((el) => ({ src: el.getAttribute("src"), poster: el.getAttribute("poster"), preload: el.preload, controls: el.controls }));
    if (v.src !== `assets/video/promo-${lang}.mp4` || v.poster !== `assets/video-poster-${lang}.webp` || v.preload !== "none" || !v.controls) failures.push(`video ${lang}: unexpected ${JSON.stringify(v)}`);
    if (fetched.length) failures.push(`video ${lang}: downloaded before play ${fetched.join(", ")}`);
    const track = await page.locator("#video track").evaluate((el) => ({ src: el.getAttribute("src"), kind: el.kind, language: el.srclang, label: el.label }));
    assert.equal(track.src, `assets/video/promo-${lang}.vtt`);
    assert.equal(track.kind, "captions");
    assert.equal(track.language, lang === "zh" ? "zh-CN" : "en");
    const captions = await page.request.get(`${origin}/${track.src}`);
    assert.ok(captions.ok() && (await captions.text()).startsWith("WEBVTT"), "caption file");
    const youtube = await page.locator('[data-i18n="videoYoutube"]').getAttribute("href");
    assert.equal(youtube, lang === "zh" ? "https://youtu.be/n1QvuEastGM" : "https://youtu.be/khT-ZRafuGU");
    const transcript = await page.locator("[data-video-transcript]").getAttribute("href");
    assert.equal(transcript, `assets/video/promo-${lang}.txt`);
    const text = await page.request.get(`${origin}/${transcript}`);
    assert.ok(text.ok() && (await text.text()).trim().length > 100, "verbatim transcript");
    const res = await page.request.get(`${origin}/${v.src}`);
    if (!res.ok() || !(res.headers()["content-type"] ?? "").startsWith("video/mp4")) failures.push(`video ${lang}: ${res.status()} ${res.headers()["content-type"]}`);
    await context.close();
  }
  // Search essentials (Google Search Central): every page in the sitemap has itself as its only https canonical,
  // one h1, no noindex, a description and Open Graph tags; landing pages link each other with hreflang and carry
  // parseable SoftwareApplication data; robots.txt lets crawlers fetch everything and names the sitemap.
  const SITE = "https://googlefi.panghuli.tech";
  const robots = await readFile(resolve(out, "robots.txt"), "utf8");
  if (/^disallow:\s*\S/im.test(robots) || !robots.includes(`\nSitemap: ${SITE}/sitemap.xml`)) failures.push(`robots.txt: blocks a path or lacks the sitemap line: ${JSON.stringify(robots)}`);
  const sitemap = await readFile(resolve(out, "sitemap.xml"), "utf8");
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, u]) => u);
  if (JSON.stringify(listed) !== JSON.stringify([`${SITE}/`, `${SITE}/zh`, `${SITE}/privacy`])) failures.push(`sitemap.xml: unexpected URLs ${JSON.stringify(listed)}`);
  const fileFor = (path) => (path === "/" ? "index.html" : `${path.slice(1)}.html`);
  const titlesSeen = new Set();
  for (const url of listed) {
    const path = new URL(url).pathname;
    const html = await readFile(resolve(out, fileFor(path)), "utf8");
    const attr = (re) => [...html.matchAll(re)].map((m) => m[1]);
    const label = `seo ${path}`;
    const canonicals = attr(/<link rel="canonical" href="([^"]*)"/g);
    if (JSON.stringify(canonicals) !== JSON.stringify([url])) failures.push(`${label}: canonical ${JSON.stringify(canonicals)}`);
    if ((html.match(/<h1[\s>]/g) ?? []).length !== 1) failures.push(`${label}: expected one h1`);
    if (/<meta name="robots" content="[^"]*noindex/.test(html)) failures.push(`${label}: noindex`);
    if (!/<html lang="(en|zh-CN)"/.test(html)) failures.push(`${label}: html lang`);
    const title = attr(/<title>([^<]*)<\/title>/g)[0];
    if (!title || titlesSeen.has(title)) failures.push(`${label}: missing or duplicate title ${title}`);
    titlesSeen.add(title);
    if (!(attr(/<meta name="description" content="([^"]*)"/g)[0]?.length > 50)) failures.push(`${label}: description missing or short`);
    for (const image of attr(/<img\b([^>]*)>/g)) if (!/\balt="/.test(image) || !/\bwidth="\d+"/.test(image) || !/\bheight="\d+"/.test(image)) failures.push(`${label}: img without alt, width or height: ${image}`);
    for (const href of attr(/<a [^>]*href="(\/[^"#]*)"/g)) if (!listed.includes(SITE + href)) failures.push(`${label}: internal link ${href} is not an indexable page`);
    if (path === "/privacy") continue;
    const hreflang = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map(([, l, h]) => `${l}=${h}`);
    if (JSON.stringify(hreflang) !== JSON.stringify([`en=${SITE}/`, `zh=${SITE}/zh`, `x-default=${SITE}/`])) failures.push(`${label}: hreflang ${JSON.stringify(hreflang)}`);
    for (const p of ["og:title", "og:description", "og:url", "og:image", "og:type"]) if (!html.includes(`<meta property="${p}" content="`)) failures.push(`${label}: ${p} missing`);
    const ogImage = attr(/<meta property="og:image" content="([^"]*)"/g)[0] ?? "";
    if (!ogImage.startsWith(`${SITE}/`)) failures.push(`${label}: og:image ${ogImage}`);
    else if ((await stat(resolve(out, ogImage.slice(SITE.length + 1))).catch(() => null))?.size > 300_000 !== false) failures.push(`${label}: og:image missing from out/ or over 300 KB`);
    try {
      const graph = attr(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g).flatMap((j) => JSON.parse(j)["@graph"]);
      const app = graph.find((n) => n["@type"] === "SoftwareApplication");
      if (!app || app.url !== url || app.offers?.price !== "0" || !app.applicationCategory || !app.operatingSystem) failures.push(`${label}: SoftwareApplication incomplete ${JSON.stringify(app)}`);
      if (!graph.some((n) => n["@type"] === "WebSite")) failures.push(`${label}: WebSite missing`);
    } catch (e) {
      failures.push(`${label}: structured data does not parse: ${e.message}`);
    }
  }
  if ((await stat(resolve(out, "favicon.ico")).catch(() => null)) === null) failures.push("favicon.ico missing");
  // Text written into each page matches its language, so a browser in that language sees no layout shift.
  for (const [path, locale] of [["/", "en-US"], ["/zh", "zh-CN"]]) {
    const context = await browser.newContext({ viewport: { width: 412, height: 823 }, locale });
    const page = await context.newPage();
    await page.addInitScript(() => { window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); });
    await page.goto(`${origin}${path}`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const cls = await page.evaluate(() => window.__cls);
    if (cls > 0.01) failures.push(`layout shift ${path} ${locale}: ${cls.toFixed(3)}`);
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
