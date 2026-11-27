import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";

const root = resolve(import.meta.dirname, "..");
const profiles = JSON.parse(readFileSync(join(root, "config/hosting-environments.json"), "utf8"));
for (const [name, path] of [["test", "extension/dist/chrome-mv3"], ["production", "extension/dist/production/chrome-mv3"]]) {
  const dir = join(root, path);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const profile = JSON.parse(readFileSync(join(dir, "hosting-environment.json"), "utf8"));
  assert.deepEqual(profile, profiles[name]);
  assert.deepEqual(manifest.optional_host_permissions, [`${profile.origin}/*`]);
  assert.equal(manifest.name.includes("测试"), name === "test");
  if (name === "production") {
    const inspect = (folder) => {
      for (const item of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, item.name);
        if (item.isDirectory()) inspect(path);
        else if (/\.(js|json|html|css)$/.test(item.name)) assert.ok(!readFileSync(path, "utf8").includes(new URL(profiles.test.origin).hostname), `生产包包含测试地址：${path}`);
      }
    };
    inspect(dir);
  }
  console.log(`${name} 构建环境、后台权限和产物检查通过`);
}

const temporary = mkdtempSync(join(tmpdir(), "fi-sync-check-"));
try {
  const target = join(temporary, "installed-test");
  cpSync(join(root, "extension/dist/chrome-mv3"), target, { recursive: true });
  const manifest = readFileSync(join(target, "manifest.json"), "utf8");
  const script = join(root, "scripts/sync-local-extension.mjs");
  const denied = spawnSync(process.execPath, [script, "--environment", "production", target], { encoding: "utf8" });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /跨环境覆盖/);
  assert.equal(readFileSync(join(target, "manifest.json"), "utf8"), manifest);
  const accepted = spawnSync(process.execPath, [script, target], { encoding: "utf8" });
  assert.equal(accepted.status, 0, accepted.stderr);
  console.log("本地更新脚本：同环境同步通过，跨环境覆盖在写入前被拒绝");
} finally { rmSync(temporary, { recursive: true, force: true }); }
