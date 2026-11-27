/** `#/faq` 是常见问题页，`#/faq/<条目>` 同时展开该条目；其他哈希返回 null。 */
export function faqEntryFromHash(hash: string): string | null {
  const m = /^#?\/faq(?:\/([\w-]+))?\/?$/.exec(hash)
  return m ? (m[1] ?? "") : null
}

export const isFaqHash = (hash: string) => faqEntryFromHash(hash) !== null
