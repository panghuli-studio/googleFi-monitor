import { request } from "playwright";
import { RealFiClient } from "./fi-disconnect.ts";
import type { StorageState } from "./storage-state.ts";

export function createServerFiClient(storageState: () => StorageState | null): RealFiClient {
  return new RealFiClient(async (action) => {
    const state = storageState();
    if (!state) throw new Error("尚未登录 Google");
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
