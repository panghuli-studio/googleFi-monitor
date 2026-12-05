"""Sign the official Appium UI-test runner for a paired development device."""
import argparse
import hashlib
import json
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile

VERSION = "17.1.11"
parser = argparse.ArgumentParser()
parser.add_argument("--profile", required=True, type=Path)
parser.add_argument("--archive", type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
output = root / ".scratch/mobile-device-ui"
output.mkdir(parents=True, exist_ok=True)
work = Path(tempfile.mkdtemp(prefix="runner-", dir=output))
archive = args.archive
if archive is None:
    archive = work / "runner.zip"
    subprocess.run(["curl", "-fL", "--max-time", "60", f"https://github.com/appium/appium-ios/releases/download/appium-webdriveragent%40{VERSION}/WebDriverAgentRunner-Runner.zip", "-o", str(archive)], check=True)
subprocess.run(["unzip", "-q", str(archive.resolve()), "-d", str(work)], check=True)
app = work / "WebDriverAgentRunner-Runner.app"
profile = plistlib.loads(subprocess.check_output(["security", "cms", "-D", "-i", str(args.profile)]))
identities = subprocess.check_output(["security", "find-identity", "-v", "-p", "codesigning"], text=True)
identity = next((hashlib.sha1(cert).hexdigest().upper() for cert in profile["DeveloperCertificates"] if hashlib.sha1(cert).hexdigest().upper() in identities), None)
if identity is None:
    raise RuntimeError("The profile has no matching local signing identity")
bundle = "tech.panghuli.googlefimonitor.uitest"
for target, identifier in [(app, bundle + ".xctrunner"), (app / "PlugIns/WebDriverAgentRunner.xctest", bundle)]:
    path = target / "Info.plist"
    info = plistlib.loads(path.read_bytes())
    info["CFBundleIdentifier"] = identifier
    path.write_bytes(plistlib.dumps(info))
entitlements = profile["Entitlements"]
entitlements["application-identifier"] = profile["ApplicationIdentifierPrefix"][0] + "." + bundle + ".xctrunner"
entitlements["keychain-access-groups"] = [entitlements["application-identifier"]]
entitlement_path = work / "entitlements.plist"
entitlement_path.write_bytes(plistlib.dumps(entitlements))
shutil.copyfile(args.profile, app / "embedded.mobileprovision")
items = [path for path in app.rglob("*") if path.suffix in [".framework", ".xctest", ".dylib"]]
for path in sorted(items, key=lambda path: len(path.parts), reverse=True):
    subprocess.run(["codesign", "--force", "--sign", identity, str(path)], check=True, capture_output=True)
subprocess.run(["codesign", "--force", "--sign", identity, "--entitlements", str(entitlement_path), str(app)], check=True, capture_output=True)
subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)
print(json.dumps({"app": str(app), "bundleId": bundle + ".xctrunner", "version": VERSION}))
