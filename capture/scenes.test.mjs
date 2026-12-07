import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ID_PATTERN, loadScenes, pickScenes } from "./scenes.mjs";

const valid = { id: "extension/sample", platform: "extension", kind: "screenshot", title: "示例", start: "options.html#overview", paths: [] };

async function manifestWith(scenes) {
  const file = join(await mkdtemp(join(tmpdir(), "capture-scenes-")), "scenes.json");
  await writeFile(file, JSON.stringify({ version: 1, scenes }));
  return file;
}

test("loads the tracked manifest", () => {
  const ids = loadScenes().map((s) => s.id);
  for (const id of ["extension/overview", "extension/contacts", "extension/events", "extension/hosting-pairing"]) assert.ok(ids.includes(id), id);
  for (const id of ids) assert.match(id, ID_PATTERN);
});

test("defaults lang to zh", async () => {
  assert.equal(loadScenes(await manifestWith([valid]))[0].lang, "zh");
});

test("rejects a bad id", async () => {
  const file = await manifestWith([{ ...valid, id: "ios/Bad_Name", platform: "ios" }]);
  assert.throws(() => loadScenes(file), /ios\/Bad_Name/);
});

test("rejects a platform that does not match the id", async () => {
  const file = await manifestWith([{ ...valid, platform: "web" }]);
  assert.throws(() => loadScenes(file), /extension\/sample/);
});

test("rejects recording without duration", async () => {
  const file = await manifestWith([{ ...valid, kind: "recording" }]);
  assert.throws(() => loadScenes(file), /extension\/sample.*duration_s/);
});

test("rejects an unknown step", async () => {
  const file = await manifestWith([{ ...valid, steps: [{ tap: { text: "x" } }] }]);
  assert.throws(() => loadScenes(file), /extension\/sample.*step 1/);
});

test("rejects a wait over 5000 ms", async () => {
  const file = await manifestWith([{ ...valid, steps: [{ wait: 6000 }] }]);
  assert.throws(() => loadScenes(file), /extension\/sample/);
});

test("rejects duplicate ids", async () => {
  const file = await manifestWith([valid, valid]);
  assert.throws(() => loadScenes(file), /duplicate.*extension\/sample/);
});

test("pickScenes reports unknown ids", () => {
  const { found, unknown } = pickScenes(loadScenes(), ["extension/overview", "extension/nope"]);
  assert.deepEqual(found.map((s) => s.id), ["extension/overview"]);
  assert.deepEqual(unknown, ["extension/nope"]);
});

test("ios scenes load", () => {
  const scenes = new Map(loadScenes().map((s) => [s.id, s]));
  for (const id of ["ios/usage-overview", "ios/card-limit", "ios/contacts", "ios/settings", "ios/connect"]) assert.equal(scenes.get(id)?.platform, "ios", id);
  assert.equal(scenes.get("ios/card-limit").duration_s, 10);
});
