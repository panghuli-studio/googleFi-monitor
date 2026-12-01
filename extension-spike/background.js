import { parseAccountHtml, LoginRequiredError } from "./parser.js";

const ALARM = "collect";
const KEEP = 200;

async function collect(trigger) {
  const startedAt = Date.now();
  const run = { startedAt, trigger };
  let html = "";
  try {
    // Signed out, this redirects to accounts.google.com, which the extension has no permission for, so follow fails with Failed to fetch
    const { authuser = 0 } = await chrome.storage.local.get("authuser");
    run.authuser = authuser;
    const res = await fetch(`https://fi.google.com/account?authuser=${authuser}`, { credentials: "include", redirect: "manual" });
    run.status = res.status;
    run.finalUrl = res.url;
    if (res.type === "opaqueredirect") throw new LoginRequiredError();
    html = await res.text();
    await chrome.storage.local.set({ lastHtml: html, lastHtmlAt: Date.now() });
    run.htmlBytes = html.length;
    const account = parseAccountHtml(html, res.url);
    run.ok = true;
    run.cycleStart = account.cycleStart;
    run.cycleEnd = account.cycleEnd;
    // Keep only the suffix so full device identifiers never reach storage
    run.cards = account.cards.map((c) => ({
      id: c.fiDeviceId.slice(-4),
      role: c.role,
      usageBytes: c.usageBytes,
      displayText: c.displayText,
    }));
  } catch (e) {
    run.ok = false;
    run.error = `${e?.name ?? "Error"}: ${e?.message ?? e}`;
  }
  run.durationMs = Date.now() - startedAt;
  const { runs = [] } = await chrome.storage.local.get("runs");
  runs.push(run);
  await chrome.storage.local.set({ runs: runs.slice(-KEEP) });
  return run;
}

async function ensureAlarm() {
  const { periodMinutes = 1 } = await chrome.storage.local.get("periodMinutes");
  const existing = await chrome.alarms.get(ALARM);
  if (!existing || existing.periodInMinutes !== periodMinutes) {
    await chrome.alarms.create(ALARM, { periodInMinutes: periodMinutes, delayInMinutes: periodMinutes });
  }
}

chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.runtime.onStartup.addListener(ensureAlarm);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === ALARM) collect("alarm");
});
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg === "collect") collect("manual").then(reply);
  else if (msg?.setAuthuser !== undefined) {
    chrome.storage.local.set({ authuser: msg.setAuthuser }).then(() => reply(true));
  } else if (msg?.setPeriod) {
    chrome.storage.local.set({ periodMinutes: msg.setPeriod }).then(ensureAlarm).then(() => reply(true));
  } else return false;
  return true;
});
