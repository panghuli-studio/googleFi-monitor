// Chinese UI copy. Every key here must exist in en.ts; the Messages type enforces it at type-check time.
const zh = {
  language: {
    label: "语言",
    auto: "跟随浏览器",
    // Language names are written in their own language in both catalogs so people can find theirs from either UI.
    zh: "中文",
    en: "English",
  },
}

type Catalog<T> = { [K in keyof T]: T[K] extends string ? string : Catalog<T[K]> }
export type Messages = Catalog<typeof zh>

export default zh
