import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { commandPlan, commandsFor, handleIncomingMessage, handleMessage } from "../src/bot.ts";
import { issueInvite, redeemInvite } from "../src/contacts.ts";
import { openDb, type DB } from "../src/db.ts";
import { writeLocale } from "../src/locale-store.ts";
import { flushOutbox, type Sender } from "../src/notifier.ts";
import { queuePaymentReminders, reminderDue } from "../src/payment-reminder.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setSetting, type BusinessConfig } from "../src/store.ts";
import { ACCOUNT, bindChats, configuredDb, DATA_A, DATA_B, DATA_C, GiB, MAIN, updateConfig } from "./helpers.ts";

// Cycle 2026-11-12 – 2026-12-11 in Pacific time: it ends at 2026-12-12 00:00 PST (UTC-8).
const START = 1794470400;
const END = START + 30 * 86400;
const DUE = END - 3 * 86400; // 2026-12-09 00:00 PST, three days before the next cycle (12/12)
const NOW = DUE + 3600;

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW * 1000 }));
afterEach(() => mock.timers.reset());

function sample(db: DB, card: string, usage = GiB / 2, cycleStart = START, cycleEnd = END) {
  db.prepare(
    `INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(card, NOW - 600, cycleStart, cycleEnd, usage, JSON.stringify([cycleStart]), JSON.stringify([usage]));
}

function capture() {
  const sent: { chat: string; text: string }[] = [];
  const sender: Sender = { requiresToken: false, async send(_token, chat, text) { sent.push({ chat, text }); } };
  return { sent, sender };
}

const reminders = (db: DB) => db.prepare("SELECT o.contact_key, o.status, e.card_id FROM outbox o JOIN events e ON e.id = o.event_id WHERE e.kind = 'payment_reminder' ORDER BY o.id").all() as { contact_key: string; status: string; card_id: string }[];

test("due from the Pacific day three days before the next cycle starts until the current cycle ends", () => {
  assert.equal(reminderDue(END, DUE - 1), false);
  assert.equal(reminderDue(END, DUE), true);
  assert.equal(reminderDue(END, END - 1), true);
  assert.equal(reminderDue(END, END), false);
  // The next cycle starts after the spring transition; its reminder is still at PST midnight.
  const springEnd = Date.UTC(2027, 2, 15, 7) / 1000;
  const springDue = Date.UTC(2027, 2, 12, 8) / 1000; // 2027-03-12 00:00 PST
  assert.equal(reminderDue(springEnd, springDue - 1), false);
  assert.equal(reminderDue(springEnd, springDue), true);
});

test("/remind subscribes and unsubscribes a data-only contact; no argument reports the state", () => {
  const db = configuredDb();
  assert.match(handleMessage(db, "1002", "/remind"), /^付款提醒未订阅/);
  assert.match(handleMessage(db, "1002", "/remind on"), /^已订阅付款提醒：下个账期开始前 3 天/);
  assert.match(handleMessage(db, "1002", "/remind"), /^付款提醒已订阅/);
  assert.match(handleMessage(db, "1002", "/remind OFF"), /^已取消付款提醒/);
  assert.match(handleMessage(db, "1002", "/remind maybe"), /^用法：/);
  assert.match(handleMessage(db, "1002", "/remind"), /^付款提醒未订阅/);
});

test("contacts without a SIM and unknown chats cannot subscribe", () => {
  const db = configuredDb((cfg) => cfg.contacts.push({ key: "c3", name: "联系人 3", chatId: null }));
  bindChats(db, [{ key: "c3", chatId: "1004" }]);
  assert.equal(handleMessage(db, "1004", "/remind on"), "你没有关联的卡，不能订阅付款提醒。");
  assert.equal(handleMessage(db, "999", "/remind on"), "请使用邀请链接接通本机器人。");
  assert.deepEqual(db.prepare("SELECT key FROM contacts WHERE payment_reminder = 1").all(), []);
});

test("subscribed main and data-only contacts get one reminder per SIM and cycle", async () => {
  const db = configuredDb();
  for (const card of ["main", "data_a", "data_b", "data_c"]) sample(db, card);
  queuePaymentReminders(db);
  assert.deepEqual(reminders(db), [], "nobody is subscribed by default");
  handleMessage(db, "1002", "/remind on");
  db.prepare("UPDATE contacts SET payment_reminder = 1 WHERE key = 'admin'").run();
  queuePaymentReminders(db);
  queuePaymentReminders(db, NOW + 600);
  assert.deepEqual(reminders(db), [{ contact_key: "admin", status: "pending", card_id: "main" }, { contact_key: "c1", status: "pending", card_id: "data_a" }]);
  const { sent, sender } = capture();
  await flushOutbox(db, sender, NOW + 1);
  assert.deepEqual(sent, [{ chat: "1001", text: "【付款提醒】主卡 的账期 12/11 结束，本期已用 0.50 GB。\n请在账期结束前支付下一期费用。" }, { chat: "1002", text: "【付款提醒】副卡 A 的账期 12/11 结束，本期已用 0.50 GB。\n请在账期结束前支付下一期费用。" }]);
});

test("nothing is queued before the window or once the cycle has ended", () => {
  const db = configuredDb();
  sample(db, "data_a");
  handleMessage(db, "1002", "/remind on");
  queuePaymentReminders(db, DUE - 1);
  queuePaymentReminders(db, END);
  assert.deepEqual(reminders(db), []);
  queuePaymentReminders(db, DUE);
  assert.equal(reminders(db).length, 1);
});

test("the next cycle gets its own reminder", () => {
  const db = configuredDb();
  handleMessage(db, "1002", "/remind on");
  sample(db, "data_a");
  queuePaymentReminders(db);
  const nextEnd = END + 31 * 86400;
  db.prepare("UPDATE samples SET collected_at = 0").run();
  sample(db, "data_a", GiB, END, nextEnd);
  queuePaymentReminders(db, nextEnd - 3600);
  assert.equal(reminders(db).length, 2);
});

test("a SIM Fi reports as disconnected gets none, and gets one once reconnected within the window; silenced alerts don't matter", () => {
  const db = configuredDb();
  sample(db, "data_a");
  handleMessage(db, "1002", "/remind on");
  db.prepare("UPDATE cards SET disconnected = 1 WHERE id = 'data_a'").run();
  queuePaymentReminders(db);
  assert.deepEqual(reminders(db), []);
  db.prepare("UPDATE cards SET disconnected = 0, alerts_enabled = 0 WHERE id = 'data_a'").run();
  queuePaymentReminders(db, NOW + 600);
  assert.deepEqual(reminders(db), [{ contact_key: "c1", status: "pending", card_id: "data_a" }]);
});

test("the reminder is not repeated after a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "gfm-remind-"));
  try {
    const path = join(dir, "db.sqlite");
    const db = openDb(path);
    bindAccount(db, ACCOUNT);
    saveConfig(db, baseConfig(), currentVersion(db));
    bindChats(db, [{ key: "admin", chatId: "1001" }, { key: "c1", chatId: "1002" }]);
    handleMessage(db, "1002", "/remind on");
    sample(db, "data_a");
    queuePaymentReminders(db);
    db.close();
    const reopened = openDb(path);
    queuePaymentReminders(reopened, NOW + 3600);
    assert.equal(reminders(reopened).length, 1);
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unsubscribing cancels a reminder that has not been sent", async () => {
  const db = configuredDb();
  sample(db, "data_a");
  handleMessage(db, "1002", "/remind on");
  queuePaymentReminders(db);
  handleMessage(db, "1002", "/remind off");
  const { sent, sender } = capture();
  await flushOutbox(db, sender, NOW + 1);
  assert.deepEqual(sent, []);
  assert.equal(reminders(db)[0].status, "cancelled");
});

test("a reminder waits while notifications are off and follows the saved language", async () => {
  const db = configuredDb();
  sample(db, "data_a");
  handleMessage(db, "1002", "/remind on");
  setSetting(db, "notify_enabled", "0");
  queuePaymentReminders(db);
  assert.deepEqual(reminders(db), []);
  setSetting(db, "notify_enabled", null);
  queuePaymentReminders(db);
  writeLocale(db, { preference: "en", language: "en" });
  const { sent, sender } = capture();
  await flushOutbox(db, sender, NOW + 1);
  assert.equal(sent[0].text, "[Payment reminder] The billing cycle of 副卡 A ends 12/11; 0.50 GB used so far.\nPlease pay for the next cycle before it ends.");
  assert.match(handleMessage(db, "1002", "/remind"), /^Payment reminders are on: 3 days before/);
});

test("config saves keep the subscription and a different chat redeeming the invite does not inherit it", () => {
  const db = configuredDb();
  handleMessage(db, "1002", "/remind on");
  updateConfig(db, (cfg) => (cfg.contacts.find((c) => c.key === "c1")!.name = "改名"));
  assert.match(handleMessage(db, "1002", "/remind"), /^付款提醒已订阅/);
  assert.equal(redeemInvite(db, issueInvite(db, "c1").token, "1002").ok, true);
  assert.match(handleMessage(db, "1002", "/remind"), /^付款提醒已订阅/, "the same chat reconnecting keeps it");
  assert.equal(redeemInvite(db, issueInvite(db, "c1").token, "2002").ok, true);
  assert.match(handleMessage(db, "2002", "/remind"), /^付款提醒未订阅/);
});

test("menus and help offer /remind to both main and data-only contacts; relay-only chats remain unsupported", () => {
  const db = configuredDb();
  assert.deepEqual(commandsFor("contact").map((c) => c.command), ["usage", "daily", "alerts", "remind", "help"]);
  assert.deepEqual(commandsFor("main").map((c) => c.command), ["usage", "daily", "disconnect", "alerts", "broadcast", "remind", "help"]);
  assert.match(handleMessage(db, "1002", "/help"), /\/remind on\|off 订阅或取消付款提醒（下期开始前 3 天）/);
  assert.match(handleMessage(db, "1001", "/help"), /\/remind/);
  db.prepare("INSERT INTO relay_clients (id, token_hash, name) VALUES ('p', 'h', '电脑')").run();
  db.prepare("INSERT INTO relay_contacts (client_id, contact_key, name, is_main, scope_key, usage_text, chat_id, connected_at) VALUES ('p', 'k', '朋友', 0, '', '插件副卡：0.04 / 10 GB', '2001', 1), ('p', 'k2', '联系人 1', 0, '', '插件副卡：0.04 / 10 GB', '1002', 1)").run();
  assert.equal(handleIncomingMessage(db, "2001", "/remind on"), "插件来源暂不支持付款提醒。");
  assert.deepEqual(commandPlan(db).set.get("2001")!.map((c) => c.command), ["usage", "help"]);
  assert.match(handleIncomingMessage(db, "1002", "/remind on"), /^已订阅付款提醒/, "a chat that is also a local contact subscribes its local SIMs");
});

function baseConfig(): BusinessConfig {
  return {
    adminContacts: ["admin"],
    intervalHours: 6,
    timeoutMinutes: 10,
    contacts: [{ key: "admin", name: "管理员", chatId: null }, { key: "c1", name: "联系人 1", chatId: null }],
    cards: [
      { id: "main", accountId: ACCOUNT, fiDeviceId: MAIN, displayName: "主卡", role: "main", limitGb: 10, warningPercent: 90, autoDisconnect: false, alertsEnabled: true, contact: "admin" },
      { id: "data_a", accountId: ACCOUNT, fiDeviceId: DATA_A, displayName: "副卡 A", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c1" },
      { id: "data_b", accountId: ACCOUNT, fiDeviceId: DATA_B, displayName: "副卡 B", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c1" },
      { id: "data_c", accountId: ACCOUNT, fiDeviceId: DATA_C, displayName: "副卡 C", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c1" },
    ],
  };
}

test("the standalone extension subscribes through its own bot and sends the reminder once", async (t) => {
  const db = await openPortableDb(); t.after(() => db.close());
  const requests: { method: string; body: Record<string, unknown> }[] = [];
  const updates: unknown[] = [];
  const svc = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} }, { telegramFetch: async (input, init) => {
    const method = new URL(String(input)).pathname.split("/").at(-1)!;
    requests.push({ method, body: JSON.parse(String(init?.body)) });
    return Response.json({ ok: true, result: method === "getMe" ? { id: 1, is_bot: true, first_name: "Bot", username: "sample_bot" } : method === "getUpdates" ? updates.splice(0) : true });
  } });
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(db, "telegram_bot_username", "sample_bot");
  bindAccount(db, ACCOUNT);
  saveConfig(db, baseConfig(), currentVersion(db));
  bindChats(db, loadConfig(db).contacts.map((c) => ({ key: c.key, chatId: c.key === "c1" ? "1002" : "1001" })));
  sample(db, "data_a");
  updates.push({ update_id: 1, message: { message_id: 1, date: 0, from: { id: 1002, is_bot: false, first_name: "C" }, chat: { id: 1002, type: "private", first_name: "C" }, text: "/remind on" } });
  await svc.pollNow();
  await svc.maintain();
  await svc.maintain();
  const texts = requests.filter((r) => r.method === "sendMessage").map((r) => [r.body.chat_id, r.body.text]);
  assert.equal(texts.length, 2);
  assert.match(String(texts[0][1]), /^已订阅付款提醒/);
  assert.deepEqual(texts[1], ["1002", "【付款提醒】副卡 A 的账期 12/11 结束，本期已用 0.50 GB。\n请在账期结束前支付下一期费用。"]);
});

test("a cycle starting on the 25th is first reminded on the 22nd, including DST boundaries", () => {
  const end = Date.parse("2026-12-25T00:00:00-08:00") / 1000;
  const due = Date.parse("2026-12-22T00:00:00-08:00") / 1000;
  assert.equal(reminderDue(end, due - 1), false);
  assert.equal(reminderDue(end, due), true);
  const fallEnd = Date.parse("2027-11-08T00:00:00-08:00") / 1000;
  const fallDue = Date.parse("2027-11-05T00:00:00-07:00") / 1000;
  assert.equal(reminderDue(fallEnd, fallDue - 1), false);
  assert.equal(reminderDue(fallEnd, fallDue), true);
});

test("the main contact can view, enable and disable only their own reminder preference", () => {
  const db = configuredDb();
  assert.match(handleMessage(db, "1001", "/remind"), /^付款提醒未订阅/);
  assert.match(handleMessage(db, "1001", "/remind on"), /^已订阅付款提醒/);
  assert.match(handleMessage(db, "1001", "/remind"), /^付款提醒已订阅/);
  assert.deepEqual(db.prepare("SELECT key FROM contacts WHERE payment_reminder = 1").all(), [{ key: "admin" }]);
  assert.match(handleMessage(db, "1001", "/remind off"), /^已取消付款提醒/);
  assert.deepEqual(db.prepare("SELECT key FROM contacts WHERE payment_reminder = 1").all(), []);
});

test("the main contact opting out cancels their queued reminder before delivery", async () => {
  const db = configuredDb();
  sample(db, "main");
  handleMessage(db, "1001", "/remind on");
  queuePaymentReminders(db);
  assert.equal(reminders(db).length, 1);
  handleMessage(db, "1001", "/remind off");
  const { sent, sender } = capture();
  await flushOutbox(db, sender, NOW + 1);
  assert.deepEqual(sent, []);
  assert.equal(reminders(db)[0].status, "cancelled");
});
