import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { loadEnvironmentDatabase } from "../../extension/src/environment-storage.ts";
import { TelegramRelay } from "../../extension/src/telegram-relay.ts";
import { environmentProfile } from "../src/environment.ts";
import { setSetting, getSetting } from "../src/store.ts";

const profile = environmentProfile("test");

test("production storage never reads the legacy or test database", async () => {
  const read: string[] = [];
  const value = await loadEnvironmentDatabase(environmentProfile("production"), async (key) => { read.push(key); return undefined; }, async () => { throw new Error("unexpected write"); });
  assert.equal(value, undefined);
  assert.deepEqual(read, ["monitor-database:production"]);
});

test("only a matching legacy test connection migrates, without deleting legacy data", async () => {
  for (const origin of [profile.origin, "https://another.example"]) {
    const db = await openPortableDb();
    setSetting(db, "telegram_relay_url", origin);
    setSetting(db, "telegram_relay_token", "private-test-credential");
    const legacy = db.export(); db.close();
    const stored = new Map<string, Uint8Array>([["monitor-database", legacy]]);
    const value = await loadEnvironmentDatabase(profile, async (key) => stored.get(key), async (key, bytes) => { stored.set(key, bytes); });
    assert.ok(stored.has("monitor-database"));
    if (origin !== profile.origin) {
      assert.equal(value, undefined);
      assert.equal(stored.has("monitor-database:test"), false);
    } else {
      assert.deepEqual(value, legacy);
      const restored = await openPortableDb(value);
      assert.equal(getSetting(restored, "telegram_relay_token"), "private-test-credential");
      restored.close();
    }
  }
});

test("a different environment is rejected before a pairing code or credential is transmitted", async () => {
  const db = await openPortableDb();
  let calls = 0;
  const relay = new TelegramRelay(db, async () => {}, async () => { calls++; return Response.json(environmentProfile("production")); }, profile);
  await assert.rejects(relay.pair(environmentProfile("production").origin, "private-pairing-code"), /仅可连接/);
  assert.equal(calls, 0);
  await assert.rejects(relay.pair(profile.origin, "private-pairing-code"), /环境不匹配/);
  assert.equal(calls, 1, "only the public environment handshake was fetched");
  setSetting(db, "telegram_relay_url", environmentProfile("production").origin);
  setSetting(db, "telegram_relay_token", "private-credential");
  await assert.rejects(relay.call("/relay/hosting"), /重新配对/);
  assert.equal(calls, 1);
  db.close();
});
