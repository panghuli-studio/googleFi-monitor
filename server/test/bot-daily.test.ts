import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { commandPlan, dailyText, handleIncomingMessage, handleMessage, splitMessage } from "../src/bot.ts";
import { writeLocale } from "../src/locale-store.ts";
import { configuredDb, GiB } from "./helpers.ts";

// 2026-11-12 00:00 America/Los_Angeles; Fi cycles start at Pacific midnight.
const START = 1794470400;
const DAY = 86400;
const END = START + 30 * DAY;
const NOW = START + 10 * DAY + 3600;

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW * 1000 }));
afterEach(() => mock.timers.reset());

function sample(db: ReturnType<typeof configuredDb>, card: string, daily: number[], cycleStart = START, cycleEnd = END) {
  const starts = daily.map((_, i) => cycleStart + i * DAY);
  db.prepare(
    `INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(card, NOW - 600, cycleStart, cycleEnd, daily.reduce((a, b) => a + b, 0), JSON.stringify(starts), JSON.stringify(daily));
}

test("a data-only contact sees only their own SIM, only non-zero daily rows, and a total against the limit", () => {
  const db = configuredDb();
  sample(db, "data_a", [GiB / 2, 0, GiB / 4]);
  sample(db, "data_b", [GiB]);
  const text = handleMessage(db, "1002", "/daily");
  assert.equal(text.split("\n\n").slice(0, -1).join("\n\n"), "账期 11/12–12/11\n\n副卡 A 每日用量\n11/12：0.50 GB\n11/14：0.25 GB\n合计 0.75 / 10 GB（8%）");
  assert.doesNotMatch(text, /副卡 B|主卡/);
  assert.match(text, /数据采集于 \d+\/\d+ \d{2}:\d{2}$/);
});

test("the main SIM holder sees every SIM of the account, including ones without a reading", () => {
  const db = configuredDb();
  sample(db, "data_a", [GiB]);
  sample(db, "data_b", [0, 0]);
  const text = handleMessage(db, "1001", "/daily");
  assert.match(text, /^账期 11\/12–12\/11\n\n副卡 A 每日用量/);
  assert.match(text, /主卡：暂无采样/);
  assert.match(text, /副卡 B 每日用量\n合计 0\.00 \/ 10 GB（0%）/);
  assert.match(text, /副卡 C：暂无采样/);
});

test("a contact without linked SIMs and an uninvited chat get the same replies as /usage", () => {
  const db = configuredDb((cfg) => {
    cfg.contacts.push({ key: "c3", name: "联系人 3", chatId: "1004" });
  });
  db.prepare("UPDATE contacts SET chat_id = '1004' WHERE key = 'c3'").run();
  assert.equal(handleMessage(db, "1004", "/daily"), handleMessage(db, "1004", "/usage"));
  assert.equal(handleMessage(db, "1004", "/daily"), "没有关联的卡。");
  assert.equal(handleMessage(db, "999", "/daily"), "请使用邀请链接接通本机器人。");
});

test("days after the reading are not listed", () => {
  const db = configuredDb();
  sample(db, "data_a", Array.from({ length: 30 }, () => GiB / 10));
  const text = handleMessage(db, "1002", "/daily");
  assert.match(text, /\n11\/22：0\.10 GB\n合计 3\.00 \/ 10 GB/);
  assert.doesNotMatch(text, /11\/23/);
});

test("a reading from a finished cycle is marked like /usage does", () => {
  const db = configuredDb();
  sample(db, "data_a", [GiB], START - 30 * DAY, START);
  assert.match(handleMessage(db, "1002", "/daily"), /^上一账期 10\/13–11\/11\n\n副卡 A 每日用量/);
});

test("English follows the saved language", () => {
  const db = configuredDb();
  writeLocale(db, { preference: "en", language: "en" });
  sample(db, "data_a", [GiB / 2, 0, GiB / 4]);
  const text = handleMessage(db, "1002", "/daily");
  assert.match(text, /^Billing cycle 11\/12–12\/11\n\n副卡 A daily usage\n11\/12: 0\.50 GB\n11\/14: 0\.25 GB\nTotal 0\.75 \/ 10 GB \(8%\)\n\nData read at \d+\/\d+, \d{2}:\d{2}$/);
  assert.match(handleMessage(db, "1002", "/help"), /\n\/daily show this billing cycle's daily usage of your SIMs\n/);
  assert.match(handleMessage(db, "1001", "/help"), /\n\/daily show this billing cycle's daily usage of all SIMs\n/);
});

test("help lists /daily for both roles", () => {
  const db = configuredDb();
  assert.match(handleMessage(db, "1001", "/help"), /\/daily 查看所有卡本账期的每日用量/);
  assert.match(handleMessage(db, "1002", "/help"), /\/daily 查看你关联的卡本账期的每日用量/);
});

test("a long reply is split at line ends into parts within Telegram's limit", () => {
  const extra = Array.from({ length: 12 }, (_, i) => `data_x${i}`);
  const db = configuredDb((cfg) => {
    for (const [i, id] of extra.entries()) cfg.cards.push({ ...cfg.cards[1], id, fiDeviceId: `device-90000000000000000${10 + i}`, displayName: `副卡 X${i}`, contact: "c2" });
  });
  for (const card of ["main", "data_a", "data_b", "data_c", ...extra]) sample(db, card, Array.from({ length: 30 }, (_, i) => (i + 1) * 10 * 1024 ** 2));
  db.prepare("UPDATE samples SET collected_at = ?").run(START + 29 * DAY);
  const text = dailyText(db, null);
  assert.ok(text.length > 4096);
  const parts = splitMessage(text);
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(part.length <= 4000);
  assert.equal(parts.join("\n"), text);
  assert.deepEqual(splitMessage("x".repeat(9000)).map((p) => p.length), [4000, 4000, 1000]);
  assert.deepEqual(splitMessage("short"), ["short"]);
});

test("relay-only chats are told daily usage is not shared, and their menu leaves /daily out", () => {
  const db = configuredDb();
  db.prepare("INSERT INTO relay_clients (id, token_hash, name) VALUES ('p', 'h', '电脑')").run();
  db.prepare("INSERT INTO relay_contacts (client_id, contact_key, name, is_main, scope_key, usage_text, chat_id, connected_at) VALUES ('p', 'k', '朋友', 0, '', '插件副卡：0.04 / 10 GB', '2001', 1)").run();
  assert.equal(handleIncomingMessage(db, "2001", "/daily"), "插件来源只同步用量摘要，暂不支持查看每日用量。");
  assert.deepEqual(commandPlan(db).set.get("2001")!.map((c) => c.command), ["usage", "help"]);
  assert.deepEqual(commandPlan(db).set.get("1002")!.map((c) => c.command), ["usage", "daily", "alerts", "remind", "help"]);
});

test("rounding to zero hides the row without changing the cycle total", () => {
  const db = configuredDb();
  sample(db, "data_a", [1, Math.floor(GiB * 0.0049), Math.ceil(GiB * 0.005), GiB * 0.02]);
  const text = handleMessage(db, "1002", "/daily");
  assert.doesNotMatch(text, /11\/12：|11\/13：|：0\.00 GB/);
  assert.match(text, /11\/14：0\.01 GB\n11\/15：0\.02 GB/);
  assert.match(text, /合计 0\.03 \/ 10 GB/);
});

test("hidden daily readings still count toward a non-zero cycle total", () => {
  const db = configuredDb();
  sample(db, "data_a", [GiB * 0.004, GiB * 0.004]);
  const text = handleMessage(db, "1002", "/daily");
  assert.doesNotMatch(text, /11\/12：|11\/13：/);
  assert.match(text, /副卡 A 每日用量\n合计 0\.01 \/ 10 GB/);
});

test("each billing cycle is shown once and cards from another cycle get a separate heading", () => {
  const db = configuredDb();
  sample(db, "data_a", [GiB / 10]);
  sample(db, "data_b", [GiB / 5]);
  sample(db, "data_c", [GiB / 4], START - 30 * DAY, START);
  const text = handleMessage(db, "1001", "/daily");
  assert.equal(text.match(/账期 11\/12–12\/11/g)?.length, 1);
  assert.equal(text.match(/上一账期 10\/13–11\/11/g)?.length, 1);
  assert.match(text, /副卡 A 每日用量[\s\S]*副卡 B 每日用量[\s\S]*上一账期 10\/13–11\/11\n\n副卡 C 每日用量/);
  writeLocale(db, { preference: "en", language: "en" });
  const english = handleMessage(db, "1001", "/daily");
  assert.equal(english.match(/Billing cycle 11\/12–12\/11/g)?.length, 1);
  assert.equal(english.match(/Previous cycle 10\/13–11\/11/g)?.length, 1);
});
