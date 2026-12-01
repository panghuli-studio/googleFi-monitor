import type { BrowserContextOptions } from "playwright";
import { LocalizedError, msg } from "./i18n.ts";

export type StorageState = Exclude<BrowserContextOptions["storageState"], string | undefined>;


export function parseStorageState(text: string): StorageState {
  const v = JSON.parse(text) as StorageState;
  if (!v || !Array.isArray(v.cookies) || !v.cookies.some((c) => /(^|\.)google\.com$/.test(c.domain.replace(/^\./, "")))) {
    throw new LocalizedError("zh", msg("error.storageState"));
  }
  return { cookies: v.cookies, origins: Array.isArray(v.origins) ? v.origins : [] };
}
