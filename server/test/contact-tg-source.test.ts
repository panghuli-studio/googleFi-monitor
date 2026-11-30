import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createApp } from "../src/api.ts";
import { linkContactsFromNames } from "../src/cards.ts";
import { createContact, issueInvite, redeemInvite } from "../src/contacts.ts";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { bindAccount, setSetting } from "../src/store.ts";
import { ACCOUNT, configuredDb, fakeFetcher, FIXTURE, freshDb, updateConfig } from "./helpers.ts";

const T = 1_800_000_000;
const source = (db: ReturnType<typeof freshDb>, key: string) => (db.prepare("SELECT tg_id, tg_source FROM contacts WHERE key = ?").get(key) as { tg_id: string | null; tg_source: string | null });

function setup() {
  const db = configuredDb();
  setSetting(db, "telegram_bot_username", "fi_bot");
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-tgs-")), fetcher: fakeFetcher([FIXTURE]), sender: { send: async () => {} }, telegram: true });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const state = async () => (await (await call("GET", "/api/state")).json()) as { contacts: { key: string; telegramUsername: string | null; telegramSource: string | null }[] };
  return { db, call, state };
}

test("migration marks tg_id sources conservatively: verified only with a chat and a real username", () => {
  const db = openDb(":memory:", MIGRATIONS.findIndex((m) => m.includes("ADD COLUMN tg_source")));
  db.prepare("INSERT INTO contacts (key, name, chat_id, connected_at, tg_id) VALUES ('a', 'A', '1', 1, 'alice_tg'), ('b', 'B', NULL, NULL, 'bob_tg'), ('c', 'C', '3', 1, '123456789'), ('d', 'D', '4', 1, NULL)").run();
  migrate(db);
  assert.equal(db.pragma("user_version", { simple: true }), MIGRATIONS.length);
  assert.deepEqual(db.prepare("SELECT key, tg_source FROM contacts ORDER BY key").all(), [
    { key: "a", tg_source: "verified" },
    { key: "b", tg_source: "name" },
    { key: "c", tg_source: "name" },
    { key: "d", tg_source: null },
  ]);
});

test("redeemInvite records a verified username; a card name records a name-sourced one", () => {
  const db = freshDb();
  setSetting(db, "telegram_bot_username", "fi_bot");
  bindAccount(db, ACCOUNT);
  db.prepare(
    `INSERT INTO cards (id, account_id, fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at)
     VALUES ('data_01', ?, 'd2', '副卡 tg-from_name', 'data_only', 10, 90, NULL, 0)`,
  ).run(ACCOUNT);
  linkContactsFromNames(db, ACCOUNT);
  const byName = db.prepare("SELECT key FROM contacts WHERE tg_id = 'from_name'").get() as { key: string };
  assert.equal(source(db, byName.key).tg_source, "name");

  const key = createContact(db, "小明", []);
  const inv = issueInvite(db, key, T);
  assert.equal(redeemInvite(db, inv.token, "555", T + 1, "Ming_User").ok, true);
  assert.deepEqual(source(db, key), { tg_id: "ming_user", tg_source: "verified" });
});

test("PUT telegramUsername stores a normalized manual username and the state exposes its source", async () => {
  const { call, state, db } = setup();
  const r = await call("PUT", "/api/contacts/c1", { name: "联系人 1", telegramUsername: " @Alice_Tg " });
  assert.equal(r.status, 200);
  assert.deepEqual(source(db, "c1"), { tg_id: "alice_tg", tg_source: "manual" });
  const c1 = (await state()).contacts.find((c) => c.key === "c1")!;
  assert.equal(c1.telegramUsername, "alice_tg");
  assert.equal(c1.telegramSource, "manual");
  assert.equal((await state()).contacts.find((c) => c.key === "c2")!.telegramSource, null);
  assert.equal((db.prepare("SELECT chat_id FROM contacts WHERE key = 'c1'").get() as { chat_id: string }).chat_id, "1002", "chat binding is untouched");
});

test("PUT without telegramUsername leaves the username alone; empty clears manual and name sources", async () => {
  const { call, db } = setup();
  db.prepare("UPDATE contacts SET tg_id = 'name_tg', tg_source = 'name' WHERE key = 'c1'").run();
  assert.equal((await call("PUT", "/api/contacts/c1", { name: "改名" })).status, 200);
  assert.deepEqual(source(db, "c1"), { tg_id: "name_tg", tg_source: "name" });
  assert.equal((await call("PUT", "/api/contacts/c1", { name: "改名", telegramUsername: "" })).status, 200);
  assert.deepEqual(source(db, "c1"), { tg_id: null, tg_source: null });
  db.prepare("UPDATE contacts SET tg_id = 'hand_tg', tg_source = 'manual' WHERE key = 'c2'").run();
  assert.equal((await call("PUT", "/api/contacts/c2", { name: "联系人 2", telegramUsername: "  " })).status, 200);
  assert.deepEqual(source(db, "c2"), { tg_id: null, tg_source: null });
});

test("PUT rejects malformed usernames and duplicates with a clear message", async () => {
  const { call, db } = setup();
  db.prepare("UPDATE contacts SET tg_id = 'taken_tg', tg_source = 'manual' WHERE key = 'c2'").run();
  for (const bad of ["abcd", "a".repeat(33), "bad-name!", "中文用户名五个", "123456789"]) {
    const r = await call("PUT", "/api/contacts/c1", { name: "联系人 1", telegramUsername: bad });
    assert.equal(r.status, 400, bad);
    assert.match(((await r.json()) as { error: string }).error, /5–32/);
  }
  const dup = await call("PUT", "/api/contacts/c1", { name: "联系人 1", telegramUsername: "Taken_TG" });
  assert.equal(dup.status, 400);
  assert.match(((await dup.json()) as { error: string }).error, /另一个联系人/);
  assert.equal((await call("PUT", "/api/contacts/c1", { name: "联系人 1", telegramUsername: 5 })).status, 400);
  assert.equal(source(db, "c1").tg_id, null);
});

test("a verified username cannot be overwritten or cleared; resending it unchanged still saves the name", async () => {
  const { call, db } = setup();
  db.prepare("UPDATE contacts SET tg_id = 'real_tg', tg_source = 'verified' WHERE key = 'c1'").run();
  for (const v of ["other_tg", ""]) {
    const r = await call("PUT", "/api/contacts/c1", { name: "联系人 1", telegramUsername: v });
    assert.equal(r.status, 400);
    assert.match(((await r.json()) as { error: string }).error, /已由 Telegram 验证/);
  }
  assert.deepEqual(source(db, "c1"), { tg_id: "real_tg", tg_source: "verified" });
  assert.equal((await call("PUT", "/api/contacts/c1", { name: "新昵称", telegramUsername: "@Real_TG" })).status, 200);
  assert.equal((db.prepare("SELECT name FROM contacts WHERE key = 'c1'").get() as { name: string }).name, "新昵称");
  assert.deepEqual(source(db, "c1"), { tg_id: "real_tg", tg_source: "verified" });
});

test("an invite redeemed by the typed account turns the manual username into a verified one", () => {
  const db = configuredDb();
  db.prepare("UPDATE contacts SET tg_id = 'typed_tg', tg_source = 'manual', chat_id = NULL WHERE key = 'c1'").run();
  const inv = issueInvite(db, "c1", T);
  assert.equal(redeemInvite(db, inv.token, "666", T + 1, "real_tg").ok, false);
  assert.deepEqual(source(db, "c1"), { tg_id: "typed_tg", tg_source: "manual" });
  assert.equal(redeemInvite(db, inv.token, "777", T + 2, "Typed_TG").ok, true);
  assert.deepEqual(source(db, "c1"), { tg_id: "typed_tg", tg_source: "verified" });
});

test("saving the business config keeps the username and its source", () => {
  const db = configuredDb();
  db.prepare("UPDATE contacts SET tg_id = 'keep_tg', tg_source = 'manual' WHERE key = 'c1'").run();
  updateConfig(db, (cfg) => { cfg.contacts.find((c) => c.key === "c1")!.name = "改名"; });
  assert.deepEqual(source(db, "c1"), { tg_id: "keep_tg", tg_source: "manual" });
});
