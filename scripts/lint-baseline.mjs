// Baseline of hand-written native controls and <svg>: `eslint.ui-baseline.json` records violations per file and may only shrink.
//   node scripts/lint-baseline.mjs           check: fail on violations in a new file or more than the baseline
//   node scripts/lint-baseline.mjs --update  write the lower counts back (only shrinking; cleared files are removed)
//   node scripts/lint-baseline.mjs --init    create it the first time
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { UI_RULE_MARK } from "./eslint-ui-rules.mjs";

const root = resolve(import.meta.dirname, "..");
const file = resolve(root, "eslint.ui-baseline.json");
const mode = process.argv[2];

const targets = [
  { cwd: root, args: ["eslint", "extension", "-f", "json"] },
  { cwd: resolve(root, "web"), args: ["eslint", ".", "-f", "json"] },
];
const now = {};
for (const t of targets) {
  const r = spawnSync("npx", ["--no-install", ...t.args], { cwd: t.cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  let results;
  try {
    results = JSON.parse(r.stdout);
  } catch {
    throw new Error(`eslint produced no JSON (${t.cwd}): ${(r.stderr || r.stdout).slice(0, 400)}`);
  }
  for (const f of results) {
    const n = f.messages.filter((m) => m.ruleId === "no-restricted-syntax" && m.message.startsWith(UI_RULE_MARK)).length;
    if (n) now[relative(root, f.filePath)] = n;
  }
}

const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
if (!old && mode !== "--init") throw new Error("No baseline yet: create one with --init");

if (old && mode !== "--init") {
  const bad = Object.entries(now).filter(([f, n]) => n > (old[f] ?? 0));
  if (bad.length) {
    console.error("✗ Hand-written native controls / <svg> exceed the baseline; new code must use shadcn components, not grow the baseline:");
    for (const [f, n] of bad) console.error(`  - ${f}: ${n} (baseline ${old[f] ?? 0})`);
    process.exit(1);
  }
}
const total = Object.values(now).reduce((a, b) => a + b, 0);
if (mode === "--init" || mode === "--update") {
  const sorted = Object.fromEntries(Object.entries(now).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`✓ Baseline written: ${Object.keys(sorted).length} files, ${total} occurrences`);
} else {
  const shrunk = Object.keys(old).filter((f) => (now[f] ?? 0) < old[f]);
  console.log(`✓ Within baseline (${Object.keys(now).length} files, ${total} occurrences)${shrunk.length ? `; ${shrunk.length} files shrank, run --update to tighten the baseline` : ""}`);
}
