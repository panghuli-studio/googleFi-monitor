import assert from "node:assert/strict";
import { test } from "node:test";
import { handleMessage } from "../src/bot.ts";
import { openDb } from "../src/db.ts";
import { closeIncident, eventText, insertEvent, openIncident, openIncidents, outboxText } from "../src/events.ts";
import { msg, render, type Params } from "../src/i18n.ts";
import { writeLocale } from "../src/locale-store.ts";
import en from "../src/locales/en.ts";
import zh from "../src/locales/zh.ts";
import { flushOutbox } from "../src/notifier.ts";
import { collectRound } from "../src/collector.ts";
import { MIGRATIONS, migrate } from "../src/schema.ts";
import { configuredDb, DATA_A, fakeFetcher, GiB, withUsage } from "./helpers.ts";

const CJK = /[一-鿿]/;

function leaves(tree: object, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => typeof value === "string" ? [[`${prefix}${key}`, value] as [string, string]] : leaves(value as object, `${prefix}${key}.`));
}

test("every message renders in English without Chinese, and both catalogs have the same keys", () => {
  const zhKeys = leaves(zh).map(([key]) => key);
  assert.deepEqual(leaves(en).map(([key]) => key), zhKeys);
  for (const [key, text] of leaves(zh)) {
    const params: Params = Object.fromEntries([...text.matchAll(/\{\{(\w+)\}\}/g)].map(([, name]) => [name, "x"]));
    const english = render("en", msg(key, params));
    assert.ok(english.length > 0 && english !== key, `${key} is missing in English`);
    assert.doesNotMatch(english, CJK, `${key} leaks Chinese: ${english}`);
    assert.doesNotMatch(english, /\{\{/, `${key} leaves a placeholder: ${english}`);
    assert.doesNotMatch(render("zh", msg(key, params)), /\{\{/, `${key} leaves a placeholder in Chinese`);
  }
});

function language(db: ReturnType<typeof configuredDb>, value: "zh" | "en") {
  writeLocale(db, { preference: value, language: value });
}

function events(db: ReturnType<typeof configuredDb>, lang: "zh" | "en") {
  return (db.prepare("SELECT title, detail, code, params FROM events ORDER BY id").all() as { title: string; detail: string; code: string | null; params: string | null }[])
    .map((row) => eventText(lang, row));
}

test("a stored incident follows the language saved when it is read, its Telegram alert when it is sent", async () => {
  const db = configuredDb();
  openIncident(db, "login", "100000000001", msg("detail.loginExpired", { reason: msg("error.loginRequired") }));
  assert.deepEqual(events(db, "zh")[0], { title: "Google 登录失效", detail: "Google 登录态失效：账户页跳转到了登录页。所有卡暂停更新，请在管理页面重新登录 Google。" });
  assert.deepEqual(openIncidents(db)[0].title, "Google 登录失效");

  language(db, "en");
  assert.deepEqual(events(db, "en")[0], { title: "Google sign-in expired", detail: "Google sign-in expired: the account page redirected to the sign-in page. All SIMs are paused; sign in to Google again on the management page." });
  assert.equal(openIncidents(db)[0].title, "Google sign-in expired");
  assert.match(openIncidents(db)[0].detail, /^Google sign-in expired: /);

  const sent: string[] = [];
  setTokenFor(db);
  await flushOutbox(db, { async send(_token, _chat, text) { sent.push(text); } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0], "[Alert] Google sign-in expired\nGoogle sign-in expired: the account page redirected to the sign-in page. All SIMs are paused; sign in to Google again on the management page.");

  closeIncident(db, "login", "100000000001", msg("detail.loginRead"));
  await flushOutbox(db, { async send(_token, _chat, text) { sent.push(text); } });
  assert.equal(sent[1], "[Resolved] Google sign-in expired\nThe account page can be read again.");
  language(db, "zh");
  assert.deepEqual(events(db, "zh")[1], { title: "已恢复：Google 登录失效", detail: "账户页已能正常读取。" });
});

function setTokenFor(db: ReturnType<typeof configuredDb>) {
  db.prepare("INSERT INTO settings (key, value) VALUES ('telegram_token', '123456:ABCDEFGHIJKLMNOPQRSTUVWX') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
}

test("usage alerts keep the Chinese wording and render fully in English, dates included", async () => {
  const run = async (lang: "zh" | "en") => {
    const db = configuredDb();
    language(db, lang);
    setTokenFor(db);
    await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
    const sent: string[] = [];
    await flushOutbox(db, { async send(_token, _chat, text) { sent.push(text); } });
    return { sent, events: events(db, lang).filter((e) => e.title === "达到提醒阈值" || e.title === "Alert level reached") };
  };
  const zhRun = await run("zh");
  assert.equal(zhRun.sent.length, 1);
  assert.match(zhRun.sent[0], /^【提醒】Data SIM A（副卡）用量已达提醒阈值 90%\n用量 9\.50 \/ 10 GB（95%）\n账期 \d+\/\d+–\d+\/\d+，采集于 \d+\/\d+ \d{2}:\d{2}（北京时间）\nGoogle Fi 网页数据约延迟一天。$/);
  assert.deepEqual(zhRun.events, [{ title: "达到提醒阈值", detail: "Data SIM A 用量 9.50 / 10 GB（95%）" }]);
  const enRun = await run("en");
  assert.match(enRun.sent[0], /^\[Alert\] Data SIM A \(data-only SIM\) reached its 90% alert level\nUsed 9\.50 \/ 10 GB \(95%\)\nBilling cycle \d+\/\d+–\d+\/\d+, read at \d+\/\d+, \d{2}:\d{2} \(Beijing time\)\nGoogle Fi's website data lags about a day\.$/);
  assert.deepEqual(enRun.events, [{ title: "Alert level reached", detail: "Data SIM A used 9.50 / 10 GB (95%)" }]);
});

test("rows stored before messages were data show their stored text unchanged", () => {
  const db = configuredDb();
  const id = insertEvent(db, { kind: "incident_open", title: "旧标题", detail: "旧详情", dedupKey: "legacy" });
  language(db, "en");
  assert.deepEqual(events(db, "en"), [{ title: "旧标题", detail: "旧详情" }]);
  assert.equal(outboxText("en", { code: null, params: null, text: "旧消息" }), "旧消息");
  assert.ok(id);
});

test("the migration adds message columns without touching existing rows", () => {
  const db = openDb(":memory:", MIGRATIONS.length - 1);
  db.prepare("INSERT INTO events (created_at, kind, title, detail, dedup_key) VALUES (1, 'incident_open', '旧标题', '旧详情', 'old')").run();
  db.prepare("INSERT INTO outbox (event_id, target_kind, contact_key, text, next_attempt_at, dedup_key) VALUES (1, 'admin', 'admin', '旧消息', 1, 'old')").run();
  migrate(db);
  const event = db.prepare("SELECT title, detail, code, params FROM events").get() as { title: string; detail: string; code: string | null; params: string | null };
  assert.deepEqual(event, { title: "旧标题", detail: "旧详情", code: null, params: null });
  const out = db.prepare("SELECT text, code, params FROM outbox").get() as { text: string; code: string | null; params: string | null };
  assert.equal(outboxText("en", out), "旧消息");
  assert.equal((db.prepare("SELECT detail_message FROM incidents").all() as unknown[]).length, 0);
});

test("a message the relay has queued keeps its first wording when the language changes", async () => {
  const db = configuredDb();
  setTokenFor(db);
  openIncident(db, "stale", "100000000001", msg("detail.stale", { names: "副卡 A" }));
  const sent: string[] = [];
  await flushOutbox(db, { requiresToken: false, async send(_token, _chat, text) { sent.push(text); return "queued"; } }, Math.floor(Date.now() / 1000) + 1);
  language(db, "en");
  await flushOutbox(db, { requiresToken: false, async send(_token, _chat, text) { sent.push(text); return "queued"; } }, Math.floor(Date.now() / 1000) + 120);
  assert.equal(sent.length, 2);
  assert.equal(sent[1], sent[0], "retries match the relay's stored text");
  assert.match(sent[0], /^【告警】采集过期/);
});

test("bot replies follow the saved language", () => {
  const db = configuredDb();
  assert.equal(handleMessage(db, "999", "/usage"), "请使用邀请链接接通本机器人。");
  language(db, "en");
  assert.equal(handleMessage(db, "999", "/usage"), "Please connect to this bot through an invite link.");
  assert.equal(handleMessage(db, "1002", "/disconnect x"), "You can't use /disconnect.");
  assert.match(handleMessage(db, "1001", "/help"), /^Commands:\n\/usage show usage of all SIMs/);
});

test("API errors the pages show follow the saved language", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { createApp } = await import("../src/api.ts");
  const { createMetrics } = await import("../src/metrics.ts");
  const { Service } = await import("../src/service.ts");
  const db = configuredDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-i18n-")), fetcher: fakeFetcher([withUsage({})]), sender: { send: async () => {} } });
  try {
    const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
    const call = async (method: string, path: string, body?: unknown) =>
      (await (await app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local" }, body: body === undefined ? undefined : JSON.stringify(body) })).json()) as { error?: string };
    assert.equal((await call("PUT", "/api/notify", {})).error, "enabled 必须是布尔值");
    assert.equal((await call("PUT", "/api/accounts/nope", {})).error, "账号不存在");
    language(db, "en");
    assert.equal((await call("PUT", "/api/notify", {})).error, "enabled must be a boolean");
    assert.equal((await call("PUT", "/api/accounts/nope", {})).error, "Account doesn't exist");
    assert.equal((await call("POST", "/api/contacts", { name: " ", cardIds: [] })).error, "Name can't be empty");
  } finally {
    svc.stop();
  }
});
