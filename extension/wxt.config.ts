import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";
import type { HostingEnvironment } from "../server/src/environment-protocol";

const profiles = JSON.parse(readFileSync(resolve(import.meta.dirname, "../config/hosting-environments.json"), "utf8")) as Record<string, HostingEnvironment>;
const profileFor = (mode: string) => {
  if (!["production", "testing", "development"].includes(mode)) throw new Error("扩展构建模式必须为 production、testing 或 development");
  return profiles[mode === "production" ? "production" : "test"];
};

export default defineConfig({
  outDir: "dist",
  outDirTemplate: "{{browser}}-mv{{manifestVersion}}",
  modules: ["@wxt-dev/module-react"],
  zip: { artifactTemplate: "{{name}}-{{packageVersion}}-{{browser}}-{{mode}}.zip" },
  alias: {
    "@/components": resolve(import.meta.dirname, "../web/src/components"),
    "@/lib": resolve(import.meta.dirname, "../web/src/lib"),
  },
  manifest: ({ mode }) => ({
    name: profileFor(mode).environment === "test" ? "Google Fi Monitor（测试）" : "Google Fi Monitor",
    description: "监控 Google Fi 用量，连接官方托管平台，管理联系人和 Telegram 告警。",
    minimum_chrome_version: "144",
    permissions: ["alarms", "notifications"],
    host_permissions: ["https://fi.google.com/*", "https://api.telegram.org/*"],
    optional_host_permissions: [`${profileFor(mode).origin}/*`],
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
  }),
  hooks: {
    "config:resolved": (wxt) => {
      if (wxt.config.mode === "production") wxt.config.outDir = resolve(import.meta.dirname, `dist/production/${wxt.config.browser}-mv${wxt.config.manifestVersion}`);
    },
    "build:publicAssets": (wxt, files) => {
      const metadata = resolve(import.meta.dirname, ".wxt/hosting-environment.json");
      mkdirSync(resolve(import.meta.dirname, ".wxt"), { recursive: true });
      writeFileSync(metadata, JSON.stringify(profileFor(wxt.config.mode)));
      files.push({ absoluteSrc: metadata, relativeDest: "hosting-environment.json" });
      files.push({ absoluteSrc: resolve(import.meta.dirname, "../node_modules/sql.js/dist/sql-wasm.wasm"), relativeDest: "sql-wasm.wasm" });
    },
  },
  vite: ({ mode }) => ({
    define: { __HOSTING_PROFILE__: JSON.stringify(profileFor(mode)) },
    plugins: [tailwindcss()],
    resolve: { dedupe: ["react", "react-dom"] },
  }),
});
