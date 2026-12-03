/* global chrome, indexedDB, console, Response, document, innerWidth, scrollTo */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { URL } from "node:url";
import { chromium } from "playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setLoginOk, setSetting } from "../src/store.ts";
import { bindChats, configuredDb } from "./helpers.ts";
import { cutOffFi, settleFiCheck } from "./settle-fi.mjs";

const source = configuredDb();
const db = await openPortableDb();
const config = loadConfig(source);
saveConfig(db, config, currentVersion(db));
bindChats(db, config.contacts);
bindAccount(db, "100000000001");
setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
setLoginOk(db, true);
db.prepare("UPDATE cards SET disconnected = 1 WHERE id = ?").run("data_b");
{
  // The period bar only exists once an account has a sample in the current cycle.
  const nowSec = Math.floor(Date.now() / 1000);
  const start = nowSec - 7 * 86400;
  const dayStarts = JSON.stringify(Array.from({ length: 30 }, (_, i) => start + i * 86400));
  for (const [id, gb] of [["main", 1.25], ["data_a", 3.4], ["data_b", 0.5], ["data_c", 2.1]]) {
    const card = config.cards.find((c) => c.id.startsWith(id));
    if (!card) continue;
    const daily = JSON.stringify(Array.from({ length: 7 }, () => Number((gb / 7).toFixed(4))));
    db.prepare("INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily) VALUES (1, ?, ?, ?, ?, ?, ?, ?)").run(card.id, nowSec, start, start + 30 * 86400, Math.round(gb * 1024 ** 3), dayStarts, daily);
  }
}
db.prepare("INSERT INTO contacts (key, name) VALUES ('c9', '未接通联系人')").run();
db.prepare("UPDATE contacts SET tg_id = 'owner_main' WHERE key = 'admin'").run();
setSetting(db, "telegram_bot_username", "sample_bot");
setSetting(db, "telegram_relay_url", "https://monitor.example.ts.net");
setSetting(db, "telegram_relay_token", "test-client-credential");
const bytes = Array.from(db.export());
source.close(); db.close();
const profile = await mkdtemp(join(tmpdir(), "fi-faq-"));
const extension = resolve("extension/dist/chrome-mv3");
const output = resolve(".scratch/faq");
await mkdir(output, { recursive: true });
const launch = () => chromium.launchPersistentContext(profile, { locale: "zh-CN", channel: "chromium", headless: true, hasTouch: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
let context = await launch();
try {
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const warm = await context.newPage();
  await cutOffFi(worker);
  await warm.goto(`chrome-extension://${id}/options.html`);
  assert.equal((await warm.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).status, 200);
  await settleFiCheck(warm);
  await warm.close();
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
  }, bytes);
  await context.close();
  context = await launch();
  context.setDefaultTimeout(5000);
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await worker.evaluate(() => {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.protocol === "chrome-extension:") return original(input, init);
      if (url.origin === "https://monitor.example.ts.net" && url.pathname === "/relay/snapshot") {
        const { contacts } = JSON.parse(init.body);
        return Response.json({ botUsername: "sample_bot", lastSyncedAt: Math.floor(Date.now() / 1000), contacts: contacts.map((c, i) => ({ key: c.key, chatId: c.key === "c9" ? null : String(1001 + i), connectedAt: c.key === "c9" ? null : 1, invitePending: false, inviteExpiresAt: null })) });
      }
      if (url.origin === "https://monitor.example.ts.net" && url.pathname === "/relay/messages") return Response.json({ status: "queued" });
      throw new Error("test must not reach real Google Fi or Telegram");
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`chrome-extension://${id}/options.html#overview`);
  const rename = page.getByRole("button", { name: /^重命名 / });
  await rename.waitFor();
  await page.keyboard.press("Tab");
  await rename.focus();
  const tooltip = page.locator("[data-slot=tooltip-content][data-open]");
  await tooltip.waitFor();
  assert.match(await tooltip.textContent(), /重命名/);
  await page.keyboard.press("Escape");
  await tooltip.waitFor({ state: "hidden" });
  const usage = page.getByRole("button", { name: /^识别联系人：/ });
  await usage.hover();
  await tooltip.waitFor();
  const more = tooltip.getByRole("link", { name: "了解更多" });
  await more.click();
  await page.waitForURL("**#/faq/rec");
  const faq = page.getByRole("tabpanel", { name: "常见问题", exact: true });
  const question = faq.getByRole("button", { name: "联系人图标的颜色是什么意思？", exact: true });
  assert.equal(await question.getAttribute("aria-expanded"), "true");
  assert.match(await faq.textContent(), /绿色表示已关联联系人/);
  await question.click();
  assert.equal(await question.getAttribute("aria-expanded"), "false");
  await question.focus();
  await page.keyboard.press("Enter");
  assert.equal(await question.getAttribute("aria-expanded"), "true");
  await page.getByRole("tab", { name: "概览", exact: true }).click();
  await page.getByRole("tab", { name: "常见问题", exact: true }).tap();
  await question.waitFor();
  const beforeTouch = await question.getAttribute("aria-expanded");
  await question.tap();
  await page.waitForFunction(({ name, before }) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)?.getAttribute("aria-expanded") !== before, { name: "联系人图标的颜色是什么意思？", before: beforeTouch });
  assert.notEqual(await question.getAttribute("aria-expanded"), beforeTouch);
  await page.goto(`chrome-extension://${id}/options.html#/faq/hosting`);
  await page.getByRole("button", { name: "什么是托管？", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "什么是托管？", exact: true }).getAttribute("aria-expanded"), "true");
  assert.match(await page.getByText(/在插件里填服务器地址/).textContent(), /本机停止采集.*离线时保留缓存/);
  const navBox = await page.getByRole("tab", { name: "常见问题", exact: true }).boundingBox();
  assert.equal(navBox.width, 208, "FAQ nav item shows its full text");
  assert.equal(navBox.height, 44);
  const rows = await page.locator("[data-tip-id]").count();
  assert.ok(rows >= 40, `only ${rows} icon legend rows`);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => { document.documentElement.classList.toggle("dark", theme === "dark"); document.documentElement.style.colorScheme = theme; }, theme);
      await page.evaluate(() => scrollTo(0, 0));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width} ${theme} page overflows`);
      await page.screenshot({ path: join(output, `faq-${width}-${theme}.png`), fullPage: false });
    }
  }
  assert.deepEqual(errors, []);
  console.log(`FAQ: focus tooltip, Esc close, mouse tooltip links and touch FAQ controls, deep links, keyboard collapse and ${rows} icon legend rows passed; no horizontal overflow at 375/1280 in light and dark`);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
