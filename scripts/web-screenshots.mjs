import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { serve } from "@hono/node-server";
import { chromium } from "playwright";
import { LANGS, seedSampleDb } from "./store-sample.mjs";
import { createApp } from "../server/src/api.ts";
import { createMetrics } from "../server/src/metrics.ts";
import { Service } from "../server/src/service.ts";
import { writeLocale } from "../server/src/locale-store.ts";
import { setHostingEnabled } from "../server/src/hosting.ts";

const root = resolve(import.meta.dirname, "..");
for (const [language, labels] of Object.entries(LANGS)) {
  const directory = await mkdtemp(join(tmpdir(), "fi-web-capture-"));
  const db = new Database(Buffer.from(await seedSampleDb(language)));
  writeLocale(db, { preference: language, language });
  setHostingEnabled(db, true);
  const service = new Service({
    db, dataDir: directory, telegram: true,
    fetcher: async () => assert.fail("No Google Fi access during screenshots"),
    sender: { async send() { assert.fail("No message delivery during screenshots"); } },
  });
  const server = serve({
    fetch: createApp(service, service.login, createMetrics(db), join(root, "web/out")).fetch,
    hostname: "127.0.0.1", port: 0,
  });
  if (!server.listening) await new Promise(r => server.once("listening", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const output = join(root, "docs/screenshots/web", labels.locale);
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 }, locale: labels.locale, reducedMotion: "reduce",
    });
    await context.route("**/*", route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    await context.addInitScript(() => localStorage.setItem("googlefi-theme", "light"));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const shot = async name => {
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: join(output, name) });
      console.log(`Saved ${join(output, name)}`);
    };
    await page.goto(origin);
    await page.getByText("iPad", { exact: true }).first().waitFor();
    await page.getByText("9.12 / 10 GB").waitFor();
    await shot("overview-light.png");
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await shot("overview-dark.png");
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    for (const [tab, ready] of [["contacts", "@lin_example"], ["events", labels.ui.limitReached], ["faq", null]]) {
      await page.goto(`${origin}/#${tab}`);
      if (ready) await page.getByText(ready, { exact: true }).first().waitFor();
      else await page.getByRole("tabpanel", { name: language === "zh" ? "常见问题" : "FAQ", exact: true }).waitFor();
      await shot(`${tab}.png`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    service.stop();
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
}
