import { resolve } from "node:path";
import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  outDir: "dist",
  modules: ["@wxt-dev/module-react"],
  alias: {
    "@/components": resolve(import.meta.dirname, "../web/src/components"),
    "@/lib": resolve(import.meta.dirname, "../web/src/lib"),
  },
  manifest: {
    name: "Google Fi Monitor",
    description: "在本机监控 Google Fi 用量、管理联系人和 Telegram 告警。",
    minimum_chrome_version: "144",
    permissions: ["alarms", "notifications"],
    host_permissions: ["https://fi.google.com/*", "https://api.telegram.org/*"],
    optional_host_permissions: ["https://*/*"],
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
  },
  hooks: {
    "build:publicAssets": (_wxt, files) => {
      files.push({ absoluteSrc: resolve(import.meta.dirname, "../node_modules/sql.js/dist/sql-wasm.wasm"), relativeDest: "sql-wasm.wasm" });
    },
  },
  vite: () => ({
    plugins: [tailwindcss()],
    resolve: { dedupe: ["react", "react-dom"] },
  }),
});
