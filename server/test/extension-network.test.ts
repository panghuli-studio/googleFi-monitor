import assert from "node:assert/strict";
import { test } from "node:test";

const { captureFiResponse } = await import(new URL("../../extension-spike/network-capture.js", import.meta.url).href);

test("the diagnostic capture ignores other origins and non-account requests before reading their body", async () => {
  for (const url of [
    "https://example.com/_/data/batchexecute?source-path=%2Faccount",
    "https://fi.google.com/other",
    "https://fi.google.com/_/data/batchexecute?source-path=%2Fshop",
  ]) {
    await captureFiResponse({ request: { url }, getContent() { assert.fail("must not read an unrelated response"); } }, {
      async set() { assert.fail("must not store an unrelated response"); },
    });
  }
});

test("the diagnostic capture stores only the Fi account response body and safe metadata", async () => {
  let saved: Record<string, unknown> = {};
  await captureFiResponse({
    request: { url: "https://fi.google.com/_/data/batchexecute?rpcids=example&source-path=%2Faccount&authuser=1", headers: [{ name: "Cookie", value: "secret" }] },
    response: { status: 200, headers: [{ name: "Set-Cookie", value: "secret" }] },
    getContent(reply: (content: string, encoding: string) => void) { reply("sample response", ""); },
  }, { async set(value: Record<string, unknown>) { saved = value; } });
  assert.deepEqual(Object.keys(saved), ["fiResponse:example"]);
  const value = saved["fiResponse:example"] as Record<string, unknown>;
  assert.deepEqual(Object.keys(value).sort(), ["capturedAt", "content", "encoding", "rpcIds", "status"]);
  assert.equal(value.content, "sample response");
  assert.equal(value.status, 200);
  assert.ok(!JSON.stringify(saved).includes("secret"));
});
