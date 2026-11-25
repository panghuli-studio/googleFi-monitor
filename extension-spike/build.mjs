import { stripTypeScriptTypes } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync(new URL("../server/src/parser.ts", import.meta.url), "utf8");
writeFileSync(new URL("./parser.js", import.meta.url), stripTypeScriptTypes(src, { mode: "strip" }));
