/* global chrome, indexedDB, console, Response, document, getComputedStyle, innerWidth, innerHeight */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { URL } from "node:url";
import { chromium } from "playwright";
import { runAxe } from "./axe.mjs";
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
// Collected just now: opening the options page must not find the account due.
db.prepare("INSERT INTO rounds (started_at, finished_at, account_id, ok) VALUES (?, ?, ?, 1)").run(Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000), "100000000001");
const bytes = Array.from(db.export());
source.close(); db.close();
const profile = await mkdtemp(join(tmpdir(), "fi-account-inline-"));
const extension = resolve("extension/dist/chrome-mv3");
const output = resolve(".scratch/account-inline");
await mkdir(output, { recursive: true });
const launch = () => chromium.launchPersistentContext(profile, { locale: "zh-CN", channel: "chromium", headless: true, reducedMotion: "reduce", args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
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
  await page.goto(`chrome-extension://${id}/options.html#accounts`);
  assert.equal(await page.getByRole("tab", { name: /^账号管理/ }).count(), 0, "no account management tab any more");
  assert.equal(await page.getByRole("tab", { name: "概览", exact: true }).getAttribute("aria-selected"), "true", "old #accounts link lands on the overview");
  const panel = page.getByRole("tabpanel", { name: "概览", exact: true });
  const table = panel.getByRole("table");
  await table.getByText("副卡 A", { exact: true }).waitFor();
  const state = () => page.evaluate(async () => (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/state" })).data);
  const fold = panel.getByRole("button", { name: /^(折叠|展开) / });
  assert.equal(await fold.getAttribute("aria-expanded"), "true");
  assert.equal(await fold.getAttribute("aria-label"), "折叠 我的 Fi");
  await fold.click();
  await table.waitFor({ state: "hidden" });
  await fold.click();
  await table.waitFor({ state: "visible" });
  const before = await state();
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime);
    globalThis.inlineSaves = { calls: 0, disconnects: 0, hold: true, release: null };
    chrome.runtime.sendMessage = async (message) => {
      if (message.path === "/api/config" && message.method === "PUT") {
        globalThis.inlineSaves.calls++;
        if (globalThis.inlineSaves.hold) await new Promise((resolve) => { globalThis.inlineSaves.release = resolve; });
      }
      if (/\/api\/cards\/[^/]+\/disconnect$/.test(message.path)) globalThis.inlineSaves.disconnects++;
      return original(message);
    };
  });
  await page.getByRole("button", { name: "编辑 副卡 A", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const limit = dialog.getByLabel("限额（GB）", { exact: true });
  const warn = dialog.getByLabel("提醒 %", { exact: true });
  const submit = dialog.getByRole("button", { name: "保存", exact: true });
  await limit.fill("12.5");
  await warn.fill("100");
  await submit.click();
  await page.waitForFunction(() => globalThis.inlineSaves.calls === 1);
  assert.equal(await submit.isDisabled(), true, "save button stays disabled while the request is pending");
  assert.equal(await page.evaluate(() => globalThis.inlineSaves.calls), 1);
  await page.evaluate(() => { globalThis.inlineSaves.hold = false; globalThis.inlineSaves.release(); });
  await dialog.locator("[data-invalid=true]").first().waitFor();
  assert.equal(await dialog.isVisible(), true, "dialog stays open after a validation failure");
  assert.equal(await warn.inputValue(), "100", "input is kept after a validation failure");
  const invalid = await state();
  assert.equal(invalid.cards.find((c) => c.id === "data_a").warningPercent, before.cards.find((c) => c.id === "data_a").warningPercent, "validation failure does not save");
  assert.equal(invalid.configVersion, before.configVersion);
  await warn.fill("85.5");
  await submit.click();
  await dialog.waitFor({ state: "hidden" });
  const saved = (await state());
  assert.equal(saved.cards.find((c) => c.id === "data_a").limitGb, 12.5);
  assert.equal(saved.cards.find((c) => c.id === "data_a").warningPercent, 85.5);
  assert.equal(saved.configVersion, before.configVersion + 1);
  await page.getByRole("button", { name: "编辑 副卡 A", exact: true }).click();
  await dialog.getByRole("combobox", { name: "联系人" }).click();
  const mainContact = before.contacts.find((c) => c.isMain);
  assert.equal(await page.getByRole("option").first().innerText(), mainContact.name);
  await page.getByRole("option", { name: mainContact.name, exact: true }).click();
  await submit.click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await state()).cards.find((c) => c.id === "data_a").contact, mainContact.key);
  await page.getByRole("button", { name: "编辑 副卡 A", exact: true }).click();
  await dialog.getByRole("combobox", { name: "联系人" }).click();
  await page.getByRole("option", { name: "未知", exact: true }).click();
  await submit.click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await state()).cards.find((c) => c.id === "data_a").contact, null);
  const inline = table.getByRole("combobox", { name: "联系人 副卡 A", exact: true });
  await inline.waitFor();
  assert.equal((await inline.innerText()).trim(), "未知");
  const unknownBox = await inline.boundingBox();
  assert.equal(await inline.evaluate((el) => getComputedStyle(el).color === getComputedStyle(el.closest("section")).color), false, "the unknown placeholder keeps its yellow warning style");
  await inline.click();
  await page.getByRole("option").first().waitFor();
  const options = await page.getByRole("option").allInnerTexts();
  assert.equal(options[0], mainContact.name, "main SIM contact comes first");
  assert.equal(options.at(-1), "未知");
  for (const c of before.contacts) assert.ok(options.includes(c.name), `options include ${c.name}`);
  const saveDone = page.evaluate(() => new Promise((resolve) => {
    const original = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = async (message) => {
      const response = await original.call(chrome.runtime, message);
      if (message.path === "/api/config" && message.method === "PUT") { chrome.runtime.sendMessage = original; resolve(response.status); }
      return response;
    };
  }));
  await page.getByRole("option", { name: mainContact.name, exact: true }).click();
  assert.equal(await saveDone, 200, "PUT /api/config returns 200");
  await inline.filter({ hasText: mainContact.name }).waitFor();
  await page.locator("[role=combobox][aria-label='联系人 副卡 A'][aria-busy=false]").waitFor();
  const namedBox = await inline.boundingBox();
  const cellBox = await inline.evaluate((el) => { const r = el.closest("td").getBoundingClientRect(); return { width: r.width }; });
  console.log(`Contact select width: unknown ${Math.round(unknownBox.width)}px, ${mainContact.name} ${Math.round(namedBox.width)}px, column ${Math.round(cellBox.width)}px`);
  assert.ok(namedBox.width > unknownBox.width + 8, `select width follows its content: unknown ${unknownBox.width}, ${mainContact.name} ${namedBox.width}`);
  assert.ok(namedBox.width < cellBox.width - 8, `select does not fill the column: ${namedBox.width} vs ${cellBox.width}`);
  await page.locator("[role=combobox][aria-label='联系人 副卡 A'][aria-busy=false]").waitFor();
  assert.equal((await state()).cards.find((c) => c.id === "data_a").contact, mainContact.key, "/api/state changed");
  await inline.click();
  await page.getByRole("option", { name: "未知", exact: true }).click();
  await table.getByRole("combobox", { name: "联系人 副卡 A", exact: true }).filter({ hasText: "未知" }).waitFor();
  const cleared = await (async () => { for (let i = 0; i < 50; i++) { const c = (await state()).cards.find((x) => x.id === "data_a").contact; if (c === null) return true; await page.waitForTimeout(100); } return false; })();
  assert.equal(cleared, true, "choosing unknown clears the contact");
  const mainSelect = table.getByRole("combobox", { name: "联系人 主卡", exact: true });
  await mainSelect.waitFor();
  assert.equal((await mainSelect.innerText()).trim(), mainContact.name, "main SIM row contact is a select showing the current contact");
  await mainSelect.click();
  await page.getByRole("option").first().waitFor();
  const mainOptions = await page.getByRole("option").allInnerTexts();
  assert.ok(!mainOptions.includes("未知"), "main SIM select has no unknown option");
  const unconnected = before.contacts.find((c) => !c.connected);
  assert.equal(unconnected.name, "未接通联系人");
  const unconnectedOption = page.getByRole("option", { name: unconnected.name, exact: true });
  assert.equal(await unconnectedOption.getAttribute("aria-disabled"), "true", "unconnected contact is disabled");
  assert.equal(await unconnectedOption.getAttribute("title"), "需先接通 Telegram");
  for (const c of before.contacts.filter((c) => c.connected)) assert.equal(await page.getByRole("option", { name: c.name, exact: true }).getAttribute("aria-disabled"), null, `${c.name} is selectable`);
  await page.keyboard.press("Escape");
  const putDone = () => page.evaluate(() => new Promise((resolve) => {
    const original = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = async (message) => {
      const response = await original.call(chrome.runtime, message);
      if (message.path === "/api/config" && message.method === "PUT") { chrome.runtime.sendMessage = original; resolve(response.status); }
      return response;
    };
  }));
  const other = before.contacts.find((c) => c.connected && !c.isMain);
  const mainSaved = putDone();
  await mainSelect.click();
  await page.getByRole("option", { name: other.name, exact: true }).click();
  assert.equal(await mainSaved, 200, "changing the main SIM contact: PUT /api/config returns 200");
  await mainSelect.filter({ hasText: other.name }).waitFor();
  await page.locator("[role=combobox][aria-label='联系人 主卡'][aria-busy=false]").waitFor();
  const moved = await state();
  assert.deepEqual(moved.adminContacts, [other.key], "admin follows the main SIM contact");
  assert.equal(moved.readiness.ready, true);
  const mainRestored = putDone();
  await mainSelect.click();
  await page.getByRole("option", { name: mainContact.name, exact: true }).click();
  assert.equal(await mainRestored, 200);
  await mainSelect.filter({ hasText: mainContact.name }).waitFor();
  assert.deepEqual((await state()).adminContacts, [mainContact.key]);
  const renameGroup = panel.getByRole("region", { name: "我的 Fi", exact: true });
  assert.ok(await panel.getByRole("button", { name: /^重命名 / }).count() >= 1, "account group has a rename button");
  const tipBox = page.locator("[data-slot=tooltip-content]");
  const periodNumbers = async (planGb) => {
    const st = await state();
    const account = st.accounts[0];
    const cards = st.cards.filter((c) => c.accountId === account.id);
    const cents = cards.reduce((sum, c) => sum + Math.round((c.usageGb ?? 0) * 100), 0);
    const sumLimit = cards.reduce((sum, c) => sum + c.limitGb, 0);
    const denominator = planGb ?? sumLimit;
    const used = (cents / 100).toFixed(2);
    const pct = Math.round(cents / 100 / denominator * 100);
    const left = Math.max(0, Math.ceil((account.cycle.end - st.now) / 86400));
    return { used, denominator, sumLimit, pct, left, text: `${used} / ${denominator} GB（${pct}%）`, aria: `周期用量 ${used} / ${denominator} GB，${pct}%，剩余 ${left} 天`, valuenow: String(Math.min(pct, 100)) };
  };
  const expectBar = async (group, planGb, why) => {
    const n = await periodNumbers(planGb);
    const bar = group.getByTestId("period-bar");
    await page.waitForFunction((aria) => document.querySelector("[data-testid=period-bar]")?.getAttribute("aria-label") === aria, n.aria);
    assert.equal(await bar.getAttribute("aria-valuenow"), n.valuenow, `${why}: progress value`);
    await bar.hover();
    await tipBox.filter({ hasText: n.text }).waitFor();
    assert.equal((await tipBox.innerText()).split("\n")[0].trim(), n.text, `${why}: tooltip first line`);
    await page.mouse.move(0, 0);
    await tipBox.waitFor({ state: "hidden" });
    return n;
  };
  const beforePlan = await expectBar(renameGroup, null, "without plan data, falls back to the sum of card limits");
  assert.equal(beforePlan.denominator, beforePlan.sumLimit);
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime);
    globalThis.accountPuts = [];
    chrome.runtime.sendMessage = async (message) => {
      if (/^\/api\/accounts\/[^/]+$/.test(message.path) && message.method === "PUT") globalThis.accountPuts.push(message.body);
      return original(message);
    };
  });
  const openRename = async (group) => {
    await group.getByRole("button", { name: /^重命名 / }).click();
    const dlg = page.getByRole("dialog");
    await dlg.waitFor();
    return { dlg, name: dlg.getByLabel("账号名称", { exact: true }), plan: dlg.getByLabel("套餐流量", { exact: true }), save: dlg.getByRole("button", { name: "保存", exact: true }) };
  };
  let rename = await openRename(renameGroup);
  assert.equal(await rename.name.inputValue(), "我的 Fi", "rename dialog shows the current name");
  assert.equal(await rename.plan.inputValue(), "", "empty when no plan data was set");
  assert.equal(await rename.plan.getAttribute("type"), "number");
  assert.equal(await rename.dlg.getByText("GB", { exact: true }).count(), 1, "GB unit text sits to the right of the input");
  assert.equal(await renameGroup.getByLabel("账号名称", { exact: true }).count(), 0, "no inline rename input any more");
  await page.screenshot({ path: join(output, "rename-dialog-1280.png") });
  await runAxe(page, "rename dialog");
  for (const bad of ["0", "-3", "1.5", "10001"]) {
    await rename.plan.fill(bad);
    await rename.name.fill("不该保存");
    await rename.save.click();
    await rename.dlg.locator("[data-invalid=true]").first().waitFor();
    assert.equal(await rename.dlg.getByText("套餐流量需为 1–10000 的整数", { exact: true }).count(), 1, `${bad} shows a one-line error`);
    assert.equal(await rename.dlg.isVisible(), true, "dialog stays open for an invalid value");
    assert.equal(await rename.plan.inputValue(), bad, "invalid value is kept in the input");
    assert.deepEqual(await page.evaluate(() => globalThis.accountPuts), [], `${bad} sends no PUT`);
  }
  await page.screenshot({ path: join(output, "rename-dialog-error-1280.png") });
  assert.equal((await state()).accounts[0].planGb, null);
  assert.equal((await state()).accounts[0].name, null, "default name is not stored");
  await rename.name.fill("工作账号");
  await rename.plan.fill("100");
  await rename.save.click();
  await rename.dlg.waitFor({ state: "hidden" });
  assert.deepEqual(await page.evaluate(() => globalThis.accountPuts), [{ name: "工作账号", planGb: 100 }], "save sends one PUT with name and planGb");
  const renamed = panel.getByRole("region", { name: "工作账号", exact: true });
  await renamed.getByRole("heading", { name: "工作账号", exact: true }).waitFor();
  assert.equal((await state()).accounts[0].name, "工作账号");
  assert.equal((await state()).accounts[0].planGb, 100);
  const withPlan = await expectBar(renamed, 100, "with plan data, the denominator is the plan data");
  assert.equal(withPlan.denominator, 100);
  assert.notEqual(withPlan.denominator, withPlan.sumLimit);
  await page.setViewportSize({ width: 1280, height: 900 });
  await renamed.getByTestId("period-bar").hover();
  await tipBox.filter({ hasText: withPlan.text }).waitFor();
  await page.screenshot({ path: join(output, "period-tooltip-plan-1280.png") });
  await page.mouse.move(0, 0);
  rename = await openRename(renamed);
  assert.equal(await rename.plan.inputValue(), "100", "reopening shows the saved plan data");
  await rename.plan.fill("");
  await rename.save.click();
  await rename.dlg.waitFor({ state: "hidden" });
  assert.deepEqual((await page.evaluate(() => globalThis.accountPuts)).at(-1), { planGb: null }, "clearing sends planGb: null and omits name when unchanged");
  assert.equal((await state()).accounts[0].planGb, null);
  await expectBar(renamed, null, "after clearing, falls back to the sum of card limits");
  for (const [width, height] of [[375, 812], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction((w) => innerWidth === w, width);
    rename = await openRename(renamed);
    await rename.plan.fill("100");
    await rename.plan.press("Tab");
    const m = await page.evaluate(() => {
      const d = document.querySelector("[role=dialog]").getBoundingClientRect();
      const inputs = [...document.querySelectorAll("[role=dialog] input")].map((i) => { const r = i.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width }; });
      const buttons = [...document.querySelectorAll("[role=dialog] button")].map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
      return { scroll: document.documentElement.scrollWidth, vw: innerWidth, vh: innerHeight, d: { l: d.left, r: d.right, t: d.top, b: d.bottom }, inputs, buttons };
    });
    console.log(`Rename dialog ${width}px: page scrollWidth ${m.scroll}, dialog ${Math.round(m.d.l)}–${Math.round(m.d.r)}, input widths ${m.inputs.map((i) => Math.round(i.w)).join("/")}`);
    assert.ok(m.scroll <= m.vw, `${width}px has no horizontal scroll: ${m.scroll} > ${m.vw}`);
    assert.ok(m.d.l >= 0 && m.d.r <= m.vw && m.d.b <= m.vh, `${width}px dialog stays in the viewport`);
    for (const i of m.inputs) assert.ok(i.l >= 0 && i.r <= m.vw, `${width}px inputs stay in the viewport`);
    for (const b of m.buttons) assert.ok(b.l >= 0 && b.r <= m.vw, `${width}px buttons stay in the viewport`);
    await page.screenshot({ path: join(output, `rename-dialog-${width}.png`) });
    await page.keyboard.press("Escape");
    await rename.dlg.waitFor({ state: "hidden" });
    assert.equal((await state()).accounts[0].planGb, null, "Esc closes without saving");
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForFunction(() => innerWidth === 1280);
  rename = await openRename(renamed);
  await rename.plan.fill("100");
  await rename.save.click();
  await rename.dlg.waitFor({ state: "hidden" });
  assert.equal((await state()).accounts[0].planGb, 100);
  await page.emulateMedia({ colorScheme: "dark" });
  rename = await openRename(renamed);
  await rename.plan.fill("0");
  await rename.save.click();
  await rename.dlg.locator("[data-invalid=true]").first().waitFor();
  await page.screenshot({ path: join(output, "rename-dialog-error-1280-dark.png") });
  await runAxe(page, "rename dialog dark");
  await page.keyboard.press("Escape");
  await rename.dlg.waitFor({ state: "hidden" });
  await renamed.getByTestId("period-bar").hover();
  await tipBox.filter({ hasText: "/ 100 GB" }).waitFor();
  await page.screenshot({ path: join(output, "period-tooltip-plan-1280-dark.png") });
  await page.mouse.move(0, 0);
  await page.emulateMedia({ colorScheme: "light" });
  for (const name of [/^已登录|^登录已失效/, /^识别联系人/, /^立即更新这个账号/]) await renamed.getByRole("button", { name }).waitFor();
  await page.screenshot({ path: join(output, "overview-account-controls.png"), fullPage: true });
  assert.equal(await table.getByRole("columnheader", { name: "删除", exact: true }).count(), 0);
  assert.equal(await table.getByRole("columnheader", { name: "状态", exact: true }).count(), 0, "overview has no status column");
  assert.equal(await table.getByText("正常", { exact: true }).count(), 0, "no badge for the normal status");
  assert.equal(await table.getByRole("button", { name: /^删除 / }).count(), 0);
  assert.equal(await table.getByRole("row").count(), 4, "disconnected data SIM B is not in the card table");
  assert.deepEqual(await table.locator("tbody tr").evaluateAll((rows) => rows.map((row) => row.cells.length)), [4, 4, 4]);
  assert.equal((await state()).cards.length, 4, "disconnected card is still kept in the database");
  const verifyConnection = async (table, view) => {
    const beforeRequests = await page.evaluate(() => globalThis.inlineSaves.disconnects);
    assert.equal(await table.locator("tbody tr", { hasText: "副卡 B" }).count(), 0, "disconnected data SIM is hidden");
    assert.equal(await table.locator("svg.lucide-unplug").count(), 0, "no read-only disconnect icon");
    assert.equal(await table.getByRole("button", { name: /^断开 / }).count(), 2, "Only connected data-only SIMs offer manual disconnection");
    assert.equal(await table.locator("svg.lucide-plug").count(), 2, "Connected data-only SIMs display a plug");
    await table.getByRole("button", { name: "断开 副卡 A", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "取消" }).click();
    assert.equal(await table.locator("tbody tr", { hasText: "副卡 A" }).first().locator("svg.lucide-unplug").count(), 0, "connected data SIM shows no disconnect icon");
    await page.screenshot({ path: join(output, `${view}-connection.png`), fullPage: true });
    assert.equal(await page.evaluate(() => globalThis.inlineSaves.disconnects), beforeRequests, "no disconnect request is sent");
    const after = await state();
    assert.equal(after.cards.length, 4);
    assert.equal(after.cards.find((c) => c.id === "data_a").disconnected, false);
  };
  await verifyConnection(table, "overview");
  {
    const bells = table.locator("[data-testid^='alert-toggle-']");
    const tip = page.locator("[data-slot=tooltip-content]");
    assert.equal(await bells.count(), 3, "one alert bell per shown card, main SIM included");
    const layout = (display) => page.waitForFunction((display) => getComputedStyle(document.querySelector("tbody tr")).display === display, display);
    for (const [width, display] of [[1280, "table-row"], [375, "grid"]]) {
      await page.setViewportSize({ width, height: 900 });
      await layout(display);
      const rows = await table.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => {
        const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
        return { bell: r(tr.querySelector("[data-testid^='alert-toggle-']")), plug: tr.querySelector("svg.lucide-plug") ? r(tr.querySelector("svg.lucide-plug").closest("button")) : null, name: r(tr.querySelector("button[aria-label^='编辑']")) };
      }));
      for (const r of rows) assert.ok(r.bell.w >= 36 && r.bell.h >= 36, `${width}px bell hit area ≥36px: ${r.bell.w}x${r.bell.h}`);
      const xs = rows.map((r) => r.bell.x);
      assert.ok(Math.max(...xs) - Math.min(...xs) < 1, `${width}px bells on main and data SIM rows share a left edge: ${xs.join(",")}`);
      for (const r of rows.filter((r) => r.plug)) {
        assert.ok(r.plug.x >= r.bell.x + r.bell.w - 1, `${width}px bell is left of the plug`);
        assert.ok(Math.abs(r.plug.y - r.bell.y) < 1, `${width}px bell and plug are on one line`);
      }
      if (width === 375) for (const r of rows) assert.ok(r.bell.y < r.name.y + r.name.h && r.bell.y + r.bell.h > r.name.y, `375px bell shares the first line with the card name: ${r.bell.y} vs ${r.name.y}`);
      console.log(`Bell ${width}px: left edges ${xs.map(Math.round).join("/")}, size ${rows[0].bell.w}x${rows[0].bell.h}`);
      await page.screenshot({ path: join(output, `bells-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await layout("table-row");
    await page.evaluate(() => {
      const original = chrome.runtime.sendMessage.bind(chrome.runtime);
      globalThis.bellPuts = [];
      chrome.runtime.sendMessage = async (message) => {
        const response = await original(message);
        if (message.path === "/api/config" && message.method === "PUT") globalThis.bellPuts.push({ status: response.status, alerts: message.body.config.cards.find((c) => c.id === "data_a").alertsEnabled });
        return response;
      };
    });
    const bell = table.getByTestId("alert-toggle-data_a");
    assert.equal(await bell.getAttribute("aria-pressed"), "true", "on by default");
    assert.equal(await bell.getAttribute("aria-label"), "告警");
    assert.equal((await state()).cards.find((c) => c.id === "data_a").alertsEnabled, true);
    await bell.hover();
    await tip.filter({ hasText: "告警已开启，点击关闭" }).waitFor();
    await bell.click();
    await page.waitForFunction(() => globalThis.bellPuts.length === 1);
    assert.deepEqual(await page.evaluate(() => globalThis.bellPuts), [{ status: 200, alerts: false }], "click sends PUT /api/config with alertsEnabled=false");
    assert.equal(await page.getByRole("alertdialog").count(), 0, "toggle has no confirmation dialog");
    await page.locator("[data-testid=alert-toggle-data_a][aria-pressed=false]").waitFor();
    await tip.filter({ hasText: "告警已关闭，点击开启" }).waitFor();
    assert.equal(await bell.locator("svg.lucide-bell-off").count(), 1, "off shows a crossed-out bell");
    assert.equal((await state()).cards.find((c) => c.id === "data_a").alertsEnabled, false, "/api/state persisted");
    await page.screenshot({ path: join(output, "bell-off.png") });
    await page.reload();
    await table.getByTestId("alert-toggle-data_a").waitFor();
    assert.equal(await table.getByTestId("alert-toggle-data_a").getAttribute("aria-pressed"), "false", "still off after reload");
    await runAxe(page, "overview bell off");
    await table.getByTestId("alert-toggle-data_a").click();
    await page.locator("[data-testid=alert-toggle-data_a][aria-pressed=true]").waitFor();
    assert.equal((await state()).cards.find((c) => c.id === "data_a").alertsEnabled, true, "clicking again turns it back on");
    await page.mouse.move(0, 0);
  }
  await runAxe(page, "overview 1280 light");
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: join(output, `overview-${width}.png`), fullPage: true });
    await page.evaluate(() => document.querySelectorAll("section[aria-label='Notifications alt+T'], ol.toaster").forEach((el) => { el.style.display = "none"; }));
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
    for (const name of [/^已登录|^登录已失效/, /^识别联系人/, /^立即更新这个账号/, /^(折叠|展开) /, /^重命名 /]) {
      const button = renamed.getByRole("button", { name });
      await button.waitFor();
      const box = await button.boundingBox();
      assert.ok(box.width >= (String(name).includes("立即更新") ? 32 : 36) && box.height >= (String(name).includes("立即更新") ? 32 : 36), `${width}px header button ${name} hit area ≥36px (${box.width}x${box.height})`);
      assert.ok(box.x >= 0 && box.x + box.width <= width, `${width}px header button ${name} stays in the viewport`);
    }
    const [loginBox, scanBox] = await Promise.all([renamed.getByRole("button", { name: /^已登录|^登录已失效/ }).boundingBox(), renamed.getByRole("button", { name: /^立即更新这个账号/ }).boundingBox()]);
    assert.ok(scanBox.x > loginBox.x, `${width}px action buttons are grouped`);
    await page.screenshot({ path: join(output, `header-${width}-light.png`), clip: await renamed.boundingBox() });
    await renamed.getByRole("button", { name: /^已登录|^登录已失效/ }).click();
    const menu = page.getByRole("menu");
    await menu.waitFor();
    assert.deepEqual(await menu.getByRole("menuitem").allInnerTexts(), ["重新登录"]);
    await menu.getByRole("menuitemcheckbox", { name: "失效时自动登录" }).waitFor();
    const menuBox = await menu.boundingBox();
    assert.ok(menuBox.x >= 0 && menuBox.x + menuBox.width <= width, `${width}px login menu does not overflow`);
    for (const item of await menu.locator("[role^=menuitem]").all()) assert.ok((await item.boundingBox()).height < 40, `${width}px menu items are single-line`);
    await page.screenshot({ path: join(output, `header-${width}-menu.png`) });
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await runAxe(page, `header ${width}px`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(output, "overview-dark.png"), fullPage: true });
  await runAxe(page, "overview 1280 dark");
  const putMain = (patch) => page.evaluate(async (patch) => {
    const { data } = await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/config/export" });
    Object.assign(data.config.cards.find((c) => c.id === "main"), patch);
    return (await chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/config", method: "PUT", body: { baseVersion: data.version, config: data.config } })).status;
  }, patch);
  const mainRow = () => table.locator("tbody tr", { has: page.getByRole("button", { name: /^编辑 主卡/ }) });
  assert.equal(await putMain({ displayName: "主卡 tg-owner_main" }), 200);
  await page.reload();
  await mainRow().getByRole("img", { name: "已识别，在联系人列表里", exact: true }).waitFor();
  assert.equal(await mainRow().getByRole("button", { name: /识别到 tg-/ }).count(), 0);
  const manual = await page.evaluate(async (c) => (await chrome.runtime.sendMessage({ type: "monitor:request", path: `/api/contacts/${c.key}`, method: "PUT", body: { name: c.name, telegramUsername: "owner_main" } })).status, mainContact);
  assert.equal(manual, 200);
  await page.reload();
  await mainRow().getByRole("combobox", { name: /^联系人 主卡/ }).waitFor();
  assert.equal((await state()).contacts.find((c) => c.key === mainContact.key).telegramSource, "manual");
  assert.equal(await mainRow().getByRole("img", { name: "已识别，在联系人列表里", exact: true }).count(), 0, "a manually entered username matching the card name is not shown as recognized");
  assert.equal(await putMain({ contact: other.key }), 200);
  await page.reload();
  await mainRow().getByRole("combobox", { name: /^联系人 主卡/ }).filter({ hasText: other.name }).waitFor();
  assert.equal(await mainRow().getByRole("img", { name: "已识别，在联系人列表里", exact: true }).count(), 0, "card name handle not matching the contact is not shown as recognized");
  assert.equal(await mainRow().getByRole("button", { name: /识别到 tg-/ }).count(), 0, "main SIM shows no add-contact button");
  assert.deepEqual(errors, []);
  console.log("Overview with merged account management passed: no account management tab, #accounts lands on overview, card dialog edits limit and alert, dialog kept on validation failure, no double submit while saving, account group rename and account actions, delete column removed with card count unchanged, no disconnect button on main SIM, connected data SIMs need confirmation, disconnected data SIMs hidden, cancel sends no disconnect request.");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
