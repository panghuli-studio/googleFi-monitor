import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assemble, evidenceComment } from "./assemble.mjs";

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const scenes = [
  { id: "extension/overview", platform: "extension", kind: "screenshot", title: "概览", start: "options.html#overview", paths: [], lang: "zh" },
  { id: "extension/demo", platform: "extension", kind: "recording", title: "录屏", start: "options.html#overview", duration_s: 2, paths: [], lang: "zh" },
  { id: "ios/usage-overview", platform: "ios", kind: "screenshot", title: "iOS 概览", start: "#/overview", paths: [], lang: "zh" },
];
const meta = { repo: "panghuli-studio/googleFi-monitor", ref: "main", commit: "abc123", runId: 42, runUrl: "https://github.com/panghuli-studio/googleFi-monitor/actions/runs/42" };
const PNG = Buffer.from("89504e470d0a1a0a", "hex");

async function rawDir(results, { webm = false } = {}) {
  const raw = await mkdtemp(join(tmpdir(), "capture-raw-"));
  await mkdir(join(raw, "extension"));
  await writeFile(join(raw, "extension/overview.png"), PNG);
  if (webm) {
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=30", "-c:v", "libvpx-vp9", join(raw, "extension/demo.webm")]);
  }
  await writeFile(join(raw, "extension/results.json"), JSON.stringify(results));
  return raw;
}

const outDir = () => mkdtemp(join(tmpdir(), "capture-out-"));

test("screenshot passes through", async () => {
  const raw = await rawDir([{ id: "extension/overview", status: "ok", files: ["extension/overview.png"] }]);
  const out = await outDir();
  const manifest = await assemble(raw, out, { ...meta, scenes, requested: ["extension/overview"], jobResults: { extension: "success" } });
  assert.deepEqual(manifest.scenes, [{ id: "extension/overview", platform: "extension", kind: "screenshot", title: "概览", status: "ok", files: ["extension/overview.png"] }]);
  assert.deepEqual(await readFile(join(out, "extension/overview.png")), PNG);
  assert.deepEqual(JSON.parse(await readFile(join(out, "manifest.json"), "utf8")), manifest);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.run_id, 42);
  assert.match(manifest.created_at, /^\d{4}-\d\d-\d\dT/);
});

test("recording yields mp4 and gif", { skip: !hasFfmpeg && "ffmpeg is not installed" }, async () => {
  const raw = await rawDir([{ id: "extension/demo", status: "ok", files: ["extension/demo.webm"] }], { webm: true });
  const out = await outDir();
  const manifest = await assemble(raw, out, { ...meta, scenes, requested: ["extension/demo"], jobResults: { extension: "success" } });
  const [scene] = manifest.scenes;
  assert.equal(scene.status, "ok");
  assert.deepEqual(scene.files, ["extension/demo.mp4", "extension/demo.gif"]);
  assert.ok(statSync(join(out, "extension/demo.mp4")).size > 0);
  assert.ok(statSync(join(out, "extension/demo.gif")).size <= 5 * 1024 * 1024);
});

test("recording drops the leading trim_start_s", { skip: !hasFfmpeg && "ffmpeg is not installed" }, async () => {
  const raw = await rawDir([{ id: "extension/demo", status: "ok", files: ["extension/demo.webm"], trim_start_s: 1.5 }], { webm: true });
  const out = await outDir();
  await assemble(raw, out, { ...meta, scenes, requested: ["extension/demo"], jobResults: { extension: "success" } });
  const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(out, "extension/demo.mp4")], { encoding: "utf8" }));
  assert.ok(duration > 0.3 && duration < 0.8, `duration ${duration}`);
});

test("assemble marks a failed platform job", async () => {
  const raw = await rawDir([]);
  const out = await outDir();
  const manifest = await assemble(raw, out, { ...meta, scenes, requested: ["ios/usage-overview"], jobResults: { ios: "failure" } });
  assert.equal(manifest.scenes[0].status, "failed");
  assert.match(manifest.scenes[0].error, /platform job ios: failure/);
  assert.deepEqual(manifest.scenes[0].files, []);
});

test("unknown scenes are failed", async () => {
  const raw = await rawDir([]);
  const manifest = await assemble(raw, await outDir(), { ...meta, scenes, requested: ["extension/nope"], jobResults: {} });
  assert.deepEqual(manifest.scenes, [{ id: "extension/nope", platform: "extension", kind: null, title: null, status: "failed", files: [], error: "unknown scene" }]);
});

test("manifest lists only produced files", async () => {
  const raw = await rawDir([
    { id: "extension/overview", status: "ok", files: ["extension/overview.png", "extension/missing.png", "../outside.png"] },
    { id: "extension/demo", status: "failed", files: [], error: "timed out" },
  ]);
  const out = await outDir();
  const manifest = await assemble(raw, out, { ...meta, scenes, requested: ["extension/overview", "extension/demo"], jobResults: { extension: "success" } });
  assert.deepEqual(manifest.scenes[0].files, ["extension/overview.png"]);
  assert.deepEqual(manifest.scenes[1], { id: "extension/demo", platform: "extension", kind: "recording", title: "录屏", status: "failed", files: [], error: "timed out" });
  assert.ok(!existsSync(join(out, "extension/missing.png")));
});

test("evidence comment embeds images and failures", () => {
  const body = evidenceComment({
    run_url: meta.runUrl,
    scenes: [
      { id: "extension/overview", title: "概览", status: "ok", files: ["extension/overview.png"] },
      { id: "extension/demo", title: "录屏", status: "ok", files: ["extension/demo.mp4", "extension/demo.gif"] },
      { id: "extension/events", title: "提醒", status: "failed", files: [], error: "timed out" },
    ],
  }, "https://github.com/o/r/raw/capture-evidence/pr-7/42");
  assert.match(body, /!\[extension\/overview\]\(https:\/\/github\.com\/o\/r\/raw\/capture-evidence\/pr-7\/42\/extension\/overview\.png\)/);
  assert.match(body, /!\[extension\/demo\]\(.*\/extension\/demo\.gif\)/);
  assert.doesNotMatch(body, /demo\.mp4/);
  assert.match(body, /extension\/events.*timed out/);
  assert.ok(body.includes(meta.runUrl));
});
