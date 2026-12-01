import i18next from "i18next";
import type { DB } from "./db.ts";
import type { Language } from "./locale.ts";
import { readLocale } from "./locale-store.ts";
import en from "./locales/en.ts";
import zh from "./locales/zh.ts";

/**
 * A message kept as data so it can be rendered later in whatever language is saved then.
 * Params may nest other messages (an incident detail inside a Telegram alert, for example).
 */
export interface Message { code: string; params?: Params }
/** Dates are stored as seconds and formatted when rendered, so they follow the language too. */
export type Param = string | number | Message | { fiDate: number } | { beijingTime: number };
export type Params = Record<string, Param>;

// Server, extension background and tests share this module; a dedicated instance keeps them off any global i18next.
const i18n = i18next.createInstance();
void i18n.init({
  resources: { zh: { translation: zh }, en: { translation: en } },
  lng: "zh",
  fallbackLng: false,
  interpolation: { escapeValue: false },
  initAsync: false,
  returnNull: false,
});

export const msg = (code: string, params?: Params): Message => (params ? { code, params } : { code });

export const isMessage = (value: unknown): value is Message =>
  typeof value === "object" && value !== null && typeof (value as Message).code === "string";

/** Plain strings pass through unchanged: they are user data or text stored before messages were kept as data. */
export function render(language: Language, message: Message | string): string {
  if (typeof message === "string") return message;
  const params: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(message.params ?? {})) {
    if (typeof value !== "object") params[key] = value;
    else if ("fiDate" in value) params[key] = fmtFiDate(language, value.fiDate);
    else if ("beijingTime" in value) params[key] = fmtBeijingTime(language, value.beijingTime);
    else params[key] = render(language, value);
  }
  return i18n.t(message.code, { ...params, lng: language }) as string;
}

export const hasMessage = (language: Language, code: string) => i18n.exists(code, { lng: language });

export const languageOf = (db: DB): Language => readLocale(db).language;

/** Renders a catalog entry in the language saved for this database (Chinese until a client reports one). */
export const tr = (db: DB, code: string, params?: Params) => render(languageOf(db), msg(code, params));

/** An error whose text is rendered in the saved language; `message` stays readable for logs and existing handlers. */
export class LocalizedError extends Error {
  readonly detail: Message;
  constructor(language: Language, detail: Message) {
    super(render(language, detail));
    this.detail = detail;
  }
}

export const localizedError = (db: DB, code: string, params?: Params) => new LocalizedError(languageOf(db), msg(code, params));

/** Keeps an error's message as data when it has one (`detail`), so it can be stored and re-rendered; other errors keep their text. */
export const errorMessage = (err: unknown): Message | string => {
  const detail = (err as { detail?: unknown } | null)?.detail;
  return isMessage(detail) ? detail : err instanceof Error ? err.message : String(err);
};

const DATE: Record<Language, string> = { zh: "zh-CN", en: "en-US" };

/** Cycle dates are Google Fi's, which bills in Pacific time. */
export const fmtFiDate = (language: Language, sec: number) =>
  new Date(sec * 1000).toLocaleDateString(DATE[language], { timeZone: "America/Los_Angeles", month: "numeric", day: "numeric" });

/** Collection times are shown in Beijing time, which every message labels explicitly. */
export const fmtBeijingTime = (language: Language, sec: number) =>
  new Date(sec * 1000).toLocaleString(DATE[language], { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
