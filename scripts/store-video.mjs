/* global chrome, indexedDB, Response, console, document, process */
// Records the raw screen footage for the Chrome Web Store demo and promo videos from the production extension build,
// using made-up sample data only. The HyperFrames project in docs/store/video/ edits this footage into the final cuts.
// Run `npm run store:video -- --lang zh --render <dir>` (or `--lang en`): footage goes to docs/store/video/footage/<lang>/
// (git-ignored), then both cuts render to <dir>/review-<lang>.mp4 and <dir>/promo-<lang>.mp4. Without --render only the
// footage is recorded. Chromium runs headless: nothing opens on the desktop. Needs ffmpeg and ffprobe on PATH
// (or FFMPEG=/path/to/ffmpeg for the recording step).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { openPortableDb } from "../extension/src/database.ts";
import { bindAccount, currentVersion, saveConfig, setLoginOk, setSetting } from "../server/src/store.ts";
import en from "../web/src/locales/en.ts";
import zh from "../web/src/locales/zh.ts";

const { values: args } = parseArgs({ options: { lang: { type: "string", default: "zh" }, render: { type: "string" } } });
const root = resolve(import.meta.dirname, "..");
const extension = join(root, "extension/dist/production/chrome-mv3");
const project = join(root, "docs/store/video");
const output = join(project, "footage", args.lang);
// Pinned so a re-recorded language renders with the same compositor as the first one.
const HYPERFRAMES = "hyperframes@0.10.4";
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const SIZE = { width: 1280, height: 800 };
// The popup is a fixed 392 px wide. Headless Chromium will not shrink a window that narrow and screencast frames never
// exceed the CSS viewport, so the popup page is zoomed 2x inside a full-size window and cropped: the edit can then
// enlarge it without blur.
const POPUP_ZOOM = 2;
const SCALE = 2;
const FPS = 30;

// Made-up sample values only: the video must never show a real account, number, device, Telegram user, domain or private address.
const ACCOUNT = "100000000001";
const SERVER = "https://monitor.example.com";
const BOT = "fi_usage_example_bot";
const TOKEN = "123456789:sample-token-not-real";
const GiB = 1024 ** 3;
const DAY = 86400;

// Per-language sample data (the English set matches scripts/store-screenshots.mjs). The few UI labels the script
// clicks by name come from the interface's own message files, so a renamed label cannot silently break a run.
const LANGS = {
  zh: {
    locale: "zh-CN",
    timezone: "Asia/Shanghai",
    account: "家庭套餐",
    cards: { main: "我的 Pixel", ipad: "iPad", hotspot: "随身 Wi-Fi", car: "车载平板" },
    contacts: { me: "我", lin: "小林", mom: "妈妈" },
    events: [
      ["cycle_start", "新账期开始（家庭套餐）", "所有卡用量归零"],
      ["incident_open", "Google 登录失效", "需要重新登录 Google Fi。"],
      ["incident_recover", "已恢复：Google 登录失效", "账户页已能正常读取。"],
      ["card_warning", "达到提醒阈值", "iPad 用量 9.12 / 10 GB（91%）"],
      ["card_warning", "达到提醒阈值", "车载平板 用量 4.52 / 5 GB（90%）"],
      ["card_action", "达到限额", "车载平板 用量 5.00 / 5 GB（100%）"],
    ],
    messages: zh,
  },
  en: {
    locale: "en-US",
    timezone: "America/Los_Angeles",
    account: "Family plan",
    cards: { main: "My Pixel", ipad: "iPad", hotspot: "Travel Wi-Fi", car: "Car tablet" },
    contacts: { me: "Me", lin: "Lin", mom: "Mom" },
    events: [
      ["cycle_start", "New billing cycle (Family plan)", "All SIM usage reset"],
      ["incident_open", "Google sign-in expired", "Sign in to Google Fi again."],
      ["incident_recover", "Resolved: Google sign-in expired", "The account page can be read again."],
      ["card_warning", "Alert level reached", "iPad used 9.12 / 10 GB (91%)"],
      ["card_warning", "Alert level reached", "Car tablet used 4.52 / 5 GB (90%)"],
      ["card_action", "Limit reached", "Car tablet used 5.00 / 5 GB (100%)"],
    ],
    messages: en,
  },
};
const L = LANGS[args.lang];
assert.ok(L, `unknown --lang ${args.lang}; use ${Object.keys(LANGS).join(" or ")}`);

// Sample database: the same shape as scripts/store-screenshots.mjs, with Telegram notifications off so the video can turn them on.
const db = await openPortableDb();
bindAccount(db, ACCOUNT);
const cards = [
  { id: "main", role: "main", limitGb: 15, used: 4.36, contact: "me" },
  { id: "ipad", role: "data_only", limitGb: 10, used: 9.12, contact: "lin" },
  { id: "hotspot", role: "data_only", limitGb: 20, used: 7.84, contact: "me" },
  { id: "car", role: "data_only", limitGb: 5, used: 5, contact: "mom" },
];
saveConfig(db, {
  adminContacts: ["me"],
  intervalHours: 6,
  timeoutMinutes: 10,
  contacts: Object.entries(L.contacts).map(([key, name], i) => ({ key, name, chatId: String(1001 + i) })),
  cards: cards.map((c, i) => ({ id: c.id, accountId: ACCOUNT, fiDeviceId: `device-100000000000000000${i + 1}`, displayName: L.cards[c.id], role: c.role, limitGb: c.limitGb, warningPercent: 90, autoDisconnect: false, alertsEnabled: true, contact: c.contact })),
}, currentVersion(db));
for (const [i, key] of Object.keys(L.contacts).entries()) {
  db.prepare("UPDATE contacts SET chat_id = ?, connected_at = 1, tg_id = ?, tg_source = 'verified' WHERE key = ?").run(String(1001 + i), `${key}_example`, key);
}
db.prepare("UPDATE accounts SET name = ?, plan_gb = 60").run(L.account);
setSetting(db, "storage_state", JSON.stringify({ cookies: [], origins: [] }));
setLoginOk(db, true);
setSetting(db, "telegram_token", TOKEN);
setSetting(db, "telegram_bot_username", BOT);
setSetting(db, "telegram_enabled", "0");

const now = Math.floor(Date.now() / 1000);
const cycleStart = now - 12 * DAY;
const dayStarts = Array.from({ length: 30 }, (_, i) => cycleStart + i * DAY);
// A fixed uneven shape so the usage chart has visible days instead of a flat line.
const SHAPE = [0.07, 0.08, 0.06, 0.09, 0.1, 0.08, 0.07, 0.09, 0.1, 0.08, 0.09, 0.09];
// A recent successful round keeps the account from being due: otherwise the page's sign-in check starts a Fi read that
// never answers here, and that read holds the service lock the notification and hosting switches wait on.
db.prepare("INSERT INTO rounds (id, started_at, finished_at, ok, account_id) VALUES (1, ?, ?, 1, ?)").run(now - 610, now - 600, ACCOUNT);
for (const c of cards) {
  const bytes = Math.round(c.used * GiB);
  const daily = dayStarts.map((_, i) => (i < SHAPE.length ? Math.round(bytes * SHAPE[i]) : 0));
  db.prepare("INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily) VALUES (1, ?, ?, ?, ?, ?, ?, ?)")
    .run(c.id, now - 600, cycleStart, cycleStart + 30 * DAY, bytes, JSON.stringify(dayStarts), JSON.stringify(daily));
  db.prepare("INSERT OR REPLACE INTO card_state (card_id, last_success_at) VALUES (?, ?)").run(c.id, now - 600);
}
const ages = [11 * DAY, 3 * DAY + 5 * 3600, 3 * DAY + 4 * 3600, DAY + 2 * 3600, 5 * 3600, 2 * 3600];
for (const [i, [kind, title, detail]] of L.events.entries()) {
  db.prepare("INSERT INTO events (created_at, kind, title, detail) VALUES (?, ?, ?, ?)").run(now - ages[i], kind, title, detail);
}
const bytes = Array.from(db.export());
db.close();

const run = (cmd, argv) => new Promise((ok, fail) => {
  const child = spawn(cmd, argv, { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  child.stderr.on("data", (d) => { err += d; });
  child.on("error", fail);
  child.on("close", (code) => (code === 0 ? ok() : fail(new Error(`${cmd} exited ${code}\n${err.slice(-2000)}`))));
});

// Chromium only sends a frame when the page repaints, so each frame keeps its arrival time and ffmpeg holds it until
// the next one: pauses in the script become still footage instead of being skipped.
async function record(page, name, size, steps, crop) {
  const dir = join(output, `.frames-${name}`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const frames = [];
  const writes = [];
  const markers = [];
  const start = Date.now();
  const elapsed = () => (Date.now() - start) / 1000;
  // Each step starts at a fixed time so the captions and cuts in docs/store/video/ line up in every language.
  // A step that overruns its slot fails the run instead of silently pushing the edit out of sync.
  const mark = async (label, at) => {
    assert.ok(elapsed() <= at + 0.25, `${name}: step "${label}" was due at ${at}s but started at ${elapsed().toFixed(2)}s`);
    while (elapsed() < at) await page.waitForTimeout(Math.min(100, (at - elapsed()) * 1000));
    markers.push({ label, t: Number(elapsed().toFixed(3)) });
  };
  await page.screencast.start({
    size, quality: 95,
    onFrame: ({ data }) => {
      const file = `${String(frames.length).padStart(5, "0")}.jpg`;
      frames.push({ file, t: elapsed() });
      writes.push(writeFile(join(dir, file), data));
    },
  });
  // Keep the pointer but drop Playwright's action captions: they would print selectors into the footage.
  await page.screencast.showActions({ cursor: "pointer", duration: 700, style: { title: "display: none" } });
  try {
    await steps(mark);
  } finally {
    await page.screencast.stop();
  }
  const end = elapsed();
  await Promise.all(writes);
  assert.ok(frames.length > 0, `${name}: no frames captured`);
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${((frames[i + 1]?.t ?? end) - f.t).toFixed(4)}`).join("\n");
  await writeFile(join(dir, "frames.txt"), `ffconcat version 1.0\n${list}\nfile '${frames.at(-1).file}'\n`);
  const file = join(output, `${name}.mp4`);
  await run(FFMPEG, ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "frames.txt"),
    "-vf", `fps=${FPS},${crop ? `crop=${crop.width}:${crop.height}:0:0,` : `scale=${size.width}:${size.height}:flags=lanczos,`}format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-movflags", "+faststart", file]);
  await rm(dir, { recursive: true, force: true });
  console.log(`saved ${file} (${end.toFixed(1)} s, ${frames.length} frames)`);
  return { file: `${name}.mp4`, duration: Number(end.toFixed(3)), ...(crop ?? size), markers };
}

const hold = (page, ms) => page.waitForTimeout(ms);
const typeInto = async (locator, text) => {
  await locator.click();
  await locator.press("ControlOrMeta+a");
  await locator.pressSequentially(text, { delay: 110 });
};

await mkdir(output, { recursive: true });
const profile = await mkdtemp(join(tmpdir(), "fi-store-video-"));
const launch = () => chromium.launchPersistentContext(profile, {
  channel: "chromium", headless: true, colorScheme: "light", locale: L.locale, timezoneId: L.timezone,
  viewport: SIZE, deviceScaleFactor: SCALE, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
let context = await launch();
const clips = [];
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

  const errors = [];
  const watch = (page) => page.on("pageerror", (error) => errors.push(error.message));

  // 1. Toolbar popup: every line's usage at a glance.
  const popup = await context.newPage();
  watch(popup);
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByText(L.cards.car, { exact: true }).first().waitFor();
  await popup.evaluate(() => document.fonts.ready);
  await hold(popup, 800);
  await popup.evaluate((zoom) => { document.documentElement.style.zoom = String(zoom); }, POPUP_ZOOM);
  await hold(popup, 300);
  const box = await popup.locator("main").boundingBox();
  const popupCrop = { width: Math.ceil(box.width / 2) * 2, height: Math.ceil(box.height / 2) * 2 };
  assert.ok(popupCrop.width <= SIZE.width && popupCrop.height <= SIZE.height, `popup ${popupCrop.width}x${popupCrop.height} does not fit the window`);
  await popup.mouse.move(popupCrop.width - 40, popupCrop.height - 20);
  clips.push(await record(popup, "popup", SIZE, async (mark) => {
    await mark("popup", 0);
    await hold(popup, 1200);
    for (const key of ["car", "ipad", "hotspot", "main"]) {
      await popup.getByText(L.cards[key], { exact: true }).first().hover();
      await hold(popup, 800);
    }
    await mark("open-overview", 7.6);
    await popup.getByRole("button", { name: L.messages.popup.openOverview }).hover();
    await hold(popup, 1200);
  }, popupCrop));
  await popup.close();

  // 2. Options page: overview, notifications, one line's settings, contacts, alert log, hosting.
  const page = await context.newPage();
  watch(page);
  await page.goto(`chrome-extension://${id}/options.html#overview`);
  await page.locator("#card-ipad").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(1180, 760);
  await hold(page, 800);
  const tab = (i) => page.getByRole("tab").nth(i);
  clips.push(await record(page, "options", SIZE, async (mark) => {
    await mark("overview", 0);
    await hold(page, 1500);
    await page.locator("#card-car").hover();
    await hold(page, 1000);
    await page.locator("#card-ipad").hover();
    await hold(page, 1000);

    await mark("notify-on", 5);
    await page.getByRole("switch", { name: L.messages.notify.label, exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#bot-token").waitFor();
    await hold(page, 700);
    await typeInto(dialog.locator("#bot-token"), TOKEN);
    await hold(page, 500);
    await dialog.getByRole("button").last().click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByText(`@${BOT}`).waitFor();
    await hold(page, 1600);

    await mark("edit-card", 15.5);
    await page.locator("#card-ipad button").first().click();
    const edit = page.getByRole("dialog");
    await edit.locator("#lim").waitFor();
    await hold(page, 800);
    await typeInto(edit.locator("#lim"), "12");
    await hold(page, 400);
    await typeInto(edit.locator("#w"), "80");
    await hold(page, 500);
    await edit.locator("#ct").click();
    const option = page.getByRole("option", { name: L.contacts.me, exact: true });
    await option.waitFor();
    await hold(page, 700);
    await option.click();
    await hold(page, 800);
    await edit.getByRole("button", { name: L.messages.common.save, exact: true }).click();
    await edit.waitFor({ state: "hidden" });
    await page.locator("#card-ipad").getByText("9.12 / 12 GB").waitFor();
    await page.locator("#card-ipad").hover();
    await hold(page, 2000);

    await mark("contacts", 29.5);
    await tab(1).click();
    await page.getByText("lin_example").first().waitFor();
    await hold(page, 2600);

    await mark("events", 33);
    await tab(2).click();
    await page.getByText(L.events.at(-1)[2], { exact: true }).first().waitFor();
    await hold(page, 2800);

    await mark("hosting", 36.5);
    await tab(0).click();
    await page.locator("#card-ipad").waitFor();
    await hold(page, 800);
    await page.getByRole("switch", { name: L.messages.hosting.label, exact: true }).click();
    const host = page.getByRole("dialog");
    await host.locator("#server-address").waitFor();
    await hold(page, 600);
    await typeInto(host.locator("#server-address"), SERVER);
    await hold(page, 500);
    await host.getByRole("button").last().click();
    await host.getByLabel(/4821/).waitFor();
    await hold(page, 3000);
    await mark("end", 49.5);
  }));

  assert.deepEqual(errors, [], "no script errors on the pages");
} catch (error) {
  for (const p of context.pages()) await p.screenshot({ path: join(output, `failure-${context.pages().indexOf(p)}.png`) }).catch(() => {});
  throw error;
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
await writeFile(join(output, "clips.json"), `${JSON.stringify({ lang: args.lang, fps: FPS, clips }, null, 2)}\n`);
console.log(`saved ${join(output, "clips.json")}`);

if (args.render) {
  const dest = resolve(args.render);
  await mkdir(dest, { recursive: true });
  await copyFile(join(root, "extension/public/icon/128.png"), join(project, "footage/icon-128.png"));
  const variables = JSON.stringify({ lang: args.lang, popupSrc: `footage/${args.lang}/popup.mp4`, optionsSrc: `footage/${args.lang}/options.mp4` });
  for (const [cut, composition] of [["review", "index.html"], ["promo", "promo.html"]]) {
    const file = join(dest, `${cut}-${args.lang}.mp4`);
    // HYPERFRAMES_BIN points at an already installed CLI of the same version, for machines where npx cannot download it.
    const [cmd, ...pre] = process.env.HYPERFRAMES_BIN ? [process.env.HYPERFRAMES_BIN] : ["npx", "-y", HYPERFRAMES];
    await run(cmd, [...pre, "render", project, "-c", composition, "-o", file, "--quality", "delivery", "--video-frame-format", "png", "--variables", variables]);
    console.log(`rendered ${file}`);
  }
}
