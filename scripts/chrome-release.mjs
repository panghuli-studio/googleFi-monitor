import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ChromeWebStoreV2 } from "publish-browser-extension";

const publisherId = "265000d4-b466-46fa-963a-95ded3abd2cf";
const extensionId = "oamlgbandmlhnepfjennbkakemkpoimk";
const name = `publishers/${publisherId}/items/${extensionId}`;

export function verifyPackage(zip, version) {
  const read = (file) => JSON.parse(execFileSync("unzip", ["-p", zip, file], { encoding: "utf8" }));
  const manifest = read("manifest.json");
  assert.equal(manifest.version, version);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(read("hosting-environment.json").environment, "production");
  const files = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" });
  assert.doesNotMatch(files, /(^|\/)(\.git|\.env|node_modules|CHROMEWEBSTORE\.md)|\.map$/m);
  return createHash("sha256").update(readFileSync(zip)).digest("hex");
}

export async function release(stage, version, token, zip) {
  assert.ok(token, "Missing Chrome Web Store access token");
  const store = new ChromeWebStoreV2({
    apiVersion: "v2", publisherId, extensionId, serviceAccountAccessToken: token, zip,
    cancelPending: false, skipSubmitReview: false, publishType: "DEFAULT_PUBLISH",
  });
  const status = async () => {
    const result = await store.getStatus();
    assert.equal(result.name, name);
    return result;
  };
  const before = await status();
  if (stage === "status") return before;
  assert.match(version, /^\d+\.\d+\.\d+(\.\d+)?$/);
  assert.ok(!before.takenDown && before.lastAsyncUploadState !== "IN_PROGRESS");
  const submitted = before.submittedItemRevisionStatus;
  if (stage === "submit") {
    assert.ok(!submitted || ["CANCELLED", "REJECTED"].includes(submitted.state), "An active submission already exists");
    const channels = before.publishedItemRevisionStatus?.distributionChannels;
    assert.ok(channels?.length, "Missing published version");
    for (const { crxVersion } of channels) {
      assert.ok(crxVersion && version.localeCompare(crxVersion, "en", { numeric: true }) > 0, "Version must increase");
    }
    await store.submit(false);
  } else {
    assert.equal(stage, "publish");
    assert.equal(submitted?.state, "STAGED");
    assert.deepEqual(submitted.distributionChannels.map(c => c.crxVersion), [version]);
    const response = await fetch(`https://chromewebstore.googleapis.com/v2/${name}:publish`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ publishType: "DEFAULT_PUBLISH", blockOnWarnings: true }),
    });
    assert.ok(response.ok, `Chrome publish returned HTTP ${response.status}`);
    assert.equal((await response.json()).state, "PUBLISHED");
  }
  const after = await status();
  const receipt = stage === "submit" ? after.submittedItemRevisionStatus : after.publishedItemRevisionStatus;
  assert.ok((stage === "submit" ? ["PENDING_REVIEW", "STAGED"] : ["PUBLISHED"]).includes(receipt?.state), "Check status before any further action");
  assert.deepEqual(receipt.distributionChannels.map(c => c.crxVersion), [version]);
  return after;
}

if (import.meta.main) {
  const [stage, version] = process.argv.slice(2);
  const pkg = JSON.parse(readFileSync("extension/package.json", "utf8"));
  const zip = `extension/dist/${pkg.name}-${pkg.version}-chrome-production.zip`;
  if (stage === "build" || stage === "submit") {
    if (stage === "submit") assert.equal(version, pkg.version);
    console.log(pkg.version, zip, verifyPackage(zip, pkg.version));
  }
  if (stage !== "build") {
    const { publishedItemRevisionStatus, submittedItemRevisionStatus, lastAsyncUploadState } =
      await release(stage, version, process.env.CWS_TOKEN, zip);
    console.log(JSON.stringify({ publishedItemRevisionStatus, submittedItemRevisionStatus, lastAsyncUploadState }));
  }
}
