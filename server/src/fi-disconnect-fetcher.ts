import { request } from "playwright";
import { LocalizedError, msg } from "./i18n.ts";
import { RealFiClient } from "./fi-disconnect.ts";
import type { StorageState } from "./storage-state.ts";

export function createServerFiClient(storageState: (accountId: string) => StorageState | null): RealFiClient {
  return new RealFiClient(async (action, target) => {
    const state = storageState(target.accountId);
    if (!state) throw new LocalizedError("zh", msg("readiness.notSignedIn"));
    const context = await request.newContext({ storageState: state, timeout: 30_000 });
    try {
      const response = await context.post(action.url, {
        headers: { "Content-Type": "application/json", "X-Fi-PageToken": action.pageToken },
        data: action.body,
        maxRedirects: 0,
        maxRetries: 0,
      });
      return { status: response.status() };
    } finally { await context.dispose(); }
  });
}
