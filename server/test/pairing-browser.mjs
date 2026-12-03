/* global fetch, console, document, innerWidth, localStorage */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { chromium, firefox, webkit } from "playwright";
import { createApp } from "../src/api.ts";
import { createAuth } from "../src/auth.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { writeLocale } from "../src/locale-store.ts";
import { configuredDb } from "./helpers.ts";
import { runAxe } from "./axe.mjs";

const dir = await mkdtemp(join(tmpdir(), "fi-pairing-browser-"));
const output = resolve(".scratch/pairing"); await mkdir(output, { recursive: true });
const db = configuredDb();
const svc = new Service({ db, dataDir: dir, telegram: false, sender: { async send() { assert.fail("Pairing acceptance must not send Telegram messages"); } } });
let app;
const server = serve({ fetch: (request) => app.fetch(request), hostname: "127.0.0.1", port: 0 });
await new Promise((done) => server.once("listening", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const auth = createAuth({ dataDir: dir, publicUrl: origin, password: "pairing test password" });
app = createApp(svc, svc.login, createMetrics(db), resolve("web/out"), { auth });
const start = async () => {
  const response = await fetch(`${origin}/relay/pair/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: "Test Chrome" }) });
  assert.equal(response.status, 200); return response.json();
};
const poll = async (pair) => (await fetch(`${origin}/relay/pair/${pair.id}`, { headers: { authorization: `Device ${pair.deviceSecret}` } })).json();
const measurements = [];
const prototypeScript = await readFile(resolve("docs/design/mockups/selfhost/pair-device-code.js"), "utf8");
try {
  for (const [engineName, engine] of Object.entries({ chromium, webkit, firefox })) {
    const browser = await engine.launch();
    try {
      const prototype = await browser.newPage();
      try {
        await prototype.route("http://pairing-prototype.test/**", (route) => route.fulfill({ contentType: "text/html", body: `<div id="sidebar"></div><div id="states"></div><main id="main"></main><script>const P = { ic: () => "" };</script><script>${prototypeScript}</script>` }));
        const injected = 'website"><img src=x onerror="document.body.dataset.injected=1">';
        await prototype.goto(`http://pairing-prototype.test/?state=${encodeURIComponent(injected)}`);
        assert.equal(await prototype.locator("#states img").count(), 0, "Unrecognized state must not create markup");
        assert.equal(await prototype.locator('#states [aria-current="page"]').count(), 1, "Unrecognized state uses the website view");
        assert.equal(await prototype.locator('#states [aria-current="page"]').getAttribute("href"), "?state=website&lang=zh&theme=dark");
      } finally { await prototype.close(); }
      const loginContext = await browser.newContext();
      const login = await loginContext.request.post(`${origin}/auth/login`, { headers: { origin }, data: { password: "pairing test password" } }); assert.equal(login.status(), 200);
      const storageState = await loginContext.storageState(); await loginContext.close();
      for (const language of ["zh", "en"]) for (const width of [375, 1280]) for (const theme of ["light", "dark"]) {
        writeLocale(db, { preference: language, language });
        const context = await browser.newContext({ storageState, locale: language === "zh" ? "zh-CN" : "en-US", viewport: { width, height: 900 } });
        try {
          const page = await context.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
          await page.addInitScript((theme) => localStorage.setItem("googlefi-theme", theme), theme);
          const pair = await start();
          await page.goto(`${origin}/#/pair?id=${pair.id}`);
          const code = page.getByRole("textbox", { name: language === "zh" ? "配对码" : "Pairing code", exact: true }); await code.waitFor();
          assert.equal(Object.hasOwn(await (await context.request.get(`${origin}/api/pair/${pair.id}`)).json(), "code"), false);
          assert.equal(await code.inputValue(), ""); assert.equal(await code.getAttribute("type"), "text"); assert.equal(await code.getAttribute("inputmode"), "numeric");
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          measurements.push({ engineName, language, width, theme, ...await code.evaluate((input) => { const group = input.closest('[data-slot="input-group"]').getBoundingClientRect(), panel = input.closest("section").getBoundingClientRect(); return { panel: { w: panel.width, h: panel.height }, group: { w: group.width, h: group.height } }; }) });
          if (language === "zh") await page.screenshot({ path: join(output, `${engineName}-${width}-${theme}.png`), fullPage: true });
          if (language === "zh" && theme === "dark") await runAxe(page, `pairing ${engineName} ${width}`);
          await code.fill("0000"); await page.getByRole("button", { name: language === "zh" ? "连接" : "Connect", exact: true }).click();
          await page.getByRole("alert").filter({ hasText: language === "zh" ? "配对码不正确" : "Incorrect pairing code" }).waitFor();
          assert.equal(await code.inputValue(), "0000"); assert.equal((await poll(pair)).status, "pending");
          await code.fill(pair.code); await code.press("Enter"); await page.waitForURL("**/#overview");
          await page.getByRole("tab", { name: language === "zh" ? "概览" : "Overview", exact: true }).waitFor();
          assert.equal(await page.getByRole("tab", { selected: true }).textContent(), language === "zh" ? "概览" : "Overview");
          assert.equal((await poll(pair)).status, "approved"); assert.deepEqual(errors, []);
          const rejected = await start(); await page.goto(`${origin}/#/pair?id=${rejected.id}`); await code.waitFor();
          await page.getByRole("button", { name: language === "zh" ? "拒绝" : "Decline", exact: true }).click(); await page.waitForURL("**/#overview"); assert.equal((await poll(rejected)).status, "denied");
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  }
  console.log(JSON.stringify(measurements));
  console.log("Pairing: authenticated real API, code privacy, wrong code, direct overview, rejection, both languages/themes/widths and three engines passed");
} finally { server.close(); svc.stop(); await rm(dir, { recursive: true, force: true }); }
