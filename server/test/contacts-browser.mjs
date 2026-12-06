/* global console, document, getComputedStyle, innerWidth, structuredClone, window, navigator */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { chromium } from "playwright";
import { runAxe } from "./axe.mjs";
import { buildState } from "../src/api-core.ts";
import { Service } from "../src/service.ts";
import { configuredDb } from "./helpers.ts";

const dataDir = await mkdtemp(join(tmpdir(), "fi-contacts-"));
const db = configuredDb();
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("test must not send real Telegram messages"); } } });
let state = buildState(service);
state.telegram = { ...state.telegram, configured: true, botUsername: "fixture_bot" };
const contact = (key, name, extra = {}) => ({ key, name, isMain: false, cardIds: [], connected: false, connectedAt: null, invitePending: false, inviteExpiresAt: null, telegramUsername: null, telegramSource: null, ...extra });
const dataCards = state.cards.filter((c) => c.role === "data_only");
const secondAccount = { ...state.accounts[0], id: "100000000002", name: "第二账号" };
state.contacts = [
  contact("admin", "管理员", { isMain: true, connected: true, connectedAt: 1, telegramUsername: "owner_main", telegramSource: "verified", cardIds: [dataCards[0].id] }),
  contact("c1", "手填联系人", { telegramUsername: "manual_user", telegramSource: "manual", invitePending: true, cardIds: [dataCards[1].id] }),
  contact("c2", "已接通卡名", { connected: true, connectedAt: 1, telegramUsername: "from_name", telegramSource: "name" }),
  contact("c3", "已验证", { connected: true, connectedAt: 1, telegramUsername: "verified_user", telegramSource: "verified" }),
  contact("c4", "无用户名"),
];
const retiredCard = { ...dataCards[0], id: "retired-data", disconnected: true, status: "disconnected" };
state.cards.push(retiredCard);
state.contacts[0].cardIds.push(retiredCard.id);
const requests = [];
const app = new Hono();
app.get("/api/state", (c) => c.json(state));
app.put("/api/contacts/:key", async (c) => {
  const body = await c.req.json();
  requests.push({ method: "PUT", path: c.req.path, body });
  const ct = state.contacts.find((x) => x.key === c.req.param("key"));
  if (body.telegramUsername === "taken_name") return c.json({ error: "该用户名已属于另一个联系人" }, 400);
  ct.name = body.name;
  if (body.wechat !== undefined) ct.wechat = body.wechat || null;
  if (body.telegramUsername !== undefined) {
    ct.telegramUsername = body.telegramUsername || null;
    ct.telegramSource = body.telegramUsername ? "manual" : null;
  }
  return c.json({ ok: true });
});
app.delete("/api/contacts/:key", (c) => {
  requests.push({ method: "DELETE", path: c.req.path });
  state.contacts = state.contacts.filter((x) => x.key !== c.req.param("key"));
  return c.json({ ok: true });
});
app.post("/api/contacts", async (c) => {
  requests.push({ method: "POST", path: c.req.path, body: await c.req.json() });
  return c.json({ contactKey: "new", link: "https://t.me/fixture_bot?start=x", expiresAt: 1 });
});
app.get("/api/*", (c) => c.json([]));
app.use("/*", serveStatic({ root: resolve("web/out") }));
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
await new Promise((resolve) => server.once("listening", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chromium", headless: true });
const context = await browser.newContext({ locale: "zh-CN", viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
const page = await context.newPage();
page.setDefaultTimeout(5000);
const output = resolve(".scratch/contacts");
await mkdir(output, { recursive: true });
await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
const axe = (label) => runAxe(page, label);
const center = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const rowOf = (text) => panel().getByRole("row").filter({ hasText: text });
const colorOf = (locator) => locator.evaluate((el) => getComputedStyle(el).color);
const cssColor = (value) => page.evaluate((v) => { const p = document.createElement("i"); p.style.color = v; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; }, value);
function panel() { return page.getByRole("tabpanel", { name: "联系人" }); }
const openContacts = async () => {
  await page.goto(origin);
  await page.getByRole("tab", { name: "联系人", exact: true }).click();
  await rowOf("管理员").waitFor();
};
const tipOf = async (locator, text) => {
  await page.mouse.move(0, 0);
  await locator.hover();
  await page.getByText(text, { exact: true }).first().waitFor({ state: "visible" });
  await page.mouse.move(0, 0);
  await page.getByText(text, { exact: true }).first().waitFor({ state: "hidden" });
};
const geometry = async (label) => {
  const add = await panel().getByRole("button", { name: "添加联系人", exact: true }).boundingBox();
  const rows = panel().getByRole("row");
  const lastRow = await rows.last().boundingBox();
  const ops = await rows.last().getByRole("button", { name: /^删除 / }).boundingBox();
  const head = await page.getByRole("columnheader", { name: "操作" }).locator("svg").boundingBox();
  const numbers = { addX: center(add).x, deleteX: center(ops).x, addY: add.y, lastRowBottom: lastRow.y + lastRow.height, headX: center(head).x, groupCenterX: center(ops).x };
  assert.ok(add.y >= numbers.lastRowBottom - 1, `${label}: + sits below the last row`);
  assert.ok(Math.abs(numbers.addX - numbers.deleteX) <= 1, `${label}: + aligns with the delete icon ${JSON.stringify(numbers)}`);
  assert.ok(Math.abs(numbers.headX - numbers.groupCenterX) <= 1.5, `${label}: header wrench is centered over delete ${JSON.stringify(numbers)}`);
  console.log(label, JSON.stringify(Object.fromEntries(Object.entries(numbers).map(([k, v]) => [k, Math.round(v * 10) / 10]))));
};

try {
  await openContacts();
  assert.equal(await panel().getByRole("heading").count(), 0, "no duplicate contacts heading inside the card");
  const header = await page.getByRole("columnheader").allTextContents();
  assert.equal(header.join(""), "昵称Telegram微信", "nickname, Telegram and WeChat headers have text");
  await page.getByRole("columnheader", { name: "负责的卡" }).waitFor();
  assert.equal(await page.getByRole("columnheader", { name: "操作" }).locator("svg.lucide-wrench").count(), 1, "actions column header is a wrench");

  const rows = state.contacts.length;
  assert.equal(await panel().getByRole("row").count(), rows + 1);
  for (const c of state.contacts) {
    const row = rowOf(c.name);
    assert.equal(await row.getByRole("button", { name: `编辑 ${c.name}`, exact: true }).count(), 0, `${c.name} uses row editing`);
    assert.equal(await row.locator("svg.lucide-pencil").count(), 0, `${c.name} row has no pencil`);
    assert.equal(await row.getByRole("cell").first().getByRole("button").count(), 0, "nickname cell has no button");
    assert.equal(await row.getByRole("cell").nth(1).locator("svg.lucide-pencil").count(), 0, "Telegram cell has no pencil");
  }
  await geometry("1280 + and actions column");

  const colors = { ok: await cssColor("var(--ok)"), fg: await cssColor("var(--foreground)") };
  const chatLink = (name) => rowOf(name).getByRole("link", { name: /在 Telegram 中与/ });
  assert.equal(await colorOf(chatLink("已验证")), colors.ok, "connected and verified is green");
  assert.equal(await colorOf(chatLink("管理员")), colors.ok);
  assert.notEqual(await colorOf(chatLink("已接通卡名")), colors.ok, "username from the card name is not green");
  assert.equal(await colorOf(chatLink("手填联系人")), colors.fg, "manually entered username uses the normal text color");
  assert.equal(await chatLink("无用户名").count(), 0, "no chat target without a username");

  // Clicking the nickname cell does nothing.
  const before = requests.length;
  await rowOf("手填联系人").getByRole("cell").first().click();
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(requests.length, before);

  // The hourglass stays.
  await rowOf("手填联系人").getByRole("img", { name: "等待对方点开始" }).waitFor();

  // Main SIM row: delete is a dimmed icon, clicking does not delete, hover and focus both show a tip.
  const mainDelete = rowOf("管理员").getByRole("button", { name: /^删除 管理员/ });
  assert.equal(await mainDelete.getAttribute("aria-disabled"), "true");
  assert.equal(await mainDelete.getAttribute("disabled"), null, "aria-disabled, not disabled, so it stays focusable");
  assert.ok(Number(await mainDelete.evaluate((el) => getComputedStyle(el).opacity)) < 1, "dimmed");
  await mainDelete.click({ force: true });
  assert.equal(requests.filter((r) => r.method === "DELETE").length, 0, "deleting the main SIM contact sends no request");
  await tipOf(mainDelete, "主卡联系人，先给主卡换联系人");
  await rowOf("管理员").focus();
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Tab");
    if (await mainDelete.evaluate((el) => el === document.activeElement)) break;
  }
  await page.getByText("主卡联系人，先给主卡换联系人", { exact: true }).first().waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await page.screenshot({ path: join(output, "contacts-light-1280.png"), fullPage: true });
  await axe("contacts page 1280");

  // An unconfirmed main SIM contact's username opens the overview's bot dialog, where they confirm it is them.
  const admin = state.contacts.find((c) => c.key === "admin");
  Object.assign(admin, { connected: false, connectedAt: null });
  await openContacts();
  await rowOf("管理员").getByRole("button", { name: /确认本人身份/ }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "通知设置" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("tab", { name: "概览", exact: true, selected: true }).waitFor();
  await page.getByRole("tab", { name: "联系人", exact: true }).click();
  await page.getByRole("tab", { name: "概览", exact: true }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.getByRole("dialog").count(), 0, "coming back to the overview does not reopen the bot dialog");
  Object.assign(admin, { connected: true, connectedAt: 1 });
  await openContacts();

  // Edit dialog: manual usernames are editable; @ and spaces are stripped and lowercased; one-line validation error.
  await rowOf("手填联系人").getByRole("cell").first().dblclick();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "编辑 手填联系人" }).waitFor();
  assert.equal(await dialog.getByRole("textbox").count(), 3, "dialog has nickname, Telegram and WeChat inputs");
  const tg = dialog.getByRole("textbox", { name: "Telegram", exact: true });
  assert.equal(await tg.inputValue(), "manual_user");
  assert.equal(await tg.getAttribute("readonly"), null);
  await tg.fill("@ Ab Cd");
  assert.equal(await tg.inputValue(), "abcd", "@ and spaces stripped, lowercased");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  assert.equal(await dialog.getByRole("alert").count(), 1, "validation error is a single line");
  assert.equal(await dialog.getByRole("alert").textContent(), "5–32 位字母、数字或下划线");
  await page.screenshot({ path: join(output, "contacts-edit-error-1280.png") });
  assert.equal(await tg.getAttribute("aria-invalid"), "true");
  assert.equal(requests.filter((r) => r.method === "PUT").length, 0, "no request when invalid");
  await tg.fill("12345678");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  assert.equal(await dialog.getByRole("alert").count(), 1, "all digits is not a username");
  await tg.fill("");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(requests.filter((r) => r.method === "PUT").at(-1), { method: "PUT", path: "/api/contacts/c1", body: { name: "手填联系人", telegramUsername: "", baseVersion: state.configVersion } }, "clearing sends an empty string");
  await rowOf("手填联系人").getByRole("button", { name: /邀请 手填联系人$/ }).getByText("—", { exact: true }).waitFor();

  await rowOf("无用户名").getByRole("cell").first().dblclick();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "昵称", exact: true }).fill("新昵称");
  await dialog.getByRole("textbox", { name: "Telegram", exact: true }).fill("@New_Name1");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(requests.filter((r) => r.method === "PUT").at(-1).body, { name: "新昵称", telegramUsername: "new_name1", baseVersion: state.configVersion });
  await rowOf("新昵称").getByRole("link").getByText("@new_name1", { exact: true }).waitFor();
  await rowOf("新昵称").getByRole("button", { name: /邀请 新昵称$/ }).hover();
  // Icon tips come from one dictionary entry per state (since the unified tooltips), so an unconnected contact's
  // invite tip no longer appends the username source; the source shows once they are connected (tg_manual).
  await page.getByText("点击发送邀请", { exact: true }).first().waitFor({ state: "visible" });
  await page.mouse.move(0, 0);

  // The dialog stays open when the server rejects the change.
  await rowOf("新昵称").getByRole("cell").first().dblclick();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Telegram", exact: true }).fill("taken_name");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByText("该用户名已属于另一个联系人", { exact: true }).waitFor();
  assert.equal(await dialog.count(), 1, "dialog stays after rejection");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // Renaming only omits telegramUsername; a verified username is read-only with a lock.
  await rowOf("已验证").getByRole("cell").first().dblclick();
  dialog = page.getByRole("dialog");
  const lockedTg = dialog.getByRole("textbox", { name: "Telegram", exact: true });
  assert.equal(await lockedTg.inputValue(), "verified_user");
  assert.equal(await lockedTg.getAttribute("readonly"), "", "verified is read-only");
  assert.equal(await dialog.locator("svg.lucide-lock").count(), 1, "shows a lock");
  await page.screenshot({ path: join(output, "contacts-edit-verified-1280.png") });
  // The lock's accessible name and its tooltip are the same copy.
  await dialog.getByRole("img", { name: "由机器人记录，对方给机器人发消息时自动更新" }).hover();
  await page.getByText("由机器人记录，对方给机器人发消息时自动更新", { exact: true }).last().waitFor({ state: "visible" });
  await dialog.getByRole("textbox", { name: "昵称", exact: true }).fill("已验证改名");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(requests.filter((r) => r.method === "PUT").at(-1).body, { name: "已验证改名", baseVersion: state.configVersion }, "verified does not send telegramUsername");
  await rowOf("已验证改名").waitFor();

  // The main contact is editable.
  await rowOf("管理员").getByRole("cell").first().dblclick();
  assert.equal(await page.getByRole("dialog").getByRole("heading", { name: "编辑 管理员" }).count(), 1);
  await page.keyboard.press("Escape");

  // A regular contact can be deleted.
  await rowOf("无用户名").count();
  await rowOf("已接通卡名").getByRole("button", { name: "删除 已接通卡名", exact: true }).click();
  await rowOf("已接通卡名").waitFor({ state: "detached" });
  assert.deepEqual(requests.filter((r) => r.method === "DELETE").map((r) => r.path), ["/api/contacts/c2"]);

  assert.equal(await rowOf("管理员").getByRole("button", { name: /^查看 / }).count(), 1, "same-name retired card is hidden");
  await panel().getByRole("button", { name: "添加联系人", exact: true }).click();
  assert.equal(await page.getByRole("dialog").getByRole("checkbox").count(), dataCards.length, "retired cards cannot be assigned");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });

  await rowOf("管理员").getByRole("cell").first().dblclick();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "微信", exact: true }).fill(" fixture_wx ");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(requests.filter((r) => r.method === "PUT").at(-1).body.wechat, "fixture_wx");
  await rowOf("管理员").getByRole("button", { name: "复制微信号 fixture_wx", exact: true }).first().waitFor();
  await page.evaluate(() => { window.copiedWechat = null; Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: async (value) => { window.copiedWechat = value; } }); });
  await rowOf("管理员").getByRole("button", { name: "复制微信号 fixture_wx", exact: true }).first().click();
  assert.equal(await page.evaluate(() => window.copiedWechat), "fixture_wx");
  await page.getByText("微信号已复制", { exact: true }).waitFor();
  assert.equal(await chatLink("管理员").getAttribute("href"), "https://t.me/owner_main");
  assert.equal(requests.filter((r) => r.path === "/api/telegram/test").length, 0, "contact actions do not send bot tests");

  // Assigned cards: no color dot with one account; color dots with two.
  const cardBtn = rowOf("管理员").getByRole("button", { name: /^查看 / });
  assert.equal(await cardBtn.locator("[title]").count(), 0, "no color dot with a single account");
  state = structuredClone(state);
  state.accounts.push(secondAccount);
  state.cards.find((c) => c.id === dataCards[1].id).accountId = secondAccount.id;
  await openContacts();
  const dot = rowOf("手填联系人").getByRole("button", { name: /^查看 / }).locator("span[title]");
  await dot.waitFor();
  assert.equal(await dot.getAttribute("title"), "第二账号");
  assert.equal(await dot.evaluate((el) => getComputedStyle(el).color), await cssColor("var(--acct-2)"), "color dot matches the overview account dot (--acct-N)");
  const linkBtn = rowOf("手填联系人").getByRole("button", { name: /^查看 / });
  assert.equal(await colorOf(linkBtn), await cssColor("var(--muted-foreground)"), "assigned cards use the secondary text color");
  assert.equal(await linkBtn.evaluate((el) => getComputedStyle(el).textDecorationLine), "none");
  await linkBtn.hover();
  assert.equal(await linkBtn.evaluate((el) => getComputedStyle(el).textDecorationLine), "underline", "underline appears on hover");
  await page.mouse.move(0, 0);

  // Dark theme
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(output, "contacts-dark-1280.png"), fullPage: true });
  await axe("contacts page 1280 dark");
  await page.emulateMedia({ colorScheme: "light" });

  // Narrow screen
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await page.screenshot({ path: join(output, "contacts-light-375.png"), fullPage: true });
  await geometry("375 + and actions column");
  await rowOf("手填联系人").getByRole("cell").first().dblclick();
  await page.getByRole("dialog").waitFor();
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await page.screenshot({ path: join(output, "contacts-edit-375.png") });
  await axe("edit dialog 375");
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(output, "contacts-dark-375.png"), fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 900 });

  // Telegram not connected yet: contacts can still be added (#151), so + stays enabled and opens the dialog.
  state = structuredClone(state);
  state.contacts.find((c) => c.isMain).connected = false;
  await openContacts();
  const add = panel().getByRole("button", { name: "添加联系人", exact: true });
  assert.equal(await add.getAttribute("aria-disabled"), null);
  await tipOf(add, "添加联系人");
  await add.click();
  await page.getByRole("dialog").getByRole("heading", { name: "添加联系人" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.screenshot({ path: join(output, "contacts-unconnected-1280.png"), fullPage: true });
  await axe("Telegram not connected");

  // Empty state: only the add row and the empty-state icon remain.
  state = structuredClone(state);
  state.contacts = [];
  await page.goto(origin);
  await page.getByRole("tab", { name: "联系人", exact: true }).click();
  await panel().getByRole("img", { name: "还没有联系人" }).waitFor();
  assert.equal(await panel().getByRole("row").count(), 1, "empty state has only the header row");
  assert.equal(await panel().getByRole("button", { name: "添加联系人", exact: true }).count(), 1);
  assert.equal(await panel().getByText("还没有联系人").count(), 0, "empty state has no text");
  await page.screenshot({ path: join(output, "contacts-empty-1280.png"), fullPage: true });
  await axe("contacts empty state");

  // Adding a contact works.
  state = structuredClone(state);
  state.contacts = [contact("admin", "管理员", { isMain: true, connected: true, connectedAt: 1, telegramUsername: "owner_main", telegramSource: "verified" })];
  await openContacts();
  await panel().getByRole("button", { name: "添加联系人", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "昵称", exact: true }).fill("小明");
  await dialog.getByRole("textbox", { name: "微信", exact: true }).fill("new_wx");
  await dialog.getByRole("button", { name: "添加并生成邀请链接" }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "邀请 小明" }).waitFor();
  assert.deepEqual(requests.filter((r) => r.method === "POST").at(-1).body, { name: "小明", cardIds: [], baseVersion: state.configVersion, wechat: "new_wx" });
  await axe("invite dialog");
  console.log("Contacts page passed: no duplicate heading, + at the table end aligned with the actions column, one edit entry per row, edit dialog and validation, verified read-only, main SIM delete dimmed, card color dots, 375px and accessibility.");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
