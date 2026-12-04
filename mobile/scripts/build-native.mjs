import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const mobile = fileURLToPath(new URL("../", import.meta.url));
const platform = process.argv[2];
let result;
if (platform === "ios") {
  result = spawnSync("xcodebuild", ["-project", "ios/App/App.xcodeproj", "-scheme", "App", "-configuration", "Debug", "-sdk", "iphonesimulator", "-destination", "generic/platform=iOS Simulator", "-derivedDataPath", "../.scratch/mobile-ios", "CODE_SIGNING_ALLOWED=NO", "build"], { cwd: mobile, stdio: "inherit" });
} else if (platform === "android") {
  const sdk = process.env.ANDROID_HOME ?? `${process.env.HOME}/Library/Android/sdk`;
  writeFileSync(new URL("../android/local.properties", import.meta.url), `sdk.dir=${sdk}\n`);
  const mirrorArgs = process.env.MOBILE_MAVEN_MIRROR === "google" ? ["--init-script", `${mobile}/scripts/google-maven-mirror.gradle`] : [];
  result = spawnSync(process.env.GRADLE_BINARY ?? "./gradlew", ["assembleDebug", "--console=plain", "--init-script", `${mobile}/scripts/android-preview.gradle`, ...mirrorArgs], { cwd: `${mobile}/android`, stdio: "inherit", env: { ...process.env, ANDROID_HOME: sdk } });
} else {
  throw new Error("Choose ios or android; these commands only build a local preview");
}
process.exit(result.status ?? 1);
