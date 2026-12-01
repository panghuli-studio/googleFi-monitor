// Renders the Chrome Web Store promo tiles from HTML with Playwright.
// Run `npm run store:promo` for both languages, or `npm run store:promo -- --lang en|zh` for one;
// output goes to docs/store/assets/<lang>/.
// Layout, colours and type sizes reproduce the original tiles; only the product name changed.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const icon = `data:image/png;base64,${(await readFile(join(root, "extension/public/icon/128.png"))).toString("base64")}`;
// Chrome Web Store branding: the full product name carries ™ and the tiles show no Google logo or Google-style artwork.
const NAME = "Usage Monitor for Google Fi™";
const LANGS = {
  zh: { html: "zh-CN", tagline: "逐卡盯住 <b>Google Fi</b> 流量，到阈值时用 <b>Telegram</b> 通知", bars: ["主卡", "副卡 A", "副卡 B"] },
  en: { html: "en", tagline: "Per-SIM <b>Google Fi</b> usage with <b>Telegram</b> alerts", bars: ["Main", "SIM A", "SIM B"] },
};
const { values: args } = parseArgs({ options: { lang: { type: "string", default: "all" } } });
const langs = args.lang === "all" ? Object.keys(LANGS) : [args.lang];
for (const lang of langs) assert.ok(LANGS[lang], `unknown --lang ${lang}; use ${Object.keys(LANGS).join(", ")} or all`);

const css = `
  * { margin: 0; box-sizing: border-box; }
  html, body { width: 100%; height: 100%; }
  body {
    position: relative;
    background: radial-gradient(circle var(--glow-r) at var(--glow-x) var(--glow-y), rgb(185 28 96 / 0.45), rgb(185 28 96 / 0)), #11171d;
    color: #e5eaf0;
    font-family: "PingFang SC", -apple-system, BlinkMacSystemFont, "Microsoft YaHei", "Noto Sans CJK SC", "Segoe UI", sans-serif;
    overflow: hidden;
  }
  img, h1, p, .bars { position: absolute; }
  h1 { font-weight: 500; white-space: nowrap; line-height: 1; }
  p { color: #a5b0bd; white-space: nowrap; line-height: 1; }
  p b { color: #ff82b7; font-weight: 600; }
  .bars { display: grid; grid-template-columns: 108px 420px; grid-auto-rows: 40px; align-items: center; color: #a5b0bd; line-height: 1; }
  .bars i { display: block; height: 12px; border-radius: 6px; background: #26313c; overflow: hidden; }
  .bars i::before { content: ""; display: block; height: 100%; width: var(--used); border-radius: 6px; background: #b91c60; }
`;

const tilesFor = ({ tagline: TAGLINE, bars }) => [
  {
    file: "marquee-1400x560.png",
    width: 1400,
    height: 560,
    glow: "--glow-r:500px;--glow-x:1160px;--glow-y:112px",
    body: `
      <img src="${icon}" style="left:110px;top:125px;width:96px;height:96px" alt="">
      <h1 data-fit style="left:220px;top:145px;font-size:60.6px">${NAME}</h1>
      <p style="left:110px;top:257px;font-size:30px">${TAGLINE}</p>
      <div class="bars" style="left:110px;top:321px;font-size:22px">
        <span>${bars[0]}</span><i style="--used:12%"></i>
        <span>${bars[1]}</span><i style="--used:34%"></i>
        <span>${bars[2]}</span><i style="--used:5%"></i>
      </div>`,
  },
  {
    file: "promo-small-440x280.png",
    width: 440,
    height: 280,
    glow: "--glow-r:185px;--glow-x:380px;--glow-y:38px",
    body: `
      <img src="${icon}" style="left:32px;top:98px;width:48px;height:48px" alt="">
      <h1 data-fit style="left:94px;top:110px;font-size:26.7px">${NAME}</h1>
      <p style="left:33px;top:163px;font-size:15px">${TAGLINE}</p>`,
  },
];

const MARGIN = 16;
const browser = await chromium.launch();
try {
  for (const lang of langs) {
    const output = join(root, "docs/store/assets", lang);
    await mkdir(output, { recursive: true });
    for (const tile of tilesFor(LANGS[lang])) {
      const page = await browser.newPage({ viewport: { width: tile.width, height: tile.height }, deviceScaleFactor: 1 });
      await page.setContent(`<!doctype html><html lang="${LANGS[lang].html}"><head><meta charset="utf-8"><style>${css}</style></head><body style="${tile.glow}">${tile.body}</body></html>`);
      await page.evaluate(() => document.fonts.ready);
      // The new name is longer than the old one: shrink the title (keeping its vertical centre) only when it would cross the edge.
      await page.evaluate((margin) => {
        for (const el of document.querySelectorAll("[data-fit]")) {
          const size = parseFloat(el.style.fontSize);
          const room = innerWidth - margin - el.getBoundingClientRect().left;
          const width = el.getBoundingClientRect().width;
          if (width <= room) continue;
          const next = Math.floor(size * room / width);
          el.style.top = `${parseFloat(el.style.top) + (size - next) / 2}px`;
          el.style.fontSize = `${next}px`;
        }
      }, MARGIN);
      // Fail instead of shipping a tile whose text is clipped by the canvas edge.
      const overflow = await page.evaluate((margin) => [...document.querySelectorAll("h1, p, .bars, img")]
        .map((el) => ({ el: el.tagName, rect: el.getBoundingClientRect() }))
        .filter(({ rect }) => rect.left < margin || rect.top < margin || rect.right > innerWidth - margin || rect.bottom > innerHeight - margin)
        .map(({ el, rect }) => `${el} ${Math.round(rect.left)},${Math.round(rect.top)} → ${Math.round(rect.right)},${Math.round(rect.bottom)}`), MARGIN);
      assert.deepEqual(overflow, [], `${tile.file}: content too close to the edge`);
      await page.screenshot({ path: join(output, tile.file) });
      await page.close();
      console.log(`${join(output, tile.file)} ${tile.width}x${tile.height}`);
    }
  }
} finally {
  await browser.close();
}
