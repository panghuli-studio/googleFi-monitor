import { Hono } from "hono";
import { buildState } from "../../server/src/api-core.ts";
import { errorMessage, languageOf, render, tr } from "../../server/src/i18n.ts";
import { parseLocale } from "../../server/src/locale.ts";
import { writeLocale } from "../../server/src/locale-store.ts";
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
  // The language stays editable while hosting: it is a preference of this browser, and the server is told about it.
  app.put("/api/locale", async (c, next) => {
    if (!svc.hosting.enabled()) return next();
    const locale = parseLocale(await c.req.json().catch(() => null));
    if (!locale) return c.json({ error: tr(svc.db, "error.badLocale") }, 400);
    writeLocale(svc.db, locale);
    await svc.hosting.pushLocale();
    return c.json(locale);
  });
  app.use("/api/*", async (c, next) => {
    if (!svc.hosting.enabled()) return next();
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
