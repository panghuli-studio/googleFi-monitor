/** `#/faq` is the FAQ page and `#/faq/<entry>` also opens that entry; other hashes return null. */
export function faqEntryFromHash(hash: string): string | null {
  const m = /^#?\/faq(?:\/([\w-]+))?\/?$/.exec(hash)
  return m ? (m[1] ?? "") : null
}

export const isFaqHash = (hash: string) => faqEntryFromHash(hash) !== null
