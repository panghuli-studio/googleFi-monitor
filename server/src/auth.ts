import Database from "better-sqlite3";
import { betterAuth } from "better-auth";
import { getSessionCookie } from "better-auth/cookies";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { adminPassword } from "./admin-password.ts";
import { AUTH_SCHEMA } from "./auth-schema.ts";
import { privateHost } from "./private-host.ts";

export interface AuthOptions {
  dataDir: string;
  publicUrl: string;
  secret?: string;
  /** `ADMIN_PASSWORD`; without it a password is generated into the data directory. */
  password?: string;
  log?: (message: string) => void;
}

export interface AuthStatus {
  authenticated: boolean;
}

export interface Auth {
  readonly origin: string;
  status(headers: Headers): Promise<AuthStatus>;
  /** The signed-in session, and the cookies that must go back to the browser to keep it sliding. */
  session(headers: Headers): Promise<{ id: string; setCookies: string[] } | null>;
  login(request: Request, password: string, clientIp: string): Promise<Response>;
  signOut(request: Request, clientIp: string): Promise<Response>;
  close(): void;
}

/** Better Auth identifies accounts by email; there is only this one. */
const LOCAL_ADMIN = "admin@googlefi.invalid";
const DAY = 86400;
const IDLE_DAYS = 7;
const MAX_DAYS = 30;
const IP_HEADER = "x-googlefi-client-ip";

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
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("PUBLIC_URL must be the site root URL, e.g. https://fi.example.com");
  if (url.protocol === "http:" && !privateHost(url.hostname)) throw new Error("A public PUBLIC_URL must use https; http is only allowed for localhost, private network and tailnet addresses");
  if (options.secret !== undefined && options.secret.trim().length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  const log = options.log ?? console.log;
  const secure = url.protocol === "https:";

  mkdirSync(options.dataDir, { recursive: true, mode: 0o700 });
  const db = new Database(join(options.dataDir, "auth.sqlite"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.transaction(() => {
    if (db.pragma("user_version", { simple: true }) === 0) {
      db.exec(AUTH_SCHEMA);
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

  mkdirSync(options.dataDir, { recursive: true, mode: 0o700 });
  const password = adminPassword(options.dataDir, options.password, log);
  // Makes the stored hash match the deployment's password; a changed password ends every session.
  const ready = (async () => {
    const ctx = await auth.$context;
    const existing = await ctx.internalAdapter.findUserByEmail(LOCAL_ADMIN, { includeAccounts: true });
    const credential = existing?.accounts.find((a) => a.providerId === "credential");
    if (credential?.password && (await ctx.password.verify({ hash: credential.password, password }))) return;
    const hash = await ctx.password.hash(password);
    // The source argument is only read by a validateUserInfo hook, and none is configured.
    const user = existing?.user ?? (await ctx.internalAdapter.createUser({ email: LOCAL_ADMIN, name: "管理员", emailVerified: true }, { method: "email-password" }));
    if (credential) await ctx.internalAdapter.updatePassword(user.id, hash);
    else await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
    db.prepare('DELETE FROM "session" WHERE "userId" = ?').run(user.id);
  })();
  // Requests still see the failure through `await ready`; this only keeps a shutdown mid-write from crashing.
  ready.catch((e: Error) => { if (db.open) log(`Failed to write the admin password: ${e.message}`); });

  const forward = (request: Request, clientIp: string) => {
    const headers = new Headers(request.headers);
    headers.set(IP_HEADER, clientIp);
    return auth.handler(new Request(request, { headers }));
  };

  const session: Auth["session"] = async (headers) => {
    await ready;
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

  return {
    origin: url.origin,
    session,
    async status(headers) {
      return { authenticated: Boolean(await session(headers)) };
    },
    async login(request, password, clientIp) {
      await ready;
      const headers = new Headers(request.headers);
      headers.set("content-type", "application/json");
      headers.delete("content-length");
      return forward(new Request(`${url.origin}/api/auth/sign-in/email`, { method: "POST", headers, body: JSON.stringify({ email: LOCAL_ADMIN, password }) }), clientIp);
    },
    signOut: forward,
    close() {
      db.close();
    },
  };
}
