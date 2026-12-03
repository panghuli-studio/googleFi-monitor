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
    // The shared <Toaster> under ../web would otherwise load web/node_modules/sonner while extension code calls
    // toast() from the root copy: two stores, and toasts raised by the extension never show.
    sonner: resolve(import.meta.dirname, "../web/node_modules/sonner"),
  },
  manifest: ({ mode }) => ({
    // Name and description come from public/_locales; Chrome picks the browser's language and falls back to English.
    default_locale: "en",
    name: profileFor(mode).environment === "test" ? "__MSG_extNameTest__" : "__MSG_extName__",
    description: "__MSG_extDescription__",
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
