import type { DB } from "./db.ts";
import { getSetting, setSetting } from "./store.ts";

export type LocalePreference = "auto" | "zh" | "en";
export type Language = "zh" | "en";
export interface Locale { preference: LocalePreference; language: Language }

const PREFERENCES: readonly string[] = ["auto", "zh", "en"];
const LANGUAGES: readonly string[] = ["zh", "en"];

/** "auto" follows the browser: any zh* UI language gets Chinese, everything else English. */
export function resolveLanguage(preference: LocalePreference, uiLanguage: string | null | undefined): Language {
  if (preference !== "auto") return preference;
  return /^zh(\b|-|_|$)/i.test(uiLanguage ?? "") ? "zh" : "en";
}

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

/** Accepts only `{ preference, language }` where language is consistent with a non-auto preference. */
export function parseLocale(body: unknown): Locale | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { preference, language, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length) return null;
  if (typeof preference !== "string" || !PREFERENCES.includes(preference)) return null;
  if (typeof language !== "string" || !LANGUAGES.includes(language)) return null;
  if (preference !== "auto" && preference !== language) return null;
  return { preference: preference as LocalePreference, language: language as Language };
}
