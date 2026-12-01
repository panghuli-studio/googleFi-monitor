import { GrammyError } from "grammy";
import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { get, set } from "idb-keyval";
import { buildState, createApi, type LoginController } from "../../server/src/api-core.ts";
import { getSetting, primaryAccount } from "../../server/src/store.ts";
import { openPortableDb } from "../src/database.ts";
import { createHostingApi } from "../src/hosting-api.ts";
import { environmentDatabaseKey } from "../src/environment-storage.ts";
import { buildEnvironment } from "../src/environment.ts";
import { BAD_ADDRESS, relayOrigin } from "../src/telegram-relay.ts";
import { BrowserMonitor } from "../src/service.ts";
import { LoginFlow } from "../src/login-flow.ts";

/** Toolbar badge: how many cards need attention (warning, limit reached, unavailable) plus open alerts. */
async function updateBadge(svc: BrowserMonitor) {
  const hosted = svc.hosting.state();
  if (hosted.enabled) {
    const count = hosted.snapshot?.cards.filter((c) => c.stale || (c.usageBytes !== null && c.alertsEnabled && c.usageBytes / (c.limitGb * 1024 ** 3) * 100 >= c.warningPercent)).length ?? 0;
    await browser.action.setBadgeText({ text: hosted.error ? "!" : count ? String(count) : "" });
    if (count || hosted.error) await browser.action.setBadgeBackgroundColor({ color: "#d97706" });
    return;
  }
  const state = buildState(svc);
  const count = state.cards.filter((c) => c.status === "warning" || c.status === "action" || c.status === "unavailable").length + state.incidents.length;
  await browser.action.setBadgeText({ text: count ? String(count) : "" });
  if (count) await browser.action.setBadgeBackgroundColor({ color: state.cards.some((c) => c.status === "action") || state.incidents.length ? "#dc2626" : "#d97706" });
}

async function initialize() {
  const bytes = await get<Uint8Array>(environmentDatabaseKey(buildEnvironment.environment));
  for (const alarm of await browser.alarms.getAll()) if (alarm.name === "monitor:collect" || alarm.name.startsWith("monitor:collect:")) await browser.alarms.clear(alarm.name);
  const db = await openPortableDb(bytes, { locateFile: () => `${browser.runtime.getURL("/")}sql-wasm.wasm` });
  const svc = new BrowserMonitor(db, {
    persist: () => set(environmentDatabaseKey(buildEnvironment.environment), db.export()),
    async alarm(name, periodInMinutes, delayInMinutes = periodInMinutes) {
      const existing = await browser.alarms.get(name);
      const deadline = Date.now() + delayInMinutes * 60_000;
      if (!existing || existing.periodInMinutes !== periodInMinutes || (name.startsWith("monitor:collect:") && Math.abs(existing.scheduledTime - deadline) > 60_000)) await browser.alarms.create(name, { periodInMinutes, delayInMinutes });
    },
    async clearAlarm(name) { await browser.alarms.clear(name); },
    async notify(id, title, message) {
      await browser.notifications.create(id, { type: "basic", iconUrl: browser.runtime.getURL("/icon/128.png"), title, message });
    },
    async openFi(authuser) { await browser.tabs.create({ url: `https://fi.google.com/account?authuser=${authuser}` }); },
  }, { environment: buildEnvironment });
  const login: LoginController = {
    current: () => null,
    async start() { throw new Error("请直接在本机浏览器中登录 Google Fi"); },
    async finish() { await svc.useAccount(svc.authuser()); },
    async cancel() {},
  };
  const flow = new LoginFlow(svc, {
    open: (url) => browser.tabs.create({ url, active: true }),
    async returnTo(tabId) {
      if (tabId !== null) {
        try {
          const tab = await browser.tabs.update(tabId, { active: true });
          if (!tab) throw new Error("设置页已关闭");
          if (tab.windowId !== undefined) await browser.windows.update(tab.windowId, { focused: true });
          return;
        } catch { /* The original settings tab may have been closed during sign-in. */ }
      }
      await browser.runtime.openOptionsPage();
    },
  });
  const app = createHostingApi(svc);
  app.post("/api/browser/poll", async (c) => {
    try { await svc.pollNow(); return c.json({ telegramError: getSetting(db, "telegram_error") }); }
    catch (error) { const message = getSetting(db, "telegram_error"); return c.json({ error: message, telegramError: message }, error instanceof GrammyError && error.error_code === 409 ? 409 : 503); }
  });
  app.post("/api/browser/hosting/pair", async (c) => {
    try {
      const { url } = await c.req.json<{ url: string }>();
      const request = await svc.connection.startDevicePair(url);
      await browser.tabs.create({ url: request.verificationUrl, active: true });
      return c.json(request);
    } catch (error) { return c.json({ error: error instanceof TypeError ? "连不上这个地址" : error instanceof Error ? error.message : "无法发起连接" }, 400); }
  });
  app.get("/api/browser/hosting/pair", async (c) => {
    try {
      const result = await svc.connection.pollDevicePair();
      if (result.status === "approved") {
        await svc.exclusive(() => svc.hosting.setEnabled(true));
        await svc.schedule();
      }
      return c.json(result);
    } catch (error) { return c.json({ error: error instanceof TypeError ? "连不上这个地址" : error instanceof Error ? error.message : "无法完成连接" }, 400); }
  });
  app.delete("/api/browser/hosting/pair", async (c) => { await svc.connection.cancelDevicePair(); return c.json({ ok: true }); });
  app.get("/api/browser/status", (c) => c.json({ authuser: svc.authuser(), telegramError: getSetting(db, "telegram_error"), pending: Boolean(flow.pending()), loginError: getSetting(db, "browser_login_error"), loginOk: primaryAccount(db)?.loginOk === true }));
  app.post("/api/browser/detect", async (c) => {
    const tabs = await browser.tabs.query({ url: "https://fi.google.com/account*" });
    try {
      return c.json(await flow.detect(tabs.flatMap((tab) => tab.url ? [tab.url] : [])));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "无法校验 Google Fi 登录状态" }, 503);
    }
  });
  app.post("/api/browser/login", async (c) => {
    const { returnTabId } = await c.req.json<{ returnTabId?: number }>();
    await flow.begin(Number.isInteger(returnTabId) ? returnTabId! : null);
    const pending = flow.pending();
    if (pending) {
      const tab = await browser.tabs.get(pending.fiTabId);
      if (tab.status === "complete" && tab.url) await flow.updated(pending.fiTabId, tab.url);
    }
    return c.json({ ok: true });
  });
  app.put("/api/browser/account", async (c) => {
    try {
      const { authuser } = await c.req.json<{ authuser: number }>();
      return c.json(await svc.useAccount(authuser));
    } catch (err) { return c.json({ error: err instanceof Error ? err.message : "无法验证 Google Fi 登录状态" }, 400); }
  });
  app.post("/api/browser/open", async (c) => {
    const { authuser } = await c.req.json<{ authuser?: number }>();
    if (authuser !== undefined && (!Number.isInteger(authuser) || authuser < 0 || authuser > 99)) return c.json({ error: "账号序号无效" }, 400);
    await svc.host.openFi(authuser ?? svc.authuser());
    return c.json({ ok: true });
  });
  app.route("/", createApi(svc, login, { contentType: "text/plain", async render() { return ""; } }));
  await svc.schedule();
  await svc.host.persist();
  return { svc, app, flow };
}

export default defineBackground(() => {
  const ready = initialize();
  browser.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== "monitor:request") return false;
    if (sender.id !== browser.runtime.id || !sender.url?.startsWith(browser.runtime.getURL("/"))) {
      reply({ status: 403, data: { error: "请求来源无权访问本机监控数据" } });
      return false;
    }
    let permission: Promise<boolean> | undefined;
    if (message.path === "/api/browser/hosting/pair" && message.method === "POST") {
      // Chrome only grants a permission requested synchronously within the click that sent this message.
      let server: URL;
      try { server = new URL(relayOrigin((message.body as { url: string }).url)); }
      catch { reply({ status: 400, data: { error: BAD_ADDRESS } }); return false; }
      // Match patterns carry no port.
      permission = browser.permissions.request({ origins: [`${server.protocol}//${server.hostname}/*`] });
    }
    void (async () => {
      try {
        if (permission && !await permission) { reply({ status: 403, data: { error: "需要允许访问这个地址才能连接" } }); return; }
        const { svc, app } = await ready;
        if (typeof message.path !== "string" || !message.path.startsWith("/api/")) throw new Error("invalid API path");
        if (message.path === "/api/state") void svc.syncTelegram();
        const response = await app.request(message.path, {
          method: message.method ?? "GET",
          headers: { "content-type": "application/json" },
          body: message.path === "/api/browser/login" ? JSON.stringify({ returnTabId: sender.tab?.id }) : message.body === undefined ? undefined : JSON.stringify(message.body),
        });
        await svc.host.persist();
        reply({ status: response.status, data: await response.json() });
      } catch (err) { reply({ status: 500, data: { error: err instanceof Error ? err.message : "本机监控服务不可用" } }); }
    })();
    return true;
  });
  browser.runtime.onStartup.addListener(async () => { await (await ready).svc.schedule(); });
  browser.runtime.onInstalled.addListener(async () => { await (await ready).svc.schedule(); });
  browser.tabs.onUpdated.addListener(async (tabId, change, tab) => {
    if (change.status !== "complete" || !tab.url) return;
    await (await ready).flow.updated(tabId, tab.url);
  });
  browser.alarms.onAlarm.addListener(async ({ name }) => {
    const { svc } = await ready;
    if (name === "monitor:collect") await svc.collectAutomatic();
    if (name.startsWith("monitor:collect:")) await svc.collectAutomatic(decodeURIComponent(name.slice("monitor:collect:".length)));
    if (name === "monitor:maintenance") await svc.maintain();
    if (name === "monitor:telegram") { try { await svc.pollNow(); } catch { /* pollNow persists an actionable Telegram error for the UI. */ } }
    await updateBadge(svc);
  });
});
