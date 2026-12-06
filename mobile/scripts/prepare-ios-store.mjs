import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

if (process.env.MOBILE_SERVER_URL) throw new Error("Store builds must not embed a customer server URL");
const mobile = fileURLToPath(new URL("../", import.meta.url));
const run = (command, args, cwd = mobile) => execFileSync(command, args, { cwd, stdio: "inherit" });
run("npm", ["run", "build"], fileURLToPath(new URL("../../web/", import.meta.url)));
if (!existsSync(`${mobile}/ios/App`)) run("npx", ["cap", "add", "ios"]);
run("npx", ["cap", "copy", "ios"]);
const app = `${mobile}/ios/App/App`;
copyFileSync(`${mobile}/native/ios/App.swift`, `${app}/App.swift`);
writeFileSync(`${app}/CapacitorView.swift`, ["CapacitorView.swift", "NavigationRecovery.swift"].map((file) => readFileSync(`${mobile}/native/ios/${file}`, "utf8")).join("\n"));
const config = JSON.parse(readFileSync(`${app}/capacitor.config.json`, "utf8"));
config.appId = "tech.panghuli.googlefimonitor";
config.appName = "Fi Usage Monitor";
delete config.server.url;
writeFileSync(`${app}/capacitor.config.json`, `${JSON.stringify(config, null, 2)}\n`);
const plist = `${app}/Info.plist`;
run("plutil", ["-replace", "CFBundleDisplayName", "-string", config.appName, plist]);
run("plutil", ["-replace", "ITSAppUsesNonExemptEncryption", "-bool", "NO", plist]);
const projectPath = `${mobile}/ios/App/App.xcodeproj/project.pbxproj`;
const project = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", projectPath], { encoding: "utf8" }));
for (const object of Object.values(project.objects)) {
  const settings = object.buildSettings;
  if (!settings?.PRODUCT_BUNDLE_IDENTIFIER) continue;
  settings.PRODUCT_BUNDLE_IDENTIFIER = config.appId;
  settings.CODE_SIGN_STYLE = "Automatic";
  delete settings.PROVISIONING_PROFILE_SPECIFIER;
}
writeFileSync(projectPath, JSON.stringify(project));
run("plutil", ["-convert", "xml1", projectPath]);
const icons = `${app}/Assets.xcassets/AppIcon.appiconset`;
mkdirSync(icons, { recursive: true });
const icon = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><path fill="#bd1458" d="M0 0h1024v1024H0z"/><circle cx="512" cy="512" r="352" fill="white"/><circle cx="512" cy="512" r="272" fill="#bd1458"/><circle cx="512" cy="512" r="128" fill="white"/></svg>';
writeFileSync(`${icons}/AppIcon.png`, new Resvg(icon).render().asPng());
writeFileSync(`${icons}/Contents.json`, JSON.stringify({ images: [{ filename: "AppIcon.png", idiom: "universal", platform: "ios", size: "1024x1024" }], info: { author: "xcode", version: 1 } }, null, 2));
console.log("Prepared store project: Fi Usage Monitor (no embedded server or credentials)");
