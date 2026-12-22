import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const project = new URL("../docs/store/video/", import.meta.url);

test("both video compositions have valid inline scripts", async () => {
  for (const file of ["index.html", "promo.html"]) {
    const source = await readFile(new URL(file, project), "utf8");
    const scripts = [...source.matchAll(/<script\s*>([\s\S]*?)<\/script\s*>/gi)];
    assert.ok(scripts.length, file);
    for (const [, script] of scripts) {
      assert.doesNotThrow(() => new vm.Script(script), file);
    }
  }
});

test("bilingual narration slots stay ordered and inside each composition", async () => {
  const sandbox = {};
  vm.runInNewContext(await readFile(new URL("story.js", project), "utf8"), sandbox);
  const story = sandbox.STORE_VIDEO_STORY;
  for (const cut of ["promo", "review"]) {
    const plan = story[cut];
    const cues = [...plan.cues, ...story.featureCues.map(([start, end, ...text]) => [start + plan.featuresAt, end + plan.featuresAt, ...text]), [plan.endAt + story.endCue[0], plan.endAt + story.endCue[1], ...story.endCue.slice(2)]];
    let previous = 0;
    for (const [start, end, zh, en] of cues) {
      assert.ok(start >= previous && end > start && end <= plan.duration, `${cut}: invalid or overlapping narration slot ${start}–${end}`);
      assert.ok(zh.trim() && en.trim(), `${cut}: both languages are required`);
      previous = end;
    }
    const source = await readFile(new URL(cut === "promo" ? "promo.html" : "index.html", project), "utf8");
    assert.ok(source.includes(`data-height="800" data-duration="${plan.duration}"`), `${cut}: root duration must match narration`);
    assert.equal(plan.featuresAt + 38, plan.endAt, `${cut}: feature explanations must end before the closing card`);
  }
});
