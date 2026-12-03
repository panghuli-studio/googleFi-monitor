import assert from "node:assert/strict";
import { test } from "node:test";
import { handleIncomingMessage, handleMessage } from "../src/bot.ts";
import { loadConfig, currentVersion, saveConfig, registerAccount } from "../src/store.ts";
import { configuredDb } from "./helpers.ts";

test("bot alert commands persist the same setting as the overview and restrict contacts to their own cards", () => {
  const db = configuredDb();
  try {
    assert.match(handleMessage(db, "1002", "/alerts"), /副卡 A：开启/);
    assert.doesNotMatch(handleMessage(db, "1002", "/alerts"), /副卡 B/);
    const version = currentVersion(db);
    handleIncomingMessage(db, "1002", "/alerts off 1");
    assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a")?.alertsEnabled, false);
    assert.ok(currentVersion(db) > version);
    handleMessage(db, "1002", "/alerts off 2");
    assert.equal(loadConfig(db).cards.find((c) => c.id === "data_b")?.alertsEnabled, true);
    handleMessage(db, "unknown", "/alerts off 1");
    assert.equal(loadConfig(db).cards.find((c) => c.id === "main")?.alertsEnabled, true);
    handleMessage(db, "1001", "/alerts off 3");
    assert.equal(loadConfig(db).cards.find((c) => c.id === "data_b")?.alertsEnabled, false);
    handleMessage(db, "1002", "/alerts on");
    assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a")?.alertsEnabled, true);
    const cfg = loadConfig(db); cfg.cards[1].contact = "c2";
    saveConfig(db, cfg, currentVersion(db));
    handleMessage(db, "1002", "/alerts off 1");
    assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a")?.alertsEnabled, true, "a former contact loses control immediately");
  } finally { db.close(); }
});

test("a main contact cannot change alerts for another account", () => {
  const db = configuredDb();
  try {
    registerAccount(db, "account-two");
    db.prepare("UPDATE cards SET account_id = ?, role = 'main' WHERE id = 'data_b'").run("account-two");
    handleMessage(db, "1001", "/alerts off 4");
    assert.equal(loadConfig(db).cards[2].alertsEnabled, true);
    assert.doesNotMatch(handleMessage(db, "1001", "/alerts"), /副卡 B/);
  } finally { db.close(); }
});
