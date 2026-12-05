import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const mobile = fileURLToPath(new URL("../", import.meta.url));
const platform = process.argv[2];
let result;
if (platform === "ios") {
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
  const signing = device ? ["CODE_SIGN_STYLE=Automatic", `DEVELOPMENT_TEAM=${process.env.DEVELOPMENT_TEAM}`, "-allowProvisioningUpdates"] : ["CODE_SIGNING_ALLOWED=NO"];
  result = spawnSync("xcodebuild", ["-project", "ios/App/App.xcodeproj", "-scheme", "App", "-configuration", "Debug", "-sdk", device ? "iphoneos" : "iphonesimulator", "-destination", device ? "generic/platform=iOS" : "generic/platform=iOS Simulator", "-derivedDataPath", device ? "../.scratch/mobile-ios-device" : "../.scratch/mobile-ios", ...signing, "build"], { cwd: mobile, stdio: "inherit" });
} else if (platform === "android") {
  const sdk = process.env.ANDROID_HOME ?? `${process.env.HOME}/Library/Android/sdk`;
  writeFileSync(new URL("../android/local.properties", import.meta.url), `sdk.dir=${sdk}\n`);
  const mirrorArgs = process.env.MOBILE_MAVEN_MIRROR === "google" ? ["--init-script", `${mobile}/scripts/google-maven-mirror.gradle`] : [];
  result = spawnSync(process.env.GRADLE_BINARY ?? "./gradlew", ["assembleDebug", "--console=plain", "--init-script", `${mobile}/scripts/android-preview.gradle`, ...mirrorArgs], { cwd: `${mobile}/android`, stdio: "inherit", env: { ...process.env, ANDROID_HOME: sdk } });
} else {
  throw new Error("Choose ios or android; these commands only build a local preview");
}
process.exit(result.status ?? 1);
