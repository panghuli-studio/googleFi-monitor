import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { buildState } from "../src/api-core.ts";
import { createContact, updateContact } from "../src/contacts.ts";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { Service } from "../src/service.ts";
import { currentVersion, loadConfig, saveConfig } from "../src/store.ts";
import { configuredDb } from "./helpers.ts";

test("WeChat IDs can be created, edited, preserved on config save and cleared", (t) => {
  const db = configuredDb();
  t.after(() => db.close());
  const svc = new Service({ db, dataDir: tmpdir() });
  const key = createContact(db, "Contact", [], "  Sample_Wx  ");
  const read = () => buildState(svc).contacts.find((c) => c.key === key)!.wechat;
  assert.equal(read(), "Sample_Wx");
  updateContact(db, key, "Renamed", undefined);
  saveConfig(db, loadConfig(db), currentVersion(db));
  assert.equal(read(), "Sample_Wx");
  updateContact(db, key, "Renamed", undefined, undefined, "Updated_Wx");
  assert.equal(read(), "Updated_Wx");
  updateContact(db, key, "Renamed", undefined, undefined, "   ");
  assert.equal(read(), null);
});

test("invalid WeChat fields do not create or alter contacts", (t) => {
  const db = configuredDb();
  t.after(() => db.close());
  const key = createContact(db, "Original", [], "original_wx");
  for (const value of [null, 12, {}, "x".repeat(101)]) {
    assert.throws(() => createContact(db, "Invalid", [], value));
    assert.throws(() => updateContact(db, key, "Wrong", undefined, undefined, value));
  }
  assert.deepEqual(db.prepare("SELECT name, wechat FROM contacts WHERE key = ?").get(key), { name: "Original", wechat: "original_wx" });
  assert.equal(loadConfig(db).contacts.filter((c) => c.name === "Invalid").length, 0);
});

test("WeChat migration preserves existing contacts and bindings", (t) => {
  const db = openDb(":memory:", MIGRATIONS.length - 1);
  t.after(() => db.close());
  db.prepare("INSERT INTO contacts (key, name, chat_id) VALUES ('existing', 'Existing', '123')").run();
  migrate(db);
  assert.deepEqual(db.prepare("SELECT name, chat_id, wechat FROM contacts WHERE key = 'existing'").get(), { name: "Existing", chat_id: "123", wechat: null });
});
