// Renders the Chrome Web Store promo tiles from HTML with Playwright.
// Run `npm run store:promo`; output goes to docs/store/assets/.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const output = join(root, "docs/store/assets");
const icon = `data:image/png;base64,${(await readFile(join(root, "extension/public/icon/128.png"))).toString("base64")}`;
// Chrome Web Store branding: the full product name carries ™ and the tiles show no Google logo or Google-style artwork.
const TM = '<span class="tm">™</span>';
const NAME = `Usage Monitor for Google Fi${TM}`;
const TAGLINE = '逐卡盯住 <b>Google Fi</b> 流量，到阈值时用 <b>Telegram</b> 通知';

const css = `
  * { margin: 0; box-sizing: border-box; }
  html, body { width: 100%; height: 100%; }
  body {
    background: radial-gradient(circle at 80% 22%, rgb(185 28 96 / 0.42), rgb(185 28 96 / 0) 42%), #11171d;
    color: #e5eaf0;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Segoe UI", sans-serif;
    overflow: hidden;
  }
  .brand { display: flex; align-items: center; }
  .brand img { display: block; }
  h1 { font-weight: 500; letter-spacing: -0.01em; white-space: nowrap; }
  .tm { font-size: 0.5em; vertical-align: 0.8em; margin-left: 0.06em; }
  p { color: #a5b0bd; white-space: nowrap; }
  p b { color: #ff82b7; font-weight: 600; }
  .bars { display: grid; grid-template-columns: auto 1fr; align-items: center; }
  .bars span { color: #a5b0bd; }
  .bars i { display: block; height: 12px; border-radius: 6px; background: #26313c; overflow: hidden; }
  .bars i::before { content: ""; display: block; height: 100%; width: var(--used); border-radius: 6px; background: #b91c60; }
`;

const tiles = [
  {
    file: "marquee-1400x560.png",
    width: 1400,
    height: 560,
    body: `
      <main style="position:absolute;left:110px;top:126px">
        <div class="brand" style="gap:18px"><img src="${icon}" width="92" height="92" alt=""><h1 style="font-size:58px">${NAME}</h1></div>
        <p style="font-size:28px;margin-top:38px">${TAGLINE}</p>
        <div class="bars" style="width:528px;margin-top:36px;column-gap:40px;row-gap:16px;font-size:20px">
          <span>主卡</span><i style="--used:12%"></i>
          <span>副卡 A</span><i style="--used:34%"></i>
          <span>副卡 B</span><i style="--used:5%"></i>
        </div>
      </main>`,
  },
  {
    file: "promo-small-440x280.png",
    width: 440,
    height: 280,
    body: `
      <main style="position:absolute;left:32px;top:72px">
        <div class="brand" style="gap:14px"><img src="${icon}" width="52" height="52" alt=""><h1 style="font-size:24px;line-height:1.2">Usage Monitor<br>for Google Fi${TM}</h1></div>
        <p style="font-size:14px;margin-top:28px">${TAGLINE}</p>
      </main>`,
  },
];

const browser = await chromium.launch();
try {
  for (const tile of tiles) {
    const page = await browser.newPage({ viewport: { width: tile.width, height: tile.height }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${css}</style></head><body>${tile.body}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    // Fail instead of shipping a tile whose text is clipped by the canvas edge.
    const overflow = await page.evaluate((margin) => [...document.querySelectorAll("h1, p, .bars, img")]
      .map((el) => ({ el: el.tagName, rect: el.getBoundingClientRect() }))
      .filter(({ rect }) => rect.left < margin || rect.top < margin || rect.right > innerWidth - margin || rect.bottom > innerHeight - margin)
      .map(({ el, rect }) => `${el} ${Math.round(rect.left)},${Math.round(rect.top)} → ${Math.round(rect.right)},${Math.round(rect.bottom)}`), 16);
    assert.deepEqual(overflow, [], `${tile.file}: content too close to the edge`);
    await page.screenshot({ path: join(output, tile.file) });
    await page.close();
    console.log(`${tile.file} ${tile.width}x${tile.height}`);
  }
} finally {
  await browser.close();
}
