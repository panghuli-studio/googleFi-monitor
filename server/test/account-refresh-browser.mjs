/* global chrome, indexedDB, Response, console */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";
import { ACCOUNT, configuredDb, FIXTURE } from "./helpers.ts";
import { setAuthuser, setSetting, setLoginOk } from "../src/store.ts";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";

const db = configuredDb();
setAuthuser(db, 0, ACCOUNT);
setSetting(db, "telegram_enabled", "0");
db.prepare("INSERT INTO rounds(started_at, finished_at, account_id, ok) VALUES(?,?,?,1)").run(Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000), ACCOUNT);
setLoginOk(db, true);
const bytes = Array.from(db.serialize());
db.close();
const profile = await mkdtemp(join(tmpdir(), "fi-account-alarm-"));
const extension = resolve("extension/dist/chrome-mv3");
const launch = () => chromium.launchPersistentContext(profile, { locale: "zh-CN", channel: "chromium", headless: true, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
let context = await launch();
try {
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  let page = await context.newPage();
  await cutOffFi(worker);
  await page.goto(`chrome-extension://${id}/options.html`);
  await page.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))?.status === 200);
  await settleFiCheck(page);
  await page.close();
  await worker.evaluate(async (bytes) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("keyval-store");
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("keyval", "readwrite");
        transaction.objectStore("keyval").put(new Uint8Array(bytes), "monitor-database:test");
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
      request.onerror = () => reject(request.error);
    });
    await chrome.alarms.create("monitor:collect", { periodInMinutes: 6 });
    await chrome.alarms.create("monitor:collect:old", { periodInMinutes: 6 });
  }, bytes);
  await context.close(); context = await launch();
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate((html) => {
    globalThis.fiReads = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin !== "https://fi.google.com" || url.pathname !== "/account") throw new Error("test must not reach any other external address");
      globalThis.fiReads.push(url.searchParams.get("authuser"));
      const response = new Response(html, { status: 200 });
      Object.defineProperty(response, "url", { value: url.href });
      return response;
    };
  }, FIXTURE);
  page = await context.newPage(); await page.goto(`chrome-extension://${id}/options.html`);
  await page.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))?.status === 200);
  const invoke = (path, method = "GET", body) => page.evaluate(({ path, method, body }) => chrome.runtime.sendMessage({ type: "monitor:request", path, method, body }), { path, method, body });
  const alarms = () => worker.evaluate(() => chrome.alarms.getAll());
  assert.equal((await alarms()).some((alarm) => alarm.name === "monitor:collect" || alarm.name === "monitor:collect:old"), false);
  assert.equal((await alarms()).find((alarm) => alarm.name === `monitor:collect:${ACCOUNT}`)?.periodInMinutes, 360);
  for (const minutes of [15, 30, 60, 360]) {
    assert.equal((await invoke(`/api/accounts/${ACCOUNT}`, "PUT", { collectIntervalMinutes: minutes })).status, 200);
    const alarm = (await alarms()).find((alarm) => alarm.name === `monitor:collect:${ACCOUNT}`);
    assert.equal(alarm.periodInMinutes, minutes);
    assert.ok(alarm.scheduledTime > Date.now() + (minutes * 60 - 10) * 1000, "next run follows the latest attempt instead of an immediate extra read");
  }
  await invoke(`/api/accounts/${ACCOUNT}`, "PUT", { collectIntervalMinutes: null });
  assert.equal((await alarms()).some((alarm) => alarm.name.startsWith("monitor:collect")), false);
  await invoke("/api/browser/detect", "POST", {});
  assert.deepEqual(await worker.evaluate(() => globalThis.fiReads), []);
  assert.equal((await invoke(`/api/accounts/${ACCOUNT}/collect`, "POST", {})).data.ok, true);
  assert.deepEqual(await worker.evaluate(() => globalThis.fiReads), ["0"]);
  assert.equal((await alarms()).some((alarm) => alarm.name.startsWith("monitor:collect")), false);
  console.log("Real Chromium passed: stale alarm cleanup, four per-account intervals, next run time, no reads when off, single manual GET when off.");
} finally { await context.close(); await rm(profile, { recursive: true, force: true }); }
