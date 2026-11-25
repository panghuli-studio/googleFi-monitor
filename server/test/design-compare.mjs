/* global chrome, indexedDB, document, getComputedStyle, console, process */
// Renders the approved mockup and the real options page in the same state and prints measured differences.
// Usage: npm run build:extension && node server/test/design-compare.mjs
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL, URL } from "node:url";
import { chromium } from "playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setLoginOk, setSetting } from "../src/store.ts";
import { configuredDb } from "./helpers.ts";

const output = resolve(".scratch/design-compare");
await mkdir(output, { recursive: true });
const mock = pathToFileURL(resolve("docs/design/mockups/extension/options.html")).href;
const extension = resolve("extension/dist/chrome-mv3");
const profile = await mkdtemp(join(tmpdir(), "googlefi-compare-"));

const source = configuredDb();
const db = await openPortableDb();
saveConfig(db, loadConfig(source), currentVersion(db));
bindAccount(db, "100000000001");
setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
setLoginOk(db, true);
const bytes = Array.from(db.export());
db.close();
source.close();

const PROPS = ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "fontSize", "fontWeight", "borderTopWidth", "height", "width"];
const measure = ([selector, PROPS]) => {
  const el = document.querySelector(selector);
  if (!el) return null;
  const css = getComputedStyle(el);
  const box = el.getBoundingClientRect();
  return Object.fromEntries([...PROPS.map((p) => [p, css[p]]), ["height", `${Math.round(box.height)}px`], ["width", `${Math.round(box.width)}px`]]);
};

const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium", headless: true, reducedMotion: "reduce",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
let failures = 0;
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const warm = await context.newPage();
  await warm.goto(`chrome-extension://${id}/options.html`);
  await warm.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))?.status === 200);
  await warm.close();
  await worker.evaluate(async (data) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onsuccess = () => {
        const database = request.result;
        const tx = database.transaction("keyval", "readwrite");
        tx.objectStore("keyval").put(new Uint8Array(data), "monitor-database");
        tx.oncomplete = () => { database.close(); resolve(undefined); };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });
  }, bytes);
  await context.close();
  const again = await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, reducedMotion: "reduce",
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  const w2 = again.serviceWorkers()[0] ?? await again.waitForEvent("serviceworker");
  const id2 = new URL(w2.url()).host;

  // [name, mockup selector, real selector]
  const pairs = [
    ["第 2 步 卡片行", ".cardpick label", "[role=group] > div:not(.text-muted-foreground)"],
    ["第 2 步 卡片组", ".cardpick", "[role=group]"],
    ["页头", ".page-head", "header"],
    ["品牌图标", ".brand-icon", ".brand-icon"],
    ["导航项", ".tab", "[data-slot=tabs-trigger]"],
    ["页面标题", "h1", "h1"],
    ["第 2 步", ".step:nth-child(2)", "ol > li:nth-child(2)"],
    ["第 2 步 标题", ".step:nth-child(2) h3", "ol > li:nth-child(2) h3"],
    ["第 2 步 内容", ".step:nth-child(2) .stack", "ol > li:nth-child(2) > div"],
    ["第 2 步 说明行", ".step:nth-child(2) p.muted", "ol > li:nth-child(2) p"],
  ];
  const run = async (page, which) => {
    const out = {};
    for (const [name, m, r] of pairs) out[name] = await page.evaluate(measure, [which === "mock" ? m : r, PROPS]);
    return out;
  };

  const a = await again.newPage();
  await a.setViewportSize({ width: 1100, height: 900 });
  await a.goto(`${mock}?set=setup:token#/accounts`);
  await a.waitForSelector(".cardpick");
  await a.screenshot({ path: join(output, "mock-step2.png") });
  const expected = await run(a, "mock");

  const b = await again.newPage();
  await b.setViewportSize({ width: 1100, height: 900 });
  await b.goto(`chrome-extension://${id2}/options.html#/accounts`);
  await b.getByRole("tab", { name: "账号管理" }).click();
  await b.getByRole("heading", { name: "开始使用" }).waitFor();
  await b.screenshot({ path: join(output, "real-step2.png") });
  const actual = await run(b, "real");

  for (const [name] of pairs) {
    for (const p of PROPS) {
      const x = expected[name]?.[p], y = actual[name]?.[p];
      if (x === undefined || y === undefined) { console.log(`✗ ${name}: 找不到元素`); failures++; break; }
      if (x !== y) { console.log(`✗ ${name}.${p}: 设计稿 ${x}，实际 ${y}`); failures++; }
    }
  }
  const trash = async (page, sel) => page.locator(sel).count();
  const mt = await trash(a, ".cardpick label [data-act=del-card]");
  const mc = await trash(a, ".cardpick label");
  const rt = await trash(b, "[role=group] button[aria-label^='删除']");
  const rc = await trash(b, "[role=group] > div:not(.text-muted-foreground)");
  if (mt !== mc || rt !== rc) { console.log(`✗ 删除按钮：设计稿 ${mt}/${mc} 行，实际 ${rt}/${rc} 行`); failures++; }
  await again.close();
} finally {
  await rm(profile, { recursive: true, force: true });
}
console.log(failures ? `${failures} 处与设计稿不一致（截图在 ${output}）` : `与设计稿一致（截图在 ${output}）`);
process.exit(failures ? 1 : 0);
