import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Duplex } from "node:stream";
import { Mutex } from "async-mutex";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./api.ts";
import { BotRunner, commandPlan, handleIncomingMessage, NOT_INVITED, type BotController, type Command } from "./bot.ts";
import { openDataDb } from "./db.ts";
import { createOpsApp } from "./api-core.ts";
import { Registry, Gauge, collectDefaultMetrics } from "prom-client";
import { telegramSender, verifyToken, type Sender } from "./notifier.ts";
import { getSetting, setSetting } from "./store.ts";
import { Service, type ServiceOptions } from "./service.ts";
import { PairError, PairRequests } from "./platform-pair.ts";
import { issueRelayPairing } from "./relay.ts";
import { setHostingEnabled } from "./hosting.ts";
import { PlatformRegistry, type TenantRow } from "./platform-registry.ts";
import { protectTenantSettings } from "./platform-secrets.ts";
import type { PlatformIdentityProvider, PlatformProfile, PlatformUser } from "./platform-contract.ts";

const OFFICIAL_TOKEN = "platform:official";
const tokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
const tenantPrefix = /^([a-f0-9]{32})\.(.+)$/;

export interface PlatformOptions {
  auth: PlatformIdentityProvider;
  profile: PlatformProfile;
  dataRoot: string;
  encryptionKey: Uint8Array;
  staticRoot: string;
  officialBotToken?: string;
  officialBotUsername?: string;
  serviceFactory?: (options: ServiceOptions) => Service;
  sender?: Sender;
  verifyBot?: typeof verifyToken;
  firefoxBin?: string;
  pairClock?: () => number;
}
type PlatformEnv = { Variables: { platformUser: PlatformUser } };
interface Tenant {
  row: TenantRow;
  svc: Service;
  app: ReturnType<typeof createApp>;
  customBot: BotRunner;
  loginOwner: string | null;
  loginLock: Mutex;
  vncSockets: Set<Duplex>;
  accessEnabled: boolean;
}

export function platformDataDirectory(root: string, profile: PlatformProfile) {
  const dir = resolve(root, profile.environment);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const marker = join(realpathSync(dir), ".hosting-environment");
  if (existsSync(marker) && readFileSync(marker, "utf8") !== profile.environment) throw new Error("数据目录属于另一个环境，已拒绝启动");
  writeFileSync(marker, profile.environment, { mode: 0o600 });
  return realpathSync(dir);
}

export class HostingPlatform {
  readonly app: Hono<PlatformEnv>;
  readonly registry: PlatformRegistry;
  readonly opsApp: Hono;
  readonly dataDir: string;
  private readonly options: PlatformOptions;
  private readonly pairs: PairRequests;
  private readonly tenants = new Map<string, Tenant>();
  private readonly officialBot: BotRunner;
  private running = false;
  private watchdog: ReturnType<typeof setInterval> | null = null;

  constructor(options: PlatformOptions) {
    if (options.encryptionKey.byteLength !== 32) throw new Error("DATA_ENCRYPTION_KEY 必须是 32 字节 Base64 密钥");
    if (new URL(options.profile.origin).origin !== options.profile.origin || !options.profile.origin.startsWith("https://")) throw new Error("托管平台 origin 必须是 HTTPS 首页地址");
    this.options = options;
    this.pairs = new PairRequests(options.pairClock);
    this.dataDir = platformDataDirectory(options.dataRoot, options.profile);
    this.registry = new PlatformRegistry(this.dataDir);
    const metrics = new Registry();
    collectDefaultMetrics({ register: metrics });
    const users = new Gauge({ name: "googlefi_platform_users", help: "平台用户数", labelNames: ["state"], registers: [metrics] });
    this.opsApp = createOpsApp({ contentType: metrics.contentType, render: async () => {
      const rows = this.registry.list();
      users.set({ state: "active" }, rows.filter((row) => this.allowed(row)).length);
      users.set({ state: "blocked" }, rows.filter((row) => !this.allowed(row)).length);
      return metrics.metrics();
    } });
    this.officialBot = new BotRunner(this.registry.db, {
      handle: (_db, chatId, text, at, username) => this.handleOfficialMessage(chatId, text, at, username),
      plan: () => this.officialCommandPlan(),
    });
    this.app = this.createApp();
  }

  private allowed(row: TenantRow) { return this.options.auth.configured && this.options.auth.isAllowed(row.email); }
  private officialAvailable() { return Boolean(this.options.officialBotToken && this.options.officialBotUsername); }
  private official(tenant: Tenant) { return getSetting(tenant.svc.db, "platform_bot_mode") !== "custom"; }

  private tenant(row: TenantRow): Tenant {
    const previous = this.tenants.get(row.id);
    if (previous) { Object.assign(previous.row, row); return previous; }
    const dir = join(this.dataDir, "tenants", row.id);
    const db = openDataDb(dir);
    protectTenantSettings(db, this.options.encryptionKey, this.options.profile.environment, row.id);
    const customBot = new BotRunner(db, { handle: (_db, chatId, text, at, username) => this.allowed(row) ? handleIncomingMessage(db, chatId, text, at, username) : NOT_INVITED });
    const isOfficial = () => getSetting(db, "platform_bot_mode") !== "custom";
    const bot: BotController = {
      restart: async (token) => {
        if (!this.allowed(row) || isOfficial()) { await customBot.stop(); return; }
        await customBot.restart(token);
      },
      stop: () => customBot.stop(),
      syncCommands: () => isOfficial() ? this.officialBot.syncCommands() : customBot.syncCommands(),
    };
    const delegate = this.options.sender ?? telegramSender;
    const sender: Sender = { requiresToken: false, send: async (_token, chat, text, dedup, contact) => {
      if (!this.allowed(row)) throw new Error("托管访问权限已撤销");
      const token = isOfficial() ? this.options.officialBotToken ?? null : getSetting(db, "telegram_token");
      return delegate.send(token, chat, text, dedup, contact);
    } };
    const svc = (this.options.serviceFactory ?? ((opts) => new Service(opts)))({ db, dataDir: dir, sender, bot, allowed: () => this.allowed(row) });
    svc.firefoxBin = this.options.firefoxBin ?? "firefox-esr";
    if (isOfficial()) {
      setSetting(db, "telegram_token", this.officialAvailable() ? OFFICIAL_TOKEN : null);
      setSetting(db, "telegram_bot_username", this.options.officialBotUsername ?? null);
    }
    const value: Tenant = { row, svc, customBot, app: createApp(svc, svc.login, { contentType: "text/plain", render: async () => "" }, this.options.staticRoot, { ops: false }), loginOwner: null, loginLock: new Mutex(), vncSockets: new Set(), accessEnabled: this.allowed(row) };
    this.tenants.set(row.id, value);
    if (this.running && this.allowed(row)) svc.start();
    return value;
  }

  private officialCommandPlan() {
    const set = new Map<string, Command[]>();
    for (const row of this.registry.list()) {
      if (!this.allowed(row)) continue;
      const tenant = this.tenant(row);
      if (!this.official(tenant)) continue;
      for (const [chat, commands] of commandPlan(tenant.svc.db).set) {
        const old = set.get(chat) ?? [];
        set.set(chat, [...new Map([...old, ...commands].map((cmd) => [cmd.command, cmd])).values()]);
      }
    }
    const before = JSON.parse(getSetting(this.registry.db, "bot_command_chats") ?? "[]") as string[];
    return { set, reset: before.filter((chat) => !set.has(chat)) };
  }

  handleOfficialMessage(chatId: string, text: string, at?: number, username?: string | null): string {
    const start = /^\/start(?:@\w+)?\s+([a-f0-9]{32})_([\w-]+)$/.exec(text.trim());
    if (start) {
      const row = this.registry.find(start[1]);
      if (!row || !this.allowed(row)) return NOT_INVITED;
      const tenant = this.tenant(row);
      if (!this.official(tenant)) return NOT_INVITED;
      return handleIncomingMessage(tenant.svc.db, chatId, `/start ${start[2]}`, at, username);
    }
    const replies: string[] = [];
    for (const row of this.registry.list()) {
      if (!this.allowed(row)) continue;
      const tenant = this.tenant(row);
      if (!this.official(tenant)) continue;
      const db = tenant.svc.db;
      const native = db.prepare("SELECT 1 FROM contacts WHERE chat_id = ?").get(chatId);
      const relay = db.prepare("SELECT 1 FROM relay_contacts c JOIN relay_clients p ON p.id=c.client_id WHERE c.chat_id=? AND p.hosting=0").get(chatId);
      if (native || relay) replies.push(handleIncomingMessage(db, chatId, text, at, username));
    }
    return replies.length ? [...new Set(replies)].join("\n\n") : NOT_INVITED;
  }

  private pairFailure(c: { json(body: unknown, status?: number): Response }, error: unknown) {
    if (error instanceof PairError) return c.json({ error: error.message, ...(error.status === 410 ? { status: "expired" } : {}) }, error.status);
    throw error;
  }

  private async pairBrowser(c: { req: { method: string; json(): Promise<unknown> }; json(body: unknown, status?: number): Response }, user: PlatformUser, tenant: Tenant, id: string, action?: "approve" | "deny") {
    try {
      if (!action) {
        if (c.req.method !== "GET") return c.json({ error: "不支持的操作" }, 405);
        return c.json({ ...this.pairs.read(id, user.sessionId), environment: this.options.profile, user: { email: user.email } });
      }
      if (c.req.method !== "POST") return c.json({ error: "不支持的操作" }, 405);
      const request = this.pairs.begin(id, user.sessionId, await c.req.json().catch(() => null) as { code?: unknown; confirmed?: unknown } | null, action === "approve");
      if (action === "deny") { this.pairs.deny(request); return c.json({ ok: true, status: "denied" }); }
      let code: string;
      try { code = issueRelayPairing(tenant.svc.db).code; } catch { return c.json({ error: "请先在后台设置 Telegram 机器人" }, 409); }
      const response = await tenant.app.request("/relay/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: request.label }) });
      if (!response.ok) return c.json({ error: "暂时无法连接，请稍后重试" }, 409);
      const paired = await response.json() as { clientId: string; token: string; botUsername: string };
      // The website is the hosting platform, so confirming a plugin turns hosting on for this user (there is no separate switch).
      setHostingEnabled(tenant.svc.db, true);
      this.pairs.approve(request, { token: `${tenant.row.id}.${paired.token}`, clientId: paired.clientId, botUsername: paired.botUsername });
      return c.json({ ok: true, status: "approved" });
    } catch (e) { return this.pairFailure(c, e); }
  }

  private botStatus(tenant: Tenant) {
    return { mode: this.official(tenant) ? "official" : "custom", officialAvailable: this.officialAvailable(), officialBotUsername: this.options.officialBotUsername ?? null, botUsername: getSetting(tenant.svc.db, "telegram_bot_username"), configured: Boolean(getSetting(tenant.svc.db, "telegram_token")) };
  }

  private async switchBot(tenant: Tenant, body: { mode?: unknown; token?: unknown }) {
    if (!body || typeof body !== "object") throw Object.assign(new Error("机器人设置格式不正确"), { status: 400 });
    if (body.mode !== "official" && body.mode !== "custom") throw Object.assign(new Error("请选择官方或自配机器人"), { status: 400 });
    if (body.mode === "official" && this.official(tenant)) return this.botStatus(tenant);
    if (body.mode === "custom" && !this.official(tenant) && body.token === getSetting(tenant.svc.db, "telegram_token")) return this.botStatus(tenant);
    let token = OFFICIAL_TOKEN;
    let username = this.options.officialBotUsername ?? null;
    if (body.mode === "official" && !this.officialAvailable()) throw Object.assign(new Error("平台尚未配置官方机器人"), { status: 409 });
    if (body.mode === "custom") {
      if (typeof body.token !== "string" || !/^\d+:[\w-]{20,}$/.test(body.token.trim())) throw Object.assign(new Error("机器人 token 格式不正确"), { status: 400 });
      token = body.token.trim();
      const owner = this.registry.db.prepare("SELECT tenant_id FROM platform_bot_claims WHERE token_hash=?").get(tokenHash(token)) as { tenant_id: string } | undefined;
      if (token === this.options.officialBotToken || (owner && owner.tenant_id !== tenant.row.id)) throw Object.assign(new Error("这个机器人已被平台或其他用户使用"), { status: 409 });
      username = (await (this.options.verifyBot ?? verifyToken)(token)).username;
    }
    await tenant.svc.exclusive(async () => {
      await tenant.customBot.stop();
      this.registry.db.transaction(() => {
        if (body.mode === "custom") {
          const owner = this.registry.db.prepare("SELECT tenant_id FROM platform_bot_claims WHERE token_hash=?").get(tokenHash(token)) as { tenant_id: string } | undefined;
          if (owner && owner.tenant_id !== tenant.row.id) throw Object.assign(new Error("这个机器人已被其他用户使用"), { status: 409 });
        }
        this.registry.db.prepare("DELETE FROM platform_bot_claims WHERE tenant_id=?").run(tenant.row.id);
        if (body.mode === "custom") this.registry.db.prepare("INSERT INTO platform_bot_claims(token_hash,tenant_id) VALUES (?,?)").run(tokenHash(token), tenant.row.id);
      })();
      tenant.svc.db.transaction(() => {
        setSetting(tenant.svc.db, "platform_bot_mode", body.mode as string);
        setSetting(tenant.svc.db, "telegram_token", token);
        setSetting(tenant.svc.db, "telegram_bot_username", username);
        setSetting(tenant.svc.db, "telegram_offset", null);
        tenant.svc.db.prepare("UPDATE contacts SET chat_id=NULL, connected_at=NULL").run();
        tenant.svc.db.prepare("DELETE FROM invites").run();
        tenant.svc.db.prepare("UPDATE relay_contacts SET chat_id=NULL, connected_at=NULL, telegram_username=NULL").run();
        tenant.svc.db.prepare("DELETE FROM relay_invites").run();
        tenant.svc.db.prepare("UPDATE outbox SET status='cancelled', last_error='机器人已更换，需要重新邀请' WHERE status='pending'").run();
        tenant.svc.db.prepare("UPDATE relay_messages SET status='cancelled' WHERE status='queued'").run();
      })();
      tenant.svc.tokenChanged();
    });
    await this.officialBot.syncCommands();
    return this.botStatus(tenant);
  }

  private rewrite(data: unknown, tenant: Tenant): unknown {
    if (!data || typeof data !== "object") return data;
    if (Array.isArray(data)) return data.map((value) => this.rewrite(value, tenant));
    const result = { ...data } as Record<string, unknown>;
    if (this.official(tenant) && typeof result.link === "string" && result.link.startsWith("https://t.me/")) {
      const url = new URL(result.link);
      const start = url.searchParams.get("start");
      if (start) { url.searchParams.set("start", `${tenant.row.id}_${start}`); result.link = url.toString(); }
    }
    return result;
  }

  private createApp() {
    const app = new Hono<PlatformEnv>();
    app.use("*", async (c, next) => {
      await next();
      for (const cookie of this.options.auth.responseHeaders(c.req.raw).getSetCookie()) c.header("set-cookie", cookie, { append: true });
    });
    app.use("*", bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: "请求内容过大" }, 413) }));
    app.onError((error, c) => {
      const status = (error as Error & { status?: number }).status;
      if (status === 400 || status === 403 || status === 404 || status === 409) return c.json({ error: error.message }, status);
      console.error("托管平台请求失败", { name: error.name });
      return c.json({ error: "服务暂时不可用" }, 500);
    });
    app.all("/api/auth/*", async (c) => {
      const response = await this.options.auth.handler(c.req.raw);
      if (c.req.path === "/api/auth/sign-out" && response.ok) await this.revokeInactiveLogins();
      return response;
    });
    app.get("/platform/status", (c) => this.options.auth.status(c.req.raw).then((data) => c.json(data)));
    app.get("/relay/environment", (c) => c.json(this.options.profile));
    app.use("/relay/*", cors({ origin: (origin) => origin.startsWith("chrome-extension://") ? origin : "", allowHeaders: ["authorization", "content-type", "x-googlefi-environment"], allowMethods: ["GET", "PUT", "POST", "DELETE", "OPTIONS"] }));
    app.post("/relay/pair/start", async (c) => {
      if (c.req.header("x-googlefi-environment") !== this.options.profile.environment) return c.json({ error: "后台环境不匹配" }, 409);
      const body = await c.req.json().catch(() => null) as { label?: unknown } | null;
      try {
        const started = this.pairs.start(body?.label);
        const { origin } = this.options.profile;
        return c.json({ ...started, verificationUrl: `${origin}/#/pair?id=${started.id}`, environment: this.options.profile });
      } catch (e) { return this.pairFailure(c, e); }
    });
    app.get("/relay/pair/:id", async (c) => {
      if (c.req.header("x-googlefi-environment") !== this.options.profile.environment) return c.json({ error: "后台环境不匹配" }, 409);
      try {
        const result = this.pairs.poll(c.req.param("id"), c.req.header("authorization")?.replace(/^Device /, "") ?? "");
        return c.json(result.status === "approved" ? { ...result, environment: this.options.profile } : result, result.status === "pending" ? 202 : 200);
      } catch (e) { return this.pairFailure(c, e); }
    });
    app.all("/relay/*", async (c) => {
      if (c.req.header("x-googlefi-environment") !== this.options.profile.environment) return c.json({ error: "后台环境不匹配" }, 409);
      let body: Record<string, unknown> | undefined;
      let key: string;
      let innerToken: string | undefined;
      if (c.req.path === "/relay/pair" && c.req.method === "POST") {
        body = await c.req.json().catch(() => ({}));
        key = typeof body?.code === "string" ? body.code : "";
      } else key = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
      const match = tenantPrefix.exec(key);
      if (!match) return c.json({ error: "配对信息无效，请在本环境重新配对" }, 401);
      const row = this.registry.find(match[1]);
      if (!row || !this.allowed(row)) return c.json({ error: "配对权限已撤销" }, 401);
      const tenant = this.tenant(row);
      if (body) body.code = match[2]; else innerToken = match[2];
      const headers = new Headers(c.req.raw.headers);
      if (innerToken) headers.set("authorization", `Bearer ${innerToken}`);
      const response = await tenant.app.request(c.req.path + new URL(c.req.url).search, { method: c.req.method, headers, body: body ? JSON.stringify(body) : c.req.method === "GET" || c.req.method === "HEAD" ? undefined : await c.req.text() });
      if (!response.headers.get("content-type")?.includes("application/json")) return response;
      const data = await response.json() as Record<string, unknown>;
      if (response.ok && c.req.path === "/relay/pair" && typeof data.token === "string") data.token = `${row.id}.${data.token}`;
      return c.json(this.rewrite(data, tenant), response.status as 200);
    });
    app.use("/platform/*", async (c, next) => {
      const user = await this.options.auth.user(c.req.raw);
      if (!user) return c.json({ error: "请先登录" }, 401);
      if (c.req.method !== "GET" && c.req.header("origin") !== this.options.profile.origin) return c.json({ error: "跨站请求被拒绝" }, 403);
      c.set("platformUser", user);
      return next();
    });
    app.get("/platform/me", async (c) => { const user = c.get("platformUser"); return c.json({ id: user.id, email: user.email, admin: user.admin }); });
    app.get("/platform/allowlist", async (c) => c.json({ entries: this.options.auth.listAllowlist(c.get("platformUser")) }));
    app.post("/platform/allowlist", async (c) => {
      const body = await c.req.json().catch(() => null) as { email?: unknown; nickname?: unknown; tgId?: unknown; tags?: unknown } | null;
      if (typeof body?.email !== "string") return c.json({ error: "请输入邮箱" }, 400);
      return c.json(this.options.auth.addAllowed(c.get("platformUser"), body.email, body));
    });
    app.patch("/platform/allowlist/:email", async (c) => {
      const body = await c.req.json().catch(() => null) as { nickname?: unknown; tgId?: unknown; tags?: unknown } | null;
      if (!body || typeof body !== "object") return c.json({ error: "请求内容无效" }, 400);
      return c.json(this.options.auth.updateMember(c.get("platformUser"), c.req.param("email"), body));
    });
    app.patch("/platform/tags/:tag", async (c) => {
      const body = await c.req.json().catch(() => null) as { name?: unknown } | null;
      if (!body || typeof body !== "object") return c.json({ error: "请求内容无效" }, 400);
      this.options.auth.renameTag(c.get("platformUser"), c.req.param("tag"), body.name);
      return c.json({ ok: true });
    });
    app.delete("/platform/tags/:tag", async (c) => {
      this.options.auth.deleteTag(c.get("platformUser"), c.req.param("tag"));
      return c.json({ ok: true });
    });
    app.get("/platform/settings", async (c) => c.json(this.options.auth.sessionSettings(c.get("platformUser"))));
    app.put("/platform/settings", async (c) => {
      const body = await c.req.json().catch(() => null) as { idleDays?: unknown; maxDays?: unknown } | null;
      if (!body || typeof body !== "object") return c.json({ error: "请求内容无效" }, 400);
      return c.json(this.options.auth.setSessionSettings(c.get("platformUser"), body));
    });
    app.delete("/platform/allowlist/:email", async (c) => { this.options.auth.removeAllowed(c.get("platformUser"), c.req.param("email")); await this.revokeInactiveLogins(); return c.json({ ok: true }); });
    app.all("/api/*", async (c) => {
      const user = await this.options.auth.user(c.req.raw);
      if (!user) return c.json({ error: "请先登录" }, 401);
      if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== this.options.profile.origin) return c.json({ error: "跨站请求被拒绝" }, 403);
      const tenant = this.tenant(this.registry.forUser(user));
      const pairing = /^\/api\/pair\/([a-f0-9]{48})(?:\/(approve|deny))?$/.exec(c.req.path);
      if (pairing) return this.pairBrowser(c, user, tenant, pairing[1], pairing[2] as "approve" | "deny" | undefined);
      if (c.req.path === "/api/platform/bot") {
        if (c.req.method === "GET") return c.json(this.botStatus(tenant));
        if (c.req.method === "PUT") return c.json(await this.switchBot(tenant, await c.req.json().catch(() => ({}))));
        return c.json({ error: "不支持的操作" }, 405);
      }
      if (c.req.path === "/api/telegram/token") return c.json({ error: "请在机器人设置中选择官方或自配机器人" }, 409);
      const forward = async () => {
        const headers = new Headers(c.req.raw.headers);
        headers.set("host", new URL(this.options.profile.origin).host);
        const response = await tenant.app.request(c.req.path + new URL(c.req.url).search, { method: c.req.method, headers, body: ["GET", "HEAD"].includes(c.req.method) ? undefined : await c.req.text() });
        if (!response.headers.get("content-type")?.includes("application/json")) return response;
        const data = await response.json() as Record<string, unknown>;
        if (response.ok && c.req.path === "/api/telegram/relay/pairing" && typeof data.code === "string") data.code = `${tenant.row.id}.${data.code}`;
        if (response.ok && c.req.path === "/api/state") {
          data.environment = this.options.profile;
          const telegram = data.telegram as Record<string, unknown>;
          telegram.mode = this.botStatus(tenant).mode;
          telegram.officialAvailable = this.officialAvailable();
          if (this.official(tenant)) telegram.last4 = null;
        }
        return c.json(this.rewrite(data, tenant), response.status as 200);
      };
      if (!["/api/login/start", "/api/login/finish", "/api/login/cancel"].includes(c.req.path)) return forward();
      if (c.req.method !== "POST") return c.json({ error: "不支持的操作" }, 405);
      return tenant.loginLock.runExclusive(async () => {
        if (tenant.loginOwner && !this.loginAuthorized(tenant, tenant.loginOwner)) await this.closeLogin(tenant);
        if (!this.options.auth.sessionActive(user.sessionId, user.id)) return c.json({ error: "登录会话已失效" }, 401);
        if (tenant.svc.loginSession && tenant.loginOwner !== user.sessionId) return c.json({ error: "Google 登录窗口正由另一个会话使用" }, 409);
        if (c.req.path === "/api/login/start") {
          if (!tenant.svc.loginSession) {
            for (const socket of tenant.vncSockets) socket.destroy();
            tenant.vncSockets.clear();
          }
          tenant.loginOwner = user.sessionId;
        }
        const response = await forward();
        if (!this.allowed(tenant.row) || !this.options.auth.sessionActive(user.sessionId, user.id)) {
          await this.closeLogin(tenant);
          return c.json({ error: "登录会话已失效" }, 401);
        }
        if (c.req.path !== "/api/login/start" || !response.ok) await this.closeLogin(tenant);
        return response;
      });
    });
    app.get("/healthz", (c) => c.notFound());
    app.get("/metrics", (c) => c.notFound());
    app.use("/*", serveStatic({ root: this.options.staticRoot }));
    return app;
  }

  private loginAuthorized(tenant: Tenant, sessionId: string) {
    return this.allowed(tenant.row) && tenant.loginOwner === sessionId && this.options.auth.sessionActive(sessionId, tenant.row.userId);
  }

  private async closeLogin(tenant: Tenant) {
    tenant.loginOwner = null;
    for (const socket of tenant.vncSockets) socket.destroy();
    tenant.vncSockets.clear();
    await tenant.svc.login.cancel();
  }

  private async revokeInactiveLogins() {
    await Promise.all([...this.tenants.values()].filter((tenant) => tenant.loginOwner && !this.loginAuthorized(tenant, tenant.loginOwner)).map((tenant) => {
      // A pending browser operation must not keep a revoked VNC transport open.
      for (const socket of tenant.vncSockets) socket.destroy();
      tenant.vncSockets.clear();
      return tenant.loginLock.runExclusive(async () => {
        if (tenant.loginOwner && !this.loginAuthorized(tenant, tenant.loginOwner)) await this.closeLogin(tenant);
      });
    }));
  }

  private async vncTenant(request: Request) {
    if (new URL(request.url).pathname !== "/api/login/vnc" || request.headers.get("origin") !== this.options.profile.origin) return null;
    const user = await this.options.auth.user(request);
    if (!user) return null;
    const row = this.registry.list().find((tenant) => tenant.userId === user.id);
    if (!row) return null;
    const tenant = this.tenant(row);
    return tenant.svc.loginSession && this.loginAuthorized(tenant, user.sessionId) ? { tenant, user } : null;
  }

  async vncPort(request: Request): Promise<number | null> {
    const current = await this.vncTenant(request);
    return current?.tenant.svc.loginSession?.websockifyPort ?? null;
  }

  async attachVnc(request: Request, socket: Duplex): Promise<number | null> {
    const current = await this.vncTenant(request);
    if (!current) return null;
    const { tenant, user } = current;
    return tenant.loginLock.runExclusive(async () => {
      if (!tenant.svc.loginSession || !this.loginAuthorized(tenant, user.sessionId)) return null;
      tenant.vncSockets.add(socket);
      socket.once("close", () => tenant.vncSockets.delete(socket));
      socket.on("data", () => {
        if (!this.loginAuthorized(tenant, user.sessionId)) {
          socket.destroy();
          void this.revokeInactiveLogins().catch(() => console.error("撤销登录窗口失败"));
          return;
        }
        tenant.svc.loginSession?.touch();
      });
      return tenant.svc.loginSession.websockifyPort;
    });
  }

  async start() {
    if (this.running) return;
    if (this.officialAvailable() && this.options.auth.configured) {
      const info = await (this.options.verifyBot ?? verifyToken)(this.options.officialBotToken!);
      if (info.username !== this.options.officialBotUsername) throw new Error("官方机器人名称与 token 不匹配，已拒绝启动");
    }
    this.running = true;
    for (const row of this.registry.list()) if (this.allowed(row)) this.tenant(row).svc.start();
    if (this.officialAvailable() && this.options.auth.configured) await this.officialBot.restart(this.options.officialBotToken!);
    this.watchdog = setInterval(() => {
      void this.revokeInactiveLogins().catch(() => console.error("撤销登录窗口失败"));
      for (const tenant of this.tenants.values()) {
        const allowed = this.allowed(tenant.row);
        if (!allowed && tenant.accessEnabled) {
          void tenant.customBot.stop();
        } else if (allowed && !tenant.accessEnabled) tenant.svc.tokenChanged();
        tenant.accessEnabled = allowed;
      }
    }, 5_000);
  }

  async close() {
    if (this.watchdog) clearInterval(this.watchdog);
    await this.officialBot.stop();
    for (const tenant of this.tenants.values()) { tenant.svc.stop(); await tenant.customBot.stop(); await tenant.loginLock.runExclusive(() => this.closeLogin(tenant)); tenant.svc.db.close(); }
    this.registry.close();
  }
}
