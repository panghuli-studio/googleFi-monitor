import { cp, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, ".scratch/store-public");
await mkdir(output, { recursive: true });
await cp(resolve(root, "web/out/_next"), resolve(output, "_next"), { recursive: true });
await cp(resolve(root, "web/out/privacy.html"), resolve(output, "privacy.html"));
await cp(resolve(root, "web/out/privacy.html"), resolve(output, "index.html"));
console.log(`公开隐私政策文件已准备：${output}`);
