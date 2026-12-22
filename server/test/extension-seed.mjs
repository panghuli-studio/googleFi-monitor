/* global chrome, indexedDB, AbortSignal */
import assert from "node:assert/strict";
import { on } from "node:events";
import { URL } from "node:url";
import { openPortableDb } from "../../extension/src/database.ts";
import { currentVersion, getSetting, listAccounts, listCards, loadConfig } from "../src/store.ts";
import { latestSample } from "../src/events.ts";
import { cutOffFi } from "./settle-fi.mjs";

export async function assertWorkerSeed(context, id, bytes) {
  const source = await openPortableDb(new Uint8Array(bytes));
  const expected = { version: currentVersion(source), config: loadConfig(source) };
  const accounts = listAccounts(source).map((account) => account.id).sort();
  const cards = listCards(source).map((card) => {
    const sample = latestSample(source, card.id);
    return { id: card.id, disconnected: card.disconnected, usageBytes: sample && sample.cycle_end > Math.floor(Date.now() / 1000) ? sample.usage_bytes : null };
  });
  const botUsername = getSetting(source, "telegram_bot_username");
  source.close();
  const page = await context.newPage();
  try {
    await page.goto(`chrome-extension://${id}/icon/128.png`);
    const actual = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/config/export" }));
    assert.equal(actual.status, 200);
    assert.deepEqual(actual.data, expected, "the running worker must serve the seeded database instead of its previous in-memory copy");
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    await cutOffFi(worker);
    const state = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
    assert.equal(state.status, 200);
    assert.deepEqual(state.data.accounts.map((account) => account.id).sort(), accounts);
    assert.deepEqual(state.data.cards.map(({ id, disconnected, usageBytes }) => ({ id, disconnected, usageBytes })), cards);
    assert.equal(state.data.telegram.botUsername, botUsername);
  } finally {
    await page.close();
  }
}

export async function seedExtension(context, worker, bytes, alarms = []) {
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  try {
    // An image keeps the extension origin without mounting UI that can wake its worker.
    await page.goto(`chrome-extension://${id}/icon/128.png`);
    for (const other of context.pages()) if (other !== page && other.url().startsWith(`chrome-extension://${id}/`)) await other.close();
    await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/config/export" }));
    await worker.evaluate(() => chrome.alarms.clearAll());
    const cdp = await context.newCDPSession(page);
    let runningStatus;
    cdp.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
      const version = versions.find((version) => version.scriptURL === worker.url());
      if (version) runningStatus = version.runningStatus;
    });
    await cdp.send("ServiceWorker.enable");
    // Chromium preserves the target when stopping a worker; Playwright's worker list is not a liveness check.
    const stopped = (async () => {
      for await (const [{ versions }] of on(cdp, "ServiceWorker.workerVersionUpdated", { signal: AbortSignal.timeout(5000) })) {
        if (versions.some((version) => version.scriptURL === worker.url() && version.runningStatus === "stopped")) return;
      }
    })();
    await cdp.send("ServiceWorker.stopAllWorkers");
    await stopped;
    assert.equal(runningStatus, "stopped", "no database writer may run while installing the fixture");
    await page.evaluate(async (bytes) => {
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open("keyval-store");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        await new Promise((resolve, reject) => {
          const transaction = database.transaction("keyval", "readwrite");
          transaction.objectStore("keyval").put(new Uint8Array(bytes), "monitor-database:test");
          transaction.oncomplete = resolve;
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        });
      } finally { database.close(); }
    }, bytes);
    assert.equal(runningStatus, "stopped", "the worker must stay stopped until the fixture transaction commits");
    await assertWorkerSeed(context, id, bytes);
    for (const name of alarms) await page.evaluate((name) => chrome.alarms.create(name, { periodInMinutes: 6 }), name);
    await cdp.detach();
  } finally {
    await page.close();
  }
}
