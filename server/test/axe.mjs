import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import process from "node:process";
import { URL } from "node:url";
import AxeBuilder from "@axe-core/playwright";

export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// Known violations are listed as "rule ID + selector", never by excluding whole regions; each reason says why it cannot be fixed.
const baseline = JSON.parse(readFileSync(new URL("./axe-baseline.json", import.meta.url), "utf8"));
const fingerprint = (rule, selector) => `${rule} ${selector}`;
const known = new Set(baseline.map((entry) => fingerprint(entry.rule, entry.selector)));

export async function runAxe(page, label) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const found = result.violations.flatMap((v) => v.nodes.map((n) => ({ rule: v.id, selector: n.target.join(" "), summary: n.failureSummary })));
  if (process.env.AXE_COLLECT) {
    appendFileSync(process.env.AXE_COLLECT, found.map((f) => `${JSON.stringify({ label, ...f })}\n`).join(""));
    return;
  }
  assert.deepEqual(found.filter((f) => !known.has(fingerprint(f.rule, f.selector))), [], label);
}
