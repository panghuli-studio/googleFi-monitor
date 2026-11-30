import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PurgeCSS } from "purgecss";

// Emits one self-contained privacy page so it can be published as a single file (for example
// through the Cloudflare API) without the ~1.7 MB of Next.js chunks the static export references.
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, ".scratch/store-public");
const html = await readFile(resolve(root, "web/out/privacy.html"), "utf8");

const stylesheets = [...html.matchAll(/<link rel="stylesheet" href="(\/_next\/[^"]+\.css)"[^>]*>/g)];
if (stylesheets.length === 0) throw new Error("privacy.html references no stylesheet");
const css = (await Promise.all(stylesheets.map(([, href]) => readFile(resolve(root, "web/out", `.${href}`), "utf8")))).join("\n");

// The theme script must stay: it applies the stored or system theme before first paint.
const scripts = [...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/g)].map(([s]) => s);
const themeScripts = scripts.filter((s) => s.includes("colorScheme"));
if (themeScripts.length !== 1) throw new Error(`expected one theme script, found ${themeScripts.length}`);

let page = html;
for (const s of scripts) if (s !== themeScripts[0]) page = page.replace(s, "");
page = page.replace(/<link rel="(?:stylesheet|preload|modulepreload)"[^>]*>/g, "");
if (/\/_next\//.test(page)) throw new Error("standalone page still references /_next/ assets");

const [purged] = await new PurgeCSS().purge({
  // Class attributes are HTML-escaped (`[&amp;_h1]:text-2xl`); match against the decoded class names.
  content: [{ raw: page.replaceAll("&amp;", "&").replaceAll("&gt;", ">").replaceAll("&lt;", "<"), extension: "txt" }],
  css: [{ raw: css }],
  // The default extractor splits Tailwind classes such as `sm:px-8` or `[&_h2]:text-lg` and drops their rules.
  defaultExtractor: (content) => content.match(/[^<>"'`\s]*[^<>"'`\s:]/g) ?? [],
  // Added to <html> at runtime by the theme script, so they never appear in the static markup.
  safelist: { standard: ["dark", "light"], greedy: [/dark/] },
});
page = page.replace("</head>", `<style>${purged.css}</style></head>`);

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await writeFile(resolve(output, "privacy.html"), page);
await writeFile(resolve(output, "index.html"), page);
console.log(`公开隐私政策已生成单文件：${output}/privacy.html（${Buffer.byteLength(page)} 字节）`);
