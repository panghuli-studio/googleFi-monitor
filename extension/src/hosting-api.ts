import { Hono } from "hono";
import { buildState } from "../../server/src/api-core.ts";
import { errorMessage, languageOf, render, tr } from "../../server/src/i18n.ts";
import { parseLocale } from "../../server/src/locale.ts";
import { writeLocale } from "../../server/src/locale-store.ts";
import { parseTimeZone, writeTimeZone } from "../../server/src/time-zone.ts";
import type { HostedContactsData, HostedEvent } from "../../server/src/hosting-protocol.ts";
import { RelayHttpError } from "./telegram-relay.ts";
import type { BrowserMonitor } from "./service.ts";

export function createHostingApi(svc: BrowserMonitor) {
  const app = new Hono();
  app.get("/api/state", (c) => c.json({ ...buildState(svc), environment: svc.environment, hosting: svc.hosting.state() }));
  app.put("/api/browser/hosting", async (c) => {
    const body = await c.req.json().catch(() => null) as { enabled?: unknown } | null;
    if (typeof body?.enabled !== "boolean") return c.json({ error: tr(svc.db, "extension.hostingBoolean") }, 400);
    try {
      const state = await svc.exclusive(() => svc.hosting.setEnabled(body.enabled as boolean));
      return c.json(state);
    } catch (error) { return c.json({ error: error instanceof Error ? render(languageOf(svc.db), errorMessage(error)) : tr(svc.db, "extension.hostingSwitchFailed") }, 400); }
    finally { await svc.schedule(); }
  });
  app.put("/api/browser/hosting/auto-sync", async (c) => {
    const body = await c.req.json().catch(() => null) as { enabled?: unknown } | null;
    if (typeof body?.enabled !== "boolean") return c.json({ error: tr(svc.db, "extension.hostingBoolean") }, 400);
    await svc.hosting.setAutoSync(body.enabled);
    if (body.enabled && svc.hosting.enabled()) try { await svc.exclusive(() => svc.hosting.sync()); } catch { /* The saved error is shown next to the switch. */ }
    return c.json(svc.hosting.state());
  });
  // The language stays editable while hosting: it is a preference of this browser, and the server is told about it.
  app.put("/api/locale", async (c, next) => {
    if (!svc.hosting.enabled()) return next();
    const locale = parseLocale(await c.req.json().catch(() => null));
    if (!locale) return c.json({ error: tr(svc.db, "error.badLocale") }, 400);
    writeLocale(svc.db, locale);
    await svc.hosting.pushLocale();
    return c.json(locale);
  });
  app.put("/api/time-zone", async (c, next) => {
    if (!svc.hosting.enabled()) return next();
    const timeZone = parseTimeZone(await c.req.json().catch(() => null));
    if (!timeZone) return c.json({ error: tr(svc.db, "error.badTimeZone") }, 400);
    writeTimeZone(svc.db, timeZone);
    await svc.hosting.pushLocale();
    return c.json({ timeZone });
  });
  app.get("/api/browser/hosting/contacts", async (c) => {
    if (!svc.hosting.enabled()) return c.json({ error: tr(svc.db, "extension.hostingReadOnly") }, 409);
    return c.json(await svc.hosting.readManagement<HostedContactsData>("contacts"));
  });
  app.get("/api/browser/hosting/events", async (c) => {
    if (!svc.hosting.enabled()) return c.json({ error: tr(svc.db, "extension.hostingReadOnly") }, 409);
    return c.json(await svc.hosting.readManagement<HostedEvent[]>("events"));
  });
  app.use("/api/*", async (c, next) => {
    const managed = /^\/api\/contacts(?:\/[A-Za-z0-9_-]{1,100}(?:\/invite)?)?$/.test(c.req.path) || c.req.path === "/api/telegram/test" || /^\/api\/cards\/[A-Za-z0-9_-]{1,100}\/(?:settings|payment)$/.test(c.req.path);
    if (!svc.hosting.enabled() || !managed || !["POST", "PUT", "DELETE"].includes(c.req.method)) return next();
    try {
      const body = await c.req.json().catch(() => undefined);
      const result = await svc.exclusive(async () => {
        if (!svc.hosting.enabled()) throw new Error(tr(svc.db, "extension.hostingReadOnly"));
        return svc.connection.call(`/relay/hosting${c.req.path.slice(4)}`, { method: c.req.method, body });
      });
      return c.json(result);
    } catch (error) {
      const status = error instanceof RelayHttpError && [400, 401, 403, 404, 409, 502].includes(error.status) ? error.status as 400 | 401 | 403 | 404 | 409 | 502 : 503;
      return c.json({ error: error instanceof TypeError ? tr(svc.db, "extension.hostingUnreachable") : error instanceof Error ? render(languageOf(svc.db), errorMessage(error)) : tr(svc.db, "extension.syncFailed") }, status);
    }
  });
  app.use("/api/*", async (c, next) => {
    if (!svc.hosting.enabled()) return next();
    if (c.req.path === "/api/browser/hosting/pair" && ["POST", "DELETE"].includes(c.req.method)) return next();
    if (c.req.path === "/api/collect" || c.req.path === "/api/browser/detect") {
      try { return c.json(await svc.collectNow()); }
      catch { return c.json({ error: svc.hosting.state().error ?? tr(svc.db, "extension.hostingSyncFailed") }, 503); }
    }
    if (c.req.path === "/api/events") return c.json([]);
    if (c.req.method !== "GET") return c.json({ error: tr(svc.db, "extension.hostingReadOnly") }, 409);
    return next();
  });
  return app;
}
