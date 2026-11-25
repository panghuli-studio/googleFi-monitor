import type { BrowserContextOptions } from "playwright";

export type StorageState = Exclude<BrowserContextOptions["storageState"], string | undefined>;


export function parseStorageState(text: string): StorageState {
  const v = JSON.parse(text) as StorageState;
  if (!v || !Array.isArray(v.cookies) || !v.cookies.some((c) => /(^|\.)google\.com$/.test(c.domain.replace(/^\./, "")))) {
    throw new Error("不是有效的 Playwright storageState：没有 google.com 的 Cookie");
  }
  return { cookies: v.cookies, origins: Array.isArray(v.origins) ? v.origins : [] };
}
