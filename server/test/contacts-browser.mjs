/* global console, document, getComputedStyle, innerWidth, structuredClone */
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
const service = new Service({ db, dataDir, sender: { async send() { assert.fail("测试不应真实发送 Telegram"); } } });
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
const requests = [];
const app = new Hono();
app.get("/api/state", (c) => c.json(state));
app.put("/api/contacts/:key", async (c) => {
  const body = await c.req.json();
  requests.push({ method: "PUT", path: c.req.path, body });
  const ct = state.contacts.find((x) => x.key === c.req.param("key"));
  if (body.telegramUsername === "taken_name") return c.json({ error: "该用户名已属于另一个联系人" }, 400);
  ct.name = body.name;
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
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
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
  const edit = await rows.last().getByRole("button", { name: /^编辑 / }).boundingBox();
  const head = await page.getByRole("columnheader", { name: "操作" }).locator("svg").boundingBox();
  const numbers = { addX: center(add).x, deleteX: center(ops).x, addY: add.y, lastRowBottom: lastRow.y + lastRow.height, headX: center(head).x, groupCenterX: (edit.x + ops.x + ops.width) / 2 };
  assert.ok(add.y >= numbers.lastRowBottom - 1, `${label}：+ 在最后一行下方`);
  assert.ok(Math.abs(numbers.addX - numbers.deleteX) <= 1, `${label}：+ 与删除图标同轴 ${JSON.stringify(numbers)}`);
  assert.ok(Math.abs(numbers.headX - numbers.groupCenterX) <= 1.5, `${label}：表头扳手居中于 [编辑][删除] ${JSON.stringify(numbers)}`);
  console.log(label, JSON.stringify(Object.fromEntries(Object.entries(numbers).map(([k, v]) => [k, Math.round(v * 10) / 10]))));
};

try {
  await openContacts();
  assert.equal(await panel().getByRole("heading").count(), 0, "卡片内没有重复的「联系人」标题");
  const header = await page.getByRole("columnheader").allTextContents();
  assert.equal(header.join(""), "昵称Telegram", "表头只有昵称、Telegram 两列有文字");
  await page.getByRole("columnheader", { name: "负责的卡" }).waitFor();
  assert.equal(await page.getByRole("columnheader", { name: "操作" }).locator("svg.lucide-wrench").count(), 1, "操作列表头是扳手");

  const rows = state.contacts.length;
  assert.equal(await panel().getByRole("row").count(), rows + 1);
  for (const c of state.contacts) {
    const row = rowOf(c.name);
    assert.equal(await row.getByRole("button", { name: `编辑 ${c.name}`, exact: true }).count(), 1, `${c.name} 只有一个编辑入口`);
    assert.equal(await row.locator("svg.lucide-pencil").count(), 1, `${c.name} 整行只有一支铅笔`);
    assert.equal(await row.getByRole("cell").first().getByRole("button").count(), 0, "昵称格没有按钮");
    assert.equal(await row.getByRole("cell").nth(1).locator("svg.lucide-pencil").count(), 0, "Telegram 格没有铅笔");
  }
  await geometry("1280 +与操作列");

  const colors = { ok: await cssColor("var(--ok)"), fg: await cssColor("var(--foreground)") };
  const sendBtn = (name) => rowOf(name).getByRole("button", { name: /发测试消息给/ });
  assert.equal(await colorOf(sendBtn("已验证")), colors.ok, "已接通且已验证为绿色");
  assert.equal(await colorOf(sendBtn("管理员")), colors.ok);
  assert.notEqual(await colorOf(sendBtn("已接通卡名")), colors.ok, "来自卡名的用户名不是绿色");
  assert.equal(await colorOf(rowOf("手填联系人").getByRole("button", { name: /邀请 手填联系人$/ })), colors.fg, "手填用户名是普通文字色");
  assert.equal(await colorOf(sendBtn("无用户名")).catch(() => colors.ok), colors.ok);

  // 昵称格点击不触发任何东西
  const before = requests.length;
  await rowOf("手填联系人").getByRole("cell").first().click();
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(requests.length, before);

  // 沙漏保留
  await rowOf("手填联系人").getByRole("img", { name: "等待对方点开始" }).waitFor();

  // 主卡行：删除是置灰图标，点击不删除，悬停与聚焦都有提示
  const mainDelete = rowOf("管理员").getByRole("button", { name: /^删除 管理员/ });
  assert.equal(await mainDelete.getAttribute("aria-disabled"), "true");
  assert.equal(await mainDelete.getAttribute("disabled"), null, "aria-disabled 不是 disabled，仍可聚焦");
  assert.ok(Number(await mainDelete.evaluate((el) => getComputedStyle(el).opacity)) < 1, "置灰");
  await mainDelete.click({ force: true });
  assert.equal(requests.filter((r) => r.method === "DELETE").length, 0, "主卡联系人点删除不发请求");
  await tipOf(mainDelete, "主卡联系人，先给主卡换联系人");
  await rowOf("管理员").getByRole("button", { name: "编辑 管理员", exact: true }).focus();
  await page.keyboard.press("Tab");
  await page.getByText("主卡联系人，先给主卡换联系人", { exact: true }).first().waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await page.screenshot({ path: join(output, "contacts-light-1280.png"), fullPage: true });
  await axe("联系人页 1280");

  // 编辑弹窗：手填的可改；去掉 @ 和空格并小写；校验错误一行
  await rowOf("手填联系人").getByRole("button", { name: "编辑 手填联系人", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "编辑 手填联系人" }).waitFor();
  assert.equal(await dialog.getByRole("textbox").count(), 2, "弹窗两个输入：昵称、Telegram");
  const tg = dialog.getByRole("textbox", { name: "Telegram", exact: true });
  assert.equal(await tg.inputValue(), "manual_user");
  assert.equal(await tg.getAttribute("readonly"), null);
  await tg.fill("@ Ab Cd");
  assert.equal(await tg.inputValue(), "abcd", "去掉 @ 与空格并小写");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  assert.equal(await dialog.getByRole("alert").count(), 1, "校验错误只有一行");
  assert.equal(await dialog.getByRole("alert").textContent(), "5–32 位字母、数字或下划线");
  await page.screenshot({ path: join(output, "contacts-edit-error-1280.png") });
  assert.equal(await tg.getAttribute("aria-invalid"), "true");
  assert.equal(requests.filter((r) => r.method === "PUT").length, 0, "无效时不发请求");
  await tg.fill("12345678");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  assert.equal(await dialog.getByRole("alert").count(), 1, "全数字不是用户名");
  await tg.fill("");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(requests.filter((r) => r.method === "PUT").at(-1), { method: "PUT", path: "/api/contacts/c1", body: { name: "手填联系人", telegramUsername: "" } }, "清空发空串");
  await rowOf("手填联系人").getByRole("button", { name: /邀请 手填联系人$/ }).getByText("—", { exact: true }).waitFor();

  await rowOf("无用户名").getByRole("button", { name: "编辑 无用户名", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "昵称", exact: true }).fill("新昵称");
  await dialog.getByRole("textbox", { name: "Telegram", exact: true }).fill("@New_Name1");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(requests.filter((r) => r.method === "PUT").at(-1).body, { name: "新昵称", telegramUsername: "new_name1" });
  await rowOf("新昵称").getByRole("button", { name: /邀请 新昵称$/ }).getByText("@new_name1", { exact: true }).waitFor();
  await rowOf("新昵称").getByRole("button", { name: /邀请 新昵称$/ }).hover();
  await page.getByText("点击发送邀请（手动填写，未验证）", { exact: true }).first().waitFor({ state: "visible" });
  await page.mouse.move(0, 0);

  // 服务端拒绝时对话框保持打开
  await rowOf("新昵称").getByRole("button", { name: "编辑 新昵称", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Telegram", exact: true }).fill("taken_name");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByText("该用户名已属于另一个联系人", { exact: true }).waitFor();
  assert.equal(await dialog.count(), 1, "被拒后弹窗仍在");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  // 只改昵称不带 telegramUsername；已验证只读带小锁
  await rowOf("已验证").getByRole("button", { name: "编辑 已验证", exact: true }).click();
  dialog = page.getByRole("dialog");
  const lockedTg = dialog.getByRole("textbox", { name: "Telegram", exact: true });
  assert.equal(await lockedTg.inputValue(), "verified_user");
  assert.equal(await lockedTg.getAttribute("readonly"), "", "已验证只读");
  assert.equal(await dialog.locator("svg.lucide-lock").count(), 1, "带小锁");
  await page.screenshot({ path: join(output, "contacts-edit-verified-1280.png") });
  await dialog.getByRole("img", { name: "已由 Telegram 验证" }).hover();
  await page.getByText("已由 Telegram 验证", { exact: true }).last().waitFor({ state: "visible" });
  await dialog.getByRole("textbox", { name: "昵称", exact: true }).fill("已验证改名");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(requests.filter((r) => r.method === "PUT").at(-1).body, { name: "已验证改名" }, "已验证不发 telegramUsername");
  await rowOf("已验证改名").waitFor();

  // 主联系人可编辑
  await rowOf("管理员").getByRole("button", { name: "编辑 管理员", exact: true }).click();
  assert.equal(await page.getByRole("dialog").getByRole("heading", { name: "编辑 管理员" }).count(), 1);
  await page.keyboard.press("Escape");

  // 普通联系人可删除
  await rowOf("无用户名").count();
  await rowOf("已接通卡名").getByRole("button", { name: "删除 已接通卡名", exact: true }).click();
  await rowOf("已接通卡名").waitFor({ state: "detached" });
  assert.deepEqual(requests.filter((r) => r.method === "DELETE").map((r) => r.path), ["/api/contacts/c2"]);

  // 负责的卡：单账号无色点；两个账号用色点
  const cardBtn = rowOf("管理员").getByRole("button", { name: /^查看 / });
  assert.equal(await cardBtn.locator("[title]").count(), 0, "单账号不显示色点");
  state = structuredClone(state);
  state.accounts.push(secondAccount);
  state.cards.find((c) => c.id === dataCards[1].id).accountId = secondAccount.id;
  await openContacts();
  const dot = rowOf("手填联系人").getByRole("button", { name: /^查看 / }).locator("span[title]");
  await dot.waitFor();
  assert.equal(await dot.getAttribute("title"), "第二账号");
  assert.equal(await dot.evaluate((el) => getComputedStyle(el).color), await cssColor("var(--acct-2)"), "色点与概览账号色点（--acct-N）一致");
  const linkBtn = rowOf("手填联系人").getByRole("button", { name: /^查看 / });
  assert.equal(await colorOf(linkBtn), await cssColor("var(--muted-foreground)"), "负责的卡次要文字色");
  assert.equal(await linkBtn.evaluate((el) => getComputedStyle(el).textDecorationLine), "none");
  await linkBtn.hover();
  assert.equal(await linkBtn.evaluate((el) => getComputedStyle(el).textDecorationLine), "underline", "悬停才出现下划线");
  await page.mouse.move(0, 0);

  // 深色主题
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(output, "contacts-dark-1280.png"), fullPage: true });
  await axe("联系人页 1280 深色");
  await page.emulateMedia({ colorScheme: "light" });

  // 窄屏
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await page.screenshot({ path: join(output, "contacts-light-375.png"), fullPage: true });
  await geometry("375 +与操作列");
  await rowOf("手填联系人").getByRole("button", { name: "编辑 手填联系人", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5000 });
  await page.screenshot({ path: join(output, "contacts-edit-375.png") });
  await axe("编辑弹窗 375");
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(output, "contacts-dark-375.png"), fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 900 });

  // 未连接 Telegram：+ 置灰，提示先连接
  state = structuredClone(state);
  state.contacts.find((c) => c.isMain).connected = false;
  await openContacts();
  const add = panel().getByRole("button", { name: "添加联系人", exact: true });
  assert.equal(await add.getAttribute("aria-disabled"), "true");
  const reqs = requests.length;
  await add.click({ force: true });
  assert.equal(await page.getByRole("dialog").count(), 0, "置灰时点击不打开弹窗");
  assert.equal(requests.length, reqs);
  await tipOf(add, "先连接 Telegram");
  await page.screenshot({ path: join(output, "contacts-blocked-1280.png"), fullPage: true });
  await axe("未连接 Telegram");

  // 空态：只剩添加行与空态图标
  state = structuredClone(state);
  state.contacts = [];
  await page.goto(origin);
  await page.getByRole("tab", { name: "联系人", exact: true }).click();
  await panel().getByRole("img", { name: "还没有联系人" }).waitFor();
  assert.equal(await panel().getByRole("row").count(), 1, "空态只有表头一行");
  assert.equal(await panel().getByRole("button", { name: "添加联系人", exact: true }).count(), 1);
  assert.equal(await panel().getByText("还没有联系人").count(), 0, "空态没有文字");
  await page.screenshot({ path: join(output, "contacts-empty-1280.png"), fullPage: true });
  await axe("联系人空态");

  // 添加联系人可用
  state = structuredClone(state);
  state.contacts = [contact("admin", "管理员", { isMain: true, connected: true, connectedAt: 1, telegramUsername: "owner_main", telegramSource: "verified" })];
  await openContacts();
  await panel().getByRole("button", { name: "添加联系人", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "昵称", exact: true }).fill("小明");
  await dialog.getByRole("button", { name: "添加并生成邀请链接" }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "邀请 小明" }).waitFor();
  assert.deepEqual(requests.filter((r) => r.method === "POST").at(-1).body, { name: "小明", cardIds: [] });
  await axe("邀请弹窗");
  console.log("联系人页验证通过：无重复标题、+ 在表尾行末与操作列同轴、每行一个编辑入口、编辑弹窗与校验、已验证只读、主卡删除置灰、卡色点、375px 与无障碍。");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  db.close();
  await rm(dataDir, { recursive: true, force: true });
}
