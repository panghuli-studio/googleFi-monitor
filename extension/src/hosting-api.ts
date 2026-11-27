import { Hono } from "hono";
import { buildState } from "../../server/src/api-core.ts";
import type { BrowserMonitor } from "./service.ts";

export function createHostingApi(svc: BrowserMonitor) {
  const app = new Hono();
  app.get("/api/state", (c) => c.json({ ...buildState(svc), environment: svc.environment, hosting: svc.hosting.state() }));
  app.put("/api/browser/hosting", async (c) => {
    const body = await c.req.json().catch(() => null) as { enabled?: unknown } | null;
    if (typeof body?.enabled !== "boolean") return c.json({ error: "托管开关必须是布尔值" }, 400);
    try {
      const state = await svc.exclusive(() => svc.hosting.setEnabled(body.enabled as boolean));
      return c.json(state);
    } catch (error) { return c.json({ error: error instanceof Error ? error.message : "无法切换托管" }, 400); }
    finally { await svc.schedule(); }
  });
  app.use("/api/*", async (c, next) => {
    if (!svc.hosting.enabled()) return next();
    if (c.req.path === "/api/collect" || c.req.path === "/api/browser/detect") {
      try { const data = await svc.hosting.sync(); return c.json({ ok: true, cards: data.cards.length }); }
      catch { return c.json({ error: svc.hosting.state().error ?? "无法同步托管数据" }, 503); }
    }
    if (c.req.path === "/api/events") return c.json([]);
    if (c.req.method !== "GET") return c.json({ error: "托管中，请在网页版管理账号、卡片和告警；关闭托管后可恢复本机设置" }, 409);
    return next();
  });
  return app;
}
