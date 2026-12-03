/* global chrome, Response, console */
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";

const html = await readFile(new URL("./fixtures/account-rollover-2026-11.html", import.meta.url), "utf8");
const profile = await mkdtemp(join(tmpdir(), "fi-rollover-"));
const extension = resolve("extension/dist/chrome-mv3");
const context = await chromium.launchPersistentContext(profile, {
  locale: "zh-CN", channel: "chromium", headless: true,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  // Opening a page starts a Fi sign-in check; it must finish offline first, or the popup's check below joins that
  // in-flight one (started without any Fi tab) and never reads the fixture.
  await cutOffFi(worker);
  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.waitForFunction(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))?.status === 200);
  await settleFiCheck(options);
  await options.close();
  await worker.evaluate((html) => {
    const original = globalThis.fetch;
    globalThis.rolloverReads = [];
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin !== "https://fi.google.com") throw new Error("Unexpected external request");
      globalThis.rolloverReads.push(url.searchParams.get("authuser"));
      const response = new Response(html, { status: 200 });
      Object.defineProperty(response, "url", { value: url.href });
      return response;
    };
  }, html);
  const fi = await context.newPage();
  await fi.route("https://fi.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Fi fixture</title>" }));
  await fi.goto("https://fi.google.com/account?authuser=1");
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByText("Data SIM A", { exact: true }).waitFor();
  const response = await popup.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }));
  assert.equal(response.status, 200);
  const state = response.data;
  assert.equal(state.account.loginOk, true);
  assert.equal(state.cards.length, 4);
  assert.deepEqual(state.cards.map((c) => c.usageBytes), [0, 536870912, 67108864, 16777216]);
  assert.ok(state.cards.every((c) => c.status !== "unavailable"));
  assert.deepEqual(await worker.evaluate(() => globalThis.rolloverReads), ["1", "0"], "first-use discovery checks other indices and stops at the duplicate identity");
  assert.equal(state.accounts[0].cycle.start, 1795593600);
  assert.equal(state.accounts[0].cycle.end, 1798185600);
  await mkdir(".scratch", { recursive: true });
  await popup.screenshot({ path: ".scratch/extension-rollover-popup.png" });
  console.log("Billing period rollover regression passed: signed in, 4 cards, current period usage correct, one GET per discovered index.");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
