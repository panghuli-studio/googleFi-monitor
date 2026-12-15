// Chooses which scenes a capture run covers and prints the per-platform lists as GitHub step outputs.
//   node capture/select.mjs --scenes extension/overview,ios/usage-overview   (manual dispatch)
//   node capture/select.mjs --base <base commit>                            (pull request: scenes the diff touches)
import { execFileSync } from "node:child_process";
import { matchesGlob } from "node:path";
import { parseArgs } from "node:util";
import { loadScenes, parseScenes, pickScenes } from "./scenes.mjs";

const MANIFEST_PATH = "capture/scenes.json";

/** Ids of scenes whose `paths` match a changed file, plus scenes added or edited in the manifest itself. */
export function selectScenes(scenes, changed, previous = null) {
  const before = new Map((previous ?? []).map((s) => [s.id, JSON.stringify(s)]));
  const manifestChanged = previous !== null && changed.includes(MANIFEST_PATH);
  return scenes
    .filter((s) => (manifestChanged && before.get(s.id) !== JSON.stringify(s)) || changed.some((file) => s.paths.some((glob) => matchesGlob(file, glob))))
    .map((s) => s.id);
}

function plan(scenes, ids, unknown) {
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const of = (platform) => ids.filter((id) => byId.get(id)?.platform === platform).join(",");
  return { requested: [...ids, ...unknown].join(","), extension: of("extension"), ios: of("ios"), web: of("web"), unknown: unknown.join(",") };
}

function previousScenes(base) {
  try {
    return parseScenes(execFileSync("git", ["show", `${base}:${MANIFEST_PATH}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    return [];
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { scenes: { type: "string" }, base: { type: "string" } } });
  const scenes = loadScenes();
  let result;
  if (values.base) {
    const changed = execFileSync("git", ["diff", "--name-only", `${values.base}...HEAD`], { encoding: "utf8" }).split("\n").filter(Boolean);
    result = plan(scenes, selectScenes(scenes, changed, previousScenes(values.base)), []);
  } else if (values.scenes !== undefined) {
    const { found, unknown } = pickScenes(scenes, values.scenes.split(","));
    result = plan(scenes, found.map((s) => s.id), unknown);
  } else {
    throw new Error("pass --scenes <ids> or --base <commit>");
  }
  for (const [key, value] of Object.entries(result)) console.log(`${key}=${value}`);
}
