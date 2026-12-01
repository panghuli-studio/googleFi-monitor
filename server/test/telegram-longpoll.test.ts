import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { BrowserMonitor, TELEGRAM_LONG_POLL_SECONDS, type MonitorHost } from "../../extension/src/service.ts";
import { createApi } from "../src/api-core.ts";
import { createContact, issueInvite } from "../src/contacts.ts";
import { getSetting, setSetting } from "../src/store.ts";

const token = "123456:ABCDEFGHIJKLMNOPQRSTUVWX";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Update { update_id: number; message: Record<string, unknown> }

/**
 * Telegram's long-poll contract: getUpdates holds until an update at or after `offset` exists or `timeout` elapses,
 * a higher offset acknowledges (drops) earlier updates, and a second concurrent consumer gets 409.
 */
function telegramServer() {
  const queue: Update[] = [];
  const wakers = new Set<() => void>();
  const sent: { chatId: string; text: string; at: number }[] = [];
  const calls: { method: string; at: number }[] = [];
  const state = { active: 0, conflicts: 0, aborted: 0, failure: null as number | null, nextId: 1 };
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const method = new URL(String(input)).pathname.split("/").at(-1)!;
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ method, at: performance.now() });
    if (method === "getMe") return Response.json({ ok: true, result: { id: 123456, is_bot: true, first_name: "Test", username: "sample_bot" } });
    if (method === "sendMessage") { sent.push({ chatId: String(body.chat_id), text: String(body.text), at: performance.now() }); return Response.json({ ok: true, result: true }); }
    if (method !== "getUpdates") return Response.json({ ok: true, result: true });
    if (state.failure) return Response.json({ ok: false, error_code: state.failure, description: "Service unavailable" });
    if (state.active) { state.conflicts++; return Response.json({ ok: false, error_code: 409, description: "Conflict: terminated by other getUpdates request" }); }
    state.active++;
    try {
      queue.splice(0, queue.filter((u) => u.update_id < body.offset).length);
      const deadline = performance.now() + body.timeout * 1000;
      while (!queue.length && performance.now() < deadline && !init?.signal?.aborted) {
        await new Promise<void>((resolve) => {
          const done = () => { clearTimeout(timer); wakers.delete(done); init?.signal?.removeEventListener("abort", done); resolve(); };
          const timer = setTimeout(done, deadline - performance.now());
          wakers.add(done);
          init?.signal?.addEventListener("abort", done);
        });
      }
      if (init?.signal?.aborted) { state.aborted++; throw new DOMException("The operation was aborted.", "AbortError"); }
      return Response.json({ ok: true, result: queue.slice(0, 100) });
    } finally { state.active--; }
  };
  const push = (chatId: number, text: string) => {
    const id = state.nextId++;
    queue.push({ update_id: id, message: { message_id: id, date: 0, from: { id: chatId, is_bot: false, first_name: "Test", username: "verified_name" }, chat: { id: chatId, type: "private", first_name: "Test" }, text } });
    for (const wake of [...wakers]) wake();
    return performance.now();
  };
  return { fetch, push, sent, calls, state };
}
type TelegramServer = ReturnType<typeof telegramServer>;

async function setup(t: TestContext, options: { keepAlive?: boolean; bytes?: Uint8Array; server?: TelegramServer; fetch?: TelegramServer["fetch"] } = {}) {
  const db = await openPortableDb(options.bytes);
  const server = options.server ?? telegramServer();
  const alarms = new Map<string, number>();
  let persisted: Uint8Array = new Uint8Array();
  const host: MonitorHost = {
    async persist() { persisted = db.export(); },
    async alarm(name, minutes) { alarms.set(name, minutes); },
    async clearAlarm(name) { alarms.delete(name); },
    async openFi() {},
    ...(options.keepAlive === false ? {} : { async keepAlive() {} }),
  };
  const svc = new BrowserMonitor(db, host, { telegramFetch: (options.fetch ?? server.fetch) as typeof fetch });
  const app = createApi(svc, { current: () => null, async start() { throw new Error("unused"); }, async finish() {}, async cancel() {} }, { contentType: "text/plain", async render() { return ""; } });
  const call = (path: string, body: unknown) => app.request(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  t.after(async () => {
    setSetting(db, "telegram_enabled", "0");
    await svc.schedule();
    await sleep(20);
    db.close();
  });
  return { db, svc, server, alarms, call, bytes: () => persisted };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function replyTo(server: TelegramServer, chatId: number, after: number, within: number) {
  const deadline = performance.now() + within;
  while (performance.now() < deadline) {
    const reply = server.sent.find((m) => m.chatId === String(chatId) && m.at >= after);
    if (reply) return reply.at - after;
    await sleep(5);
  }
  return null;
}

async function bindOwner(s: Setup, chatId: number) {
  const key = createContact(s.db, "Alice", []);
  const invite = issueInvite(s.db, key);
  const at = s.server.push(chatId, `/start ${invite.token}`);
  assert.notEqual(await replyTo(s.server, chatId, at, 3000), null, "the invite is redeemed by the long poll");
}

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
const p95 = (values: number[]) => sorted(values)[Math.ceil(values.length * 0.95) - 1];
const getUpdates = (server: TelegramServer, from = 0) => server.calls.slice(from).filter((c) => c.method === "getUpdates").length;

test("message arrival to reply sent stays under 2 s at p95 with the continuous long poll", async (t) => {
  const s = await setup(t);
  assert.equal((await s.call("/api/telegram/token", { token })).status, 200);
  assert.ok(s.svc.telegramPolling());
  await bindOwner(s, 1001);
  const latencies: number[] = [];
  for (let i = 0; i < 20; i++) {
    // Arrivals land at random points of the held request, as real messages do.
    await sleep(50 + Math.random() * 400);
    const at = s.server.push(1001, i % 2 ? "/usage" : "/daily");
    const latency = await replyTo(s.server, 1001, at, 5000);
    assert.notEqual(latency, null, `message ${i} got no reply`);
    latencies.push(latency!);
  }
  const result = p95(latencies);
  t.diagnostic(`long poll: n=${latencies.length} p50=${sorted(latencies)[9].toFixed(1)}ms p95=${result.toFixed(1)}ms max=${Math.max(...latencies).toFixed(1)}ms`);
  assert.ok(result < 2000, `p95 ${result} ms`);
  assert.equal(s.server.state.conflicts, 0);
});

test("without a keep-alive host replies wait for the 30-second alarm, so the old path misses the 2 s target", async (t) => {
  const s = await setup(t, { keepAlive: false });
  assert.equal((await s.call("/api/telegram/token", { token })).status, 200);
  assert.equal(s.svc.telegramPolling(), false);
  assert.equal(s.alarms.get("monitor:telegram"), 0.5);
  const at = s.server.push(1001, "/usage");
  assert.equal(await replyTo(s.server, 1001, at, 2000), null, "no reply before the alarm fires");
  await s.svc.telegramAlarm();
  assert.notEqual(await replyTo(s.server, 1001, at, 1000), null);
  assert.equal(getUpdates(s.server), 1);
});

test("an empty poll returning early is spaced out instead of looping tightly", async (t) => {
  const server = telegramServer();
  // A proxy that ignores the long-poll timeout and answers at once.
  const eager: TelegramServer["fetch"] = async (input, init) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    return server.fetch(input, { ...init, body: JSON.stringify(body.timeout ? { ...body, timeout: 0 } : body) });
  };
  const s = await setup(t, { server, fetch: eager });
  await s.call("/api/telegram/token", { token });
  const start = server.calls.length;
  await sleep(2500);
  const polls = getUpdates(server, start);
  assert.ok(polls >= 2 && polls <= 4, `${polls} polls in 2.5 s`);
});

test("errors back off exponentially, persist the backoff, and an explicit poll clears it", async (t) => {
  const s = await setup(t);
  s.server.state.failure = 503;
  await s.call("/api/telegram/token", { token });
  await sleep(3500);
  const failed = getUpdates(s.server);
  // Backoff of 2 s then 4 s: attempts at 0 s and 2 s fit in 3.5 s, where a tight loop would make hundreds.
  assert.ok(failed >= 2 && failed <= 3, `${failed} attempts`);
  const backoff = JSON.parse(getSetting(s.db, "telegram_backoff")!) as { failures: number; until: number };
  assert.equal(backoff.failures, failed);
  assert.match(getSetting(s.db, "telegram_error")!, /Service unavailable/);
  s.server.state.failure = null;
  await s.svc.pollNow();
  assert.equal(getSetting(s.db, "telegram_backoff"), null);
  assert.equal(getSetting(s.db, "telegram_error"), null);
  const at = s.server.push(1001, "/usage");
  assert.notEqual(await replyTo(s.server, 1001, at, 2000), null, "the loop resumes at once after the backoff ends");
});

test("the backoff delay is capped at five minutes and survives a worker restart", async (t) => {
  const s = await setup(t);
  await s.call("/api/telegram/token", { token });
  setSetting(s.db, "telegram_enabled", "0");
  await s.svc.schedule();
  // A revoked token after many failures: the next attempt is pushed to the cap, not 2^31 s.
  s.server.state.failure = 401;
  setSetting(s.db, "telegram_backoff", JSON.stringify({ failures: 30, until: 0 }));
  setSetting(s.db, "telegram_enabled", "1");
  await s.svc.schedule();
  await sleep(100);
  const backoff = JSON.parse(getSetting(s.db, "telegram_backoff")!) as { failures: number; until: number };
  const delay = backoff.until - Date.now();
  assert.ok(delay <= 300_000 && delay > 290_000, `delay ${delay}`);
  const restarted = await setup(t, { bytes: s.bytes(), server: s.server });
  const before = s.server.calls.length;
  await restarted.svc.telegramAlarm();
  await sleep(300);
  assert.ok(restarted.svc.telegramPolling(), "the loop waits out the backoff");
  assert.equal(getUpdates(s.server, before), 0, "a restarted worker honours the saved backoff");
});

test("enabling hosting or turning notifications off aborts the held poll and stops polling", async (t) => {
  const s = await setup(t);
  await s.call("/api/telegram/token", { token });
  await sleep(50);
  assert.equal(s.server.state.active, 1);
  setSetting(s.db, "browser_hosting_enabled", "1");
  await s.svc.schedule();
  await sleep(50);
  assert.equal(s.server.state.active, 0);
  assert.equal(s.server.state.aborted, 1);
  assert.equal(s.svc.telegramPolling(), false);
  assert.equal(s.alarms.has("monitor:telegram"), false);
  const before = s.server.calls.length;
  await s.svc.syncTelegram();
  await s.svc.telegramAlarm();
  await sleep(1200);
  assert.equal(s.server.calls.length, before);

  setSetting(s.db, "browser_hosting_enabled", null);
  await s.svc.schedule();
  await sleep(50);
  assert.equal(s.server.state.active, 1);
  assert.equal((await s.call("/api/telegram/enabled", { enabled: false })).status, 200);
  await sleep(50);
  assert.equal(s.server.state.active, 0);
  assert.equal(s.svc.telegramPolling(), false);
});

test("only one getUpdates is ever in flight, whatever else asks for Telegram", async (t) => {
  const s = await setup(t);
  await s.call("/api/telegram/token", { token });
  await bindOwner(s, 1001);
  await Promise.all([
    ...Array.from({ length: 10 }, () => s.svc.syncTelegram()),
    ...Array.from({ length: 5 }, () => s.svc.pollNow()),
    s.svc.telegramAlarm(), s.svc.schedule(), s.svc.tokenChanged(), s.svc.maintain(),
  ]);
  const at = s.server.push(1001, "/usage");
  assert.notEqual(await replyTo(s.server, 1001, at, 2000), null);
  await sleep(200);
  assert.equal(s.server.state.conflicts, 0);
  assert.equal(s.server.sent.filter((m) => m.at >= at).length, 1, "the update is answered once");
});

test("a held poll does not block work on the monitor lock and ends before Chrome's fetch limit", async (t) => {
  const s = await setup(t);
  await s.call("/api/telegram/token", { token });
  await sleep(50);
  assert.equal(s.server.state.active, 1);
  const started = performance.now();
  await s.svc.exclusive(async () => {});
  assert.ok(performance.now() - started < 500);
  assert.ok(TELEGRAM_LONG_POLL_SECONDS + 4 < 30);
});

test("after the worker is stopped the alarm restarts the long poll from the persisted offset", async (t) => {
  const first = await setup(t);
  await first.call("/api/telegram/token", { token });
  await bindOwner(first, 1001);
  const offset = getSetting(first.db, "telegram_offset");
  // Chrome stopping the worker loses the loop and every timer; only the database and alarms remain.
  const bytes = first.db.export();
  setSetting(first.db, "telegram_enabled", "0");
  await first.svc.schedule();
  await sleep(20);
  const revived = await setup(t, { bytes, server: first.server });
  assert.equal(revived.svc.telegramPolling(), false);
  const at = first.server.push(1001, "/usage");
  assert.equal(await replyTo(first.server, 1001, at, 500), null);
  await revived.svc.telegramAlarm();
  assert.ok(revived.svc.telegramPolling());
  assert.notEqual(await replyTo(first.server, 1001, at, 2000), null);
  assert.equal(Number(getSetting(revived.db, "telegram_offset")), Number(offset) + 1);
});
