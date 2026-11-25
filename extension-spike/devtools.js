import { captureFiResponse } from "./network-capture.js";

chrome.devtools.network.onRequestFinished.addListener(async (request) => {
  await captureFiResponse(request, chrome.storage.local);
});
