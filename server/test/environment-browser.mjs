/* global chrome, indexedDB, console, fetch */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { registerAccount } from "../src/store.ts";

const profile = await mkdtemp(join(tmpdir(), "fi-two-environments-"));
const paths = [resolve("extension/dist/chrome-mv3"), resolve("extension/dist/production/chrome-mv3")];
const launch = () => chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, locale: "zh-CN", args: [`--disable-extensions-except=${paths.join(",")}`, `--load-extension=${paths.join(",")}`] });
let context = await launch();
try {
  while (context.serviceWorkers().length < 2) await context.waitForEvent("serviceworker", { timeout: 10_000 });
  const ids = new Map();
  for (const worker of context.serviceWorkers()) {
    const metadata = await worker.evaluate(async () => (await fetch(chrome.runtime.getURL("/hosting-environment.json"))).json());
    const id = new URL(worker.url()).host;
    ids.set(metadata.environment, id);
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/options.html`);
    const response = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
    assert.equal(response.data.environment.environment, metadata.environment);
    const db = await openPortableDb();
    registerAccount(db, metadata.environment === "test" ? "100000000001" : "200000000001", 0);
    db.prepare("UPDATE accounts SET name = ?").run(metadata.environment === "test" ? "测试账号" : "生产账号");
    const bytes = Array.from(db.export()); db.close();
    await worker.evaluate(async ({ bytes, environment }) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("keyval-store");
        request.onsuccess = () => {
          const tx = request.result.transaction("keyval", "readwrite");
          tx.objectStore("keyval").put(new Uint8Array(bytes), `monitor-database:${environment}`);
          tx.oncomplete = () => { request.result.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    }, { bytes, environment: metadata.environment });
    const seeded = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
    assert.deepEqual(seeded.data.accounts.map((a) => a.name), [metadata.environment === "test" ? "测试账号" : "生产账号"], `the running ${metadata.environment} worker serves the seeded account`);
  }
  assert.notEqual(ids.get("test"), ids.get("production"));
  await context.close();
  context = await launch();
  for (const [environment, id] of ids) {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/options.html`);
    const response = await page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
    assert.equal(response.data.environment.environment, environment);
    assert.deepEqual(response.data.accounts.map((a) => a.name), [environment === "test" ? "测试账号" : "生产账号"]);
    // Only test builds carry an environment tag next to the version; production shows the version alone, as in the mockup.
    const header = page.locator("header").first();
    await header.getByText(/^\d+\.\d+\.\d+/).waitFor();
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    const footer = popup.locator("footer").first();
    await footer.getByText(/^V \d/).waitFor();
    for (const [where, locator] of [["options header", header], ["popup footer", footer]]) {
      const text = await locator.innerText();
      if (environment === "test") assert.match(text, /· 测试环境/, `${where} of the test build shows the tag`);
      else assert.doesNotMatch(text, /环境|· /, `${where} of the production build shows only the version`);
    }
    await popup.close();
  }
  console.log("Test and production extensions installed side by side: distinct install IDs, separate databases and environment labels passed");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
