/* global chrome, indexedDB, Response, console, document */
// Captures the Chrome Web Store screenshots from the production extension build, using made-up sample data only.
// Run `npm run store:screenshots` for both languages, or `npm run store:screenshots -- --lang en|zh` for one;
// output goes to docs/store/assets/<lang>/.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { openPortableDb } from "../extension/src/database.ts";
import { bindAccount, currentVersion, registerAccount, saveConfig, setLoginOk, setSetting } from "../server/src/store.ts";
import { setNextCyclePayment } from "../server/src/card-payments.ts";

const root = resolve(import.meta.dirname, "..");
const extension = join(root, "extension/dist/production/chrome-mv3");
const SIZE = { width: 1280, height: 800 };
// Made-up sample values only: store images must never show a real account, number, device, Telegram user, domain or private address.
const ACCOUNT = "100000000001";
const SECOND_ACCOUNT = "100000000002";
const SERVER = "https://monitor.example.com";
const BOT = "fi_usage_example_bot";
const GiB = 1024 ** 3;
const DAY = 86400;

// Per-language sample data and the UI labels the script clicks; everything else is shared.
const LANGS = {
  zh: {
    locale: "zh-CN",
    cards: ["我的 Pixel", "iPad", "工作 Pixel", "车载平板"],
    contacts: ["我", "小林", "妈妈"],
    account: "家庭套餐",
    secondAccount: "工作套餐",
    events: [
      ["cycle_start", "新账期开始（家庭套餐）", "所有卡用量归零"],
      ["incident_open", "Google 登录失效", "需要重新登录 Google Fi。"],
      ["incident_recover", "已恢复：Google 登录失效", "账户页已能正常读取。"],
      ["card_warning", "达到提醒阈值", "iPad 用量 9.12 / 10 GB（91%）"],
      ["card_warning", "达到提醒阈值", "车载平板 用量 4.52 / 5 GB（90%）"],
      ["card_action", "达到限额", "车载平板 用量 5.00 / 5 GB（100%）"],
    ],
    ui: { contacts: "联系人", events: "提醒记录", overview: "概览", hosting: "托管", hostingTitle: "开启托管", address: "服务器地址", connect: "连接", code: "配对码", limitReached: "达到限额" },
  },
  en: {
    locale: "en-US",
    cards: ["My Pixel", "iPad", "Work Pixel", "Car tablet"],
    contacts: ["Me", "Lin", "Mom"],
    account: "Family plan",
    secondAccount: "Work plan",
    events: [
      ["cycle_start", "New billing cycle (Family plan)", "All SIM usage reset"],
      ["incident_open", "Google sign-in expired", "Sign in to Google Fi again."],
      ["incident_recover", "Resolved: Google sign-in expired", "The account page can be read again."],
      ["card_warning", "Alert level reached", "iPad used 9.12 / 10 GB (91%)"],
      ["card_warning", "Alert level reached", "Car tablet used 4.52 / 5 GB (90%)"],
      ["card_action", "Limit reached", "Car tablet used 5.00 / 5 GB (100%)"],
    ],
    ui: { contacts: "Contacts", events: "Alert log", overview: "Overview", hosting: "Hosting", hostingTitle: "Turn on hosting", address: "Server address", connect: "Connect", code: "Pairing code", limitReached: "Limit reached" },
  },
};
const { values: args } = parseArgs({ options: { lang: { type: "string", default: "all" } } });
const langs = args.lang === "all" ? Object.keys(LANGS) : [args.lang];
for (const lang of langs) assert.ok(LANGS[lang], `unknown --lang ${lang}; use ${Object.keys(LANGS).join(", ")} or all`);
for (const lang of langs) await capture(lang, LANGS[lang]);

async function capture(lang, L) {
  const output = join(root, "docs/store/assets", lang);
  await mkdir(output, { recursive: true });
  const db = await openPortableDb();
  bindAccount(db, ACCOUNT);
  registerAccount(db, SECOND_ACCOUNT, 1);
  const cards = [
    { id: "main", name: L.cards[0], role: "main", limitGb: 15, used: 4.36, contact: "me" },
    { id: "ipad", name: L.cards[1], role: "data_only", limitGb: 10, used: 9.12, contact: "lin" },
    { id: "hotspot", name: L.cards[2], role: "main", limitGb: 20, used: 7.84, contact: "me" },
    { id: "car", name: L.cards[3], role: "data_only", limitGb: 5, used: 5, contact: "mom" },
  ];
  saveConfig(db, {
    adminContacts: ["me"],
    intervalHours: 6,
    timeoutMinutes: 10,
    contacts: [
      { key: "me", name: L.contacts[0], chatId: "1001" },
      { key: "lin", name: L.contacts[1], chatId: "1002" },
      { key: "mom", name: L.contacts[2], chatId: "1003" },
    ],
    cards: cards.map((c, i) => ({ id: c.id, accountId: i < 2 ? ACCOUNT : SECOND_ACCOUNT, fiDeviceId: `device-100000000000000000${i + 1}`, displayName: c.name, role: c.role, limitGb: c.limitGb, monthlyFeeCents: [2500, 1500, 2000, 0][i], warningPercent: 90, autoDisconnect: false, alertsEnabled: true, contact: c.contact })),
  }, currentVersion(db));
  for (const [key, chatId, username] of [["me", "1001", "me_example"], ["lin", "1002", "lin_example"], ["mom", "1003", "mom_example"]]) {
    db.prepare("UPDATE contacts SET chat_id = ?, connected_at = 1, tg_id = ?, tg_source = 'verified' WHERE key = ?").run(chatId, username, key);
  }
  for (const [key, wechat] of [["lin", "lin_example_wx"], ["mom", "mom_example_wx"]]) {
    db.prepare("UPDATE contacts SET wechat = ? WHERE key = ?").run(wechat, key);
  }
  db.prepare("UPDATE accounts SET name = ?, plan_gb = 25 WHERE id = ?").run(L.account, ACCOUNT);
  db.prepare("UPDATE accounts SET name = ?, plan_gb = 25 WHERE id = ?").run(L.secondAccount, SECOND_ACCOUNT);
  setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
  setLoginOk(db, true);
  setLoginOk(db, true, SECOND_ACCOUNT);
  setSetting(db, "telegram_token", "123456789:sample-token-not-real");
  setSetting(db, "telegram_bot_username", BOT);

  const now = Math.floor(Date.now() / 1000);
  const cycleStart = now - 12 * DAY;
  const dayStarts = Array.from({ length: 30 }, (_, i) => cycleStart + i * DAY);
  // A fixed uneven shape so the usage chart has visible days instead of a flat line.
  const SHAPE = [0.07, 0.08, 0.06, 0.09, 0.1, 0.08, 0.07, 0.09, 0.1, 0.08, 0.09, 0.09];
  for (const c of cards) {
    const bytes = Math.round(c.used * GiB);
    const daily = dayStarts.map((_, i) => (i < SHAPE.length ? Math.round(bytes * SHAPE[i]) : 0));
    db.prepare("INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily) VALUES (1, ?, ?, ?, ?, ?, ?, ?)")
      .run(c.id, now - 600, cycleStart, cycleStart + 30 * DAY, bytes, JSON.stringify(dayStarts), JSON.stringify(daily));
    db.prepare("INSERT OR REPLACE INTO card_state (card_id, last_success_at) VALUES (?, ?)").run(c.id, now - 600);
  }
  setNextCyclePayment(db, "ipad", { cycleStart: cycleStart + 30 * DAY, received: true, baseVersion: currentVersion(db) }, now);
  // Rows without a message code are shown as stored, so each language seeds its own wording.
  const AGES = [11 * DAY, 3 * DAY + 5 * 3600, 3 * DAY + 4 * 3600, DAY + 2 * 3600, 5 * 3600, 2 * 3600];
  for (const [age, [kind, title, detail]] of AGES.map((age, i) => [age, L.events[i]])) db.prepare("INSERT INTO events (created_at, kind, title, detail) VALUES (?, ?, ?, ?)").run(now - age, kind, title, detail);
  const bytes = Array.from(db.export());
  db.close();

  const profile = await mkdtemp(join(tmpdir(), `fi-store-screenshots-${lang}-`));
  const launch = () => chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, reducedMotion: "reduce", colorScheme: "light", locale: L.locale, timezoneId: "Asia/Shanghai",
    viewport: SIZE, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  let context = await launch();
  try {
    let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    // The first page load checks the Fi session; keep it offline and let it finish before seeding, or it writes over the seed.
    await worker.evaluate(() => {
      const original = globalThis.fetch;
      globalThis.fetch = (input, init) => new URL(String(input)).protocol === "chrome-extension:" ? original(input, init) : Promise.reject(new TypeError("offline"));
    });
    const warm = await context.newPage();
    await warm.goto(`chrome-extension://${id}/options.html`);
    await warm.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/detect", method: "POST" }));
    await worker.evaluate(async (bytes) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("keyval-store");
        request.onsuccess = () => {
          const database = request.result;
          const tx = database.transaction("keyval", "readwrite");
          tx.objectStore("keyval").put(new Uint8Array(bytes), "monitor-database:production");
          tx.oncomplete = () => { database.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
      });
    }, bytes);
    await context.close();

    context = await launch();
    context.setDefaultTimeout(10_000);
    worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    await worker.evaluate(({ server, bot }) => {
      chrome.permissions.request = async () => true;
      chrome.tabs.create = async () => ({});
      const original = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input));
        if (url.protocol === "chrome-extension:") return original(input, init);
        if (url.origin === "https://api.telegram.org") {
          const method = url.pathname.split("/").at(-1);
          return Response.json({ ok: true, result: method === "getMe" ? { id: 123456789, is_bot: true, first_name: "Fi Usage", username: bot } : method === "getUpdates" ? [] : true });
        }
        if (url.origin === server) {
          if (url.pathname === "/relay/info") return Response.json({ app: "googlefi-monitor", devicePairing: 1 });
          if (url.pathname === "/relay/pair/start") return Response.json({ id: "a".repeat(48), code: "4821", deviceSecret: "sample", expiresAt: Math.floor(Date.now() / 1000) + 600, intervalSeconds: 60, verificationUrl: `${server}/#/pair?id=${"a".repeat(48)}` });
          if (url.pathname.startsWith("/relay/pair/")) return Response.json({ status: "pending", intervalSeconds: 60 }, { status: 202 });
        }
        // Google Fi never answers: a failed read would add an incident to the alert log, and a real one would replace the sample data.
        if (url.origin === "https://fi.google.com") return new Promise(() => {});
        throw new TypeError(`unexpected request ${url.origin}`);
      };
    }, { server: SERVER, bot: BOT });

    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const shot = async (name) => {
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(output, name) });
      console.log(`Saved ${join(output, name)}`);
    };
    const tab = (name) => page.getByRole("tab", { name, exact: true });

    await page.goto(`chrome-extension://${id}/options.html#overview`);
    await page.getByText("iPad", { exact: true }).first().waitFor();
    await page.getByText("9.12 / 10 GB").waitFor();
    await shot("overview.png");
    await page.emulateMedia({ colorScheme: "dark" });
    await shot("overview-dark.png");
    await page.emulateMedia({ colorScheme: "light" });

    await tab(L.ui.contacts).click();
    await page.getByText("lin_example").first().waitFor();
    await shot("contacts.png");

    await tab(L.ui.events).click();
    await page.getByText(L.ui.limitReached, { exact: true }).waitFor();
    await shot("events.png");

    await tab(L.ui.overview).click();
    await page.getByRole("switch", { name: L.ui.hosting, exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: L.ui.hostingTitle, exact: true }).waitFor();
    await dialog.getByRole("textbox", { name: L.ui.address }).fill(SERVER);
    await dialog.getByRole("button", { name: L.ui.connect, exact: true }).click();
    await dialog.getByRole("textbox", { name: L.ui.code, exact: true }).waitFor();
    assert.equal(await dialog.getByRole("textbox", { name: L.ui.code, exact: true }).inputValue(), "4821");
    await shot("hosting.png");

    assert.deepEqual(errors, [], "page has no script errors");
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
}
