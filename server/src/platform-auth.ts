import Database from "better-sqlite3";
import { betterAuth } from "better-auth";
import { getSessionCookie } from "better-auth/cookies";
import { captcha, genericOAuth } from "better-auth/plugins";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { PLATFORM_AUTH_MIGRATIONS } from "./platform-auth-schema.ts";

export interface PlatformAuthOptions {
  dataDir: string;
  environment: "test" | "production";
  baseURL: string;
  adminEmails: string | string[];
  googleClientId?: string;
  googleClientSecret?: string;
  secret?: string;
  turnstileSiteKey?: string;
  turnstileSecretKey?: string;
}

export interface PlatformUser { id: string; email: string; admin: boolean; sessionId: string }
export interface AllowedEntry { email: string; admin: boolean; source: "environment" | "database"; createdAt: number | null }
export interface PlatformAuthStatus {
  configured: boolean;
  authenticated: boolean;
  environment: { environment: "test" | "production"; label: string; origin: string };
  turnstileSiteKey: string | null;
  user?: Omit<PlatformUser, "sessionId">;
}
export interface PlatformAuth {
  readonly configured: boolean;
  readonly environment: "test" | "production";
  readonly baseURL: string;
  readonly turnstileSiteKey: string | null;
  handler(request: Request): Promise<Response>;
  user(request: Request): Promise<PlatformUser | null>;
  status(request: Request): Promise<PlatformAuthStatus>;
  responseHeaders(request: Request): Headers;
  isAllowed(email: string): boolean;
  sessionActive(sessionId: string, userId: string): boolean;
  isAdmin(email: string): boolean;
  listAllowlist(actor: PlatformUser): AllowedEntry[];
  addAllowed(actor: PlatformUser, email: string): AllowedEntry;
  removeAllowed(actor: PlatformUser, email: string): void;
  close(): void;
}

export class PlatformAuthError extends Error {
  readonly status: 400 | 403 | 409;
  constructor(message: string, status: 400 | 403 | 409) { super(message); this.status = status; }
}

const DAY = 86400;
const normalizeEmail = (value: string) => value.trim().toLowerCase();
const validEmail = (value: unknown): value is string => typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export async function createPlatformAuth(options: PlatformAuthOptions): Promise<PlatformAuth> {
  const url = new URL(options.baseURL);
  if (!["test", "production"].includes(options.environment) || url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("平台环境和 HTTPS 首页地址配置无效");
  const baseURL = url.origin;
  const adminList = (Array.isArray(options.adminEmails) ? options.adminEmails : options.adminEmails.split(",")).map(normalizeEmail).filter(Boolean);
  if (adminList.some((email) => !validEmail(email)) || adminList.length > 50) throw new Error("ADMIN_EMAILS 配置无效");
  const admins = new Set(adminList);
  const configured = Boolean(admins.size && options.googleClientId?.trim() && options.googleClientSecret?.trim() && (options.secret?.trim().length ?? 0) >= 32 && options.turnstileSiteKey?.trim() && options.turnstileSecretKey?.trim());
  mkdirSync(options.dataDir, { recursive: true, mode: 0o700 });
  const db = new Database(join(options.dataDir, "platform.sqlite"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.exec("CREATE TABLE IF NOT EXISTS platform_auth_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  const deployment = JSON.stringify([options.environment, baseURL]);
  const saved = db.prepare("SELECT value FROM platform_auth_meta WHERE key = 'deployment'").get() as { value: string } | undefined;
  if (saved && saved.value !== deployment) { db.close(); throw new Error("认证数据库属于另一个环境或域名，已拒绝复用"); }
  const version = db.pragma("user_version", { simple: true }) as number;
  if (version > PLATFORM_AUTH_MIGRATIONS.length) { db.close(); throw new Error("认证数据库版本高于当前程序，已拒绝启动"); }
  db.transaction(() => {
    for (let index = version; index < PLATFORM_AUTH_MIGRATIONS.length; index++) {
      db.exec(PLATFORM_AUTH_MIGRATIONS[index]);
      db.pragma(`user_version = ${index + 1}`);
    }
    db.prepare("INSERT OR IGNORE INTO platform_auth_meta (key, value) VALUES ('deployment', ?)").run(deployment);
  })();

  const isAdmin = (email: string) => configured && admins.has(normalizeEmail(email));
  const isAllowed = (email: string) => configured && (isAdmin(email) || Boolean(db.prepare("SELECT 1 FROM platform_allowlist WHERE email = ?").get(normalizeEmail(email))));
  const requireAdmin = (actor: PlatformUser) => {
    const row = db.prepare('SELECT email, "emailVerified" FROM "user" WHERE id = ?').get(actor.id) as { email: string; emailVerified: number } | undefined;
    if (!row?.emailVerified || normalizeEmail(row.email) !== normalizeEmail(actor.email) || !isAdmin(row.email)) throw new PlatformAuthError("需要平台管理员权限", 403);
  };

  const auth = configured ? betterAuth({
    database: db,
    secret: options.secret!,
    baseURL,
    basePath: "/api/auth",
    trustedOrigins: [baseURL],
    emailAndPassword: { enabled: false },
    user: {
      validateUserInfo: ({ user, source }) => {
        if (source.method !== "oauth" || source.oauth?.providerId !== "google" || user.emailVerified !== true || typeof user.email !== "string" || !isAllowed(user.email)) return { error: "access_denied", errorDescription: "没有访问权限" };
      },
    },
    session: { expiresIn: 7 * DAY, updateAge: DAY, cookieCache: { enabled: false } },
    account: { encryptOAuthTokens: true, storeStateStrategy: "database", storeAccountCookie: false, accountLinking: { enabled: false } },
    databaseHooks: {
      account: {
        create: { before: async (account) => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } }) },
        update: { before: async (account) => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } }) },
      },
    },
    advanced: { cookiePrefix: `googlefi-${options.environment}`, useSecureCookies: true, defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: true } },
    rateLimit: { enabled: true, storage: "database", window: 60, max: 60, customRules: { "/sign-in/social": { window: 60, max: 5 } } },
    // 此版本内置 Google 回调只解码 ID 令牌；OIDC 发现模式执行验签与 nonce 绑定。
    plugins: [genericOAuth({ config: [{
      providerId: "google", name: "Google",
      discoveryUrl: "https://accounts.google.com/.well-known/openid-configuration",
      requireIdTokenVerification: true,
      clientId: options.googleClientId!, clientSecret: options.googleClientSecret!,
      scopes: ["openid", "email", "profile"], pkce: true, prompt: "select_account",
      mapProfileToUser: (profile) => ({ email: normalizeEmail(String(profile.email ?? "")), emailVerified: profile.email_verified === true }),
    }] }), captcha({ provider: "cloudflare-turnstile", secretKey: options.turnstileSecretKey!, endpoints: ["/sign-in/social"], expectedAction: "platform-login", allowedHostnames: [url.hostname] })],
    logger: { disabled: true },
  }) : null;

  const pendingHeaders = new WeakMap<Request, Headers>();
  const user = async (request: Request): Promise<PlatformUser | null> => {
    if (!auth || !getSessionCookie(request, { cookiePrefix: `googlefi-${options.environment}` })) return null;
    const result = await auth.api.getSession({ headers: request.headers, returnHeaders: true });
    const session = result.response;
    if (!session) return null;
    const createdAt = new Date(session.session.createdAt).getTime();
    if (!Number.isFinite(createdAt) || Date.now() - createdAt >= 30 * DAY * 1000 || !session.user.emailVerified || !isAllowed(session.user.email)) {
      db.prepare('DELETE FROM "session" WHERE id = ?').run(session.session.id);
      return null;
    }
    const headers = pendingHeaders.get(request) ?? new Headers();
    for (const cookie of result.headers.getSetCookie()) headers.append("set-cookie", cookie);
    pendingHeaders.set(request, headers);
    return { id: session.user.id, email: normalizeEmail(session.user.email), admin: isAdmin(session.user.email), sessionId: session.session.id };
  };

  return {
    configured,
    environment: options.environment,
    baseURL,
    turnstileSiteKey: configured ? options.turnstileSiteKey! : null,
    async handler(request) {
      if (!auth) return Response.json({ error: "平台登录尚未配置" }, { status: 503, headers: { "cache-control": "no-store" } });
      const path = new URL(request.url).pathname;
      if (!["/api/auth/sign-in/social", "/api/auth/callback/google", "/api/auth/sign-out", "/api/auth/get-session", "/api/auth/error"].includes(path)) return Response.json({ error: "此登录方式不可用" }, { status: 404 });
      if (path === "/api/auth/get-session" && !await user(request)) return Response.json(null, { headers: { "cache-control": "no-store" } });
      return auth.handler(request);
    },
    user,
    responseHeaders(request) { return new Headers(pendingHeaders.get(request)); },
    async status(request) {
      const current = await user(request);
      return { configured, authenticated: Boolean(current), environment: { environment: options.environment, label: options.environment === "production" ? "生产环境" : "测试环境", origin: baseURL }, turnstileSiteKey: configured ? options.turnstileSiteKey! : null, ...(current ? { user: { id: current.id, email: current.email, admin: current.admin } } : {}) };
    },
    isAllowed,
    sessionActive(sessionId, userId) {
      if (!configured) return false;
      const row = db.prepare('SELECT s."createdAt", s."expiresAt", u.email, u."emailVerified" FROM session s JOIN user u ON u.id = s."userId" WHERE s.id = ? AND s."userId" = ?').get(sessionId, userId) as { createdAt: number | string; expiresAt: number | string; email: string; emailVerified: number } | undefined;
      if (!row?.emailVerified || !isAllowed(row.email)) return false;
      const created = new Date(row.createdAt).getTime();
      const expires = new Date(row.expiresAt).getTime();
      return Number.isFinite(created) && Number.isFinite(expires) && Date.now() < expires && Date.now() - created < 30 * DAY * 1000;
    },
    isAdmin,
    listAllowlist(actor) {
      requireAdmin(actor);
      const entries = db.prepare("SELECT email, created_at AS createdAt FROM platform_allowlist ORDER BY email").all() as { email: string; createdAt: number }[];
      return [...[...admins].sort().map((email): AllowedEntry => ({ email, admin: true, source: "environment", createdAt: null })), ...entries.filter((entry) => !admins.has(entry.email)).map((entry): AllowedEntry => ({ ...entry, admin: false, source: "database" }))];
    },
    addAllowed(actor, value) {
      requireAdmin(actor);
      const email = typeof value === "string" ? normalizeEmail(value) : "";
      if (!validEmail(email)) throw new PlatformAuthError("请输入有效邮箱", 400);
      if (!isAllowed(email)) {
        if ((db.prepare("SELECT COUNT(*) AS n FROM platform_allowlist").get() as { n: number }).n >= 500) throw new PlatformAuthError("内测白名单已达 500 人上限", 409);
        db.prepare("INSERT INTO platform_allowlist (email, created_at) VALUES (?, ?)").run(email, Math.floor(Date.now() / 1000));
      }
      if (admins.has(email)) return { email, admin: true, source: "environment", createdAt: null };
      const row = db.prepare("SELECT created_at AS createdAt FROM platform_allowlist WHERE email = ?").get(email) as { createdAt: number };
      return { email, admin: false, source: "database", createdAt: row.createdAt };
    },
    removeAllowed(actor, value) {
      requireAdmin(actor);
      const email = typeof value === "string" ? normalizeEmail(value) : "";
      if (!validEmail(email)) throw new PlatformAuthError("请输入有效邮箱", 400);
      if (admins.has(email) || email === normalizeEmail(actor.email)) throw new PlatformAuthError("不能删除配置中的管理员或自己", 409);
      db.transaction(() => {
        db.prepare("DELETE FROM platform_allowlist WHERE email = ?").run(email);
        db.prepare('DELETE FROM "session" WHERE "userId" IN (SELECT id FROM "user" WHERE lower(email) = ?)').run(email);
      })();
    },
    close() { db.close(); },
  };
}
