import assert from "node:assert/strict";
import { test } from "node:test";
import { tmpdir } from "node:os";
import { buildState } from "../src/api-core.ts";
import { Service } from "../src/service.ts";
import { configuredDb } from "./helpers.ts";

test("state exposes only a verified non-numeric tg_id as the Telegram username", () => {
  const db = configuredDb();
  db.prepare("UPDATE contacts SET tg_id = ? WHERE key = 'c1'").run("alice_tg");
  db.prepare("UPDATE contacts SET tg_id = ? WHERE key = 'c2'").run("123456789");
  const state = buildState(new Service({ db, dataDir: tmpdir() }));
  const by = (key: string) => state.contacts.find((c) => c.key === key)!;
  assert.equal(by("c1").telegramUsername, "alice_tg");
  assert.equal(by("c2").telegramUsername, null);
  assert.equal(by("admin").telegramUsername, null);
  db.close();
});
