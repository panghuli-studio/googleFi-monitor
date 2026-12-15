import assert from "node:assert/strict";
import { test } from "node:test";
import { loadScenes } from "./scenes.mjs";
import { selectScenes } from "./select.mjs";

const scenes = loadScenes();

test("select returns no scene for unrelated files", () => {
  assert.deepEqual(selectScenes(scenes, ["server/src/db.ts"]), []);
});

test("select by paths", () => {
  assert.ok(selectScenes(scenes, ["web/src/components/overview.tsx"]).includes("extension/overview"));
  assert.deepEqual(selectScenes(scenes, ["web/src/components/events-tab.tsx"]), ["extension/events"]);
});

test("select iOS scenes by the shared native layout", () => {
  assert.deepEqual(selectScenes(scenes, ["web/src/components/mobile-settings.tsx"]), ["ios/settings"]);
  const shell = selectScenes(scenes, ["web/src/app/shell.css"]);
  assert.ok(shell.includes("ios/usage-overview") && !shell.some((id) => id.startsWith("extension/")), shell.join());
  assert.ok(selectScenes(scenes, ["mobile/native/ios/CapacitorView.swift"]).every((id) => id.startsWith("ios/")));
});

test("select a changed scene", () => {
  const previous = structuredClone(scenes);
  previous.find((s) => s.id === "extension/events").title = "旧标题";
  assert.deepEqual(selectScenes(scenes, ["capture/scenes.json"], previous), ["extension/events"]);
});

test("select every scene when the manifest is new", () => {
  assert.deepEqual(selectScenes(scenes, ["capture/scenes.json"], []), scenes.map((s) => s.id));
});
