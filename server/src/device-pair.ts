import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import type { Auth } from "./auth.ts";
import type { DB } from "./db.ts";
import { setHostingEnabled } from "./hosting.ts";
import { PairError, PairRequests } from "./platform-pair.ts";
import { createRelayApi, issueRelayPairing } from "./relay.ts";

/**
 * The extension asks for a connection, the signed-in admin compares the four-digit code on the website and approves.
 * Must be mounted before the `/relay` router, whose bearer check would otherwise reject the unauthenticated start.
 */
export function mountDevicePairing(app: Hono, db: DB, auth: Auth, onPaired: () => Promise<void>) {
  const pairs = new PairRequests();
  const fail = (c: Context, error: unknown) => {
    if (error instanceof PairError) return c.json({ error: error.message }, error.status);
    throw error;
  };
  const extensionCors = cors({ origin: (origin) => (/^chrome-extension:\/\/[a-p]{32}$/.test(origin) ? origin : null), allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["Authorization", "Content-Type"], maxAge: 600 });

  app.use("/relay/info", extensionCors);
  app.use("/relay/pair/*", extensionCors);
  app.get("/relay/info", (c) => c.json({ app: "googlefi-monitor", devicePairing: 1 }));
  app.post("/relay/pair/start", async (c) => {
    const body = await c.req.json().catch(() => null) as { label?: unknown } | null;
    try {
      const started = pairs.start(body?.label);
      return c.json({ ...started, verificationUrl: `${auth.origin}/#/pair?id=${started.id}` });
    } catch (e) { return fail(c, e); }
  });
  app.get("/relay/pair/:id", (c) => {
    try {
      const result = pairs.poll(c.req.param("id"), c.req.header("authorization")?.replace(/^Device /, "") ?? "");
      return c.json(result, result.status === "pending" ? 202 : 200);
    } catch (e) { return fail(c, e); }
  });

  // `/api/*` is already behind the admin session; the session id ties a request to the browser that read it first.
  const sessionId = async (c: Context) => (await auth.session(c.req.raw.headers))?.id ?? "";
  app.get("/api/pair/:id", async (c) => {
    try { return c.json(pairs.read(c.req.param("id")!, await sessionId(c))); }
    catch (e) { return fail(c, e); }
  });
  app.post("/api/pair/:id/:action{approve|deny}", async (c) => {
    const approve = c.req.param("action") === "approve";
    try {
      const session = await sessionId(c);
      const request = pairs.begin(c.req.param("id")!, session, await c.req.json().catch(() => null) as { code?: unknown; confirmed?: unknown } | null, approve);
      if (!approve) { pairs.deny(request); return c.json({ ok: true, status: "denied" }); }
      let code: string;
      try { code = issueRelayPairing(db).code; } catch { return c.json({ error: "请先在这台服务器上设置 Telegram 机器人" }, 409); }
      const response = await createRelayApi(db).request("/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: request.label }) });
      if (!response.ok) return c.json({ error: "无法创建插件连接，请重试" }, 409);
      // Approving a plugin is the only switch for hosting: there is no separate one on the website.
      setHostingEnabled(db, true);
      pairs.approve(request, await response.json() as { token: string; clientId: string; botUsername: string });
      void onPaired();
      return c.json({ ok: true, status: "approved" });
    } catch (e) { return fail(c, e); }
  });
}
