import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const base = process.env.BASE_REF;
assert.match(base ?? "", /^[a-f0-9]{7,40}$/);
assert.match(process.env.BASE_IMAGE ?? "", new RegExp(`^ghcr\\.io/panghuli-studio/googlefi-monitor:main-${base.slice(0, 7)}@sha256:[a-f0-9]{64}$`));
execFileSync("git", ["diff", "--exit-code", base, "--", "server/src", "package-lock.json"], { stdio: "inherit" });
const previous = JSON.parse(execFileSync("git", ["show", `${base}:package.json`], { encoding: "utf8" }));
const current = JSON.parse(readFileSync("package.json", "utf8"));
delete previous.scripts;
delete current.scripts;
assert.deepEqual(current, previous, "Runtime package configuration changed; build the full image instead");
console.log("Verified unchanged server source, dependency lock and runtime package configuration");
