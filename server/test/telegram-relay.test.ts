import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import { Hono } from "hono";
import { GrammyError } from "grammy";
import { TelegramRelay } from "../../extension/src/telegram-relay.ts";
import { handleIncomingMessage } from "../src/bot.ts";
import { createApp } from "../src/api.ts";
import { migrate, openDb, type DB } from "../src/db.ts";
import type { Invite } from "../src/contacts.ts";
import { flushOutbox, type Sender } from "../src/notifier.ts";
import { enqueue, insertEvent } from "../src/events.ts";
import { createRelayApi, flushRelayMessages, handleRelayMessage, issueRelayPairing } from "../src/relay.ts";
import type { RelayContactSnapshot, RelayPairResponse, RelayState } from "../src/relay-protocol.ts";
import { getSetting, setSetting } from "../src/store.ts";
import { Service } from "../src/service.ts";
import { configuredDb } from "./helpers.ts";

const T = 1_800_000_000;
const TOKEN = "123456:ABCDEFGHIJKLMNOPQRSTUVWX";
const MAIN: RelayContactSnapshot = { key: "main", name: "管理员", isMain: true, scopeKey: "1".repeat(64), usageText: "插件主卡：0.13 / 10 GB\n数据采集于 11/25 23:40（北京时间）" };
const SUB: RelayContactSnapshot = { key: "sub", name: "副卡联系人", isMain: false, scopeKey: "2".repeat(64), usageText: "插件副卡：0.04 / 10 GB\n数据采集于 11/25 23:39（北京时间）" };

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T * 1000 }));
afterEach(() => mock.timers.reset());

function fixture(db: DB = openDb(":memory:")) {
  setSetting(db, "telegram_token", TOKEN);
  setSetting(db, "telegram_bot_username", "shared_fi_bot");
  const sent: { chat: string; text: string }[] = [];
  const sender: Sender = { async send(_token, chat, text) { sent.push({ chat, text }); } };
  const app = new Hono().route("/relay", createRelayApi(db));
  const call = (method: string, path: string, body?: unknown, token?: string) => app.request(`/relay${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const pair = async (name = "这台电脑") => {
    const pairing = issueRelayPairing(db);
    const response = await call("POST", "/pair", { code: pairing.code, name });
    assert.equal(response.status, 200);
    return await response.json() as RelayPairResponse;
  };
  const snapshot = async (client: RelayPairResponse, contacts: RelayContactSnapshot[] = [MAIN, SUB]) => {
    const response = await call("PUT", "/snapshot", { contacts }, client.token);
    assert.equal(response.status, 200);
    return await response.json() as RelayState;
  };
  const connect = async (client: RelayPairResponse, key: string, chat: string) => {
    const response = await call("POST", "/invites", { contactKey: key }, client.token);
    assert.equal(response.status, 200);
    const invite = await response.json() as Invite;
    assert.match(invite.link!, /^https:\/\/t\.me\/shared_fi_bot\?start=/);
    assert.match(handleRelayMessage(db, chat, `/start ${invite.token}`)!, /已连接|已接通/);
    return invite;
  };
  return { db, call, pair, snapshot, connect, sender, sent };
}

test("relay pairing is single-use, expires and never exposes the client credential in state", async () => {
  const f = fixture();
  const code = issueRelayPairing(f.db);
  assert.equal(code.expiresAt - T, 600);
  const paired = await f.call("POST", "/pair", { code: code.code, name: "我的 Chrome" });
  assert.equal(paired.status, 200);
  const client = await paired.json() as RelayPairResponse;
  assert.ok(client.clientId && client.token);
  assert.equal(client.botUsername, "shared_fi_bot");
  assert.ok((await f.call("POST", "/pair", { code: code.code, name: "第二次" })).status >= 400);
  const expired = issueRelayPairing(f.db);
  mock.timers.tick(600_000);
  assert.ok((await f.call("POST", "/pair", { code: expired.code, name: "过期" })).status >= 400);
  const state = await f.call("GET", "/state", undefined, client.token);
  assert.equal(state.status, 200);
  const text = await state.text();
  assert.ok(!text.includes(client.token));
  assert.ok(!text.includes(TOKEN));
  f.db.close();
});

test("relay requires a valid client credential and rejects binding identities supplied in snapshots", async () => {
  const f = fixture();
  const client = await f.pair();
  for (const token of [undefined, "invalid-client-token"]) {
    for (const [method, path, body] of [["GET", "/state", undefined], ["PUT", "/snapshot", { contacts: [MAIN] }], ["POST", "/invites", { contactKey: "main" }], ["POST", "/messages", { contactKey: "main", text: "hi", dedupKey: "1" }]] as const) {
      assert.equal((await f.call(method, path, body, token)).status, 401, path);
    }
  }
  const forged = await f.call("PUT", "/snapshot", { contacts: [{ ...MAIN, chatId: "777", connectedAt: T }] }, client.token);
  assert.equal(forged.status, 400);
  assert.equal((await f.call("PUT", "/snapshot", { contacts: [MAIN], storageState: { cookies: [] } }, client.token)).status, 400);
  for (const scopeKey of [undefined, "short", "g".repeat(64)]) {
    assert.equal((await f.call("PUT", "/snapshot", { contacts: [{ ...MAIN, scopeKey }] }, client.token)).status, 400);
  }
  f.db.close();
});

test("pairing management requires the backend page origin and can revoke one client", async () => {
  const f = fixture();
  const svc = new Service({ db: f.db, dataDir: tmpdir(), sender: f.sender });
  const app = createApp(svc, svc.login, { contentType: "text/plain", async render() { return ""; } }, "/nonexistent");
  const call = (method: string, path: string, origin?: string) => app.request(path, { method, headers: { host: "fi.local", ...(origin ? { origin } : {}) } });
  for (const origin of [undefined, "https://untrusted.example", "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"]) {
    assert.equal((await call("POST", "/api/telegram/relay/pairing", origin)).status, 403);
  }
  assert.equal((await call("POST", "/api/telegram/relay/pairing", "https://fi.local")).status, 200);
  const client = await f.pair();
  const other = await f.pair();
  assert.equal((await call("DELETE", `/api/telegram/relay/clients/${client.clientId}`, "https://untrusted.example")).status, 403);
  assert.equal((await call("DELETE", `/api/telegram/relay/clients/${client.clientId}`, "https://fi.local")).status, 200);
  assert.equal((await f.call("GET", "/state", undefined, client.token)).status, 401);
  assert.equal((await f.call("GET", "/state", undefined, other.token)).status, 200);
  await svc.stop();
  f.db.close();
});

test("central invitations bind the plugin contact and only expose that contact's usage", async () => {
  const f = fixture();
  const client = await f.pair();
  const before = await f.snapshot(client);
  assert.deepEqual(before.contacts.map((c) => c.chatId), [null, null]);
  const invite = await f.connect(client, "sub", "2002");
  const bound = await (await f.call("GET", "/state", undefined, client.token)).json() as RelayState;
  assert.equal(bound.contacts.find((c) => c.key === "sub")?.chatId, "2002");
  assert.equal(bound.contacts.find((c) => c.key === "sub")?.invitePending, false);
  assert.equal(bound.contacts.find((c) => c.key === "main")?.chatId, null);
  const own = handleRelayMessage(f.db, "2002", "/usage")!;
  assert.match(own, /插件副卡：0\.04/);
  assert.doesNotMatch(own, /插件主卡/);
  assert.doesNotMatch(handleRelayMessage(f.db, "9999", "/usage") ?? "", /插件副卡|插件主卡/);
  assert.doesNotMatch(handleRelayMessage(f.db, "9999", `/start ${invite.token}`) ?? "", /已接通/);
  f.db.close();
});

test("a replacement or expired central invitation cannot bind another chat", async () => {
  const f = fixture();
  const client = await f.pair();
  await f.snapshot(client, [MAIN]);
  const invite = async () => await (await f.call("POST", "/invites", { contactKey: "main" }, client.token)).json() as Invite;
  const old = await invite();
  const current = await invite();
  assert.doesNotMatch(handleRelayMessage(f.db, "1001", `/start ${old.token}`) ?? "", /已连接|已接通/);
  mock.timers.tick((current.expiresAt - T) * 1000);
  assert.doesNotMatch(handleRelayMessage(f.db, "1001", `/start ${current.token}`) ?? "", /已连接|已接通/);
  const state = await (await f.call("GET", "/state", undefined, client.token)).json() as RelayState;
  assert.equal(state.contacts[0].chatId, null);
  f.db.close();
});

test("different clients keep identical contact keys isolated and label authorized sources", async () => {
  const f = fixture();
  const first = await f.pair("电脑一");
  const second = await f.pair("电脑二");
  await f.snapshot(first, [MAIN]);
  await f.snapshot(second, [{ ...MAIN, usageText: "电脑二私有卡：8.00 GB" }]);
  await f.connect(first, "main", "1001");
  const state2 = await (await f.call("GET", "/state", undefined, second.token)).json() as RelayState;
  assert.equal(state2.contacts[0].chatId, null);
  const single = handleRelayMessage(f.db, "1001", "/usage")!;
  assert.match(single, /插件主卡：0\.13/);
  assert.doesNotMatch(single, /电脑二私有卡/);
  assert.ok((await f.call("POST", "/messages", { contactKey: "main", text: "不可发送", dedupKey: "forged" }, second.token)).status >= 400);
  await f.connect(second, "main", "1001");
  const both = handleRelayMessage(f.db, "1001", "/usage")!;
  assert.match(both, /插件主卡：0\.13/);
  assert.match(both, /电脑二私有卡：8\.00/);
  f.db.close();
});

test("offline clients retain their last snapshot time instead of claiming fresh collection", async () => {
  const f = fixture();
  const client = await f.pair("离线电脑");
  await f.snapshot(client, [MAIN]);
  await f.connect(client, "main", "1001");
  mock.timers.tick(2 * 86_400_000);
  const state = await (await f.call("GET", "/state", undefined, client.token)).json() as RelayState;
  assert.equal(state.lastSyncedAt, T);
  const text = handleRelayMessage(f.db, "1001", "/usage")!;
  assert.match(text, /数据采集于 11\/25 23:40/);
  assert.doesNotMatch(text, /刚刚|实时|最后同步|离线|【/);
  f.db.close();
});

test("/usage merges web and plugin usage into one reply without source labels", async () => {
  const f = fixture(configuredDb());
  const client = await f.pair("电脑一");
  await f.snapshot(client, [MAIN]);
  await f.connect(client, "main", "1001");
  const text = handleIncomingMessage(f.db, "1001", "/usage")!;
  assert.match(text, /主卡：暂无采样/);
  assert.match(text, /插件主卡：0\.13/);
  assert.doesNotMatch(text, /【|网页版|插件：|最后同步|离线/);
  f.db.close();
});

test("repeated relay submissions and retries enqueue and send a notification only once", async () => {
  const f = fixture();
  const client = await f.pair();
  await f.snapshot(client, [MAIN]);
  await f.connect(client, "main", "1001");
  const message = { contactKey: "main", text: "同一阈值提醒", dedupKey: "card:cycle:warning" };
  for (let i = 0; i < 2; i++) assert.equal((await f.call("POST", "/messages", message, client.token)).status, 200);
  const statusPath = `/messages?dedupKey=${encodeURIComponent(message.dedupKey)}`;
  assert.deepEqual(await (await f.call("GET", statusPath, undefined, client.token)).json(), { status: "queued" });
  const stranger = await f.pair();
  assert.equal((await f.call("GET", statusPath, undefined, stranger.token)).status, 404);
  await flushRelayMessages(f.db, f.sender);
  assert.deepEqual(await (await f.call("GET", statusPath, undefined, client.token)).json(), { status: "sent" });
  assert.deepEqual(f.sent, [{ chat: "1001", text: message.text }]);
  assert.equal((await f.call("POST", "/messages", message, client.token)).status, 200);
  await flushRelayMessages(f.db, f.sender);
  assert.equal(f.sent.length, 1);
  f.db.close();
});

test("notification deduplication is scoped to the client and rejects changed payloads", async () => {
  const f = fixture();
  const one = await f.pair("一");
  const two = await f.pair("二");
  await f.snapshot(one, [MAIN]);
  await f.snapshot(two, [MAIN]);
  await f.connect(one, "main", "1001");
  await f.connect(two, "main", "1002");
  const message = { contactKey: "main", text: "各自的提醒", dedupKey: "same-local-id" };
  for (const client of [one, two]) assert.equal((await f.call("POST", "/messages", message, client.token)).status, 200);
  assert.equal((await f.call("POST", "/messages", { ...message, text: "不同内容" }, one.token)).status, 409);
  await Promise.all([flushRelayMessages(f.db, f.sender), flushRelayMessages(f.db, f.sender)]);
  assert.deepEqual(f.sent.map((s) => s.chat).sort(), ["1001", "1002"]);
  f.db.close();
});

test("removing a contact revokes its chat access and cancels its queued notification", async () => {
  const f = fixture();
  const client = await f.pair();
  await f.snapshot(client, [MAIN, SUB]);
  await f.connect(client, "sub", "2002");
  assert.equal((await f.call("POST", "/messages", { contactKey: "sub", text: "应取消", dedupKey: "old-assignment" }, client.token)).status, 200);
  await f.snapshot(client, [MAIN]);
  assert.doesNotMatch(handleRelayMessage(f.db, "2002", "/usage") ?? "", /插件副卡/);
  await flushRelayMessages(f.db, f.sender);
  assert.deepEqual(f.sent, []);
  f.db.close();
});

test("a queued notification is not redirected when its contact binds a different chat", async () => {
  const f = fixture();
  const client = await f.pair();
  await f.snapshot(client, [MAIN]);
  await f.connect(client, "main", "1001");
  assert.equal((await f.call("POST", "/messages", { contactKey: "main", text: "旧聊天的提醒", dedupKey: "before-rebinding" }, client.token)).status, 200);
  await f.connect(client, "main", "9999");
  await flushRelayMessages(f.db, f.sender);
  assert.deepEqual(f.sent, []);
  assert.doesNotMatch(handleRelayMessage(f.db, "1001", "/usage") ?? "", /插件主卡/);
  f.db.close();
});

test("client credentials, binding and pending messages survive a server database restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fi-relay-"));
  const file = join(dir, "monitor.db");
  try {
    const first = fixture(openDb(file));
    const client = await first.pair("持久电脑");
    await first.snapshot(client, [MAIN]);
    await first.connect(client, "main", "1001");
    assert.equal((await first.call("POST", "/messages", { contactKey: "main", text: "重启后发送", dedupKey: "durable" }, client.token)).status, 200);
    first.db.close();
    const restored = fixture(openDb(file));
    const state = await (await restored.call("GET", "/state", undefined, client.token)).json() as RelayState;
    assert.equal(state.contacts[0].chatId, "1001");
    assert.equal(state.lastSyncedAt, T);
    await flushRelayMessages(restored.db, restored.sender);
    assert.deepEqual(restored.sent, [{ chat: "1001", text: "重启后发送" }]);
    restored.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the extension confirms hub delivery and stops retrying failed or cancelled notifications", async () => {
  for (const terminal of ["sent", "failed", "cancelled"] as const) {
    const hub = fixture();
    const local = configuredDb();
    const app = new Hono().route("/relay", createRelayApi(hub.db));
    const paths: string[] = [];
    const request: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, "https://hub.example");
      paths.push(`${init?.method ?? "GET"} ${url.pathname}`);
      return app.request(String(input), init);
    };
    const relay = new TelegramRelay(local, async () => {}, request);
    await relay.pair("https://hub.example", issueRelayPairing(hub.db).code);
    const invite = await relay.invite("c1");
    assert.match(handleRelayMessage(hub.db, "1002", `/start ${new URL(invite.link).searchParams.get("start")}`)!, /已连接/);
    await relay.sync();
    const eventId = insertEvent(local, { kind: "threshold", cardId: "data_a", title: "用量提醒", detail: "用量提醒" })!;
    enqueue(local, eventId, "contact", "c1", "用量提醒", "local-threshold");
    const first = local.prepare("SELECT id FROM outbox WHERE event_id = ?").get(eventId) as { id: number };
    const delivery = () => local.prepare("SELECT status, attempts FROM outbox WHERE id = ?").get(first.id) as { status: string; attempts: number };
    assert.equal(await flushOutbox(local, relay.sender), 0);
    assert.deepEqual(delivery(), { status: "pending", attempts: 0 });
    if (terminal === "cancelled") {
      const replacement = await relay.invite("c1");
      handleRelayMessage(hub.db, "9999", `/start ${new URL(replacement.link).searchParams.get("start")}`);
      await relay.sync();
    }
    const sender: Sender = terminal === "failed" ? { async send() {
      throw new GrammyError("sendMessage refused", { ok: false, error_code: 403, description: "bot blocked" }, "sendMessage", {});
    } } : hub.sender;
    await flushRelayMessages(hub.db, sender);
    mock.timers.tick(31_000);
    await flushOutbox(local, relay.sender);
    assert.deepEqual(delivery(), { status: terminal, attempts: 1 });
    const reads = paths.length;
    mock.timers.tick(3_600_000);
    await flushOutbox(local, relay.sender);
    assert.equal(paths.length, reads, "a final delivery state is never polled again as pending");
    assert.equal(hub.sent.length, terminal === "sent" ? 1 : 0);
    local.close();
    hub.db.close();
  }
});

test("changing a retained contact's card scope cancels old queued messages only for that client", async () => {
  const f = fixture();
  const one = await f.pair("变更范围的电脑");
  const two = await f.pair("另一台电脑");
  for (const client of [one, two]) await f.snapshot(client, [MAIN]);
  await f.connect(one, "main", "1001");
  await f.connect(two, "main", "1002");
  const message = { contactKey: "main", text: "旧卡范围的提醒", dedupKey: "old-card-scope" };
  for (const client of [one, two]) assert.equal((await f.call("POST", "/messages", message, client.token)).status, 200);
  await f.snapshot(one, [{ ...MAIN, scopeKey: "3".repeat(64), usageText: "只剩另一张卡" }]);
  const status = `/messages?dedupKey=${message.dedupKey}`;
  assert.deepEqual(await (await f.call("GET", status, undefined, one.token)).json(), { status: "cancelled" });
  assert.deepEqual(await (await f.call("GET", status, undefined, two.token)).json(), { status: "queued" });
  await flushRelayMessages(f.db, f.sender);
  assert.deepEqual(f.sent, [{ chat: "1002", text: message.text }]);
  f.db.close();
});

test("updating usage in an unchanged card scope preserves an already queued reminder", async () => {
  const f = fixture();
  const client = await f.pair();
  await f.snapshot(client, [MAIN]);
  await f.connect(client, "main", "1001");
  const message = { contactKey: "main", text: "有效范围的提醒", dedupKey: "stable-card-scope" };
  assert.equal((await f.call("POST", "/messages", message, client.token)).status, 200);
  await f.snapshot(client, [{ ...MAIN, usageText: "插件主卡：0.99 / 10 GB，采集时间已更新" }]);
  await flushRelayMessages(f.db, f.sender);
  assert.deepEqual(f.sent, [{ chat: "1001", text: message.text }]);
  f.db.close();
});

test("a client can revoke its own pairing without retaining invites, queued messages or access to another client", async () => {
  const f = fixture();
  const one = await f.pair("已撤销电脑");
  const two = await f.pair("保留电脑");
  for (const client of [one, two]) await f.snapshot(client, [MAIN]);
  await f.connect(one, "main", "1001");
  await f.connect(two, "main", "1002");
  const invite = await (await f.call("POST", "/invites", { contactKey: "main" }, one.token)).json() as Invite;
  assert.equal((await f.call("POST", "/messages", { contactKey: "main", text: "撤销后不能投递", dedupKey: "revoked" }, one.token)).status, 200);
  assert.equal((await f.call("DELETE", "/client", { clientId: two.clientId }, one.token)).status, 200);
  assert.equal((await f.call("GET", "/state", undefined, one.token)).status, 401);
  const other = await f.call("GET", "/state", undefined, two.token);
  assert.equal(other.status, 200);
  assert.equal(((await other.json()) as RelayState).contacts[0].chatId, "1002");
  const third = await f.pair("主动解除配对");
  assert.equal((await f.call("DELETE", "/client", undefined, third.token)).status, 200);
  assert.equal((await f.call("GET", "/state", undefined, third.token)).status, 401);
  assert.doesNotMatch(handleRelayMessage(f.db, "1001", `/start ${invite.token}`) ?? "", /已连接|已接通/);
  assert.doesNotMatch(handleRelayMessage(f.db, "1001", "/usage") ?? "", /插件主卡/);
  await flushRelayMessages(f.db, f.sender);
  assert.deepEqual(f.sent, []);
  f.db.close();
});

test("upgrading schema 11 preserves pairing and cancels old unscoped messages on the first snapshot", async () => {
  const f = fixture(openDb(":memory:", 11));
  const client = await f.pair("旧版本电脑");
  f.db.prepare("INSERT INTO relay_contacts (client_id, contact_key, name, is_main, usage_text, chat_id, connected_at) VALUES (?, 'main', '管理员', 1, '旧摘要', '1001', ?)").run(client.clientId, T);
  f.db.prepare("INSERT INTO relay_messages (client_id, contact_key, chat_id, dedup_key, text, next_attempt_at) VALUES (?, 'main', '1001', 'pre-migration', '没有范围记录的旧提醒', ?)").run(client.clientId, T);
  migrate(f.db);
  assert.ok(Number(f.db.pragma("user_version", { simple: true })) >= 12);
  const before = await (await f.call("GET", "/state", undefined, client.token)).json() as RelayState;
  assert.equal(before.contacts[0].chatId, "1001");
  await f.snapshot(client, [MAIN]);
  const after = await (await f.call("GET", "/state", undefined, client.token)).json() as RelayState;
  assert.equal(after.contacts[0].chatId, "1001");
  await flushRelayMessages(f.db, f.sender);
  assert.deepEqual(f.sent, []);
  assert.deepEqual(await (await f.call("GET", "/messages?dedupKey=pre-migration", undefined, client.token)).json(), { status: "cancelled" });
  f.db.close();
});

test("a scope revoked during the first network send prevents later messages in that batch from being sent", async () => {
  const f = fixture();
  const client = await f.pair();
  await f.snapshot(client, [MAIN, SUB]);
  await f.connect(client, "main", "1001");
  await f.connect(client, "sub", "2002");
  for (const [contactKey, dedupKey] of [["main", "first"], ["sub", "second"]]) {
    assert.equal((await f.call("POST", "/messages", { contactKey, text: dedupKey, dedupKey }, client.token)).status, 200);
  }
  const sent: string[] = [];
  await flushRelayMessages(f.db, { async send(_token, chat) {
    sent.push(chat);
    if (sent.length === 1) await f.snapshot(client, [MAIN, { ...SUB, scopeKey: "4".repeat(64) }]);
  } });
  assert.deepEqual(sent, ["1001"]);
  assert.deepEqual(await (await f.call("GET", "/messages?dedupKey=second", undefined, client.token)).json(), { status: "cancelled" });
  f.db.close();
});

test("an unsuccessful re-pair preserves the working client and a successful re-pair revokes its old source", async () => {
  const f = fixture();
  const local = configuredDb();
  const app = new Hono().route("/relay", createRelayApi(f.db));
  const request: typeof fetch = async (input, init) => app.request(String(input), init);
  const relay = new TelegramRelay(local, async () => {}, request);
  await relay.pair("https://hub.example", issueRelayPairing(f.db).code);
  const oldToken = getSetting(local, "telegram_relay_token")!;
  assert.ok(oldToken);
  const invite = await relay.invite("c1");
  handleRelayMessage(f.db, "1002", `/start ${new URL(invite.link).searchParams.get("start")}`);
  await relay.sync();
  await assert.rejects(() => relay.pair("https://hub.example", "expired-code"));
  assert.equal((await f.call("GET", "/state", undefined, oldToken)).status, 200);
  assert.equal((local.prepare("SELECT chat_id FROM contacts WHERE key='c1'").get() as { chat_id: string }).chat_id, "1002");
  const result = await relay.pair("https://hub.example", issueRelayPairing(f.db).code);
  assert.equal(result.cleanupWarning, null);
  assert.equal((await f.call("GET", "/state", undefined, oldToken)).status, 401);
  assert.doesNotMatch(handleRelayMessage(f.db, "1002", "/usage") ?? "", /副卡 A/);
  assert.equal((local.prepare("SELECT chat_id FROM contacts WHERE key='c1'").get() as { chat_id: string | null }).chat_id, null);
  local.close();
  f.db.close();
});

test("a failed old-client revocation leaves a visible cleanup warning without losing the new pairing", async () => {
  const f = fixture();
  const local = configuredDb();
  const app = new Hono().route("/relay", createRelayApi(f.db));
  let blockRevocation = false;
  const request: typeof fetch = async (input, init) => {
    if (blockRevocation && init?.method === "DELETE") return new Response(JSON.stringify({ error: "中心不可达" }), { status: 503 });
    return app.request(String(input), init);
  };
  const relay = new TelegramRelay(local, async () => {}, request);
  await relay.pair("https://hub.example", issueRelayPairing(f.db).code);
  blockRevocation = true;
  const result = await relay.pair("https://hub.example", issueRelayPairing(f.db).code);
  assert.match(result.cleanupWarning ?? "", /旧后台.*尚未撤销/);
  assert.equal(relay.state().configured, true);
  assert.match(relay.state().cleanupWarning ?? "", /旧后台.*尚未撤销/);
  await relay.sync();
  local.close();
  f.db.close();
});

test("relay redemption stores the verified username and state exposes it; absent or invalid usernames are not stored", async () => {
  const f = fixture();
  const client = await f.pair();
  await f.snapshot(client);
  const mainInvite = await (await f.call("POST", "/invites", { contactKey: "main" }, client.token)).json() as Invite;
  assert.match(handleRelayMessage(f.db, "1001", `/start ${mainInvite.token}`, T, "Owner_Tg")!, /已连接/);
  const subInvite = await (await f.call("POST", "/invites", { contactKey: "sub" }, client.token)).json() as Invite;
  handleRelayMessage(f.db, "2002", `/start ${subInvite.token}`, T, "123456789");
  const state = await (await f.call("GET", "/state", undefined, client.token)).json() as RelayState;
  assert.equal(state.contacts.find((c) => c.key === "main")?.telegramUsername, "owner_tg");
  assert.equal(state.contacts.find((c) => c.key === "sub")?.telegramUsername ?? null, null);
  f.db.close();
});

test("the extension writes the relayed username into local tg_id, keeps it across syncs and never overwrites with null", async () => {
  const hub = fixture();
  const local = configuredDb();
  const app = new Hono().route("/relay", createRelayApi(hub.db));
  const relay = new TelegramRelay(local, async () => {}, async (input, init) => app.request(String(input), init));
  await relay.pair("https://hub.example", issueRelayPairing(hub.db).code);
  const tg = () => (local.prepare("SELECT tg_id FROM contacts WHERE key = 'c1'").get() as { tg_id: string | null }).tg_id;
  const invite = await relay.invite("c1");
  handleRelayMessage(hub.db, "1002", `/start ${new URL(invite.link).searchParams.get("start")}`, T, "Carol_Tg");
  await relay.sync();
  assert.equal(tg(), "carol_tg");
  await relay.sync();
  assert.equal(tg(), "carol_tg");
  hub.db.prepare("UPDATE relay_contacts SET telegram_username = NULL").run();
  await relay.sync();
  assert.equal(tg(), "carol_tg");
  local.close();
  hub.db.close();
});

test("older hubs without telegramUsername in state still sync", async () => {
  const local = configuredDb();
  setSetting(local, "telegram_bot_username", "shared_fi_bot");
  setSetting(local, "telegram_relay_url", "https://hub.example");
  setSetting(local, "telegram_relay_token", "t");
  const legacy = { botUsername: "shared_fi_bot", lastSyncedAt: T, contacts: [{ key: "c1", chatId: "1002", connectedAt: T, invitePending: false, inviteExpiresAt: null }] } satisfies RelayState;
  const relay = new TelegramRelay(local, async () => {}, async () => new Response(JSON.stringify(legacy), { headers: { "content-type": "application/json" } }));
  await relay.sync();
  assert.equal((local.prepare("SELECT chat_id FROM contacts WHERE key = 'c1'").get() as { chat_id: string }).chat_id, "1002");
  local.close();
});
