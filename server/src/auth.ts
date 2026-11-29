import Database from "better-sqlite3";
import { betterAuth } from "better-auth";
import { getSessionCookie } from "better-auth/cookies";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isIPv4 } from "node:net";
import { join } from "node:path";
import { PLATFORM_AUTH_MIGRATIONS } from "./platform-auth-schema.ts";

export interface AuthOptions {
  dataDir: string;
  publicUrl: string;
  secret?: string;
  log?: (message: string) => void;
}

export interface AuthStatus {
  authenticated: boolean;
  setupRequired: boolean;
}

export interface Auth {
  readonly origin: string;
  status(headers: Headers): Promise<AuthStatus>;
  /** The signed-in session, and the cookies that must go back to the browser to keep it sliding. */
  session(headers: Headers): Promise<{ id: string; setCookies: string[] } | null>;
  setup(code: unknown, password: unknown): Promise<{ ok: true } | { ok: false; status: 400 | 403 | 409; error: string }>;
  login(request: Request, password: string, clientIp: string): Promise<Response>;
  signOut(request: Request, clientIp: string): Promise<Response>;
  resetPassword(): void;
  close(): void;
}

/** Better Auth identifies accounts by email; there is only this one. */
const LOCAL_ADMIN = "admin@googlefi.invalid";
const DAY = 86400;
const IDLE_DAYS = 7;
const MAX_DAYS = 30;
const IP_HEADER = "x-googlefi-client-ip";

/** Hosts where plain HTTP is tolerated: this machine, a LAN or a tailnet. */
function privateHost(host: string): boolean {
  if (host === "localhost" || host === "[::1]" || host.endsWith(".local") || host.endsWith(".ts.net")) return true;
  if (!isIPv4(host)) return !host.includes(".") && !host.includes(":");
  const [a, b] = host.split(".").map(Number);
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

function persistedSecret(dataDir: string): string {
  const file = join(dataDir, "auth-secret");
  try {
    writeFileSync(file, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  return readFileSync(file, "utf8").trim();
}

export function createAuth(options: AuthOptions): Auth {
  const url = new URL(options.publicUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("PUBLIC_URL 必须是网站首页地址，例如 https://fi.example.com");
  if (url.protocol === "http:" && !privateHost(url.hostname)) throw new Error("公网地址的 PUBLIC_URL 必须用 https；http 只允许本机、内网和 tailnet 地址");
  if (options.secret !== undefined && options.secret.trim().length < 32) throw new Error("AUTH_SECRET 至少 32 个字符");
  const log = options.log ?? console.log;
  const secure = url.protocol === "https:";

  mkdirSync(options.dataDir, { recursive: true, mode: 0o700 });
  const db = new Database(join(options.dataDir, "auth.sqlite"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.transaction(() => {
    if (db.pragma("user_version", { simple: true }) === 0) {
      db.exec(PLATFORM_AUTH_MIGRATIONS[0]);
      db.pragma("user_version = 1");
    }
  })();

  const auth = betterAuth({
    database: db,
    secret: options.secret?.trim() ?? persistedSecret(options.dataDir),
    baseURL: url.origin,
    basePath: "/api/auth",
    trustedOrigins: [url.origin],
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 10 },
    session: { expiresIn: IDLE_DAYS * DAY, updateAge: DAY, cookieCache: { enabled: false } },
    advanced: {
      cookiePrefix: "googlefi",
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
      ipAddress: { ipAddressHeaders: [IP_HEADER] },
    },
    rateLimit: { enabled: true, storage: "database", window: 60, max: 60, customRules: { "/sign-in/email": { window: 60, max: 5 } } },
    logger: { disabled: true },
  });

  const hasPassword = () => Boolean(db.prepare(`SELECT 1 FROM "account" a JOIN "user" u ON u.id = a."userId" WHERE u.email = ? AND a."providerId" = 'credential'`).get(LOCAL_ADMIN));

  // Held in memory and printed to the log: only someone who can read the server's output may claim the admin password.
  let setupCode: string | null = null;
  const pendingSetupCode = () => {
    if (hasPassword()) return (setupCode = null);
    if (!setupCode) {
      setupCode = randomBytes(16).toString("hex");
      log(`尚未设置管理员密码。打开 ${url.origin} 并输入设置码：${setupCode}`);
    }
    return setupCode;
  };
  pendingSetupCode();

  const forward = (request: Request, clientIp: string) => {
    const headers = new Headers(request.headers);
    headers.set(IP_HEADER, clientIp);
    return auth.handler(new Request(request, { headers }));
  };

  const session: Auth["session"] = async (headers) => {
    if (!getSessionCookie(headers, { cookiePrefix: "googlefi" })) return null;
    const result = await auth.api.getSession({ headers, returnHeaders: true });
    const found = result.response;
    if (!found) return null;
    if (Date.now() - new Date(found.session.createdAt).getTime() >= MAX_DAYS * DAY * 1000) {
      db.prepare('DELETE FROM "session" WHERE id = ?').run(found.session.id);
      return null;
    }
    return { id: found.session.id, setCookies: result.headers.getSetCookie() };
  };

  let settingUp = false;

  return {
    origin: url.origin,
    session,
    async status(headers) {
      return { authenticated: Boolean(await session(headers)), setupRequired: pendingSetupCode() !== null };
    },
    async setup(code, password) {
      const expected = pendingSetupCode();
      if (!expected || settingUp) return { ok: false, status: 409, error: "管理员密码已经设置过" };
      const given = Buffer.from(typeof code === "string" ? code.trim() : "");
      if (given.length !== expected.length || !timingSafeEqual(given, Buffer.from(expected))) return { ok: false, status: 403, error: "设置码不正确，请查看服务端日志" };
      if (typeof password !== "string" || password.length < 10 || password.length > 128) return { ok: false, status: 400, error: "密码需要 10 到 128 个字符" };
      settingUp = true;
      try {
        const ctx = await auth.$context;
        const hash = await ctx.password.hash(password);
        const existing = await ctx.internalAdapter.findUserByEmail(LOCAL_ADMIN);
        // The source argument is only read by a validateUserInfo hook, and none is configured.
        const user = existing?.user ?? (await ctx.internalAdapter.createUser({ email: LOCAL_ADMIN, name: "管理员", emailVerified: true }, { method: "email-password" }));
        await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
        setupCode = null;
        return { ok: true };
      } finally {
        settingUp = false;
      }
    },
    async login(request, password, clientIp) {
      const headers = new Headers(request.headers);
      headers.set("content-type", "application/json");
      headers.delete("content-length");
      return forward(new Request(`${url.origin}/api/auth/sign-in/email`, { method: "POST", headers, body: JSON.stringify({ email: LOCAL_ADMIN, password }) }), clientIp);
    },
    signOut: forward,
    resetPassword() {
      db.prepare('DELETE FROM "user" WHERE email = ?').run(LOCAL_ADMIN);
    },
    close() {
      db.close();
    },
  };
}
