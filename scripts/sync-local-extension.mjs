import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

const source = resolve(import.meta.dirname, "../extension/dist/chrome-mv3");
const target = process.argv[2];
if (!target || !target.startsWith("/")) throw new Error("用法：node scripts/sync-local-extension.mjs <Chrome 实际加载目录的绝对路径>");
const readManifest = (dir) => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const current = readManifest(target);
const built = readManifest(source);
if (current.name !== "Google Fi Monitor" || built.name !== current.name || built.manifest_version !== 3) throw new Error("目标或构建不是 Google Fi Monitor 扩展，已停止");
if (realpathSync(source) === realpathSync(target)) {
  console.log("Chrome 已指向本次构建目录，只需重新加载扩展。");
} else {
  const backup = join(mkdtempSync(join(tmpdir(), "googlefi-extension-backup-")), "chrome-mv3");
  cpSync(target, backup, { recursive: true });
  cpSync(source, target, { recursive: true });
  const digest = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
  const verify = (relative = "") => {
    for (const item of readdirSync(join(source, relative), { withFileTypes: true })) {
      const name = join(relative, item.name);
      if (item.isDirectory()) verify(name);
      else if (!existsSync(join(target, name)) || digest(join(source, name)) !== digest(join(target, name))) throw new Error(`同步校验失败：${name}`);
    }
  };
  verify();
  console.log(`构建已同步并逐文件校验：${target}\n旧构建备份：${backup}\n请在 chrome://extensions 重新加载原扩展，再刷新设置页。`);
}
