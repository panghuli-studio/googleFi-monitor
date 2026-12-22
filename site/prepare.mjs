import { copyFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import { PurgeCSS } from "purgecss";

// Builds out/ for the googlefi-monitor-policy Worker: the landing page in English (index.html, served at /) and
// Chinese (zh.html, served at /zh), a self-contained privacy page (privacy.html, from the app's static export),
// robots.txt and sitemap.xml.
// Usage: node prepare.mjs, after building web/ from this repository.
const root = resolve(import.meta.dirname, "..");
const output = resolve(import.meta.dirname, "out");
const site = resolve(import.meta.dirname, "src");

// Cloudflare Email Obfuscation would otherwise inject /cdn-cgi/.../email-decode.min.js into pages with addresses.
const SITE = "https://googlefi.panghuli.tech";
// Each language has its own URL so search engines index both, and visitors whose browser language matches the
// page see no swap of text after load (the runtime swap shifted the layout by 0.26 CLS for English browsers).
const LANDINGS = { en: { path: "/", file: "index.html", locale: "en_US" }, zh: { path: "/zh", file: "zh.html", locale: "zh_CN" } };
const PAGES = [...Object.values(LANDINGS).map((l) => l.path), "/privacy"];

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
  // The policy text is English; the app's root layout declares zh-CN for its own UI.
  page = page.replace('<html lang="zh-CN"', '<html lang="en"');
  return emailOff(page.replace("</head>", `<style>${purged.css}</style></head>`));
}

const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function seoHead(lang, copy) {
  const url = SITE + LANDINGS[lang].path;
  const image = `${SITE}/assets/og-${lang}.png`;
  const alternates = Object.entries(LANDINGS).map(([l, { path }]) => `<link rel="alternate" hreflang="${l}" href="${SITE}${path}">`);
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${SITE}/#website`, url: `${SITE}/`, name: "Usage Monitor for Google Fi™", inLanguage: ["en", "zh-CN"] },
      {
        "@type": "SoftwareApplication",
        name: "Usage Monitor for Google Fi™",
        description: copy.description,
        url,
        inLanguage: lang === "zh" ? "zh-CN" : "en",
        applicationCategory: "BrowserApplication",
        operatingSystem: "Chrome",
        image,
        downloadUrl: STORE,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        isPartOf: { "@id": `${SITE}/#website` },
      },
    ],
  };
  return [
    `<link rel="canonical" href="${url}">`,
    ...alternates,
    `<link rel="alternate" hreflang="x-default" href="${SITE}/">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Usage Monitor for Google Fi™">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:title" content="${escape(copy.title)}">`,
    `<meta property="og:description" content="${escape(copy.description)}">`,
    `<meta property="og:locale" content="${LANDINGS[lang].locale}">`,
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:image:width" content="1400">`,
    `<meta property="og:image:height" content="560">`,
    `<meta property="og:image:alt" content="${escape(copy.title)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<script type="application/ld+json">${JSON.stringify(jsonLd).replaceAll("<", "\\u003c")}</script>`,
  ].join("\n");
}

async function landingPage(lang) {
  // The page switches language at runtime from src/copy.js; each page's strings are also written into the
  // markup so it reads without JavaScript and does not change before the script runs.
  const sandbox = { window: {} };
  vm.runInNewContext(await readFile(resolve(site, "copy.js"), "utf8"), sandbox);
  const copy = sandbox.window.COPY[lang];
  let html = await readFile(resolve(site, "index.html"), "utf8");
  html = html.replace(/(<(\w+)\b[^>]*\bdata-i18n="(\w+)"[^>]*>)[^<]*(<\/\2>)/g, (m, open, _tag, key, close) => {
    if (!(key in copy)) throw new Error(`index.html uses unknown copy key ${key}`);
    return `${open}${escape(copy[key])}${close}`;
  });
  html = html.replace(/(<(?:img)\b[^>]*\bdata-i18n-alt="(\w+)"[^>]*\balt=")"/g, (m, head, key) => `${head}${escape(copy[key])}"`);
  html = html.replace(/(<[^>]*\bdata-i18n-label="(\w+)"[^>]*\baria-label=")[^"]*"/g, (m, head, key) => `${head}${escape(copy[key])}"`);
  html = html.replace('<html lang="zh-CN">', `<html lang="${lang === "zh" ? "zh-CN" : "en"}" data-page-lang="${lang}">`);
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escape(copy.title)}</title>`);
  html = html.replace(/(<meta name="description" content=")[^"]*"/, `$1${escape(copy.description)}"`);
  html = html.replaceAll("assets/shots/zh/", `assets/shots/${lang}/`);
  html = html.replace('poster="assets/video-poster-zh.webp" src="assets/video/promo-zh.mp4"', `poster="assets/video-poster-${lang}.webp" src="assets/video/promo-${lang}.mp4"`);
  html = html.replace(/href="https:\/\/youtu\.be\/[^"]+"/, `href="${copy.videoYoutubeUrl}"`);
  html = html.replaceAll("assets/video/promo-zh.vtt", `assets/video/promo-${lang}.vtt`).replaceAll("assets/video/promo-zh.txt", `assets/video/promo-${lang}.txt`);
  html = html.replace('srclang="zh-CN" label="中文"', `srclang="${lang === "zh" ? "zh-CN" : "en"}" label="${lang === "zh" ? "中文" : "English"}"`);
  html = html.replace("</head>", `${seoHead(lang, copy)}\n</head>`);
  return emailOff(html);
}

const STORE = "https://chromewebstore.google.com/detail/usage-monitor-for-google/oamlgbandmlhnepfjennbkakemkpoimk";
const robots = `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${PAGES.map((path) => {
  const alternates = path === "/privacy" ? [] : [...Object.entries(LANDINGS).map(([l, a]) => [l, a.path]), ["x-default", "/"]]
    .map(([l, p]) => `\n    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE}${p}"/>`);
  return `  <url>\n    <loc>${SITE}${path}</loc>${alternates.join("")}\n  </url>`;
}).join("\n")}
</urlset>
`;

const privacy = await privacyPage();
const landings = { en: await landingPage("en"), zh: await landingPage("zh") };

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await writeFile(resolve(output, "privacy.html"), privacy);
for (const [lang, { file }] of Object.entries(LANDINGS)) await writeFile(resolve(output, file), landings[lang]);
await writeFile(resolve(output, "robots.txt"), robots);
await writeFile(resolve(output, "sitemap.xml"), sitemap);
// The privacy page links /favicon.ico from the app's export; browsers also request it from the landing pages.
await copyFile(resolve(root, "web/out/favicon.ico"), resolve(output, "favicon.ico"));
for (const file of ["landing.css", "landing.js", "copy.js"]) await copyFile(resolve(site, file), resolve(output, file));
await cp(resolve(site, "fonts"), resolve(output, "fonts"), { recursive: true });
// Floating UI places the header menus under their buttons; its UMD builds are served from this site.
await mkdir(resolve(output, "vendor"), { recursive: true });
for (const [pkg, file] of [["core", "floating-ui.core.umd.min.js"], ["dom", "floating-ui.dom.umd.min.js"]]) {
  await copyFile(resolve(import.meta.dirname, "node_modules/@floating-ui", pkg, "dist", file), resolve(output, "vendor", file));
}
await cp(resolve(site, "assets"), resolve(output, "assets"), { recursive: true });

// Store screenshots and the store's promo tile (the share image) from the app repository, one set per page language.
for (const lang of ["zh", "en"]) {
  await copyFile(resolve(root, "docs/store/assets", lang, "marquee-1400x560.png"), resolve(output, `assets/og-${lang}.png`));
  await mkdir(resolve(output, "assets/shots", lang), { recursive: true });
  for (const shot of ["overview", "overview-dark", "events", "hosting"]) {
    await copyFile(resolve(root, "docs/store/assets", lang, `${shot}.png`), resolve(output, "assets/shots", lang, `${shot}.png`));
  }
}
console.log(`wrote ${output}: index.html (${Buffer.byteLength(landings.en)} bytes), zh.html (${Buffer.byteLength(landings.zh)} bytes), privacy.html (${Buffer.byteLength(privacy)} bytes) and assets`);
