import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseAccountHtml } from "../src/parser.ts";

test("extension-spike/parser.js and the server parser agree on the same fixture", async () => {
  execFileSync("node", ["extension-spike/build.mjs"]);
  const ext = await import(`../../extension-spike/parser.js?${Date.now()}`);
  for (const filename of ["account-2026-11.html", "account-family-2026-11.html", "account-family-new-sim-2026-11.html"]) {
    const html = readFileSync(new URL(`./fixtures/${filename}`, import.meta.url), "utf8");
    assert.deepEqual(ext.parseAccountHtml(html), parseAccountHtml(html));
  }
});
