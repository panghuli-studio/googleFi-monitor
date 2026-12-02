import i18next from "i18next"
import { useEffect, useSyncExternalStore } from "react"
import { initReactI18next } from "react-i18next"

import type { Language, Locale, LocalePreference } from "../../../server/src/locale"
import { api } from "@/lib/api"
import en from "@/locales/en"
import zh from "@/locales/zh"

export type { Language, Locale, LocalePreference }
// Extension code imports i18next and react-i18next through here, so it shares the instance bundled with web/src.
export { useTranslation } from "react-i18next"
export { i18next as i18n }


declare module "i18next" {
  interface CustomTypeOptions { resources: { translation: typeof zh } }
}

// Same rule as resolveLanguage in server/src/locale.ts; the web build cannot import server runtime code.
export function resolveLanguage(preference: LocalePreference, uiLanguage: string | null | undefined): Language {
  if (preference !== "auto") return preference
  return /^zh(\b|-|_|$)/i.test(uiLanguage ?? "") ? "zh" : "en"
}

// Static export renders Chinese at build time, so the instance starts in Chinese and the page switches after hydration.
void i18next.use(initReactI18next).init({
  resources: { zh: { translation: zh }, en: { translation: en } },
  lng: "zh",
  fallbackLng: "zh",
  interpolation: { escapeValue: false },
  initAsync: false,
})

// A per-browser copy of the saved choice, so a page can render in the right language before the API answers.
const CACHE_KEY = "googlefi-locale"
let preference: LocalePreference = "auto"
const listeners = new Set<() => void>()

function cached(): LocalePreference {
  try {
    const value = localStorage.getItem(CACHE_KEY)
    return value === "zh" || value === "en" ? value : "auto"
  } catch {
    return "auto"
  }
}

function browserLanguage() {
  return typeof navigator === "undefined" ? undefined : navigator.language
}

/** Applies a preference to this page and its cache; returns what the server should store. */
export function applyLanguage(next: LocalePreference): Locale {
  preference = next
  try {
    if (next === "auto") localStorage.removeItem(CACHE_KEY)
    else localStorage.setItem(CACHE_KEY, next)
  } catch { /* Private windows may refuse storage; the choice still applies to this page. */ }
  const language = resolveLanguage(next, browserLanguage())
  void i18next.changeLanguage(language)
  if (typeof document !== "undefined") document.documentElement.lang = language === "en" ? "en" : "zh-CN"
  listeners.forEach((listener) => listener())
  return { preference: next, language }
}

export function applyCachedLanguage() {
  return applyLanguage(cached())
}

export function useLanguagePreference() {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    () => preference,
    () => "auto" as const,
  )
}

/** Switches this page at once, then saves the choice where Telegram messages are rendered. */
export async function chooseLanguage(next: LocalePreference) {
  const locale = applyLanguage(next)
  await api<Locale>("/api/locale", { method: "PUT", body: locale })
}

/**
 * The saved choice is the source of truth: adopt it when it differs from this browser's cache.
 * With "auto" the server only knows the language some browser resolved, so report ours when it differs;
 * Telegram messages then follow the browser that was opened last.
 */
export function useSavedLocale(saved: Locale | undefined) {
  const savedPreference = saved?.preference
  const savedLanguage = saved?.language
  useEffect(() => {
    if (!savedPreference || !savedLanguage) return
    const local = applyLanguage(savedPreference)
    // Best effort: a report that fails is simply made again on the next load.
    if (savedPreference === "auto" && local.language !== savedLanguage) void api("/api/locale", { method: "PUT", body: local }).catch(() => {})
  }, [savedPreference, savedLanguage])
}

/**
 * Telegram messages show collection times in the zone the server saved, since the bot cannot learn a chat's zone.
 * Like the language, report this browser's zone when it differs; messages then follow the browser opened last.
 */
export function useSavedTimeZone(saved: string | undefined) {
  useEffect(() => {
    if (!saved) return
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone
    // Best effort: a report that fails is simply made again on the next load.
    if (local && local !== saved) void api("/api/time-zone", { method: "PUT", body: { timeZone: local } }).catch(() => {})
  }, [saved])
}
