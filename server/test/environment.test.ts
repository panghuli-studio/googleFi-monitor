import assert from "node:assert/strict";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { loadEnvironmentDatabase } from "../../extension/src/environment-storage.ts";
import { readFileSync } from "node:fs";
import type { HostingEnvironment } from "../src/environment-protocol.ts";
const profiles = JSON.parse(readFileSync(new URL("../../config/hosting-environments.json", import.meta.url), "utf8")) as Record<string, HostingEnvironment>;
const environmentProfile = (environment: string) => profiles[environment];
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

