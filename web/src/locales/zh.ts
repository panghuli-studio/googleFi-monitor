// Chinese UI copy. Every key here must exist in en.ts; the Messages type enforces it at type-check time.
const zh = {
  language: {
    label: "语言",
    auto: "跟随浏览器",
    // Language names are written in their own language in both catalogs so people can find theirs from either UI.
    zh: "中文",
    en: "English",
  },
  // Shown next to the version only in test builds; production shows the version alone.
  environment: {
    test: "测试环境",
  },
  // Icon tips move here from lib/tips.ts; until they all have, tipText falls back to tips.ts for the rest.
  tips: {
    lang_auto: "语言：跟随浏览器",
    lang_zh: "语言：中文",
    lang_en: "语言：English",
  },
}

type Catalog<T> = { [K in keyof T]: T[K] extends string ? string : Catalog<T[K]> }
export type Messages = Catalog<typeof zh>

export default zh
