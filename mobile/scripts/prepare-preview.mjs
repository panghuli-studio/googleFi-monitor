import { writeNativeIcons } from "./native-icons.mjs";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const mobile = fileURLToPath(new URL("../", import.meta.url));
const run = (command, args, cwd = mobile) => {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
};
run("npm", ["run", "build"], fileURLToPath(new URL("../../web/", import.meta.url)));
for (const platform of ["ios", "android"]) {
  if (!existsSync(new URL(`../${platform}`, import.meta.url))) run("npx", ["cap", "add", platform]);
}
run("npx", ["cap", "copy"]);
for (const platform of ["ios", "android"]) writeNativeIcons(platform);
