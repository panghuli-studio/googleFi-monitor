import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test, type TestContext } from "node:test";
import { Mutex } from "async-mutex";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleBotDisconnect } from "../src/bot-disconnect.ts";
import { commandPlan, handleMessage } from "../src/bot.ts";
import { MockClient, UnavailableClient, type CardActionDeps } from "../src/card-actions.ts";
import { writeLocale } from "../src/locale-store.ts";
import { openDb } from "../src/db.ts";
import { currentVersion, getSetting, loadConfig, saveConfig } from "../src/store.ts";
import { configuredDb, CYCLE_START, fakeFetcher, FIXTURE, variant } from "./helpers.ts";

const T = CYCLE_START + 86400;
const INACTIVE = variant((text) => text.replace('"Active"', '"Inactive"'));
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T * 1000 }));
afterEach(() => mock.timers.reset());

function setup(t: TestContext, client = new MockClient()) {
  const db = configuredDb();
  t.after(() => db.close());
  const fetcher = fakeFetcher([FIXTURE, INACTIVE]);
  const lock = new Mutex();
  const deps: CardActionDeps = { db, fetcher, cardActions: client, exclusive: (fn) => lock.runExclusive(fn), loginStorageState: () => ({ cookies: [], origins: [] }) };
  const say = (chat: string, text: string, at = T) => handleBotDisconnect(deps, chat, text, at);
  const prepare = async () => {
    const prompt = await say("1001", "/disconnect 副卡 A");
    assert.match(prompt!, /确认断开副卡「副卡 A」/);
    return prompt!.match(/\/disconnect confirm [0-9a-f]{16}/)![0];
  };
  return { db, client, fetcher, deps, say, prepare };
}

test("selection only lists the administered data-only SIMs and sends no Fi requests", async (t) => {
  const { say, client, fetcher } = setup(t);
  const list = await say("1001", "/disconnect");
  assert.match(list!, /副卡 A \(data_a\): \/disconnect data_a/);
  assert.doesNotMatch(list!, /\/disconnect main/);
  assert.match((await say("1001", "/disconnect main"))!, /主卡不可断开/);
  assert.equal(await say("999", "/disconnect data_a"), null);
  assert.match((await say("1002", "/disconnect data_a"))!, /没有权限/);
  assert.equal(client.calls.length, 0);
  assert.equal(fetcher.calls.length, 0);
});

test("confirmation performs one controlled request and repeated commands cannot resend it", async (t) => {
  const { db, say, client, fetcher, prepare } = setup(t);
  const confirm = await prepare();
  assert.equal(client.calls.length, 0);
  const replies = await Promise.all([say("1001", confirm), say("1001", confirm)]);
  assert.ok(replies.some((reply) => reply?.includes("副卡「副卡 A」已断开")));
  assert.ok(replies.some((reply) => reply?.includes("已失效或已处理")));
  assert.equal(client.calls.length, 1);
  assert.equal(fetcher.calls.length, 2);
  assert.equal(getSetting(db, "bot_disconnect:1001"), null);
  assert.match((await say("1001", "/disconnect cancel"))!, /没有待确认/);
  assert.equal((db.prepare("SELECT disconnected FROM cards WHERE id = 'data_a'").get() as { disconnected: number }).disconnected, 1);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'card_disconnect'").get() as { n: number }).n, 1);
});

test("a pending confirmation survives reopening SQLite and is consumed durably", async (t) => {
  const { db, deps, client, prepare } = setup(t);
  const confirm = await prepare();
  const dir = mkdtempSync(join(tmpdir(), "fi-bot-confirm-"));
  const file = join(dir, "monitor.db");
  db.prepare("VACUUM INTO ?").run(file);
  const restarted = openDb(file);
  t.after(() => { restarted.close(); rmSync(dir, { recursive: true, force: true }); });
  assert.match((await handleBotDisconnect({ ...deps, db: restarted }, "1001", confirm, T))!, /已断开/);
  assert.equal(getSetting(restarted, "bot_disconnect:1001"), null);
  assert.equal(client.calls.length, 1);
});

test("expired, cancelled and incorrect confirmation commands send nothing", async (t) => {
  const { say, client, fetcher, prepare } = setup(t);
  const expired = await prepare();
  assert.match((await say("1001", expired, T + 300))!, /已失效/);
  const cancelled = await prepare();
  assert.match((await say("1001", "/disconnect cancel"))!, /已取消/);
  assert.match((await say("1001", cancelled))!, /已失效/);
  const valid = await prepare();
  assert.match((await say("1001", "/disconnect confirm 0000000000000000"))!, /已失效/);
  assert.match((await say("1002", valid))!, /没有权限/);
  assert.equal(client.calls.length, 0);
  assert.equal(fetcher.calls.length, 0);
});

test("renaming or replacing a target invalidates the pending confirmation", async (t) => {
  const { db, say, client, prepare } = setup(t);
  const confirm = await prepare();
  db.prepare("UPDATE cards SET fi_device_id = 'replacement' WHERE id = 'data_a'").run();
  assert.match((await say("1001", confirm))!, /已失效/);
  assert.equal(client.calls.length, 0);
});

test("permissions are checked again after waiting for the collection lock", async (t) => {
  const { db, say, deps, client, fetcher, prepare } = setup(t);
  const confirm = await prepare();
  deps.exclusive = async (fn) => {
    db.prepare("UPDATE cards SET contact = 'c1' WHERE id = 'main'").run();
    return fn();
  };
  assert.match((await say("1001", confirm))!, /没有权限/);
  assert.equal(client.calls.length, 0);
  assert.equal(fetcher.calls.length, 0);
});

test("a confirmation that expires while queued cannot send a request", async (t) => {
  const { say, deps, client, fetcher, prepare } = setup(t);
  const confirm = await prepare();
  deps.exclusive = async (fn) => {
    mock.timers.setTime((T + 300) * 1000);
    return fn();
  };
  assert.match((await say("1001", confirm))!, /已失效/);
  assert.equal(client.calls.length, 0);
  assert.equal(fetcher.calls.length, 0);
});

test("revoking permission during the account read blocks the external write", async (t) => {
  const { db, say, deps, client, fetcher, prepare } = setup(t);
  const confirm = await prepare();
  deps.fetcher = async (state) => {
    const result = await fetcher(state);
    db.prepare("UPDATE cards SET contact = 'c1' WHERE id = 'main'").run();
    return result;
  };
  assert.match((await say("1001", confirm))!, /没有权限/);
  assert.equal(client.calls.length, 0);
});

test("unknown outcomes cannot be retried with the old or a fresh confirmation", async (t) => {
  const { say, deps, client, fetcher, prepare } = setup(t, new MockClient("timeout"));
  deps.fetcher = fakeFetcher([FIXTURE, FIXTURE]);
  const confirm = await prepare();
  assert.match((await say("1001", confirm))!, /未知|已连接/);
  assert.match((await say("1001", confirm))!, /已失效/);
  assert.match((await say("1001", "/disconnect data_a"))!, /前次结果未知/);
  assert.equal(client.calls.length, 1);
  assert.equal(fetcher.calls.length, 0);
});

test("ambiguous names require a card ID and disconnected or unavailable targets do not prompt", async (t) => {
  const { db, deps, say, client } = setup(t);
  db.prepare("UPDATE cards SET display_name = 'duplicate' WHERE role = 'data_only'").run();
  assert.match((await say("1001", "/disconnect duplicate"))!, /多张同名卡/);
  assert.match((await say("1001", "/disconnect missing"))!, /卡不存在/);
  db.prepare("UPDATE cards SET disconnected = 1 WHERE id = 'data_a'").run();
  assert.match((await say("1001", "/disconnect data_a"))!, /已断开/);
  deps.cardActions = new UnavailableClient();
  assert.match((await say("1001", "/disconnect data_b"))!, /功能未接入/);
  assert.equal(client.calls.length, 0);
});

test("menu and help advertise the active action only when an executor is wired", async (t) => {
  const { db, say } = setup(t);
  const active = commandPlan(db, true).set.get("1001")!.find((c) => c.command === "disconnect")!;
  assert.doesNotMatch(active.description, /尚未/);
  assert.match(active.description, /二次确认/);
  assert.doesNotMatch(handleMessage(db, "1001", "/help", T, undefined, true), /尚未上线/);
  assert.match(commandPlan(db).set.get("1001")!.find((c) => c.command === "disconnect")!.description, /尚未/);
  writeLocale(db, { preference: "en", language: "en" });
  db.prepare("UPDATE cards SET display_name = 'Data SIM A' WHERE id = 'data_a'").run();
  const prompt = await say("1001", "/disconnect data_a");
  assert.match(prompt!, /Within five minutes/);
  assert.doesNotMatch(prompt!, /[一-鿿]/);
  assert.match(prompt!, /\/disconnect confirm [0-9a-f]{16}/);
});

test("a main contact cannot select a SIM from an account they do not administer", async (t) => {
  const { db, say, client } = setup(t);
  db.prepare("INSERT INTO accounts(id,created_at) VALUES('200000000002',?)").run(T);
  db.prepare("UPDATE cards SET account_id = '200000000002' WHERE id = 'data_a'").run();
  assert.doesNotMatch((await say("1001", "/disconnect"))!, /副卡 A/);
  assert.match((await say("1001", "/disconnect data_a"))!, /卡不存在/);
  assert.equal(client.calls.length, 0);
});


test("same-name SIMs in administered accounts show account names and local IDs in confirmation", async (t) => {
  const { db, say, client } = setup(t);
  const config = loadConfig(db);
  config.cards.push(
    { ...config.cards[0], id: "other_main", accountId: "200000000002", fiDeviceId: "other-main" },
    { ...config.cards[1], id: "other_data", accountId: "200000000002", fiDeviceId: "other-data" },
  );
  saveConfig(db, config, currentVersion(db));
  db.prepare("UPDATE accounts SET name = '旅行账号' WHERE id = '200000000002'").run();
  assert.match((await say("1001", "/disconnect"))!, /旅行账号 · 副卡 A \(other_data\)/);
  assert.match((await say("1001", "/disconnect 副卡 A"))!, /多张同名卡/);
  const prompt = await say("1001", "/disconnect other_data");
  assert.match(prompt!, /账号：旅行账号\n卡片编号：other_data/);
  assert.doesNotMatch(prompt!, /200000000002|other-data/);
  assert.equal(client.calls.length, 0);
});
