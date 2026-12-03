/* global document, fetch, console, Response */
// English rendering of the web app and the extension: no Chinese left outside user data (card, contact and
// account names), <html lang> and the tab title follow the language, and the pair page recognises a request
// that can no longer be decided by its HTTP status rather than by the (translated) error text.
// Usage: npm --prefix web run build && npm run build:extension && node server/test/i18n-browser.mjs
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { chromium } from "playwright";
import { buildState } from "../src/api-core.ts";
import { Service } from "../src/service.ts";
import { configuredDb } from "./helpers.ts";
import { settleFiCheck } from "./settle-fi.mjs";

const PAIR = "a".repeat(48);
const db = configuredDb();
const dataDir = await mkdtemp(join(tmpdir(), "fi-i18n-"));
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("must not send"); } } });
const app = new Hono();
app.get("/auth/status", (c) => c.json({ authenticated: true }));
app.get("/api/state", (c) => c.json(buildState(service)));
app.get("/api/hosting", (c) => c.json({ enabled: false }));
app.get(`/api/pair/${PAIR}`, (c) => c.json({ id: PAIR, label: "Office PC", status: "pending" }));
// The server's message is whatever language it renders; only the status says the request is gone.
app.post(`/api/pair/${PAIR}/approve`, (c) => c.json({ error: "Request already handled" }, 409));
app.get("/api/*", (c) => c.json([]));
app.use("/*", serveStatic({ root: resolve("web/out") }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((r) => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;

/** Visible text and accessible names containing Chinese, after removing user data and the 中文 language name. */
const leftovers = (page, data) => page.evaluate((data) => {
  const strip = (s) => data.reduce((acc, name) => acc.split(name).join(""), s).replace(/中文/g, "");
  const out = [];
  for (const el of document.querySelectorAll("*")) {
    for (const attr of ["aria-label", "title", "placeholder"]) {
      const v = el.getAttribute(attr);
      if (v && /[一-鿿]/.test(strip(v))) out.push(`${attr}: ${v}`);
    }
  }
  for (const line of document.body.innerText.split("\n")) if (/[一-鿿]/.test(strip(line))) out.push(line);
  return out;
}, data);

const browser = await chromium.launch({ channel: "chromium", headless: true });
try {
  {
    const page = await browser.newPage({ locale: "en-US", viewport: { width: 1280, height: 900 } });
    await page.goto(origin);
    await page.getByRole("tab", { name: "Overview" }).waitFor();
    const state = await page.evaluate(async () => (await fetch("/api/state")).json());
    const data = [...state.cards.map((c) => c.displayName), ...state.contacts.map((c) => c.name), ...state.accounts.map((a) => a.name).filter(Boolean)];
    assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
    assert.equal(await page.title(), "Google Fi usage monitor");
    for (const tab of ["Overview", "Contacts", "Alert log", "FAQ"]) {
      await page.getByRole("tab", { name: tab }).click();
      await page.getByRole("tabpanel").first().waitFor();
      assert.deepEqual(await leftovers(page, data), [], `${tab} has no Chinese outside user data`);
    }
    await page.close();
    const pair = await browser.newPage({ locale: "en-US" });
    await pair.goto(`${origin}/#/pair?id=${PAIR}`);
    await pair.getByRole("textbox", { name: "Pairing code", exact: true }).fill("4821");
    await pair.getByRole("button", { name: "Connect", exact: true }).click();
    await pair.getByText("The request expired. Turn hosting on again in the extension").waitFor();
    await pair.close();
  }
  {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1280, height: 900 } });
    await page.goto(origin);
    await page.getByRole("tab", { name: "概览" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.lang), "zh-CN");
    assert.equal(await page.title(), "Google Fi 流量监控");
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
  service.stop();
  await rm(dataDir, { recursive: true, force: true });
}

const extension = resolve("extension/dist/chrome-mv3");
const profile = await mkdtemp(join(tmpdir(), "fi-i18n-ext-"));
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium", headless: true, locale: "en-US",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
context.setDefaultTimeout(5000);
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  // Signed out of Fi (an opaque redirect), so the pages show their own empty states rather than a background error.
  await worker.evaluate(() => {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      const response = new Response("", { status: 200 });
      Object.defineProperty(response, "type", { value: "opaqueredirect" });
      return response;
    };
  });
  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/options.html`);
  await settleFiCheck(options);
  await options.getByRole("tab", { name: "Overview" }).waitFor();
  assert.equal(await options.title(), "Usage Monitor for Google Fi™ · Settings");
  for (const tab of ["Overview", "Contacts", "Alert log", "FAQ"]) {
    await options.getByRole("tab", { name: tab }).click();
    await options.getByRole("tabpanel").first().waitFor();
    assert.deepEqual(await leftovers(options, []), [], `extension ${tab} has no Chinese`);
  }
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByRole("link", { name: "Feedback" }).waitFor();
  assert.deepEqual(await leftovers(popup, []), [], "popup has no Chinese");
  console.log("English web app, extension options page and popup: no Chinese outside user data; pair page uses the HTTP status");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
