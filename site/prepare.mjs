import { copyFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import { PurgeCSS } from "purgecss";

// Builds out/ for the googlefi-monitor-policy Worker: the landing page (index.html, from src/) and a
// self-contained privacy page (privacy.html, from the app's static export).
// Usage: node prepare.mjs, after building web/ from this repository.
const root = resolve(import.meta.dirname, "..");
const output = resolve(import.meta.dirname, "out");
const site = resolve(import.meta.dirname, "src");

// Cloudflare Email Obfuscation would otherwise inject /cdn-cgi/.../email-decode.min.js into pages with addresses.
const emailOff = (html) => html.replace(/<a [^>]*href="mailto:[^"]+"[^>]*>[\s\S]*?<\/a>/g, (a) => `<!--email_off-->${a}<!--/email_off-->`);

async function privacyPage() {
  // The privacy page is emitted as one file so it can be published without the ~1.7 MB of Next.js chunks it references.
  const html = await readFile(resolve(root, "web/out/privacy.html"), "utf8");
  const stylesheets = [...html.matchAll(/<link rel="stylesheet" href="(\/_next\/[^"]+\.css)"[^>]*>/g)];
  if (stylesheets.length === 0) throw new Error("privacy.html references no stylesheet");
  const css = (await Promise.all(stylesheets.map(([, href]) => readFile(resolve(root, "web/out", `.${href}`), "utf8")))).join("\n");

  // The theme script must stay: it applies the stored or system theme before first paint.
  const scripts = [...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi)].map(([s]) => s);
  const themeScripts = scripts.filter((s) => s.includes("colorScheme"));
  if (themeScripts.length !== 1) throw new Error(`expected one theme script, found ${themeScripts.length}`);

  let page = html;
  for (const s of scripts) if (s !== themeScripts[0]) page = page.replace(s, "");
  page = page.replace(/<link rel="(?:stylesheet|preload|modulepreload)"[^>]*>/g, "");
  if (/\/_next\//.test(page)) throw new Error("standalone page still references /_next/ assets");

  const [purged] = await new PurgeCSS().purge({
    // Class attributes are HTML-escaped (`[&amp;_h1]:text-2xl`); match against the decoded class names.
    content: [{ raw: page.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"), extension: "txt" }],
    css: [{ raw: css }],
    // The default extractor splits Tailwind classes such as `sm:px-8` or `[&_h2]:text-lg` and drops their rules.
    defaultExtractor: (content) => content.match(/[^<>"'`\s]*[^<>"'`\s:]/g) ?? [],
    // Added to <html> at runtime by the theme script, so they never appear in the static markup.
    safelist: { standard: ["dark", "light"], greedy: [/dark/] },
  });
  return emailOff(page.replace("</head>", `<style>${purged.css}</style></head>`));
}

async function landingPage() {
  // The page switches language at runtime from src/copy.js; the Chinese strings are also written into
  // the markup so the page reads without JavaScript and before the script runs.
  const sandbox = { window: {} };
  vm.runInNewContext(await readFile(resolve(site, "copy.js"), "utf8"), sandbox);
  const zh = sandbox.window.COPY.zh;
  const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  let html = await readFile(resolve(site, "index.html"), "utf8");
  html = html.replace(/(<(\w+)\b[^>]*\bdata-i18n="(\w+)"[^>]*>)[^<]*(<\/\2>)/g, (m, open, _tag, key, close) => {
    if (!(key in zh)) throw new Error(`index.html uses unknown copy key ${key}`);
    return `${open}${escape(zh[key])}${close}`;
  });
  html = html.replace(/(<(?:img)\b[^>]*\bdata-i18n-alt="(\w+)"[^>]*\balt=")"/g, (m, head, key) => `${head}${escape(zh[key])}"`);
  html = html.replace(/(<[^>]*\bdata-i18n-label="(\w+)"[^>]*\baria-label=")[^"]*"/g, (m, head, key) => `${head}${escape(zh[key])}"`);
  return emailOff(html);
}

const privacy = await privacyPage();
const landing = await landingPage();

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await writeFile(resolve(output, "privacy.html"), privacy);
await writeFile(resolve(output, "index.html"), landing);
for (const file of ["landing.css", "landing.js", "copy.js"]) await copyFile(resolve(site, file), resolve(output, file));
await cp(resolve(site, "fonts"), resolve(output, "fonts"), { recursive: true });
// Floating UI places the header menus under their buttons; its UMD builds are served from this site.
await mkdir(resolve(output, "vendor"), { recursive: true });
for (const [pkg, file] of [["core", "floating-ui.core.umd.min.js"], ["dom", "floating-ui.dom.umd.min.js"]]) {
  await copyFile(resolve(import.meta.dirname, "node_modules/@floating-ui", pkg, "dist", file), resolve(output, "vendor", file));
}
await cp(resolve(site, "assets"), resolve(output, "assets"), { recursive: true });

// Store screenshots from the app repository, one set per page language.
for (const lang of ["zh", "en"]) {
  await mkdir(resolve(output, "assets/shots", lang), { recursive: true });
  for (const shot of ["overview", "overview-dark", "events", "hosting"]) {
    await copyFile(resolve(root, "docs/store/assets", lang, `${shot}.png`), resolve(output, "assets/shots", lang, `${shot}.png`));
  }
}
console.log(`wrote ${output}: index.html (${Buffer.byteLength(landing)} bytes), privacy.html (${Buffer.byteLength(privacy)} bytes) and assets`);
