// Turns the raw output of the platform jobs into the capture artifact: screenshots pass through, recordings become
// MP4 and GIF, and manifest.json records every requested scene. The manifest is a contract read by superagent; see
// docs/capture.md. Needs ffmpeg on PATH (or FFMPEG=/path/to/ffmpeg) when a recording was requested.
//   node capture/assemble.mjs --raw <dir> --out <dir> --requested <ids> --ref <ref> --commit <sha> --needs '<toJSON(needs)>'
//   node capture/assemble.mjs --comment <manifest.json> --base <url of the evidence directory>
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { parseArgs } from "node:util";
import { loadScenes } from "./scenes.mjs";

const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
export const GIF_LIMIT = 5 * 1024 * 1024;
const GIF_PASSES = [{ fps: 10, width: 720 }, { fps: 8, width: 540 }];

async function readResults(rawDir, platform) {
  const file = join(rawDir, platform, "results.json");
  if (!existsSync(file)) return null;
  return new Map(JSON.parse(await readFile(file, "utf8")).map((entry) => [entry.id, entry]));
}

// Only files the platform job wrote under its own directory count; anything else in results.json is ignored.
function producedFiles(rawDir, platform, files) {
  return (files ?? []).filter((file) => typeof file === "string" && normalize(file) === file && file.startsWith(`${platform}/`) && existsSync(join(rawDir, file)));
}

function ffmpeg(args) {
  execFileSync(FFMPEG, ["-y", "-v", "error", ...args], { stdio: ["ignore", "ignore", "pipe"] });
}

async function convertRecording(source, base, out, trim) {
  // -ss after -i decodes from the start, so the cut is frame-accurate for any input codec.
  const input = ["-i", source, ...(trim > 0 ? ["-ss", String(trim)] : [])];
  const mp4 = `${base}.mp4`;
  ffmpeg([...input, "-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", join(out, mp4)]);
  const gif = `${base}.gif`;
  for (const { fps, width } of GIF_PASSES) {
    ffmpeg([...input, "-filter_complex", `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`, join(out, gif)]);
    if (statSync(join(out, gif)).size <= GIF_LIMIT) return { files: [mp4, gif] };
  }
  await rm(join(out, gif));
  return { files: [mp4], error: `GIF over ${GIF_LIMIT / 1024 / 1024} MB even at ${GIF_PASSES.at(-1).fps} fps and ${GIF_PASSES.at(-1).width} px; only the MP4 is included` };
}

async function assembleScene(rawDir, outDir, scene, results, jobResult) {
  const entry = results?.get(scene.id);
  if (!entry) {
    if (!results && jobResult !== "success") return { status: "failed", files: [], error: `platform job ${scene.platform}: ${jobResult ?? "did not run"}` };
    return { status: "failed", files: [], error: `platform job ${scene.platform} reported no result for this scene` };
  }
  if (entry.status !== "ok") return { status: "failed", files: [], error: String(entry.error ?? "failed") };
  const files = producedFiles(rawDir, scene.platform, entry.files);
  if (!files.length) return { status: "failed", files: [], error: "the platform job produced no file" };
  await mkdir(join(outDir, scene.platform), { recursive: true });
  if (scene.kind === "screenshot") {
    const png = files.find((f) => f.endsWith(".png"));
    if (!png) return { status: "failed", files: [], error: "no PNG screenshot" };
    await copyFile(join(rawDir, png), join(outDir, `${scene.id}.png`));
    return { status: "ok", files: [`${scene.id}.png`] };
  }
  try {
    const converted = await convertRecording(join(rawDir, files[0]), scene.id, outDir, Number(entry.trim_start_s) || 0);
    return { status: "ok", ...converted };
  } catch (error) {
    return { status: "failed", files: [], error: `ffmpeg: ${String(error.stderr ?? error.message).trim().slice(0, 500)}` };
  }
}

/** Builds outDir (manifest.json plus <platform>/<name>.png|.mp4|.gif) from rawDir/<platform>/results.json and files. */
export async function assemble(rawDir, outDir, { repo, ref, commit, runId, runUrl, requested, jobResults, scenes = loadScenes() }) {
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const resultsByPlatform = new Map();
  const entries = [];
  for (const id of requested) {
    const scene = byId.get(id);
    if (!scene) {
      entries.push({ id, platform: id.split("/")[0], kind: null, title: null, status: "failed", files: [], error: "unknown scene" });
      continue;
    }
    if (!resultsByPlatform.has(scene.platform)) resultsByPlatform.set(scene.platform, await readResults(rawDir, scene.platform));
    const result = await assembleScene(rawDir, outDir, scene, resultsByPlatform.get(scene.platform), jobResults[scene.platform]);
    entries.push({ id, platform: scene.platform, kind: scene.kind, title: scene.title, ...result });
  }
  const manifest = { version: 1, repo, ref, commit, run_id: runId, run_url: runUrl, created_at: new Date().toISOString(), scenes: entries };
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** Markdown for the pull request comment; `base` is the URL of the directory the PNG and GIF files were pushed to. */
export function evidenceComment(manifest, base) {
  const lines = ["### Capture", ""];
  for (const scene of manifest.scenes) {
    lines.push(`**${scene.title ?? scene.id}** \`${scene.id}\``, "");
    const image = scene.files.find((f) => f.endsWith(".gif")) ?? scene.files.find((f) => f.endsWith(".png"));
    if (scene.status === "ok" && image) lines.push(`![${scene.id}](${base}/${image})`, "");
    if (scene.error) lines.push(`${scene.status === "ok" ? "Note" : "Failed"}: \`${scene.id}\` ${scene.error}`, "");
  }
  lines.push(`Run: ${manifest.run_url}`);
  return lines.join("\n");
}

if (import.meta.main) {
  const { values } = parseArgs({ options: Object.fromEntries(["raw", "out", "requested", "ref", "commit", "needs", "comment", "base"].map((k) => [k, { type: "string" }])) });
  if (values.comment) {
    console.log(evidenceComment(JSON.parse(await readFile(values.comment, "utf8")), values.base));
  } else {
    const env = process.env;
    const needs = JSON.parse(values.needs ?? "{}");
    const manifest = await assemble(values.raw, values.out, {
      repo: env.GITHUB_REPOSITORY,
      ref: values.ref,
      commit: values.commit,
      runId: Number(env.GITHUB_RUN_ID),
      runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
      requested: values.requested.split(",").filter(Boolean),
      jobResults: Object.fromEntries(Object.entries(needs).map(([job, { result }]) => [job, result])),
    });
    for (const scene of manifest.scenes) console.log(`${scene.status.padEnd(6)} ${scene.id} ${scene.files.join(" ")}${scene.error ? ` (${scene.error})` : ""}`);
  }
}
