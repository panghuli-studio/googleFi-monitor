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
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";

const output = resolve(".scratch/design-compare");
await mkdir(output, { recursive: true });
const mock = pathToFileURL(resolve("docs/design/mockups/hosted/ext.html")).href;
const extension = resolve("extension/dist/chrome-mv3");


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
  ["header", ".page-head", "header", true],
  ["brand icon", ".brand-icon", ".brand-icon", true],
  ["nav item", ".tab", "[data-slot=tabs-trigger]", true],
];
const SCREENS = [
  ...[
    ["overview", "usage", "概览"],
    ["contacts", "contacts", "联系人"],
    ["events", "events", "提醒记录"],
  ].map(([label, route, tab]) => ({
    name: `running · ${label}`, seed: seedRunning, mock: `#/${route}`, set: ["contacts", "events"].includes(route) ? "setup:done" : "setup:token", real: tab, wait: null,
    pairs: [
      ...(route === "settings" ? [["Telegram row", ".group .row.between[style*=border-bottom]", "section .border-b.py-3", true]] : []),
      ...(route === "usage" ? [["account name", ".ghead h2", "main section h2"]] : []),
      ["content card", ".main > .group", "main section.bg-card"],
      ["table header", ".table th", "main th"],
      ["table row", ".table tbody tr", "main tbody tr"],
      ...(route === "events" ? [] : [["badge", ".badge", "main [data-usage-chip]"]]),
    ],
    counts: route === "settings" ? [] : [["content card", ".main > .group", "main section.bg-card"]],
    offsets: ["usage", "settings"].includes(route) ? [] : [["content card", ".main > .group", "main section.bg-card"]],
  })),
];

const launch = (dir) => chromium.launchPersistentContext(dir, {
  locale: "zh-CN", channel: "chromium", headless: true, reducedMotion: "reduce",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});

async function openReal(bytes) {
  const dir = await mkdtemp(join(tmpdir(), "googlefi-compare-"));
  let context = await launch(dir);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const warm = await context.newPage();
  await cutOffFi(worker);
  await warm.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  await warm.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))?.status === 200);
  await settleFiCheck(warm);
  await warm.close();
  await worker.evaluate(async (data) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onsuccess = () => {
        const database = request.result;
        const tx = database.transaction("keyval", "readwrite");
        tx.objectStore("keyval").put(new Uint8Array(data), "monitor-database:test");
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
    await a.goto(`${mock}?set=${screen.set},accts:2${screen.mock}`);
    await a.waitForSelector(".layout");
    await a.screenshot({ path: join(output, `mock-${slug}.png`) });
    const b = await context.newPage();
    await b.setViewportSize({ width: 1100, height: 900 });
    await b.goto(`chrome-extension://${id}/options.html`);
    await b.getByRole("tab", { name: new RegExp(`^${screen.real}`) }).click();
    if (screen.wait) await b.getByRole("heading", { name: screen.wait }).waitFor();
    else await b.waitForTimeout(600);
    await b.screenshot({ path: join(output, `real-${slug}.png`) });
    for (const [name, m, r, sized] of [...SHELL, ...screen.pairs]) {
      const props = sized ? SIZED : PROPS;
      const want = await a.evaluate(measure, [m, props, sized, COUNT]);
      const got = await b.evaluate(measure, [r, props, sized, COUNT]);
      if (!want.length && !got.length) continue;
      if (!want.length || !got.length) { report(screen.name, `${name}: mockup ${want.length}, actual ${got.length}`); continue; }
      want.slice(0, got.length).forEach((w, i) => { for (const p of props) if (w[p] !== got[i]?.[p]) report(screen.name, `${name}[${i}].${p}: mockup ${w[p]}, actual ${got[i]?.[p]}`); });
    }
    for (const [name, m, r] of screen.offsets ?? []) {
      const want = await a.evaluate(offsets, [m, 2, ".main"]);
      const got = await b.evaluate(offsets, [r, 2, "main"]);
      want.slice(0, got.length).forEach((w, i) => { if (w !== got[i]) report(screen.name, `${name}[${i}] offset from title: mockup ${w}, actual ${got[i]}`); });
    }
    for (const [name, m, r] of screen.counts ?? []) {
      const want = await a.evaluate(count, m);
      const got = await b.evaluate(count, r);
      if (want !== got) report(screen.name, `${name} count: mockup ${want}, actual ${got} (if sample data differs, first check both show the same state)`);
    }
  } finally {
    await context.close();
    await rm(dir, { recursive: true, force: true });
  }
}
console.log(failures ? `${failures} mismatches with the mockup (screenshots in ${output})` : `Matches the mockup (screenshots in ${output})`);
process.exit(failures ? 1 : 0);
