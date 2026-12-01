import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The extension name as Chrome shows it in one locale. Builds since the store i18n use `__MSG_…__` placeholders
 * resolved from `_locales`; older installs carry the literal name, which is returned as is.
 */
export function manifestName(dir, locale) {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const key = /^__MSG_(\w+)__$/.exec(manifest.name)?.[1];
  if (!key) return manifest.name;
  const file = join(dir, "_locales", locale ?? manifest.default_locale, "messages.json");
  if (!existsSync(file)) throw new Error(`Missing ${file} for the manifest name`);
  return JSON.parse(readFileSync(file, "utf8"))[key].message;
}
