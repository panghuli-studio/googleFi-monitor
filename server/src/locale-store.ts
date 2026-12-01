import type { DB } from "./db.ts";
import type { Language, Locale, LocalePreference } from "./locale.ts";
import { getSetting, setSetting } from "./store.ts";

const PREFERENCES: readonly string[] = ["auto", "zh", "en"];
const LANGUAGES: readonly string[] = ["zh", "en"];

/**
 * The server has no browser of its own, so it keeps the language the client resolved when the preference was saved.
 * Until a client reports one it stays Chinese, which is what every message used before languages existed.
 */
export function readLocale(db: DB): Locale {
  const preference = getSetting(db, "locale_preference");
  const language = getSetting(db, "locale_language");
  return {
    preference: preference && PREFERENCES.includes(preference) ? preference as LocalePreference : "auto",
    language: language && LANGUAGES.includes(language) ? language as Language : "zh",
  };
}

export function writeLocale(db: DB, locale: Locale) {
  setSetting(db, "locale_preference", locale.preference);
  setSetting(db, "locale_language", locale.language);
}

