// Publishes out/ as the static assets of the Worker googlefi-monitor-policy through the Cloudflare API.
// Usage: node publish.mjs <token file>   (a token with Account > Workers Scripts > Edit only)
// The token is read from the file and never printed.
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { extname, join, relative, resolve } from "node:path";

const ACCOUNT = "5b548abe2b2190f425b88e855686ef21";
const SCRIPT = "googlefi-monitor-policy";
const COMPATIBILITY_DATE = "2026-11-27";
const API = "https://api.cloudflare.com/client/v4";
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "application/javascript", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".mp4": "video/mp4", ".txt": "text/plain", ".xml": "application/xml", ".ico": "image/x-icon" };

const tokenFile = process.argv[2];
if (!tokenFile) throw new Error("usage: node publish.mjs <token file>");
const token = (await readFile(tokenFile, "utf8")).trim();
const out = resolve(import.meta.dirname, "out");

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return (await Promise.all(entries.map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])))).flat();
}

async function api(path, init = {}, auth = `Bearer ${token}`) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: auth, ...init.headers } });
  const body = await res.json();
  if (!res.ok || !body.success) throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${JSON.stringify(body.errors)}`);
  return body.result;
}

const files = {};
for (const file of (await walk(out)).sort()) {
  const ext = extname(file);
  if (!TYPES[ext]) throw new Error(`unexpected file type in out/: ${relative(out, file)}`);
  const base64 = (await readFile(file)).toString("base64");
  // Cloudflare's asset hash: the first 32 hex digits of SHA-256 over the base64 content plus the extension without its dot.
  const hash = createHash("sha256").update(base64 + ext.slice(1)).digest("hex").slice(0, 32);
  files[`/${relative(out, file)}`] = { base64, ext, hash, size: Buffer.byteLength(base64, "base64") };
}
if (!files["/index.html"] || !files["/zh.html"] || !files["/privacy.html"]) throw new Error("out/ needs index.html, zh.html and privacy.html; run prepare.mjs first");

const manifest = Object.fromEntries(Object.entries(files).map(([p, f]) => [p, { hash: f.hash, size: f.size }]));
const session = await api(`/accounts/${ACCOUNT}/workers/scripts/${SCRIPT}/assets-upload-session`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ manifest }),
});
let jwt = session.jwt;
const byHash = Object.fromEntries(Object.values(files).map((f) => [f.hash, f]));
for (const bucket of session.buckets ?? []) {
  const form = new FormData();
  for (const hash of bucket) form.append(hash, new Blob([byHash[hash].base64], { type: TYPES[byHash[hash].ext] }), hash);
  const result = await api(`/accounts/${ACCOUNT}/workers/assets/upload?base64=true`, { method: "POST", body: form }, `Bearer ${jwt}`);
  if (result?.jwt) jwt = result.jwt;
}

const metadata = { compatibility_date: COMPATIBILITY_DATE, assets: { jwt, config: { html_handling: "auto-trailing-slash", not_found_handling: "none" } } };
const form = new FormData();
form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
await api(`/accounts/${ACCOUNT}/workers/scripts/${SCRIPT}`, { method: "PUT", body: form });
console.log(`published ${Object.keys(files).length} files, uploaded ${(session.buckets ?? []).flat().length} new`);
