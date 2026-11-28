/* global chrome, indexedDB, console, Response, document, scrollTo, requestAnimationFrame */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { URL } from "node:url";
import { chromium } from "playwright";
import { openPortableDb } from "../../extension/src/database.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setLoginOk, setSetting } from "../src/store.ts";
import { bindChats, configuredDb } from "./helpers.ts";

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
setSetting(db, "telegram_relay_url", "https://googlefi.tail1eafd1.ts.net");
setSetting(db, "telegram_relay_token", "test-client-credential");
db.prepare("UPDATE accounts SET plan_gb = 100").run();
const bytes = Array.from(db.export());
source.close(); db.close();
const profile = await mkdtemp(join(tmpdir(), "fi-account-inline-"));
const extension = resolve("extension/dist/chrome-mv3");
const output = resolve("docs/store/assets");
await mkdir(output, { recursive: true });
const launch = () => chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
let context = await launch();
try {
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const id = new URL(worker.url()).host;
  const warm = await context.newPage();
  await warm.goto(`chrome-extension://${id}/options.html`);
  assert.equal((await warm.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" }))).status, 200);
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
      if (url.origin === "https://googlefi.tail1eafd1.ts.net" && url.pathname === "/relay/snapshot") {
        const { contacts } = JSON.parse(init.body);
        return Response.json({ botUsername: "sample_bot", lastSyncedAt: Math.floor(Date.now() / 1000), contacts: contacts.map((c, i) => ({ key: c.key, chatId: c.key === "c9" ? null : String(1001 + i), connectedAt: c.key === "c9" ? null : 1, invitePending: false, inviteExpiresAt: null })) });
      }
      if (url.origin === "https://googlefi.tail1eafd1.ts.net" && url.pathname === "/relay/messages") return Response.json({ status: "queued" });
      throw new Error("测试禁止访问真实 Google Fi 或 Telegram");
    };
  });
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`chrome-extension://${id}/options.html`);
  await page.getByRole("button", { name: "编辑 副卡 A", exact: true }).waitFor();
  for (const [tab, filename] of [["概览", "overview.png"], ["联系人", "contacts.png"], ["基本设置", "settings.png"], ["常见问题", "faq.png"]]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await page.evaluate(async () => { scrollTo(0, 0); await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
    await page.screenshot({ path: join(output, filename) });
  }
  console.log("商店截图已生成，尺寸 1280×800，使用脱敏样本。");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
