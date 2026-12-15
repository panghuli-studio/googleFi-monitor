import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import type { Auth } from "./auth.ts";
import { mountDevicePairing } from "./device-pair.ts";
import { buildState, createApi, type ApiService, type Metrics, type LoginController } from "./api-core.ts";
import { hostingEnabled, hostingStatus, setHostingEnabled } from "./hosting.ts";
import { tr } from "./i18n.ts";
import { createRelayApi, issueRelayPairing, type RelayOptions } from "./relay.ts";
export { buildState, type CardStatus, type LoginController } from "./api-core.ts";

// The static export only writes privacy.html; the store needs the privacy policy at /privacy without a suffix.
const serveWeb = (root: string) => serveStatic({ root, rewriteRequestPath: (path) => /^\/privacy\/?$/.test(path) ? "/privacy.html" : path });

export function createApp(svc: ApiService, login: LoginController, metrics: Metrics, staticRoot: string, opts: { ops?: boolean; auth?: Auth; telegramApi?: RelayOptions["telegramApi"] } = {}) {
  const app = createApi(svc, login, metrics, opts);
  app.post("/api/telegram/relay/pairing", (c) => {
    const origin = c.req.header("origin");
    if (!origin || !/^https?:\/\//.test(origin) || new URL(origin).host !== c.req.header("host")) return c.json({ error: tr(svc.db, "error.pairOnAdmin") }, 403);
    try { return c.json(issueRelayPairing(svc.db)); }
    catch { return c.json({ error: tr(svc.db, "error.botFirst") }, 409); }
  });
  app.get("/api/telegram/relay/clients", (c) => c.json(svc.db.prepare("SELECT id, name, last_synced_at AS lastSyncedAt FROM relay_clients ORDER BY name, id").all()));
  app.delete("/api/telegram/relay/clients/:id", (c) => {
    const origin = c.req.header("origin");
    if (!origin || !/^https?:\/\//.test(origin) || new URL(origin).host !== c.req.header("host")) return c.json({ error: tr(svc.db, "error.unpairOnAdmin") }, 403);
    svc.db.prepare("DELETE FROM relay_clients WHERE id = ?").run(c.req.param("id"));
    void svc.bot.syncCommands();
    return c.json({ ok: true });
  });
  app.get("/api/hosting", (c) => c.json({ enabled: hostingEnabled(svc.db) }));
  app.put("/api/hosting", async (c) => {
    const body = await c.req.json().catch(() => null) as { enabled?: unknown } | null;
    if (typeof body?.enabled !== "boolean") return c.json({ error: tr(svc.db, "error.enabledBoolean") }, 400);
    setHostingEnabled(svc.db, body.enabled);
    return c.json({ enabled: body.enabled });
  });
  if (opts.auth) mountDevicePairing(app, svc.db, opts.auth, () => svc.bot.syncCommands());
  app.route("/relay", createRelayApi(svc.db, {
    hostingContacts: () => {
      const state = buildState(svc);
      return { snapshot: hostingStatus(svc.db), configVersion: state.configVersion, contacts: state.contacts, telegram: { enabled: state.telegram.enabled, notify: state.telegram.notify, configured: state.telegram.configured, botUsername: state.telegram.botUsername, error: state.telegram.error } };
    },
    hostingHandler: async (path, init) => app.request(path, init),
    onClientRevoked: () => svc.bot.syncCommands(),
    onTelegramAdopted: () => { svc.tokenChanged(); void svc.bot.syncCommands(); },
    releaseBot: async () => (await svc.bot.release?.()) ?? 0,
    telegramApi: opts.telegramApi,
  }));
  app.use("/*", async (c, next) => {
    await next();
    if (c.res.headers.get("content-type")?.startsWith("text/html")) c.header("Cache-Control", "no-cache");
  });
  app.use("/*", serveWeb(staticRoot));
  const served = opts.auth ? protect(app, opts.auth, svc.db) : app;
  // Every deployment is someone's private dashboard (or the review demo). A header rather than a robots.txt
  // Disallow: crawlers must fetch a page to see noindex, and a blocked URL can still be indexed from links.
  // Not a meta tag either: site/ republishes the exported privacy.html as the public, indexable policy page.
  const root = new Hono();
  root.use("/*", async (c, next) => {
    await next();
    c.header("X-Robots-Tag", "noindex, nofollow");
  });
  root.route("/", served);
  return root;
}

// Behind a reverse proxy every client shares one address, so the sign-in rate limit becomes global.
const clientIp = (c: Context) => (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress ?? "127.0.0.1";

/** `/relay/*` keeps its own pairing credentials and `/healthz` stays open for probes. */
function protect(app: Hono, auth: Auth, db: ApiService["db"]) {
  const outer = new Hono();
  const sameOrigin = (c: Context) => c.req.header("origin") === auth.origin;
  const crossSite = () => ({ error: tr(db, "error.crossSiteOrigin", { origin: auth.origin }) });
  outer.get("/auth/status", async (c) => c.json(await auth.status(c.req.raw.headers)));
  outer.post("/auth/login", async (c) => {
    if (!sameOrigin(c)) return c.json(crossSite(), 403);
    const body = await c.req.json().catch(() => null) as { password?: unknown } | null;
    if (typeof body?.password !== "string") return c.json({ error: tr(db, "error.password") }, 400);
    return auth.login(c.req.raw, body.password, clientIp(c));
  });
  outer.post("/api/auth/sign-out", (c) => auth.signOut(c.req.raw, clientIp(c)));
  outer.all("/api/auth/*", (c) => c.json({ error: tr(db, "error.signInUnavailable") }, 404));
  const guard = async (c: Context, next: () => Promise<void>) => {
    if (c.req.path.startsWith("/api/auth/")) return next();
    const session = await auth.session(c.req.raw.headers);
    if (!session) return c.json({ error: tr(db, "error.signInFirst") }, 401);
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && !sameOrigin(c)) return c.json(crossSite(), 403);
    await next();
    for (const cookie of session.setCookies) c.header("set-cookie", cookie, { append: true });
  };
  outer.use("/api/*", guard);
  outer.use("/metrics", guard);
  outer.route("/", app);
  return outer;
}
