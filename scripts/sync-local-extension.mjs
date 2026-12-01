import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { manifestName } from "./manifest-name.mjs";

const { values, positionals } = parseArgs({ options: { environment: { type: "string", default: "test" } }, allowPositionals: true });
if (!["test", "production"].includes(values.environment)) throw new Error("environment must be test or production");
const source = resolve(import.meta.dirname, values.environment === "production" ? "../extension/dist/production/chrome-mv3" : "../extension/dist/chrome-mv3");
const target = positionals[0];
if (!target || positionals.length !== 1 || !target.startsWith("/")) throw new Error("Usage: node scripts/sync-local-extension.mjs [--environment test|production] <absolute path of the directory Chrome actually loads>");
const readManifest = (dir) => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const built = readManifest(source);
const NAMES = ["Usage Monitor for Google Fi™", "Usage Monitor for Google Fi™ (Test)", "Usage Monitor for Google Fi™（测试）"];
// Installs made before the rename still carry the old name; accept it so the update lands in place and keeps the install ID and data.
const LEGACY_NAMES = ["Google Fi Monitor", "Google Fi Monitor（测试）"];
if (![...NAMES, ...LEGACY_NAMES].includes(manifestName(target)) || !NAMES.includes(manifestName(source)) || built.manifest_version !== 3) throw new Error("Target or build is not the Usage Monitor for Google Fi™ extension; stopped");
const profile = JSON.parse(readFileSync(join(source, "hosting-environment.json"), "utf8"));
const targetMetadata = join(target, "hosting-environment.json");
const targetEnvironment = existsSync(targetMetadata) ? JSON.parse(readFileSync(targetMetadata, "utf8")).environment : "test";
if (targetEnvironment !== profile.environment) throw new Error("Refusing a cross-environment overwrite of the installed extension; load the test and production directories separately");
if (realpathSync(source) === realpathSync(target)) {
  console.log("Chrome already loads this build directory; just reload the extension.");
} else {
  const backup = join(mkdtempSync(join(tmpdir(), "googlefi-extension-backup-")), "chrome-mv3");
  cpSync(target, backup, { recursive: true });
  cpSync(source, target, { recursive: true });
  const digest = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
  const verify = (relative = "") => {
    for (const item of readdirSync(join(source, relative), { withFileTypes: true })) {
      const name = join(relative, item.name);
      if (item.isDirectory()) verify(name);
      else if (!existsSync(join(target, name)) || digest(join(source, name)) !== digest(join(target, name))) throw new Error(`Sync verification failed: ${name}`);
    }
  };
  verify();
  console.log(`Build synced and verified file by file: ${target}\nPrevious build backup: ${backup}\nReload the original extension in chrome://extensions, then refresh the settings page.`);
}
