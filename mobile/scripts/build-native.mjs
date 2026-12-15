import { writeNativeIcons } from "./native-icons.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const mobile = fileURLToPath(new URL("../", import.meta.url));
const platform = process.argv[2];
writeNativeIcons(platform);
let result;
if (platform === "ios") {
  copyFileSync(new URL("../native/ios/App.swift", import.meta.url), new URL("../ios/App/App/App.swift", import.meta.url));
  const viewSource = readFileSync(new URL("../native/ios/CapacitorView.swift", import.meta.url), "utf8");
  const recoverySource = readFileSync(new URL("../native/ios/NavigationRecovery.swift", import.meta.url), "utf8");
  writeFileSync(new URL("../ios/App/App/CapacitorView.swift", import.meta.url), `${viewSource}\n${recoverySource}`);
  const device = process.env.IOS_DEVICE === "1";
  if (device && !process.env.DEVELOPMENT_TEAM) throw new Error("Set DEVELOPMENT_TEAM for a signed device build");
  const copy = spawnSync("npx", ["cap", "copy", "ios"], { cwd: mobile, stdio: "inherit" });
  if (copy.status !== 0) process.exit(copy.status ?? 1);
  if (process.env.MOBILE_SERVER_URL) {
    const url = new URL(process.env.MOBILE_SERVER_URL);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error("MOBILE_SERVER_URL must be an HTTPS URL without credentials, query, or fragment");
    const path = new URL("../ios/App/App/capacitor.config.json", import.meta.url);
    const config = JSON.parse(readFileSync(path, "utf8"));
    config.server = { url: url.href, cleartext: false };
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  }
  let signing = device ? ["CODE_SIGN_STYLE=Automatic", `DEVELOPMENT_TEAM=${process.env.DEVELOPMENT_TEAM}`, "-allowProvisioningUpdates"] : ["CODE_SIGNING_ALLOWED=NO"];
  const projectPath = `${mobile}/ios/App/App.xcodeproj/project.pbxproj`;
  const project = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", projectPath], { encoding: "utf8" }));
  execFileSync("plutil", ["-convert", "xml1", projectPath]);
  const appConfigurations = Object.entries(project.objects).filter(([, value]) => value.buildSettings?.PRODUCT_BUNDLE_IDENTIFIER);
  const previewConfig = JSON.parse(readFileSync(new URL("../capacitor.config.json", import.meta.url), "utf8"));
  execFileSync("plutil", ["-replace", "CFBundleDisplayName", "-string", previewConfig.appName, `${mobile}/ios/App/App/Info.plist`]);
  for (const [id, value] of appConfigurations) {
    execFileSync("plutil", ["-replace", `objects.${id}.buildSettings.PRODUCT_BUNDLE_IDENTIFIER`, "-string", previewConfig.appId, projectPath]);
    if (value.buildSettings.PROVISIONING_PROFILE_SPECIFIER) execFileSync("plutil", ["-remove", `objects.${id}.buildSettings.PROVISIONING_PROFILE_SPECIFIER`, projectPath]);
  }
  if (device && process.env.IOS_PROVISIONING_PROFILE) {
    const decoded = execFileSync("security", ["cms", "-D", "-i", process.env.IOS_PROVISIONING_PROFILE]);
    const uuid = execFileSync("plutil", ["-extract", "UUID", "raw", "-o", "-", "-"], { input: decoded, encoding: "utf8" }).trim();
    const profiles = join(homedir(), "Library/Developer/Xcode/UserData/Provisioning Profiles");
    mkdirSync(profiles, { recursive: true });
    copyFileSync(process.env.IOS_PROVISIONING_PROFILE, join(profiles, `${uuid}.mobileprovision`));
    for (const [id] of appConfigurations) execFileSync("plutil", ["-insert", `objects.${id}.buildSettings.PROVISIONING_PROFILE_SPECIFIER`, "-string", uuid, projectPath]);
    signing = ["CODE_SIGN_STYLE=Manual", "CODE_SIGN_IDENTITY=Apple Development", `DEVELOPMENT_TEAM=${process.env.DEVELOPMENT_TEAM}`];
  }
  result = spawnSync("xcodebuild", ["-project", "ios/App/App.xcodeproj", "-scheme", "App", "-configuration", "Debug", "-sdk", device ? "iphoneos" : "iphonesimulator", "-destination", device ? "generic/platform=iOS" : "generic/platform=iOS Simulator", "CURRENT_PROJECT_VERSION=3", "-derivedDataPath", device ? "../.scratch/mobile-ios-device" : "../.scratch/mobile-ios", ...signing, "build"], { cwd: mobile, stdio: "inherit" });
} else if (platform === "android") {
  const copy = spawnSync("npx", ["cap", "copy", "android"], { cwd: mobile, stdio: "inherit" });
  if (copy.status !== 0) process.exit(copy.status ?? 1);
  const sdk = process.env.ANDROID_HOME ?? `${process.env.HOME}/Library/Android/sdk`;
  writeFileSync(new URL("../android/local.properties", import.meta.url), `sdk.dir=${sdk}\n`);
  const mirrorArgs = process.env.MOBILE_MAVEN_MIRROR === "google" ? ["--init-script", `${mobile}/scripts/google-maven-mirror.gradle`] : [];
  result = spawnSync(process.env.GRADLE_BINARY ?? "./gradlew", ["assembleDebug", "--console=plain", "--init-script", `${mobile}/scripts/android-preview.gradle`, ...mirrorArgs], { cwd: `${mobile}/android`, stdio: "inherit", env: { ...process.env, ANDROID_HOME: sdk } });
} else {
  throw new Error("Choose ios or android; these commands only build a local preview");
}
process.exit(result.status ?? 1);
