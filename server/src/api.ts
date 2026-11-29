import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import type { Auth } from "./auth.ts";
import { mountDevicePairing } from "./device-pair.ts";
import { createApi, type ApiService, type Metrics, type LoginController } from "./api-core.ts";
import { hostingEnabled, setHostingEnabled } from "./hosting.ts";
import { createRelayApi, issueRelayPairing } from "./relay.ts";
export { buildState, type CardStatus, type LoginController } from "./api-core.ts";

// 静态导出只生成 privacy.html，商店要求的隐私政策网址是无后缀的 /privacy。
export const serveWeb = (root: string) => serveStatic({ root, rewriteRequestPath: (path) => /^\/privacy\/?$/.test(path) ? "/privacy.html" : path });

export function createApp(svc: ApiService, login: LoginController, metrics: Metrics, staticRoot: string, opts: { ops?: boolean; auth?: Auth } = {}) {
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
  if (opts.auth) mountDevicePairing(app, svc.db, opts.auth, () => svc.bot.syncCommands());
  app.route("/relay", createRelayApi(svc.db, () => svc.bot.syncCommands()));
  app.use("/*", serveWeb(staticRoot));
  return opts.auth ? protect(app, opts.auth) : app;
}

// Behind a reverse proxy every client shares one address, so the sign-in rate limit becomes global.
const clientIp = (c: Context) => (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress ?? "127.0.0.1";

/** `/relay/*` keeps its own pairing credentials and `/healthz` stays open for probes. */
function protect(app: Hono, auth: Auth) {
  const outer = new Hono();
  const sameOrigin = (c: Context) => c.req.header("origin") === auth.origin;
  const crossSite = { error: `跨站请求被拒绝；请用 PUBLIC_URL 配置的地址访问：${auth.origin}` };
  outer.get("/auth/status", async (c) => c.json(await auth.status(c.req.raw.headers)));
  outer.post("/auth/setup", async (c) => {
    if (!sameOrigin(c)) return c.json(crossSite, 403);
    const body = await c.req.json().catch(() => null) as { code?: unknown; password?: unknown } | null;
    const result = await auth.setup(body?.code, body?.password);
    return result.ok ? c.json({ ok: true }) : c.json({ error: result.error }, result.status);
  });
  outer.post("/auth/login", async (c) => {
    if (!sameOrigin(c)) return c.json(crossSite, 403);
    const body = await c.req.json().catch(() => null) as { password?: unknown } | null;
    if (typeof body?.password !== "string") return c.json({ error: "请输入密码" }, 400);
    return auth.login(c.req.raw, body.password, clientIp(c));
  });
  outer.post("/api/auth/sign-out", (c) => auth.signOut(c.req.raw, clientIp(c)));
  outer.all("/api/auth/*", (c) => c.json({ error: "此登录方式不可用" }, 404));
  const guard = async (c: Context, next: () => Promise<void>) => {
    if (c.req.path.startsWith("/api/auth/")) return next();
    const session = await auth.session(c.req.raw.headers);
    if (!session) return c.json({ error: "请先登录" }, 401);
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && !sameOrigin(c)) return c.json(crossSite, 403);
    await next();
    for (const cookie of session.setCookies) c.header("set-cookie", cookie, { append: true });
  };
  outer.use("/api/*", guard);
  outer.use("/metrics", guard);
  outer.route("/", app);
  return outer;
}
