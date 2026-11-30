/* global chrome */
import { URL } from "node:url";

// Extension pages check the Google Fi session as soon as they load. Tests that open one before seeding data
// must keep that check off the real network and let it finish, or it writes the old database back over the seed.
export const cutOffFi = (worker) => worker.evaluate(() => {
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => new URL(String(input)).protocol === "chrome-extension:"
    ? original(input, init)
    : Promise.reject(new TypeError("offline in tests"));
});

export const settleFiCheck = (page) => page.evaluate(() => chrome.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/detect", method: "POST" }));
