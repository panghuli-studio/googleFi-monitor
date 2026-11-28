import { serveStatic } from "@hono/node-server/serve-static";
import { createApi, type ApiService, type Metrics, type LoginController } from "./api-core.ts";
import { hostingEnabled, setHostingEnabled } from "./hosting.ts";
import { createRelayApi, issueRelayPairing } from "./relay.ts";
export { buildState, type CardStatus, type LoginController } from "./api-core.ts";

// 静态导出只生成 privacy.html，商店要求的隐私政策网址是无后缀的 /privacy。
export const serveWeb = (root: string) => serveStatic({ root, rewriteRequestPath: (path) => /^\/privacy\/?$/.test(path) ? "/privacy.html" : path });

export function createApp(svc: ApiService, login: LoginController, metrics: Metrics, staticRoot: string, opts: { ops?: boolean } = {}) {
  const app = createApi(svc, login, metrics, opts);
  app.post("/api/telegram/relay/pairing", (c) => {
    const origin = c.req.header("origin");
    if (!origin || !/^https?:\/\//.test(origin) || new URL(origin).host !== c.req.header("host")) return c.json({ error: "请在后台管理页面生成配对码" }, 403);
    try { return c.json(issueRelayPairing(svc.db)); }
    catch { return c.json({ error: "请先在后台设置 Telegram 机器人" }, 409); }
  });
  app.get("/api/telegram/relay/clients", (c) => c.json(svc.db.prepare("SELECT id, name, last_synced_at AS lastSyncedAt FROM relay_clients ORDER BY name, id").all()));
  app.delete("/api/telegram/relay/clients/:id", (c) => {
    const origin = c.req.header("origin");
    if (!origin || !/^https?:\/\//.test(origin) || new URL(origin).host !== c.req.header("host")) return c.json({ error: "请在后台管理页面解除配对" }, 403);
    svc.db.prepare("DELETE FROM relay_clients WHERE id = ?").run(c.req.param("id"));
    void svc.bot.syncCommands();
    return c.json({ ok: true });
  });
  app.get("/api/hosting", (c) => c.json({ enabled: hostingEnabled(svc.db) }));
  app.put("/api/hosting", async (c) => {
    const body = await c.req.json().catch(() => null) as { enabled?: unknown } | null;
    if (typeof body?.enabled !== "boolean") return c.json({ error: "enabled 必须是布尔值" }, 400);
    setHostingEnabled(svc.db, body.enabled);
    return c.json({ enabled: body.enabled });
  });
  app.route("/relay", createRelayApi(svc.db, () => svc.bot.syncCommands()));
  app.use("/*", serveWeb(staticRoot));
  return app;
}
