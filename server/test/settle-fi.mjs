/* global chrome */
import { URL } from "node:url";

// Extension pages check the Google Fi session on load; isolated tests must not probe real signed-in accounts.
export const cutOffFi = (worker) => worker.evaluate(() => {
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => new URL(String(input)).protocol === "chrome-extension:"
    ? original(input, init)
    : Promise.reject(new TypeError("offline in tests"));
});

export const settleFiCheck = (page) => page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/detect", method: "POST" }));
