// Loads and validates capture/scenes.json. The format is a contract shared with appbox and superagent; see docs/capture.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const MANIFEST = join(import.meta.dirname, "scenes.json");
export const ID_PATTERN = /^(ios|extension|web)\/[a-z0-9-]+$/;
const PLATFORMS = ["ios", "extension", "web"];
const KINDS = ["screenshot", "recording"];
const SCENE_KEYS = ["id", "platform", "kind", "title", "start", "steps", "duration_s", "paths", "lang"];
const isText = (value) => typeof value === "string" && value !== "";

function checkStep(step) {
  if (step === null || typeof step !== "object" || Array.isArray(step) || Object.keys(step).length !== 1) return false;
  const [[name, value]] = Object.entries(step);
  switch (name) {
    case "click":
      return value !== null && typeof value === "object" && (Object.keys(value).length === 2 ? isText(value.role) && isText(value.name) : Object.keys(value).length === 1 && isText(value.text));
    case "fill":
      return value !== null && typeof value === "object" && Object.keys(value).length === 2 && isText(value.label) && typeof value.value === "string";
    case "waitText":
    case "goto":
      return isText(value);
    case "wait":
      return Number.isInteger(value) && value > 0 && value <= 5000;
    default:
      return false;
  }
}

function checkScene(scene) {
  const id = scene?.id;
  const fail = (reason) => { throw new Error(`capture scene ${JSON.stringify(id)}: ${reason}`); };
  if (typeof id !== "string" || !ID_PATTERN.test(id)) fail(`id must match ${ID_PATTERN}`);
  const extra = Object.keys(scene).filter((key) => !SCENE_KEYS.includes(key));
  if (extra.length) fail(`unknown field ${extra.join(", ")}`);
  if (!PLATFORMS.includes(scene.platform) || !id.startsWith(`${scene.platform}/`)) fail("platform must match the id prefix");
  if (!KINDS.includes(scene.kind)) fail(`kind must be one of ${KINDS.join(", ")}`);
  if (!isText(scene.title)) fail("title is required");
  if (!isText(scene.start)) fail("start is required");
  if (scene.kind === "recording") {
    if (!Number.isInteger(scene.duration_s) || scene.duration_s < 1 || scene.duration_s > 30) fail("recording needs duration_s between 1 and 30");
  } else if (scene.duration_s !== undefined) fail("duration_s is only for recordings");
  if (!Array.isArray(scene.paths) || !scene.paths.every(isText)) fail("paths must be a list of globs");
  if (scene.lang !== undefined && !/^[a-z]{2}$/.test(scene.lang)) fail("lang must be a two-letter code");
  if (scene.steps !== undefined && !Array.isArray(scene.steps)) fail("steps must be a list");
  (scene.steps ?? []).forEach((step, i) => { if (!checkStep(step)) fail(`step ${i + 1} is not one of click, fill, waitText, goto, wait: ${JSON.stringify(step)}`); });
  return { ...scene, steps: scene.steps ?? [], lang: scene.lang ?? "zh" };
}

/** Parses a scenes.json document; throws with the offending scene id when it is invalid. */
export function parseScenes(text) {
  const data = JSON.parse(text);
  if (data?.version !== 1 || !Array.isArray(data.scenes)) throw new Error("capture scenes: expected {\"version\": 1, \"scenes\": [...]}");
  const scenes = data.scenes.map(checkScene);
  const seen = new Set();
  for (const { id } of scenes) {
    if (seen.has(id)) throw new Error(`capture scenes: duplicate id ${id}`);
    seen.add(id);
  }
  return scenes;
}

export function loadScenes(file = MANIFEST) {
  return parseScenes(readFileSync(file, "utf8"));
}

/** Resolves requested ids, keeping the request order; ids not in the manifest are reported, not thrown. */
export function pickScenes(scenes, ids) {
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const wanted = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  return { found: wanted.filter((id) => byId.has(id)).map((id) => byId.get(id)), unknown: wanted.filter((id) => !byId.has(id)) };
}
