/* global chrome, indexedDB, document, getComputedStyle, console, process */
// Renders the approved mockup and the real options page in the same state and prints measured differences.
// Usage: npm run build:extension && node server/test/design-compare.mjs
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL, URL } from "node:url";
import { chromium } from "playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setAuthuser, setLoginOk, setSetting } from "../src/store.ts";
import { ACCOUNT, bindChats, configuredDb, fakeFetcher, GiB, MAIN, DATA_A, DATA_B, variant, withUsage } from "./helpers.ts";

const output = resolve(".scratch/design-compare");
await mkdir(output, { recursive: true });
const mock = pathToFileURL(resolve("docs/design/mockups/extension/options.html")).href;
const extension = resolve("extension/dist/chrome-mv3");


/** Setup not finished: logged in with cards, no Telegram token yet (mockup `setup:token`). */
async function seedToken() {
  const source = configuredDb();
  const db = await openPortableDb();
  saveConfig(db, loadConfig(source), currentVersion(db));
  bindAccount(db, "100000000001");
  setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
  setLoginOk(db, true);
  const bytes = Array.from(db.export());
  db.close();
  source.close();
  return bytes;
}

/** Everything set up, two accounts with readings (mockup default state). */
async function seedRunning() {
  const source = configuredDb();
  const db = await openPortableDb();
  const config = loadConfig(source);
  const SECOND = "200000000002";
  config.cards.push(
    { id: "main_x", accountId: SECOND, fiDeviceId: "device-2000000000000000001", displayName: "第二主卡", role: "main", limitGb: 10, warningPercent: 90, autoDisconnect: false, contact: "admin" },
    { id: "data_x", accountId: SECOND, fiDeviceId: "device-2000000000000000002", displayName: "第二副卡", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, contact: "c2" },
  );
  saveConfig(db, config, currentVersion(db));
  setAuthuser(db, 1, SECOND);
  bindChats(db, config.contacts);
  source.close();
  bindAccount(db, "100000000001");
  setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
  setLoginOk(db, true);
  setSetting(db, "telegram_bot_username", "sample_bot");
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, {
    sender: { async send() {} },
    fetcher: ((first, second) => (state, timeout, authuser) => (authuser === 1 ? second : first)(state, timeout))(
      fakeFetcher([withUsage({ [MAIN]: 1.25 * GiB, [DATA_A]: 3.4 * GiB, [DATA_B]: 9.1 * GiB })]),
      fakeFetcher([variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000"))]),
    ),
  });
  await svc.collectNow();
  const bytes = Array.from(db.export());
  db.close();
  return bytes;
}

// Structure only: heights and widths depend on the sample data, which differs between mockup and real page.
const PROPS = ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "fontSize", "fontWeight", "borderTopWidth"];
const SIZED = [...PROPS, "height", "width"];
const COUNT = 3;

const measure = ([selector, props, sized, count]) => {
  const out = [];
  for (const el of [...document.querySelectorAll(selector)].slice(0, count)) {
    const css = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const row = Object.fromEntries(props.map((p) => [p, css[p]]));
    if (sized) { row.height = `${Math.round(box.height)}px`; row.width = `${Math.round(box.width)}px`; }
    out.push(row);
  }
  return out;
};
// Distance from the page title to an element: catches layout drift (title block, gaps between cards) that per-element styles do not.
const offsets = ([selector, count, title]) => {
  const top = document.querySelector(title).getBoundingClientRect().top;
  return [...document.querySelectorAll(selector)].slice(0, count).map((el) => `${Math.round(el.getBoundingClientRect().top - top)}px`);
};
const count = (selector) => document.querySelectorAll(selector).length;

// Each pair: [name, mockup selector, real selector, sized?]. Tab pairs apply to every tab shown.
const SHELL = [
  ["页头", ".page-head", "header", true],
  ["品牌图标", ".brand-icon", ".brand-icon", true],
  ["导航项", ".tab", "[data-slot=tabs-trigger]", true],
  ["页面标题", "h1", "h1"],
];
const SCREENS = [
  {
    name: "待填机器人 token", seed: seedToken, mock: "?set=setup:token#/accounts", real: "账号管理",
    wait: "开始使用",
    pairs: [
      ["第 2 步 卡片行", ".cardpick label", "[role=group] > div:not(.text-muted-foreground)", true],
      ["第 2 步 卡片组", ".cardpick", "[role=group]"],
      ["第 2 步", ".step:nth-child(2)", "ol > li:nth-child(2)", true],
      ["第 2 步 标题", ".step:nth-child(2) h3", "ol > li:nth-child(2) h3", true],
      ["第 2 步 说明行", ".step:nth-child(2) p.muted", "ol > li:nth-child(2) p", true],
    ],
    offsets: [["内容卡片", ".main > .group", "main section.bg-card"]],
    counts: [["删除按钮", ".cardpick label [data-act=del-card]", "[role=group] button[aria-label^='删除']"], ["卡片行", ".cardpick label", "[role=group] > div:not(.text-muted-foreground)"]],
  },
  ...[
    ["概览", "usage", "概览"],
    ["账号管理", "accounts", "账号管理"],
    ["联系人", "contacts", "联系人"],
    ["提醒记录", "events", "提醒记录"],
    ["基本设置", "settings", "基本设置"],
  ].map(([label, route, tab]) => ({
    name: `运行中 · ${label}`, seed: seedRunning, mock: `#/${route}`, real: tab, wait: null,
    pairs: [
      ...(route === "settings" ? [["Telegram 行", ".group .row.between[style*=border-bottom]", "section .border-b.py-3", true], ["Telegram 行名称", ".group .row.between b", "section .border-b.py-3 b", true], ["Telegram 行徽章", ".group .row.between .badge", "section .border-b.py-3 span.rounded-full", true]] : []),
      ["内容卡片", ".main > .group", "main section.bg-card"],
      ["表头", ".table th", "main th"],
      ["表格行", ".table tbody tr", "main tbody tr"],
      ["徽章", ".badge", "main span.rounded-full"],
    ],
    counts: [["内容卡片", ".main > .group", "main section.bg-card"]],
    offsets: [["内容卡片", ".main > .group", "main section.bg-card"]],
  })),
];

const launch = (dir) => chromium.launchPersistentContext(dir, {
  channel: "chromium", headless: true, reducedMotion: "reduce",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});

async function openReal(bytes) {
  const dir = await mkdtemp(join(tmpdir(), "googlefi-compare-"));
  let context = await launch(dir);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const warm = await context.newPage();
  await warm.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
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
  context = await launch(dir);
  const w2 = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  return { context, id: new URL(w2.url()).host, dir };
}

let failures = 0;
const report = (screen, text) => { console.log(`✗ [${screen}] ${text}`); failures++; };
const seeds = new Map();
for (const [index, screen] of SCREENS.entries()) {
  if (!seeds.has(screen.seed)) seeds.set(screen.seed, await screen.seed());
  const { context, id, dir } = await openReal(seeds.get(screen.seed));
  try {
    const slug = `${index}`;
    const a = await context.newPage();
    await a.setViewportSize({ width: 1100, height: 900 });
    await a.goto(`${mock}${screen.mock}`);
    await a.waitForSelector(".layout");
    await a.screenshot({ path: join(output, `mock-${slug}.png`) });
    const b = await context.newPage();
    await b.setViewportSize({ width: 1100, height: 900 });
    await b.goto(`chrome-extension://${id}/options.html`);
    await b.getByRole("tab", { name: new RegExp(`^${screen.real}`) }).click();
    if (screen.wait) await b.getByRole("heading", { name: screen.wait }).waitFor();
    else await b.waitForTimeout(600);
    for (const fold of await b.getByRole("button", { name: /^\d+ 张卡$/ }).all()) await fold.click();
    await b.screenshot({ path: join(output, `real-${slug}.png`) });
    for (const [name, m, r, sized] of [...SHELL, ...screen.pairs]) {
      const props = sized ? SIZED : PROPS;
      const want = await a.evaluate(measure, [m, props, sized, COUNT]);
      const got = await b.evaluate(measure, [r, props, sized, COUNT]);
      if (!want.length && !got.length) continue;
      if (!want.length || !got.length) { report(screen.name, `${name}: 设计稿 ${want.length} 个，实际 ${got.length} 个`); continue; }
      want.slice(0, got.length).forEach((w, i) => { for (const p of props) if (w[p] !== got[i]?.[p]) report(screen.name, `${name}[${i}].${p}: 设计稿 ${w[p]}，实际 ${got[i]?.[p]}`); });
    }
    for (const [name, m, r] of screen.offsets ?? []) {
      const want = await a.evaluate(offsets, [m, 2, ".main h1"]);
      const got = await b.evaluate(offsets, [r, 2, "main h1"]);
      want.slice(0, got.length).forEach((w, i) => { if (w !== got[i]) report(screen.name, `${name}[${i}] 距标题：设计稿 ${w}，实际 ${got[i]}`); });
    }
    for (const [name, m, r] of screen.counts ?? []) {
      const want = await a.evaluate(count, m);
      const got = await b.evaluate(count, r);
      if (want !== got) report(screen.name, `${name}数量：设计稿 ${want}，实际 ${got}（样例数据不同时请先看是否同一状态）`);
    }
  } finally {
    await context.close();
    await rm(dir, { recursive: true, force: true });
  }
}
console.log(failures ? `${failures} 处与设计稿不一致（截图在 ${output}）` : `与设计稿一致（截图在 ${output}）`);
process.exit(failures ? 1 : 0);
