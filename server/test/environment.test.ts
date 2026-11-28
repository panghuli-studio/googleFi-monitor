import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { loadEnvironmentDatabase } from "../../extension/src/environment-storage.ts";
import { TelegramRelay } from "../../extension/src/telegram-relay.ts";
import { environmentProfile } from "../src/environment.ts";
import { PairRequests } from "../src/platform-pair.ts";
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

test("device pairing keeps the secret in the plugin and stores the credential only after approval", async () => {
  const db = await openPortableDb();
  const pairs = new PairRequests();
  const request = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(String(input));
    assert.equal(new Headers(init?.headers).get("x-googlefi-environment"), "test");
    if (url.pathname === "/relay/pair/start") {
      const started = pairs.start(JSON.parse(String(init?.body)).label);
      return Response.json({ ...started, verificationUrl: `${profile.origin}/#/pair?id=${started.id}`, environment: profile });
    }
    const result = pairs.poll(url.pathname.split("/").pop()!, new Headers(init?.headers).get("authorization")!.replace("Device ", ""));
    return Response.json(result.status === "approved" ? { ...result, environment: profile } : result, { status: result.status === "pending" ? 202 : 200 });
  };
  const relay = new TelegramRelay(db, async () => {}, request as typeof fetch, profile);
  const started = await relay.startDevicePair();
  assert.match(started.code, /^\d{4}$/);
  assert.ok(started.verificationUrl.startsWith(`${profile.origin}/#/pair?id=`));
  assert.deepEqual(await relay.pollDevicePair(), { status: "pending", intervalSeconds: 5 });
  assert.equal(getSetting(db, "telegram_relay_token"), null);
  const id = new URL(started.verificationUrl.replace("/#", "")).searchParams.get("id")!;
  pairs.read(id, "session");
  const pending = pairs.begin(id, "session", { code: started.code, confirmed: true }, true);
  pairs.approve(pending, { token: "hosted-token", clientId: "hosted-client", botUsername: "bot" });
  assert.deepEqual(await relay.pollDevicePair(), { status: "approved", cleanupWarning: null });
  assert.equal(getSetting(db, "telegram_relay_token"), "hosted-token");
  assert.equal(getSetting(db, "telegram_relay_client"), "hosted-client");
  assert.equal(getSetting(db, "telegram_bot_username"), null, "hosting pairing leaves the standalone bot alone");
  assert.equal(getSetting(db, "hosting_pair_request"), null);
  await assert.rejects(relay.pollDevicePair(), /没有进行中的连接请求/);
  const second = await relay.startDevicePair();
  const secondId = new URL(second.verificationUrl.replace("/#", "")).searchParams.get("id")!;
  pairs.read(secondId, "session");
  pairs.deny(pairs.begin(secondId, "session", { code: second.code }, false));
  assert.deepEqual(await relay.pollDevicePair(), { status: "denied" });
  assert.equal(getSetting(db, "hosting_pair_request"), null);
  db.close();
});

test("device pairing stops when the platform reports another environment", async () => {
  const db = await openPortableDb();
  const relay = new TelegramRelay(db, async () => {}, async () => Response.json({ id: "a".repeat(48), deviceSecret: "s", code: "1234", expiresAt: 9e9, intervalSeconds: 5, verificationUrl: `${profile.origin}/#/pair?id=${"a".repeat(48)}`, environment: environmentProfile("production") }), profile);
  await assert.rejects(relay.startDevicePair(), /环境不匹配/);
  assert.equal(getSetting(db, "hosting_pair_request"), null);
  db.close();
});
