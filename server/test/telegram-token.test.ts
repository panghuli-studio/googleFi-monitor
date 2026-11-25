import assert from "node:assert/strict";
import { test } from "node:test";
import { getSetting, setSetting, takeTelegramToken } from "../src/store.ts";
import { freshDb } from "./helpers.ts";

test("taking the bot token returns it once and clears it so the server stops using the bot", () => {
  const db = freshDb();
  assert.equal(takeTelegramToken(db), null);
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(db, "telegram_bot_username", "sample_bot");
  setSetting(db, "telegram_offset", "42");
  assert.equal(takeTelegramToken(db), "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  assert.equal(getSetting(db, "telegram_token"), null);
  assert.equal(getSetting(db, "telegram_bot_username"), null);
  assert.equal(getSetting(db, "telegram_offset"), null);
  assert.equal(takeTelegramToken(db), null);
});
