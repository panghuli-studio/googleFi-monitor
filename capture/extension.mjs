/* global console, document */
// Runs Chrome extension capture scenes against the production build seeded with made-up sample data.
//   node capture/extension.mjs --scenes extension/overview,extension/hosting-pairing --out <dir>
// Writes <out>/extension/<name>.png (screenshot) or <name>.webm (raw recording) and <out>/extension/results.json.
// Each scene runs in its own fresh profile, so one failing scene does not affect the others.
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { LANGS, launchSeeded } from "../scripts/store-sample.mjs";
import { loadScenes, pickScenes } from "./scenes.mjs";

const SIZE = { width: 1280, height: 800 };

async function runStep(page, id, step) {
  const [[name, value]] = Object.entries(step);
  switch (name) {
    case "click":
      return (value.text ? page.getByText(value.text, { exact: true }) : page.getByRole(value.role, { name: value.name, exact: true })).first().click();
    case "fill":
      return page.getByLabel(value.label, { exact: true }).first().fill(value.value);
    case "waitText":
      return page.getByText(value).first().waitFor();
    case "goto":
      return page.goto(`chrome-extension://${id}/${value}`);
    case "wait":
      return page.waitForTimeout(value);
  }
}

async function runScene(scene, dir) {
  if (!LANGS[scene.lang]) throw new Error(`no sample data for lang ${scene.lang}`);
  const name = scene.id.split("/")[1];
  const profile = await mkdtemp(join(tmpdir(), "fi-capture-"));
  const videos = join(profile, "videos");
  const recording = scene.kind === "recording";
  let context;
  try {
    let id;
    ({ context, id } = await launchSeeded(join(profile, "profile"), { lang: scene.lang, viewport: SIZE, recordVideo: recording ? { dir: videos, size: SIZE } : undefined }));
    const page = context.pages()[0] ?? await context.newPage();
    for (const extra of context.pages()) if (extra !== page) await extra.close();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const started = Date.now();
    await page.goto(`chrome-extension://${id}/${scene.start}`);
    for (const step of scene.steps) await runStep(page, id, step);
    if (errors.length) throw new Error(`page script errors: ${errors.join("; ")}`);
    if (!recording) {
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(dir, `${name}.png`) });
      return [`extension/${name}.png`];
    }
    const remaining = scene.duration_s * 1000 - (Date.now() - started);
    if (remaining > 0) await page.waitForTimeout(remaining);
    const video = page.video();
    await context.close();
    context = undefined;
    await rename(await video.path(), join(dir, `${name}.webm`));
    return [`extension/${name}.webm`];
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}

const { values } = parseArgs({ options: { scenes: { type: "string" }, out: { type: "string" } } });
if (!values.scenes || !values.out) throw new Error("usage: node capture/extension.mjs --scenes <ids> --out <dir>");
const dir = join(resolve(values.out), "extension");
await mkdir(dir, { recursive: true });
const { found, unknown } = pickScenes(loadScenes(), values.scenes.split(","));
const results = unknown.map((id) => ({ id, status: "failed", files: [], error: "unknown scene" }));
for (const scene of found) {
  if (scene.platform !== "extension") {
    results.push({ id: scene.id, status: "failed", files: [], error: "not an extension scene" });
    continue;
  }
  try {
    results.push({ id: scene.id, status: "ok", files: await runScene(scene, dir) });
    console.log(`ok     ${scene.id}`);
  } catch (error) {
    results.push({ id: scene.id, status: "failed", files: [], error: String(error.message).split("\n")[0].slice(0, 500) });
    console.log(`failed ${scene.id}: ${error.message}`);
  }
}
await writeFile(join(dir, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
