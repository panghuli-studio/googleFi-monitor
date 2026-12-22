import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify, parseArgs } from "node:util";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "..");
const project = join(root, "docs/store/video");
const run = promisify(execFile);
const { values: args } = parseArgs({ options: { lang: { type: "string", default: "all" } } });
const voices = { zh: "zh-CN-XiaoyiNeural", en: "en-US-EmmaNeural" };
const langs = args.lang === "all" ? Object.keys(voices) : [args.lang];
for (const lang of langs) assert.ok(voices[lang], `unknown --lang ${lang}`);
const sandbox = {};
vm.runInNewContext(await readFile(join(project, "story.js"), "utf8"), sandbox);
const story = sandbox.STORE_VIDEO_STORY;
const cache = join(project, "audio/cache");
await mkdir(cache, { recursive: true });
let generated = {};
try {
  const existing = { window: {} };
  vm.runInNewContext(await readFile(join(project, "audio/cues.js"), "utf8"), existing);
  generated = existing.window.STORE_VIDEO_CAPTIONS;
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const stamp = (seconds) => new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23);

for (const lang of langs) {
  const rate = lang === "zh" ? "+0%" : "-12%";
  const dir = join(project, "audio", lang);
  await mkdir(dir, { recursive: true });
  generated[lang] = {};
  for (const cut of ["promo", "review"]) {
    const plan = story[cut];
    const cues = [...plan.cues, ...story.featureCues.map(([start, end, ...text]) => [start + plan.featuresAt, end + plan.featuresAt, ...text]), [story.endCue[0] + plan.endAt, story.endCue[1] + plan.endAt, ...story.endCue.slice(2)]];
    const inputs = [];
    const starts = [];
    const captions = [];
    for (const [start, end, zh, en] of cues) {
      const text = lang === "zh" ? zh : en;
      // Use a fourth-tone homophone only for speech. Edge can read 量 as liáng in 查用量.
      const spoken = lang === "zh" ? text.replaceAll("用量", "用亮") : text;
      const hash = createHash("sha256").update(JSON.stringify({ text: spoken, voice: voices[lang], rate, version: "7.4.2" })).digest("hex").slice(0, 20);
      const file = join(cache, `${hash}.mp3`);
      try { await access(file); await access(`${file}.srt`); } catch {
        await run("uvx", ["--from", "edge-tts==7.4.2", "edge-tts", "--voice", voices[lang], `--rate=${rate}`, "--text", spoken, "--write-media", file, "--write-subtitles", `${file}.srt`], { timeout: 60_000 });
      }
      const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "json", file]);
      const duration = Number(JSON.parse(stdout).format.duration);
      assert.ok(duration > 0 && duration <= end - start, `${cut}/${lang}: narration needs ${duration.toFixed(2)}s, slot ${(end - start).toFixed(2)}s: ${text}`);
      inputs.push(file);
      starts.push(start);
      const boundaries = await readFile(`${file}.srt`, "utf8");
      const sentences = boundaries.trim().split(/\r?\n\r?\n/).map((block) => {
        const [, timing, ...lines] = block.split(/\r?\n/);
        const [from, to] = timing.split(" --> ").map((time) => Date.parse(`1970-01-01T${time.replace(",", ".")}Z`) / 1000);
        return { start: start + from, end: start + Math.min(to, duration), text: lang === "zh" ? lines.join(" ").replaceAll("用亮", "用量") : lines.join(" ") };
      });
      assert.equal(sentences.map((cue) => cue.text).join("").replace(/\s/g, ""), text.replace(/\s/g, ""));
      for (const [i, cue] of sentences.entries()) {
        // Edge sentence timestamps can overlap at a shared breath.
        cue.end = Math.min(cue.end, sentences[i + 1]?.start ?? end);
        assert.ok(cue.start >= start && cue.start < cue.end && cue.end <= end);
        captions.push(cue);
      }
    }
    const filters = starts.map((start, i) => `[${i}:a]aresample=48000,adelay=${Math.round(start * 1000)}:all=1[a${i}]`);
    filters.push(`${inputs.map((_, i) => `[a${i}]`).join("")}amix=inputs=${inputs.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,apad[a]`);
    await run("ffmpeg", ["-y", "-v", "error", ...inputs.flatMap((file) => ["-i", file]), "-filter_complex", filters.join(";"), "-map", "[a]", "-t", String(plan.duration), "-ar", "48000", "-c:a", "libmp3lame", "-q:a", "2", join(dir, `${cut}.mp3`)], { timeout: 60_000 });
    const srt = captions.map((cue, i) => `${i + 1}\n${stamp(cue.start).replace(".", ",")} --> ${stamp(cue.end).replace(".", ",")}\n${cue.text}\n`).join("\n");
    await writeFile(join(dir, `${cut}.srt`), srt);
    await run("ffmpeg", ["-y", "-v", "error", "-i", join(dir, `${cut}.srt`), join(dir, `${cut}.vtt`)]);
    await writeFile(join(dir, `${cut}.txt`), captions.map((cue) => cue.text).join("\n\n") + "\n");
    if (cut === "promo") {
      for (const suffix of ["vtt", "txt"]) await copyFile(join(dir, `${cut}.${suffix}`), join(root, `site/src/assets/video/${cut}-${lang}.${suffix}`));
    }
    generated[lang][cut] = captions;
    console.log(`${cut}/${lang}: ${captions.length} cues, ${plan.duration}s, ${voices[lang]}`);
  }
}
await writeFile(join(project, "audio/cues.js"), `window.STORE_VIDEO_CAPTIONS = ${JSON.stringify(generated)};\n`);
