import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { afterEach, beforeEach, mock, test } from "node:test";
import { BotRunner, incomingReply, usageText } from "../src/bot.ts";
import { writeLocale } from "../src/locale-store.ts";
import { listCards } from "../src/store.ts";
import { writeTimeZone } from "../src/time-zone.ts";
import { usageChartPng, usageChartSvg } from "../src/usage-chart.ts";
import { configuredDb, GiB } from "./helpers.ts";

// 2026-11-12 00:00 America/Los_Angeles; Fi cycles start at Pacific midnight.
const START = 1794470400;
const DAY = 86400;
const END = START + 30 * DAY;
const NOW = START + 7 * DAY + 3600;
// 2026-11-19 08:50 UTC: 16:50 in Shanghai, 00:50 in Los Angeles.
const READ_AT = NOW - 600;

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW * 1000 }));
afterEach(() => mock.timers.reset());

function sample(db: ReturnType<typeof configuredDb>, card: string, bytes: number, cycleStart = START, cycleEnd = END) {
  db.prepare(
    `INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily)
     VALUES (1, ?, ?, ?, ?, ?, '[]', '[]')`,
  ).run(card, READ_AT, cycleStart, cycleEnd, bytes);
}

const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

test("one cycle shows the period, the day of the cycle and the read time once, then the SIMs by usage", () => {
  const db = configuredDb();
  sample(db, "main", GiB / 10);
  sample(db, "data_a", 2.12 * GiB);
  sample(db, "data_b", 9.4 * GiB);
  const svg = usageChartSvg(db, listCards(db), NOW)!;
  const lines = texts(svg);
  assert.deepEqual(lines.slice(0, 2), ["Google Fi 用量", "账期 11/12–12/11 · 第 8/30 天 · 11/19 16:50 采集"]);
  const names = lines.filter((line) => /GB$/.test(line));
  assert.deepEqual(names, ["副卡 B 9.40 / 10 GB", "副卡 A 2.12 / 10 GB", "主卡 0.10 / 10 GB"]);
  assert.deepEqual(lines.filter((line) => /%$/.test(line)), ["94%", "21%", "1%"]);
  assert.equal(svg.match(/账期/g)?.length, 1, "the period is not repeated per SIM");
  assert.doesNotMatch(svg, /北京时间/);
  if (process.env.CHART_OUT) writeFileSync(process.env.CHART_OUT, usageChartPng(db, listCards(db), NOW)!);
});

test("each bar is a slice of a green-to-red gradient whose yellow sits at that SIM's warning threshold", () => {
  const db = configuredDb((cfg) => { cfg.cards.find((c) => c.id === "data_a")!.warningPercent = 75; });
  sample(db, "data_a", 5 * GiB);
  const svg = usageChartSvg(db, listCards(db).filter((c) => c.id === "data_a"), NOW)!;
  assert.match(svg, /<stop offset="0.4" stop-color="#1f8f4e"\/><stop offset="0.75" stop-color="#d29a00"\/><stop offset="1" stop-color="#d32f2f"\/>/);
  assert.match(svg, /gradientUnits="userSpaceOnUse" x1="26" y1="0" x2="574"/, "the gradient spans the whole track, not just the filled part");
  assert.match(svg, /width="274.0" height="16" rx="8" fill="url\(#g0\)"/, "50% of the 548px track");
});

test("times follow the reported time zone and the saved language", () => {
  const db = configuredDb();
  sample(db, "main", GiB);
  writeTimeZone(db, "America/Los_Angeles");
  writeLocale(db, { preference: "en", language: "en" });
  const lines = texts(usageChartSvg(db, listCards(db), NOW)!);
  assert.deepEqual(lines.slice(0, 2), ["Google Fi usage", "Cycle 11/12–12/11 · day 8/30 · read 11/19, 00:50"]);
});

test("SIMs on different cycles get one period line each; a SIM without a reading is listed without a bar", () => {
  const db = configuredDb();
  sample(db, "main", GiB);
  sample(db, "data_a", GiB, START - 30 * DAY, START);
  const svg = usageChartSvg(db, listCards(db), NOW)!;
  const lines = texts(svg);
  assert.equal(lines[1], "11/19 16:50 采集");
  assert.ok(lines.includes("账期 11/12–12/11 · 第 8/30 天"));
  assert.ok(lines.includes("上一账期 10/13–11/11"));
  assert.ok(lines.includes("副卡 B 暂无读数"));
  assert.equal(svg.match(/fill="url\(#g/g)?.length, 2, "only SIMs with a reading get a filled bar");
});

test("nothing to draw before the first reading; long names are shortened and markup is escaped", () => {
  const db = configuredDb((cfg) => { cfg.cards.find((c) => c.id === "main")!.displayName = "<b>A very long SIM name that keeps going</b>"; });
  assert.equal(usageChartSvg(db, listCards(db), NOW), null);
  assert.equal(usageChartPng(db, listCards(db), NOW), null);
  sample(db, "main", GiB);
  const svg = usageChartSvg(db, listCards(db).filter((c) => c.id === "main"), NOW)!;
  assert.match(svg, /&#60;b&#62;A very long SIM na…/);
  const png = usageChartPng(db, listCards(db).filter((c) => c.id === "main"), NOW)!;
  assert.deepEqual([...png.subarray(1, 4)], [...Buffer.from("PNG")]);
  assert.equal(png.readUInt32BE(16), 1200, "drawn at twice the 600px layout width");
});

test("/usage text states the cycle once, then one line per SIM", () => {
  const db = configuredDb();
  sample(db, "main", GiB / 10);
  sample(db, "data_a", 2.12 * GiB);
  assert.equal(usageText(db, null), ["账期 11/12–12/11 · 第 8/30 天", "主卡：0.10 / 10 GB（1%）", "副卡 A：2.12 / 10 GB（21%）", "副卡 B：暂无采样", "副卡 C：暂无采样", "数据采集于 11/19 16:50"].join("\n"));
});

test("the bot answers /usage with a chart of the chat's own SIMs and keeps text for everything else", () => {
  const db = configuredDb();
  sample(db, "data_a", GiB);
  const own = incomingReply(db, "1002", "/usage", NOW, null, usageChartPng);
  assert.ok(own.chart && own.chart.subarray(1, 4).toString() === "PNG");
  assert.equal(own.text, null, "the chart replaces the text; nothing was relayed from other extensions");
  assert.equal(incomingReply(db, "1002", "/usage@sample_bot", NOW, null, usageChartPng).text, null);
  const help = incomingReply(db, "1002", "/help", NOW, null, usageChartPng);
  assert.equal(help.chart, null);
  assert.ok(help.text);
  const stranger = incomingReply(db, "999", "/usage", NOW, null, usageChartPng);
  assert.deepEqual(stranger, { chart: null, text: "请使用邀请链接接通本机器人。" });
});

test("before the first reading /usage still answers in text", () => {
  const db = configuredDb();
  const reply = incomingReply(db, "1002", "/usage", NOW, null, usageChartPng);
  assert.equal(reply.chart, null);
  assert.equal(reply.text, "副卡 A：暂无采样");
});

test("the running bot sends the chart through sendPhoto", async (t) => {
  mock.timers.reset();
  const db = configuredDb();
  sample(db, "data_a", GiB);
  const calls: { method: string; chat?: string; photo?: boolean }[] = [];
  let delivered = false;
  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const method = new URL(String(input)).pathname.split("/").at(-1)!;
    if (method === "sendPhoto") {
      const form = await new Response(init?.body as ConstructorParameters<typeof Response>[0], { headers: init?.headers }).formData();
      calls.push({ method, chat: String(form.get("chat_id")), photo: [...form.values()].some((value) => value instanceof Blob && value.size > 1000) });
      return Response.json({ ok: true, result: { message_id: 2, date: 0, chat: { id: 1002, type: "private" } } });
    }
    calls.push({ method });
    if (method !== "getUpdates") return Response.json({ ok: true, result: true });
    if (delivered) { await new Promise((resolve) => setTimeout(resolve, 50)); return Response.json({ ok: true, result: [] }); }
    delivered = true;
    return Response.json({ ok: true, result: [{ update_id: 1, message: { message_id: 1, date: 0, from: { id: 1002, is_bot: false, first_name: "C" }, chat: { id: 1002, type: "private", first_name: "C" }, text: "/usage" } }] });
  };
  const runner = new BotRunner(db, { fetch: fakeFetch as typeof fetch }, usageChartPng);
  t.after(async () => { await runner.stop(); db.close(); });
  await runner.restart("123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  const deadline = Date.now() + 5000;
  while (!calls.some((c) => c.method === "sendPhoto") && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(calls.find((c) => c.method === "sendPhoto"), { method: "sendPhoto", chat: "1002", photo: true });
  assert.ok(!calls.some((c) => c.method === "sendMessage"), "no duplicate text reply");
});

for (const language of ["zh", "en"] as const) test(`usage chart separates accounts sharing a cycle and card name (${language})`, () => {
  const db = configuredDb((cfg) => {
    cfg.cards[0].displayName = "Shared phone";
    cfg.cards.push({ ...cfg.cards[0], id: "second_main", accountId: "200000000002", fiDeviceId: "device-second" });
  });
  try {
    writeLocale(db, { preference: language, language });
    sample(db, "main", GiB);
    sample(db, "data_a", 3 * GiB);
    sample(db, "second_main", 9 * GiB);
    const first = language === "zh" ? "我的 Fi" : "My Fi";
    const second = language === "zh" ? "Fi 账号 2" : "Fi account 2";
    const lines = texts(usageChartSvg(db, listCards(db), NOW)!);
    assert.ok(lines.indexOf(first) > 0, "the first account has a heading");
    assert.ok(lines.indexOf(second) > lines.indexOf("Shared phone 1.00 / 10 GB"));
    assert.ok(lines.indexOf("Shared phone 9.00 / 10 GB") > lines.indexOf(second));
    assert.ok(lines.indexOf("副卡 B " + (language === "zh" ? "暂无读数" : "No reading yet")) < lines.indexOf(second), "unread cards stay in their account");
    db.prepare("UPDATE accounts SET name = 'Family' WHERE id = ?").run("200000000002");
    assert.ok(texts(usageChartSvg(db, listCards(db), NOW)!).includes("Family"));
    assert.ok(!texts(usageChartSvg(db, listCards(db).filter((c) => c.id === "data_a"), NOW)!).includes("Family"));
  } finally { db.close(); }
});

test("an account without readings keeps its own heading, and a contact only sees their authorized cards", () => {
  const db = configuredDb((cfg) => {
    cfg.cards.push({ ...cfg.cards[0], id: "second_main", accountId: "200000000002", fiDeviceId: "device-second", displayName: "Unread second phone" });
  });
  try {
    sample(db, "data_a", GiB);
    const lines = texts(usageChartSvg(db, listCards(db), NOW)!);
    assert.ok(lines.indexOf("Unread second phone 暂无读数") > lines.indexOf("Fi 账号 2"));
    let visible: string[] = [];
    const reply = incomingReply(db, "1002", "/usage", NOW, null, (database, cards, time) => {
      visible = texts(usageChartSvg(database, cards, time)!);
      return usageChartPng(database, cards, time);
    });
    assert.ok(reply.chart);
    assert.ok(visible.includes("副卡 A 1.00 / 10 GB"));
    assert.ok(!visible.some((line) => /Unread second phone|Fi 账号 2|我的 Fi/.test(line)));
  } finally { db.close(); }
});
