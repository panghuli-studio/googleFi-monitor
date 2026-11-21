import { firefox, type BrowserContextOptions } from "playwright";

export const ACCOUNT_URL = "https://fi.google.com/account";

export type StorageState = Exclude<BrowserContextOptions["storageState"], string | undefined>;

export interface FetchResult {
  html: string;
  finalUrl: string;
  status: number;
  storageState: StorageState;
}

/**
 * Loads the account page once with a headless Firefox. Only the top-level document is allowed;
 * every sub-request is aborted so no page script runs and nothing else is sent to Google.
 */
export async function fetchAccountPage(storageState: StorageState, timeoutMs: number): Promise<FetchResult> {
  const browser = await firefox.launch({ headless: true, timeout: timeoutMs });
  try {
    const context = await browser.newContext({ storageState, locale: "en-US", timezoneId: "America/Los_Angeles" });
    const page = await context.newPage();
    await page.route("**/*", (route) => {
      const req = route.request();
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) return route.continue();
      return route.abort();
    });
    const resp = await page.goto(ACCOUNT_URL, { waitUntil: "commit", timeout: timeoutMs });
    if (!resp) throw new Error("账户页没有响应");
    const html = await resp.text();
    return { html, finalUrl: resp.url(), status: resp.status(), storageState: await context.storageState() };
  } finally {
    await browser.close();
  }
}

export function parseStorageState(text: string): StorageState {
  const v = JSON.parse(text) as StorageState;
  if (!v || !Array.isArray(v.cookies) || !v.cookies.some((c) => /(^|\.)google\.com$/.test(c.domain.replace(/^\./, "")))) {
    throw new Error("不是有效的 Playwright storageState：没有 google.com 的 Cookie");
  }
  return { cookies: v.cookies, origins: Array.isArray(v.origins) ? v.origins : [] };
}
