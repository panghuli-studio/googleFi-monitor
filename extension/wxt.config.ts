import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

const profiles = JSON.parse(readFileSync(resolve(import.meta.dirname, "../config/hosting-environments.json"), "utf8"));
const profileFor = (mode: string) => profiles[mode === "production" ? "production" : "test"];

export default defineConfig({
  outDir: "dist",
  outDirTemplate: "{{browser}}-mv{{manifestVersion}}",
  modules: ["@wxt-dev/module-react"],
  alias: {
    "@/components": resolve(import.meta.dirname, "../web/src/components"),
    "@/lib": resolve(import.meta.dirname, "../web/src/lib"),
  },
  manifest: ({mode}) => ({
    name: mode === "production" ? "Google Fi Monitor" : "Google Fi Monitor（测试）",
    description: "在本机监控 Google Fi 用量、管理联系人和 Telegram 告警。",
    minimum_chrome_version: "144",
    permissions: ["alarms", "notifications"],
    host_permissions: ["https://fi.google.com/*", "https://api.telegram.org/*"],
    optional_host_permissions: ["https://*/*"],
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
  }),
  hooks: {
    "config:resolved": (wxt) => {
      if (wxt.config.mode === "production") wxt.config.outDir = resolve(import.meta.dirname, `dist/production/${wxt.config.browser}-mv${wxt.config.manifestVersion}`);
    },
    "build:publicAssets": (_wxt, files) => {
      files.push({ absoluteSrc: resolve(import.meta.dirname, "../node_modules/sql.js/dist/sql-wasm.wasm"), relativeDest: "sql-wasm.wasm" });
    },
  },
  vite: ({mode}) => ({
    define: {__HOSTING_PROFILE__: JSON.stringify(profileFor(mode))},
    plugins: [tailwindcss()],
    resolve: { dedupe: ["react", "react-dom"] },
  }),
});
