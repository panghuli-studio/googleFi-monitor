/* global chrome, indexedDB, document, Response, console */
// A card Fi reports as Inactive is marked disconnected: the extension's overview and popup no longer list it,
// the account's card count drops, and its usage from earlier in the cycle still counts toward the account total.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";
import { runAxe } from "./axe.mjs";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setLoginOk, setSetting } from "../src/store.ts";
import { bindChats, configuredDb, currentCycle, fakeFetcher, GiB, MAIN, DATA_A, DATA_B, DATA_C, variant, withUsage } from "./helpers.ts";

const output = resolve(".scratch/hide-disconnected");
await mkdir(output, { recursive: true });
const extension = resolve("extension/dist/chrome-mv3");
const profile = await mkdtemp(join(tmpdir(), "googlefi-hide-disconnected-"));
const launch = () => chromium.launchPersistentContext(profile, {
  locale: "zh-CN", channel: "chromium", headless: true, reducedMotion: "reduce",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});

const ACTIVE = withUsage({ [MAIN]: 1.25 * GiB, [DATA_A]: 3.4 * GiB, [DATA_B]: 2 * GiB, [DATA_C]: 0.5 * GiB }, currentCycle(), true);
// The first "Active" status in the fixture belongs to Data SIM A.
const A_INACTIVE = variant((text) => text.replace('"Active"', '"Inactive"'), ACTIVE);

const source = configuredDb();
const db = await openPortableDb();
const config = loadConfig(source);
saveConfig(db, config, currentVersion(db));
bindChats(db, config.contacts);
source.close();
bindAccount(db, "100000000001");
setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
setLoginOk(db, true);
const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, { fetcher: fakeFetcher([ACTIVE, A_INACTIVE]) });
assert.equal((await svc.collectNow()).ok, true);
assert.equal((await svc.collectNow()).ok, true);
const seeded = db.prepare("SELECT id, disconnected FROM cards ORDER BY id").all();
assert.deepEqual(seeded.filter((c) => c.disconnected === 1).map((c) => c.id), ["data_a"], "data SIM A shown as Inactive by Fi is marked disconnected");
const bytes = Array.from(db.export());
db.close();

const usageOf = (page) => page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }).then((r) => r.data));

let context = await launch();
try {
  {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    await cutOffFi(worker);
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/options.html`);
    await page.getByRole("heading", { name: "概览", exact: true }).waitFor();
    await settleFiCheck(page);
    await page.close();
    await worker.evaluate(async (data) => {
      await new Promise((done, fail) => {
        const request = indexedDB.open("keyval-store");
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction("keyval", "readwrite");
          transaction.objectStore("keyval").put(new Uint8Array(data), "monitor-database:test");
          transaction.oncomplete = () => { database.close(); done(undefined); };
          transaction.onerror = () => fail(transaction.error);
        };
        request.onerror = () => fail(request.error);
      });
    }, bytes);
    await context.close();
  }
  context = await launch();
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  // The pages re-check Fi on load; serve the same page so the check does not reconnect the card.
  await worker.evaluate((page) => {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin !== "https://fi.google.com") throw new Error("Unexpected external request in test");
      const response = new Response(page, { status: 200 });
      Object.defineProperty(response, "url", { value: url.href });
      return response;
    };
  }, A_INACTIVE);
  const errors = [];
  const options = await context.newPage();
  options.on("pageerror", (e) => errors.push(e.message));
  await options.setViewportSize({ width: 1280, height: 900 });
  await options.goto(`chrome-extension://${id}/options.html`);
  const panel = options.getByRole("tabpanel", { name: "概览", exact: true });
  await panel.getByRole("button", { name: "编辑 Data SIM B", exact: true }).waitFor();

  const state = await usageOf(options);
  assert.equal(state.cards.length, 4, "disconnected card is still in the database");
  const a = state.cards.find((c) => c.id === "data_a");
  assert.equal(a.disconnected, true);
  assert.equal(a.usageGb, 3.4, "current period reading from before the disconnect is kept");
  const totalCents = state.cards.reduce((sum, c) => sum + Math.round((c.usageGb ?? 0) * 100), 0);
  const total = (totalCents / 100).toFixed(2);
  assert.equal(total, "7.15");

  for (const theme of ["light", "dark"]) {
    await options.emulateMedia({ colorScheme: theme });
    for (const width of [1280, 375]) {
      await options.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await panel.getByRole("button", { name: "编辑 Data SIM B", exact: true }).waitFor();
      assert.equal(await panel.getByRole("button", { name: "编辑 Data SIM A", exact: true }).count(), 0, `${theme} ${width}: disconnected card is not in the overview`);
      assert.equal(await panel.locator("tbody tr").count(), 3, `${theme} ${width}: only three rows, no blank row`);
      assert.equal(await panel.getByRole("button", { name: /^断开 / }).count(), 2, "only shown data SIMs have a plug");
      assert.equal(await panel.locator("svg.lucide-unplug").count(), 0, "overview has no read-only disconnect icon");
      const badge = panel.getByRole("button", { name: /^扫描 .+ 的 \d+ 张卡$/ });
      assert.match(await badge.getAttribute("aria-label"), / 3 张卡$/, "card count only counts shown cards");
      assert.equal((await badge.textContent()).trim(), "3");
      assert.match(await panel.getByTestId("period-bar").getAttribute("aria-label"), new RegExp(`^周期用量 ${total} / 40 GB`), "period usage still counts the disconnected card's reading for this period");
      await options.waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth, null, { timeout: 5000 });
      await options.screenshot({ path: join(output, `overview-${width}-${theme}.png`), fullPage: true });
    }
    await options.setViewportSize({ width: 1280, height: 900 });
    await runAxe(options, `overview accessibility check: ${theme}`);

    const popup = await context.newPage();
    popup.on("pageerror", (e) => errors.push(e.message));
    await popup.emulateMedia({ colorScheme: theme });
    await popup.setViewportSize({ width: 392, height: 700 });
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.getByText("Data SIM B").first().waitFor();
    assert.equal(await popup.getByText("Data SIM A").count(), 0, `${theme}: popup does not list the disconnected card`);
    for (const name of ["Data SIM B", "Data SIM C"]) assert.ok(await popup.getByText(name).count() > 0, `${name} is still in the popup`);
    await popup.getByText(total, { exact: true }).waitFor();
    await popup.screenshot({ path: join(output, `popup-${theme}.png`), fullPage: true });
    await runAxe(popup, `popup accessibility check: ${theme}`);
    await popup.close();
  }

  await options.getByRole("tab", { name: /^提醒记录/ }).click();
  const removed = options.getByTestId("event-row").filter({ hasText: "Data SIM A" }).first();
  await removed.waitFor();
  assert.equal(await removed.locator("svg.lucide-unplug").count(), 1, "disconnect event in the events list still uses the disconnect icon");
  assert.deepEqual(errors, []);
  console.log(`hide-disconnected-browser ok, screenshots in ${output}`);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
