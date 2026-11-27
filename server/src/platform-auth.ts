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
export interface AllowedEntry { email: string; admin: boolean; source: "environment" | "database"; createdAt: number | null; nickname: string; tgId: string; tags: string[] }
export interface MemberProfileInput { nickname?: unknown; tgId?: unknown; tags?: unknown }
export const MAX_MEMBER_TAGS = 5;
export const MAX_TAG_LENGTH = 10;
export interface SessionSettings { idleDays: number; maxDays: number }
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
  addAllowed(actor: PlatformUser, email: string, profile?: MemberProfileInput): AllowedEntry;
  updateMember(actor: PlatformUser, email: string, profile: MemberProfileInput): AllowedEntry;
  removeAllowed(actor: PlatformUser, email: string): void;
  renameTag(actor: PlatformUser, from: string, to: unknown): void;
  deleteTag(actor: PlatformUser, tag: string): void;
  sessionSettings(actor: PlatformUser): SessionSettings;
  setSessionSettings(actor: PlatformUser, input: { idleDays?: unknown; maxDays?: unknown }): SessionSettings;
  close(): void;
}

export class PlatformAuthError extends Error {
  readonly status: 400 | 403 | 404 | 409;
  constructor(message: string, status: 400 | 403 | 404 | 409) { super(message); this.status = status; }
}

const DAY = 86400;
const MAX_SESSION_DAYS = 365;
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

  const readDays = (key: string, fallback: number) => {
    const row = db.prepare("SELECT value FROM platform_auth_meta WHERE key = ?").get(key) as { value: string } | undefined;
    const days = Number(row?.value);
    return Number.isInteger(days) && days >= 1 && days <= MAX_SESSION_DAYS ? days : fallback;
  };
  let sessionCfg: SessionSettings = { idleDays: readDays("session_idle_days", 7), maxDays: readDays("session_max_days", 30) };
  if (sessionCfg.idleDays > sessionCfg.maxDays) sessionCfg = { idleDays: 7, maxDays: 30 };
  const profileOf = (email: string) => (db.prepare("SELECT nickname, tg_id AS tgId FROM platform_member_profile WHERE email = ?").get(email) as { nickname: string; tgId: string } | undefined) ?? { nickname: "", tgId: "" };
  const parseNickname = (value: unknown) => {
    if (typeof value !== "string") throw new PlatformAuthError("昵称格式不对", 400);
    const nickname = value.trim();
    if ([...nickname].length > 20) throw new PlatformAuthError("昵称最长 20 个字", 400);
    return nickname;
  };
  const parseTgId = (value: unknown) => {
    if (typeof value !== "string") throw new PlatformAuthError("Telegram ID 格式不对", 400);
    const tgId = value.trim();
    if (tgId && !/^\d{5,15}$/.test(tgId)) throw new PlatformAuthError("Telegram ID 是 5 到 15 位的数字", 400);
    return tgId;
  };
  const tagsOf = (email: string) => (db.prepare("SELECT tag FROM platform_member_tag WHERE email = ? ORDER BY rowid").all(email) as { tag: string }[]).map((row) => row.tag);
  const parseTag = (value: unknown) => {
    if (typeof value !== "string") throw new PlatformAuthError("标签格式不对", 400);
    const tag = value.trim().replace(/^#/, "");
    if (!tag) throw new PlatformAuthError("标签不能为空", 400);
    if ([...tag].length > MAX_TAG_LENGTH) throw new PlatformAuthError(`标签最长 ${MAX_TAG_LENGTH} 个字`, 400);
    return tag;
  };
  const parseTags = (value: unknown) => {
    if (!Array.isArray(value)) throw new PlatformAuthError("标签格式不对", 400);
    const tags = value.map(parseTag);
    if (new Set(tags).size !== tags.length) throw new PlatformAuthError("已经有这个标签", 400);
    if (tags.length > MAX_MEMBER_TAGS) throw new PlatformAuthError(`每位成员最多 ${MAX_MEMBER_TAGS} 个标签`, 400);
    return tags;
  };
  const saveTags = (email: string, tags: string[]) => {
    db.prepare("DELETE FROM platform_member_tag WHERE email = ?").run(email);
    const insert = db.prepare("INSERT INTO platform_member_tag (email, tag) VALUES (?, ?)");
    for (const tag of tags) insert.run(email, tag);
  };
  const entryOf = (email: string, admin: boolean, createdAt: number | null): AllowedEntry => ({ email, admin, source: admin ? "environment" : "database", createdAt, ...profileOf(email), tags: tagsOf(email) });

  const isAdmin = (email: string) => configured && admins.has(normalizeEmail(email));
  const isAllowed = (email: string) => configured && (isAdmin(email) || Boolean(db.prepare("SELECT 1 FROM platform_allowlist WHERE email = ?").get(normalizeEmail(email))));
  const requireAdmin = (actor: PlatformUser) => {
    const row = db.prepare('SELECT email, "emailVerified" FROM "user" WHERE id = ?').get(actor.id) as { email: string; emailVerified: number } | undefined;
    if (!row?.emailVerified || normalizeEmail(row.email) !== normalizeEmail(actor.email) || !isAdmin(row.email)) throw new PlatformAuthError("需要平台管理员权限", 403);
  };

  const build = (idleDays: number) => betterAuth({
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
    session: { expiresIn: idleDays * DAY, updateAge: DAY, cookieCache: { enabled: false } },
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
  });
  let auth = configured ? build(sessionCfg.idleDays) : null;

  const pendingHeaders = new WeakMap<Request, Headers>();
  const user = async (request: Request): Promise<PlatformUser | null> => {
    if (!auth || !getSessionCookie(request, { cookiePrefix: `googlefi-${options.environment}` })) return null;
    const result = await auth.api.getSession({ headers: request.headers, returnHeaders: true });
    const session = result.response;
    if (!session) return null;
    const createdAt = new Date(session.session.createdAt).getTime();
    if (!Number.isFinite(createdAt) || Date.now() - createdAt >= sessionCfg.maxDays * DAY * 1000 || !session.user.emailVerified || !isAllowed(session.user.email)) {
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
      return Number.isFinite(created) && Number.isFinite(expires) && Date.now() < expires && Date.now() - created < sessionCfg.maxDays * DAY * 1000;
    },
    isAdmin,
    listAllowlist(actor) {
      requireAdmin(actor);
      const entries = db.prepare("SELECT email, created_at AS createdAt FROM platform_allowlist ORDER BY email").all() as { email: string; createdAt: number }[];
      return [...[...admins].sort().map((email) => entryOf(email, true, null)), ...entries.filter((entry) => !admins.has(entry.email)).map((entry) => entryOf(entry.email, false, entry.createdAt))];
    },
    addAllowed(actor, value, profile = {}) {
      requireAdmin(actor);
      const email = typeof value === "string" ? normalizeEmail(value) : "";
      if (!validEmail(email)) throw new PlatformAuthError("请输入有效邮箱", 400);
      const nickname = profile.nickname === undefined ? "" : parseNickname(profile.nickname);
      const tgId = profile.tgId === undefined ? "" : parseTgId(profile.tgId);
      const tags = profile.tags === undefined ? [] : parseTags(profile.tags);
      db.transaction(() => {
        if (!isAllowed(email)) {
          if ((db.prepare("SELECT COUNT(*) AS n FROM platform_allowlist").get() as { n: number }).n >= 500) throw new PlatformAuthError("内测白名单已达 500 人上限", 409);
          db.prepare("INSERT INTO platform_allowlist (email, created_at) VALUES (?, ?)").run(email, Math.floor(Date.now() / 1000));
        }
        if (nickname || tgId) db.prepare("INSERT INTO platform_member_profile (email, nickname, tg_id) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET nickname = excluded.nickname, tg_id = excluded.tg_id").run(email, nickname, tgId);
        if (profile.tags !== undefined) saveTags(email, tags);
      })();
      if (admins.has(email)) return entryOf(email, true, null);
      const row = db.prepare("SELECT created_at AS createdAt FROM platform_allowlist WHERE email = ?").get(email) as { createdAt: number };
      return entryOf(email, false, row.createdAt);
    },
    updateMember(actor, value, profile) {
      requireAdmin(actor);
      const email = typeof value === "string" ? normalizeEmail(value) : "";
      if (!validEmail(email)) throw new PlatformAuthError("请输入有效邮箱", 400);
      if (!isAllowed(email)) throw new PlatformAuthError("这个邮箱不在白名单里", 404);
      const current = profileOf(email);
      const nickname = profile.nickname === undefined ? current.nickname : parseNickname(profile.nickname);
      const tgId = profile.tgId === undefined ? current.tgId : parseTgId(profile.tgId);
      const tags = profile.tags === undefined ? null : parseTags(profile.tags);
      db.transaction(() => {
        db.prepare("INSERT INTO platform_member_profile (email, nickname, tg_id) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET nickname = excluded.nickname, tg_id = excluded.tg_id").run(email, nickname, tgId);
        if (tags) saveTags(email, tags);
      })();
      if (admins.has(email)) return entryOf(email, true, null);
      const row = db.prepare("SELECT created_at AS createdAt FROM platform_allowlist WHERE email = ?").get(email) as { createdAt: number };
      return entryOf(email, false, row.createdAt);
    },
    removeAllowed(actor, value) {
      requireAdmin(actor);
      const email = typeof value === "string" ? normalizeEmail(value) : "";
      if (!validEmail(email)) throw new PlatformAuthError("请输入有效邮箱", 400);
      if (admins.has(email) || email === normalizeEmail(actor.email)) throw new PlatformAuthError("不能删除配置中的管理员或自己", 409);
      db.transaction(() => {
        db.prepare("DELETE FROM platform_allowlist WHERE email = ?").run(email);
        db.prepare("DELETE FROM platform_member_profile WHERE email = ?").run(email);
        db.prepare("DELETE FROM platform_member_tag WHERE email = ?").run(email);
        db.prepare('DELETE FROM "session" WHERE "userId" IN (SELECT id FROM "user" WHERE lower(email) = ?)').run(email);
      })();
    },
    renameTag(actor, from, to) {
      requireAdmin(actor);
      const next = parseTag(to);
      const exists = (tag: string) => Boolean(db.prepare("SELECT 1 FROM platform_member_tag WHERE tag = ? LIMIT 1").get(tag));
      if (!exists(from)) throw new PlatformAuthError("没有这个标签", 404);
      if (next === from) return;
      if (exists(next)) throw new PlatformAuthError("已经有这个标签", 409);
      db.prepare("UPDATE platform_member_tag SET tag = ? WHERE tag = ?").run(next, from);
    },
    deleteTag(actor, tag) {
      requireAdmin(actor);
      if (!db.prepare("DELETE FROM platform_member_tag WHERE tag = ?").run(tag).changes) throw new PlatformAuthError("没有这个标签", 404);
    },
    sessionSettings(actor) { requireAdmin(actor); return { ...sessionCfg }; },
    setSessionSettings(actor, input) {
      requireAdmin(actor);
      const { idleDays, maxDays } = input;
      if (!Number.isInteger(idleDays) || !Number.isInteger(maxDays) || (idleDays as number) < 1 || (maxDays as number) < 1 || (idleDays as number) > MAX_SESSION_DAYS || (maxDays as number) > MAX_SESSION_DAYS) throw new PlatformAuthError(`请填 1 到 ${MAX_SESSION_DAYS} 的整数`, 400);
      if ((idleDays as number) > (maxDays as number)) throw new PlatformAuthError("空闲天数不能超过最长天数", 400);
      const next = { idleDays: idleDays as number, maxDays: maxDays as number };
      db.transaction(() => {
        const save = db.prepare("INSERT INTO platform_auth_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
        save.run("session_idle_days", String(next.idleDays));
        save.run("session_max_days", String(next.maxDays));
      })();
      sessionCfg = next;
      auth = build(next.idleDays);
      return { ...sessionCfg };
    },
    close() { db.close(); },
  };
}
