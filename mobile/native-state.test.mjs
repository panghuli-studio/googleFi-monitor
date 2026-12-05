import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("an initial offline navigation resumes once when network access changes", { skip: process.platform !== "darwin" }, () => {
  const root = fileURLToPath(new URL("./", import.meta.url));
  const temp = mkdtempSync(join(tmpdir(), "fi-navigation-"));
  try {
    const binary = join(temp, "test");
    execFileSync("swiftc", [join(root, "native/ios/NavigationRecovery.swift"), join(root, "native-tests/main.swift"), "-o", binary]);
    execFileSync(binary);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});
