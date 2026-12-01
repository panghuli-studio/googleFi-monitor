import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

const profiles = { production: { environment: "production", label: "生产环境" }, test: { environment: "test", label: "测试环境" } } as const;
const profileFor = (mode: string) => {
  if (!["production", "testing", "development"].includes(mode)) throw new Error("extension build mode must be production, testing or development");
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
    "@/locales": resolve(import.meta.dirname, "../web/src/locales"),
  },
  manifest: ({ mode }) => ({
    name: profileFor(mode).environment === "test" ? "Usage Monitor for Google Fi™（测试）" : "Usage Monitor for Google Fi™",
    description: "监控 Google Fi 用量，可连接你自己的服务器，管理联系人和 Telegram 告警。",
    minimum_chrome_version: "144",
    permissions: ["alarms", "notifications"],
    host_permissions: ["https://fi.google.com/*", "https://api.telegram.org/*"],
    // The user types their own server address; only that origin is requested at runtime.
    optional_host_permissions: ["https://*/*", "http://*/*"],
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
    define: { __BUILD_ENVIRONMENT__: JSON.stringify(profileFor(mode)) },
    plugins: [tailwindcss()],
    resolve: { dedupe: ["react", "react-dom"] },
  }),
});
