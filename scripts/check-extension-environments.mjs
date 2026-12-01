import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { manifestName } from "./manifest-name.mjs";

const root = resolve(import.meta.dirname, "..");
const privateHosts = [/panghuli\.tech/, /tail[0-9a-f]{6}\.ts\.net/];
for (const [name, path] of [["test", "extension/dist/chrome-mv3"], ["production", "extension/dist/production/chrome-mv3"]]) {
  const dir = join(root, path);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const profile = JSON.parse(readFileSync(join(dir, "hosting-environment.json"), "utf8"));
  assert.deepEqual(Object.keys(profile).sort(), ["environment", "label"]);
  assert.equal(profile.environment, name);
  assert.deepEqual(manifest.optional_host_permissions, ["https://*/*", "http://*/*"]);
  assert.equal(manifest.default_locale, "en");
  assert.equal(manifestName(dir, "en").endsWith("(Test)"), name === "test");
  assert.equal(manifestName(dir, "zh_CN").endsWith("（测试）"), name === "test");
  for (const locale of ["en", "zh_CN"]) {
    const messages = JSON.parse(readFileSync(join(dir, "_locales", locale, "messages.json"), "utf8"));
    assert.ok(messages.extDescription.message.length <= 132, `${locale} description exceeds Chrome's 132 characters`);
  }
  // A published extension package must not carry personal domains or private addresses.
  const inspect = (folder) => {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, item.name);
      if (item.isDirectory()) inspect(path);
      else if (/\.(js|json|html|css)$/.test(item.name)) for (const host of privateHosts) assert.ok(!host.test(readFileSync(path, "utf8")), `Extension contains a private address ${host}: ${path}`);
    }
  };
  inspect(dir);
  console.log(`${name}: build environment, permissions and output checks passed`);
}

const temporary = mkdtempSync(join(tmpdir(), "fi-sync-check-"));
try {
  const target = join(temporary, "installed-test");
  cpSync(join(root, "extension/dist/chrome-mv3"), target, { recursive: true });
  const manifest = readFileSync(join(target, "manifest.json"), "utf8");
  const script = join(root, "scripts/sync-local-extension.mjs");
  const denied = spawnSync(process.execPath, [script, "--environment", "production", target], { encoding: "utf8" });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /cross-environment/);
  assert.equal(readFileSync(join(target, "manifest.json"), "utf8"), manifest);
  const accepted = spawnSync(process.execPath, [script, target], { encoding: "utf8" });
  assert.equal(accepted.status, 0, accepted.stderr);
  console.log("Local update script: same-environment sync passed, cross-environment overwrite refused before writing");
} finally { rmSync(temporary, { recursive: true, force: true }); }
