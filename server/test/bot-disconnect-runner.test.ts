import assert from "node:assert/strict";
import { test } from "node:test";
import { BotRunner } from "../src/bot.ts";
import { configuredDb } from "./helpers.ts";

test("the running server bot dispatches /disconnect through its action handler", async (t) => {
  const db = configuredDb();
  const sent: string[] = [];
  let delivered = false;
  let leftGroup = false;
  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const method = new URL(String(input)).pathname.split("/").at(-1)!;
    if (method === "sendMessage") {
      sent.push((JSON.parse(String(init?.body)) as { text: string }).text);
      return Response.json({ ok: true, result: { message_id: 2, date: 0, chat: { id: 1001, type: "private" } } });
    }
    if (method === "leaveChat") leftGroup = true;
    if (method !== "getUpdates") return Response.json({ ok: true, result: true });
    if (delivered) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return Response.json({ ok: true, result: [] });
    }
    delivered = true;
    return Response.json({ ok: true, result: [{ update_id: 1, message: { message_id: 1, date: 0, from: { id: 1001, is_bot: false, first_name: "Admin" }, chat: { id: 1001, type: "group" }, text: "/disconnect data_a" } }, { update_id: 2, message: { message_id: 1, date: 0, from: { id: 1001, is_bot: false, first_name: "Admin" }, chat: { id: 1001, type: "private" }, text: "/disconnect data_a" } }] });
  };
  const commands: string[] = [];
  const runner = new BotRunner(db, { fetch: fakeFetch as typeof fetch }, undefined, async (chat: string, text: string) => {
    commands.push(`${chat}:${text}`);
    return "Confirm this specific SIM first";
  });
  t.after(async () => { await runner.stop(); db.close(); });
  await runner.restart("123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  const deadline = Date.now() + 3000;
  while (!sent.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(leftGroup, true);
  assert.deepEqual(commands, ["1001:/disconnect data_a"]);
  assert.deepEqual(sent, ["Confirm this specific SIM first"]);
});
