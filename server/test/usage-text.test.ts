import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { BotRunner, handleIncomingMessage, usageText } from "../src/bot.ts";
import { writeLocale } from "../src/locale-store.ts";
import { writeTimeZone } from "../src/time-zone.ts";
import { configuredDb, GiB } from "./helpers.ts";

const START = 1794470400;
const DAY = 86400;
const END = START + 30 * DAY;
const NOW = START + 7 * DAY + 3600;
const READ_AT = NOW - 600;

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW * 1000 }));
afterEach(() => mock.timers.reset());

function sample(db: ReturnType<typeof configuredDb>, card: string, bytes: number, cycleStart = START, cycleEnd = END) {
  db.prepare(`INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily)
    VALUES (1, ?, ?, ?, ?, ?, '[]', '[]')`).run(card, READ_AT, cycleStart, cycleEnd, bytes);
}

test("/usage shows text bars, the billing cycle once, unread cards and collection time", (t) => {
  const db = configuredDb();
  t.after(() => db.close());
  sample(db, "main", GiB / 10);
  sample(db, "data_a", 7.5 * GiB);
  assert.equal(usageText(db, null), [
    "账期 11/12–12/11 · 第 8/30 天",
    "主卡\n░░░░░░░░░░░░░░░░ 1%\n0.10 / 10 GB",
    "副卡 A\n████████████░░░░ 75%\n7.50 / 10 GB",
    "副卡 B：暂无采样", "副卡 C：暂无采样", "数据采集于 11/19 16:50",
  ].join("\n\n"));
});

for (const [used, filled, percent] of [[0, 0, 0], [5, 8, 50], [10, 16, 100], [12.5, 16, 125]]) {
  test(`a ${percent}% reading fills ${filled} of 16 cells and retains the true percentage`, (t) => {
    const db = configuredDb();
    t.after(() => db.close());
    sample(db, "data_a", used * GiB);
    const text = usageText(db, new Set(["data_a"]));
    assert.ok(text.includes(`${"█".repeat(filled)}${"░".repeat(16 - filled)} ${percent}%`));
    assert.ok(text.includes(`${used.toFixed(2)} / 10 GB`));
  });
}

test("times follow the saved time zone and language", (t) => {
  const db = configuredDb();
  t.after(() => db.close());
  sample(db, "data_a", GiB);
  writeTimeZone(db, "America/Los_Angeles");
  writeLocale(db, { preference: "en", language: "en" });
  const text = usageText(db, new Set(["data_a"]));
  assert.ok(text.startsWith("Cycle 11/12–12/11 · day 8/30"));
  assert.ok(text.endsWith("Data read at 11/19, 00:50"));
  assert.match(text, /█{2}░{14} 10%/);
});

test("different cycles keep separate period lines and unread cards have no bar", (t) => {
  const db = configuredDb();
  t.after(() => db.close());
  sample(db, "main", GiB);
  sample(db, "data_a", GiB, START - 30 * DAY, START);
  const text = usageText(db, null);
  assert.ok(text.includes("账期 11/12–12/11 · 第 8/30 天"));
  assert.ok(text.includes("上一账期 10/13–11/11"));
  assert.ok(text.includes("副卡 B：暂无采样"));
  assert.equal(text.match(/[█░]{16}/g)?.length, 2);
});

for (const language of ["zh", "en"] as const) test(`account headings and contact permissions remain separate (${language})`, (t) => {
  const db = configuredDb((cfg) => {
    cfg.cards[0].displayName = "Shared phone";
    cfg.cards.push({ ...cfg.cards[0], id: "second_main", accountId: "200000000002", fiDeviceId: "device-second" });
  });
  t.after(() => db.close());
  writeLocale(db, { preference: language, language });
  sample(db, "main", GiB);
  sample(db, "data_a", 3 * GiB);
  const first = language === "zh" ? "我的 Fi" : "My Fi";
  const second = language === "zh" ? "Fi 账号 2" : "Fi account 2";
  const text = usageText(db, null);
  assert.ok(text.startsWith(first));
  assert.ok(text.indexOf(second) > text.indexOf("Shared phone\n"));
  assert.ok(text.includes(language === "zh" ? "Shared phone：暂无采样" : "Shared phone: no reading yet"));
  db.prepare("UPDATE accounts SET name = 'Family' WHERE id = ?").run("200000000002");
  assert.ok(usageText(db, null).includes("Family"));
  const own = handleIncomingMessage(db, "1002", "/usage@sample_bot", NOW);
  assert.ok(own.includes("副卡 A\n"));
  assert.doesNotMatch(own, /Family|Shared phone|My Fi|我的 Fi/);
});

test("before the first reading and for an uninvited chat the bot retains its text replies", (t) => {
  const db = configuredDb();
  t.after(() => db.close());
  assert.equal(handleIncomingMessage(db, "1002", "/usage", NOW), "副卡 A：暂无采样");
  assert.equal(handleIncomingMessage(db, "999", "/usage", NOW), "请使用邀请链接接通本机器人。");
});

test("the bot sends long usage replies as literal monospaced text without uploading photos", async (t) => {
  mock.timers.reset();
  const name = "<b>SIM & `name` 📱</b>";
  const db = configuredDb((cfg) => {
    cfg.cards.find((c) => c.id === "data_a")!.displayName = name;
    for (let i = 0; i < 90; i++) cfg.cards.push({ ...cfg.cards.find((c) => c.id === "data_a")!, id: `extra_${i}`, fiDeviceId: `extra_${i}`, displayName: `${name} ${i}` });
  });
  for (const id of ["data_a", ...Array.from({ length: 90 }, (_, i) => `extra_${i}`)]) sample(db, id, GiB);
  const sent: { text: string; entities?: { type: string; offset: number; length: number }[]; parse_mode?: string }[] = [];
  const methods: string[] = [];
  let delivered = false;
  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const method = new URL(String(input)).pathname.split("/").at(-1)!;
    methods.push(method);
    if (method === "sendMessage") {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true, result: { message_id: 2, date: 0, chat: { id: 1002, type: "private" } } });
    }
    if (method !== "getUpdates") return Response.json({ ok: true, result: true });
    if (delivered) { await new Promise((resolve) => setTimeout(resolve, 25)); return Response.json({ ok: true, result: [] }); }
    delivered = true;
    return Response.json({ ok: true, result: [{ update_id: 1, message: { message_id: 1, date: 0, from: { id: 1002, is_bot: false, first_name: "C" }, chat: { id: 1002, type: "private" }, text: "/usage@sample_bot" } }] });
  };
  const runner = new BotRunner(db, { fetch: fakeFetch as typeof fetch });
  t.after(async () => { await runner.stop(); db.close(); });
  const expected = handleIncomingMessage(db, "1002", "/usage", NOW);
  await runner.restart("123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  const deadline = Date.now() + 5000;
  while (sent.map((part) => part.text).join("\n").length < expected.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(sent.length > 1, "large replies are split");
  assert.equal(sent.map((part) => part.text).join("\n"), expected);
  assert.ok(sent[0].text.includes(name), "names are literal text, including markup and surrogate pairs");
  assert.ok(sent[0].text.includes("█"));
  for (const part of sent) {
    assert.ok(part.text.length <= 4000);
    assert.deepEqual(part.entities, [{ type: "pre", offset: 0, length: part.text.length }]);
    assert.equal(part.parse_mode, undefined);
  }
  assert.ok(!methods.includes("sendPhoto"));
});
