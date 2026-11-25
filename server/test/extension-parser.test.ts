import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseAccountHtml } from "../src/parser.ts";

test("extension-spike/parser.js 与 server 解析器对同一夹具结果一致", async () => {
  execFileSync("node", ["extension-spike/build.mjs"]);
  const ext = await import(`../../extension-spike/parser.js?${Date.now()}`);
  for (const filename of ["account-2026-11.html", "account-family-2026-11.html", "account-family-new-sim-2026-11.html"]) {
    const html = readFileSync(new URL(`./fixtures/${filename}`, import.meta.url), "utf8");
    assert.deepEqual(ext.parseAccountHtml(html), parseAccountHtml(html));
  }
});
