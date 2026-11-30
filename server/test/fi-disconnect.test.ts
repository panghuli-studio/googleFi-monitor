import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareFiDisconnect, RealFiClient } from "../src/fi-disconnect.ts";
import { parseAccountHtml } from "../src/parser.ts";
import { FIXTURE, variant } from "./helpers.ts";

const page = () => variant((text) => {
  const data = JSON.parse(text);
  data["3"][8] = [null, [null, "fixture-rpc-selector"]];
  let token = 0;
  const visit = (value: unknown): void => {
    if (!Array.isArray(value)) {
      if (value && typeof value === "object") Object.values(value).forEach(visit);
      return;
    }
    if (Array.isArray(value[0]) && value[0][1] === "Yes, disconnect") value[10][4][0] = `fixture-action-${++token}`;
    value.forEach(visit);
  };
  visit(data);
  return JSON.stringify(data);
}) + '<script>window.WIZ_global_data = {"NF1pM":"fixture-page-token","SNlM0e":"fixture-xsrf-token"};</script>';

function target(html = page()) {
  const parsed = parseAccountHtml(html, "https://fi.google.com/account?authuser=1");
  const card = parsed.cards.find((c) => c.role === "data_only")!;
  return { cardId: "data_a", fiDeviceId: card.fiDeviceId, accountId: parsed.accountId, authuser: 1, displayName: "Test SIM" };
}

test("the captured Fi protocol uses the requested device's action and the current page token", () => {
  const html = page();
  const request = prepareFiDisconnect(html, target(html));
  const url = new URL(request.url);
  assert.equal(url.origin, "https://fi.google.com");
  assert.equal(url.pathname, "/xhr/c5eExd");
  assert.equal(url.searchParams.get("authuser"), "1");
  assert.equal(url.searchParams.get("id"), "fixture-rpc-selector");
  assert.equal(url.searchParams.get("rt"), "r");
  assert.equal(url.searchParams.get("xtdc2"), "fixture-xsrf-token");
  assert.equal(request.pageToken, "fixture-page-token");
  const body = JSON.parse(request.body);
  assert.deepEqual(body.slice(0, 2), [null, null]);
  assert.match(body[2], /^fixture-action-/);
});

test("wrong account, main line, missing device and missing token fail before sending", () => {
  const html = page(), t = target(html);
  assert.throws(() => prepareFiDisconnect(html, { ...t, accountId: "wrong" }));
  const main = parseAccountHtml(html, "https://fi.google.com/account").cards.find((c) => c.role === "main")!;
  assert.throws(() => prepareFiDisconnect(html, { ...t, fiDeviceId: main.fiDeviceId }));
  assert.throws(() => prepareFiDisconnect(html, { ...t, fiDeviceId: "absent" }));
  assert.throws(() => prepareFiDisconnect(FIXTURE, t));
  assert.throws(() => prepareFiDisconnect(html.replace('"SNlM0e":"fixture-xsrf-token"', '"SNlM0e":""'), t));
  assert.throws(() => prepareFiDisconnect(html.replace('"SNlM0e"', '"missingXsrf"'), t));
});

test("HTTP success alone is not proof of disconnection; transport exceptions never expose credentials", async () => {
  const client = new RealFiClient(async () => ({ status: 200 }));
  assert.equal((await client.disconnect(target(), { html: page() })).outcome, "unknown");
  const failure = new RealFiClient(async () => { throw new Error("fixture-page-token must stay private"); });
  const result = await failure.disconnect(target(), { html: page() });
  assert.equal(result.outcome, "unknown");
  assert.ok(!JSON.stringify(result).includes("fixture-page-token"));
});
