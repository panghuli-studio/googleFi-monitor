/* global chrome, indexedDB, Response */
// Made-up sample data and a Chromium launch of the production extension build seeded with it, shared by the store
// screenshots and the capture scenes. Needs `npm run build:extension:production` first.
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";
import { openPortableDb } from "../extension/src/database.ts";
import { bindAccount, currentVersion, registerAccount, saveConfig, setLoginOk, setSetting } from "../server/src/store.ts";
import { setNextCyclePayment } from "../server/src/card-payments.ts";

const root = resolve(import.meta.dirname, "..");
export const EXTENSION = join(root, "extension/dist/production/chrome-mv3");
// Made-up sample values only: store images and capture scenes must never show a real account, number, device, Telegram
// user, domain or private address.
const ACCOUNT = "100000000001";
const SECOND_ACCOUNT = "100000000002";
export const SERVER = "https://monitor.example.com";
const BOT = "fi_usage_example_bot";
const GiB = 1024 ** 3;
const DAY = 86400;

// Per-language sample data and the UI labels the store script clicks; everything else is shared.
export const LANGS = {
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

/** The extension's portable database filled with the sample accounts, cards, contacts, usage and alerts. */
export async function seedSampleDb(lang) {
  const L = LANGS[lang];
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
  const bytes = db.export();
  db.close();
  return bytes;
}

/**
 * Starts headless Chromium with the production extension in `profile`, seeded with the sample database, with every
 * outside request answered by stubs or refused. `recordVideo` applies to the returned context only, not the seeding run.
 */
export async function launchSeeded(profile, { lang, viewport, recordVideo }) {
  const bytes = Array.from(await seedSampleDb(lang));
  const launch = (extra = {}) => chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, reducedMotion: "reduce", colorScheme: "light", locale: LANGS[lang].locale, timezoneId: "Asia/Shanghai",
    viewport, args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`], ...extra,
  });
  const seeding = await launch();
  try {
    const worker = seeding.serviceWorkers()[0] ?? await seeding.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    // The first page load checks the Fi session; keep it offline and let it finish before seeding, or it writes over the seed.
    await worker.evaluate(() => {
      const original = globalThis.fetch;
      globalThis.fetch = (input, init) => new URL(String(input)).protocol === "chrome-extension:" ? original(input, init) : Promise.reject(new TypeError("offline"));
    });
    const warm = await seeding.newPage();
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
  } finally {
    await seeding.close();
  }

  const context = await launch(recordVideo ? { recordVideo } : {});
  context.setDefaultTimeout(10_000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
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
  return { context, id };
}
