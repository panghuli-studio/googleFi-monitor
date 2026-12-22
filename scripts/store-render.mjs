import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify, parseArgs } from "node:util";

const run = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const project = join(root, "docs/store/video");
const { values: args } = parseArgs({ options: { lang: { type: "string", default: "all" }, output: { type: "string", default: join(project, "renders") }, prepare: { type: "boolean", default: false }, "site-assets": { type: "boolean", default: false } } });
const langs = args.lang === "all" ? ["zh", "en"] : [args.lang];
for (const lang of langs) assert.ok(["zh", "en"].includes(lang), `unknown --lang ${lang}`);
const output = resolve(args.output);
await mkdir(output, { recursive: true });

for (const lang of langs) for (const [cut, source] of [["promo", "promo.html"], ["review", "index.html"]]) {
  const prepared = join(project, ".preview", `${cut}-${lang}`);
  await rm(prepared, { recursive: true, force: true });
  await mkdir(prepared, { recursive: true });
  for (const file of ["story.js", "narration.js", "narration.css"]) await copyFile(join(project, file), join(prepared, file));
  for (const dir of ["audio", "footage"]) await cp(join(project, dir), join(prepared, dir), { recursive: true });
  await copyFile(join(root, "extension/public/icon/128.png"), join(prepared, "footage/icon-128.png"));
  let html = await readFile(join(project, source), "utf8");
  html = html.replace('"default":"zh"', `"default":"${lang}"`).replaceAll("footage/zh/", `footage/${lang}/`).replaceAll("audio/zh/", `audio/${lang}/`);
  html = html.replace(/data-composition-variables='([^']+)'/, (_, encoded) => {
    const variables = JSON.parse(encoded);
    const language = variables.find((variable) => variable.id === "lang");
    language.options = language.options.filter((option) => option.value === lang);
    return `data-composition-variables='${JSON.stringify(variables)}'`;
  });
  await writeFile(join(prepared, "index.html"), html);
  console.log(`prepared ${prepared}`);
  if (args.prepare) continue;
  const [cmd, ...prefix] = process.env.HYPERFRAMES_BIN ? [process.env.HYPERFRAMES_BIN] : ["npx", "-y", "hyperframes@0.10.4"];
  await run(cmd, [...prefix, "check", prepared], { timeout: 180_000, maxBuffer: 4 * 1024 ** 2 });
  const file = join(output, `${cut}-${lang}.mp4`);
  const rendered = await run(cmd, [...prefix, "render", prepared, "-o", file, "--quality", "delivery", "--video-frame-format", "png"], { timeout: 1_800_000, maxBuffer: 4 * 1024 ** 2 });
  await writeFile(join(output, `${cut}-${lang}.render.log`), rendered.stdout + rendered.stderr);
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name", "-of", "json", file]);
  const metadata = JSON.parse(stdout);
  assert.ok(metadata.streams.some((stream) => stream.codec_type === "video"), "render must contain video");
  assert.ok(metadata.streams.some((stream) => stream.codec_type === "audio"), "render must contain narration");
  const duration = Number(html.match(/data-height="800" data-duration="([^"]+)"/)[1]);
  assert.ok(Math.abs(Number(metadata.format.duration) - duration) < 0.1, "render duration must match the composition");
  await writeFile(join(output, `${cut}-${lang}.probe.json`), stdout);
  console.log(rendered.stdout.split("\n").filter((line) => /beginframe|screenshot|gpu|stage|capture|encode/i.test(line)).slice(-5).join("\n"));
  for (const suffix of ["srt", "vtt", "txt"]) await copyFile(join(project, "audio", lang, `${cut}.${suffix}`), join(output, `${cut}-${lang}.${suffix}`));
  if (args["site-assets"]) {
    for (const suffix of ["mp4", "vtt", "txt"]) await copyFile(join(output, `${cut}-${lang}.${suffix}`), join(root, "site/src/assets/video", `${cut}-${lang}.${suffix}`));
  }
  console.log(`rendered ${file}`);
}
