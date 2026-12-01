import { firefox } from "playwright";
import { LocalizedError, msg } from "./i18n.ts";
import type { StorageState } from "./storage-state.ts";
export { parseStorageState, type StorageState } from "./storage-state.ts";

export const ACCOUNT_URL = "https://fi.google.com/account";

export interface FetchResult {
  html: string;
  finalUrl: string;
  status: number;
  storageState: StorageState;
}

/**
 * Loads the account page once with a headless Firefox. Only the top-level document is allowed;
 * every sub-request is aborted so no page script runs and nothing else is sent to Google.
 * `authuser` picks one of the Google accounts signed in to the same browser; without it Google uses the default.
 */
export async function fetchAccountPage(storageState: StorageState, timeoutMs: number, authuser?: number): Promise<FetchResult> {
  const browser = await firefox.launch({ headless: true, timeout: timeoutMs });
  try {
    const context = await browser.newContext({ storageState, locale: "en-US", timezoneId: "America/Los_Angeles" });
    const page = await context.newPage();
    await page.route("**/*", (route) => {
      const req = route.request();
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) return route.continue();
      return route.abort();
    });
    const resp = await page.goto(authuser === undefined ? ACCOUNT_URL : `${ACCOUNT_URL}?authuser=${authuser}`, { waitUntil: "commit", timeout: timeoutMs });
    if (!resp) throw new LocalizedError("zh", msg("error.accountPageNoResponse"));
    const html = await resp.text();
    return { html, finalUrl: resp.url(), status: resp.status(), storageState: await context.storageState() };
  } finally {
    await browser.close();
  }
}
