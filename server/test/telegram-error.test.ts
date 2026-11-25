import assert from "node:assert/strict";
import { test } from "node:test";
import { GrammyError, HttpError } from "grammy";
import { telegramErrorText } from "../../extension/src/service.ts";

const grammy = (code: number, description: string) => new GrammyError(description, { ok: false, error_code: code, description }, "getUpdates", {});

test("a conflict says another process is polling the same bot", () => {
  assert.match(telegramErrorText(grammy(409, "Conflict: terminated by other getUpdates request")), /正被别处同时使用/);
});

test("an invalid token, a network failure and other errors each get their own message", () => {
  assert.match(telegramErrorText(grammy(401, "Unauthorized")), /token 无效/);
  assert.match(telegramErrorText(new HttpError("net", new Error("x"))), /连不上 Telegram/);
  assert.match(telegramErrorText(grammy(400, "Bad Request: x")), /Telegram 返回错误：Bad Request: x/);
  assert.match(telegramErrorText(new Error("?")), /Telegram 连接失败/);
});
