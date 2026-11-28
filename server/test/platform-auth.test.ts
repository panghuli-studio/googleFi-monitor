import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import Database from "better-sqlite3";
import { createPlatformAuth, PlatformAuthError, type PlatformAuth, type PlatformAuthOptions } from "../src/platform-auth.ts";

const ORIGIN = "https://platform.test.example";
const SECRET = "d192645e61b94b30b4270e4ba3fa88c57f79c75dd35a4a2f";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "platform-test-key", alg: "RS256", use: "sig" };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (payload: Record<string, unknown>) => {
  const input = `${encode({ alg: "RS256", kid: jwk.kid })}.${encode(payload)}`;
  return `${input}.${sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url")}`;
};

function options(overrides: Partial<PlatformAuthOptions> = {}): PlatformAuthOptions {
  return { dataDir: mkdtempSync(join(tmpdir(), "fi-platform-auth-")), environment: "test", baseURL: ORIGIN, adminEmails: ["admin@example.com"], secret: SECRET, googleClientId: "platform-test-google", googleClientSecret: "not-a-real-google-secret", turnstileSiteKey: "test-site-key", turnstileSecretKey: "test-turnstile-secret", ...overrides };
}

async function flow(auth: PlatformAuth, email: string, subject = email, verified = true, claims: Record<string, unknown> = {}) {
  let nonce: string | null = null;
  const external: string[] = [];
  const network = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = String(input);
    external.push(url);
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") return Response.json({ success: true, action: "platform-login", hostname: new URL(auth.baseURL).hostname });
    if (url === "https://accounts.google.com/.well-known/openid-configuration") return Response.json({ issuer: "https://accounts.google.com", authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth", token_endpoint: "https://oauth2.googleapis.com/token", jwks_uri: "https://www.googleapis.com/oauth2/v3/certs", id_token_signing_alg_values_supported: ["RS256"], code_challenge_methods_supported: ["S256"] });
    if (url === "https://www.googleapis.com/oauth2/v3/certs") return Response.json({ keys: [jwk] });
    if (url === "https://oauth2.googleapis.com/token") {
      const body = new URLSearchParams(String(init?.body));
      assert.ok(body.get("code_verifier"), "the library must exchange a PKCE verifier");
      assert.equal(body.get("redirect_uri"), `${auth.baseURL}/api/auth/callback/google`);
      const at = Math.floor(Date.now() / 1000);
      return Response.json({ access_token: "do-not-store-google-access-token", refresh_token: "do-not-store-refresh-token", expires_in: 3600, token_type: "Bearer", id_token: jwt({ sub: subject, iss: "https://accounts.google.com", aud: "platform-test-google", email, email_verified: verified, name: "测试用户", iat: at, exp: at + 3600, ...(nonce ? { nonce } : {}), ...claims }) });
    }
    throw new Error(`测试禁止真实外部请求：${url}`);
  });
  try {
    const start = await auth.handler(new Request(`${auth.baseURL}/api/auth/sign-in/social`, { method: "POST", headers: { origin: auth.baseURL, "content-type": "application/json", "x-captcha-response": "single-use-test-token" }, body: JSON.stringify({ provider: "google", callbackURL: `${auth.baseURL}/`, errorCallbackURL: `${auth.baseURL}/?auth=error` }) }));
    const started = await start.json() as { url?: string; error?: string; message?: string };
    assert.equal(start.status, 200, JSON.stringify(started));
    assert.ok(started.url);
    const authorize = new URL(started.url);
    assert.equal(authorize.origin, "https://accounts.google.com");
    assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
    nonce = authorize.searchParams.get("nonce");
    assert.ok(nonce, "OIDC authorization must bind an ID-token nonce");
    const cookies = start.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]);
    const response = await auth.handler(new Request(`${auth.baseURL}/api/auth/callback/google?code=test-code&state=${encodeURIComponent(authorize.searchParams.get("state")!)}`, { headers: { cookie: cookies.join("; ") } }));
    const returned = response.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]);
    return { response, cookie: [...cookies, ...returned].join("; "), external, setCookies: response.headers.getSetCookie() };
  } finally { network.mock.restore(); }
}

const sessionRequest = (auth: PlatformAuth, cookie: string) => new Request(`${auth.baseURL}/api/private`, { headers: { cookie } });

test("unconfigured auth fails closed without exposing credentials or granting bootstrap access", async () => {
  const auth = await createPlatformAuth(options({ adminEmails: [], googleClientSecret: undefined }));
  assert.equal(auth.configured, false);
  assert.equal(auth.isAllowed("admin@example.com"), false);
  const status = await auth.status(new Request(ORIGIN));
  assert.deepEqual(status, { configured: false, authenticated: false, environment: { environment: "test", label: "测试环境", origin: ORIGIN }, turnstileSiteKey: null });
  assert.equal((await auth.handler(new Request(`${ORIGIN}/api/auth/sign-in/social`, { method: "POST" }))).status, 503);
  assert.equal(await auth.user(new Request(ORIGIN)), null);
  auth.close();
});

test("Google OAuth verifies signed identity, stores only platform sessions and gates live whitelist permissions", async () => {
  const opts = options();
  const auth = await createPlatformAuth(opts);
  const db = new Database(join(opts.dataDir, "platform.sqlite"));
  try {
    const login = await flow(auth, "admin@example.com", "google-admin-stable-sub");
    assert.equal(login.response.status, 302);
    assert.equal(login.response.headers.get("location"), `${ORIGIN}/`);
    const admin = await auth.user(sessionRequest(auth, login.cookie));
    assert.ok(admin?.admin);
    assert.equal(admin.email, "admin@example.com");
    assert.match(login.cookie, /__Secure-googlefi-test\.session_token=/);
    const sessionCookie = login.setCookies.find((cookie) => cookie.startsWith("__Secure-googlefi-test.session_token="))!;
    assert.match(sessionCookie, /httponly/i);
    assert.match(sessionCookie, /secure/i);
    assert.match(sessionCookie, /samesite=lax/i);
    assert.match(sessionCookie, /max-age=604800/i);
    const account = db.prepare('SELECT "accountId", "accessToken", "refreshToken", "idToken" FROM account').get() as Record<string, unknown>;
    assert.equal(account.accountId, "google-admin-stable-sub");
    assert.equal(account.accessToken, null);
    assert.equal(account.refreshToken, null);
    assert.equal(account.idToken, null);
    const entry = auth.addAllowed(admin, " Member@Example.com ");
    assert.equal(entry.email, "member@example.com");
    assert.equal(entry.admin, false);
    assert.equal(auth.addAllowed(admin, "member@example.com").createdAt, entry.createdAt, "duplicate add is idempotent");
    const memberLogin = await flow(auth, "member@example.com", "google-member-sub");
    const member = await auth.user(sessionRequest(auth, memberLogin.cookie));
    assert.ok(member && !member.admin);
    assert.throws(() => auth.addAllowed(member, "intruder@example.com"), (error) => error instanceof PlatformAuthError && error.status === 403);
    assert.throws(() => auth.removeAllowed(admin, "admin@example.com"), (error) => error instanceof PlatformAuthError && error.status === 409);
    assert.throws(() => auth.addAllowed(admin, "not-an-email"), (error) => error instanceof PlatformAuthError && error.status === 400);
    assert.equal(auth.listAllowlist(admin).length, 2);
    auth.removeAllowed(admin, "member@example.com");
    assert.equal(auth.isAllowed("member@example.com"), false);
    assert.equal(auth.sessionActive(member.sessionId, member.id), false);
    assert.equal(await auth.user(sessionRequest(auth, memberLogin.cookie)), null, "removal immediately revokes an existing session");
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM session WHERE "userId" = ?').get(member.id) as { n: number }).n, 0);
    const denied = await flow(auth, "member@example.com", "google-member-sub");
    assert.match(denied.response.headers.get("location")!, /auth=error/);
    assert.equal(await auth.user(sessionRequest(auth, denied.cookie)), null);
    const unverified = await flow(auth, "admin@example.com", "another-sub", false);
    assert.equal(await auth.user(sessionRequest(auth, unverified.cookie)), null);
  } finally { auth.close(); db.close(); }
});

test("captcha is required before Google redirects and forged callbacks cannot mint a session", async () => {
  const auth = await createPlatformAuth(options());
  try {
    const discovery = mock.method(globalThis, "fetch", async () => Response.json({ issuer: "https://accounts.google.com", authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth", token_endpoint: "https://oauth2.googleapis.com/token", jwks_uri: "https://www.googleapis.com/oauth2/v3/certs" }));
    const missing = await auth.handler(new Request(`${ORIGIN}/api/auth/sign-in/social`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ provider: "google", callbackURL: ORIGIN }) }));
    assert.equal(missing.status, 400);
    discovery.mock.restore();
    const network = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0]) => {
      if (String(input).includes(".well-known")) return Response.json({ issuer: "https://accounts.google.com", authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth", token_endpoint: "https://oauth2.googleapis.com/token", jwks_uri: "https://www.googleapis.com/oauth2/v3/certs" });
      throw new Error("forged callback must fail before token exchange");
    });
    try {
      const forged = await auth.handler(new Request(`${ORIGIN}/api/auth/callback/google?code=forged&state=forged`));
      assert.equal(forged.status, 302);
      assert.equal(await auth.user(new Request(ORIGIN)), null);
    } finally { network.mock.restore(); }
    assert.equal((await auth.handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, { method: "POST" }))).status, 404);
  } finally { auth.close(); }
});

test("session logout, absolute expiry and environment boundaries are enforced in SQLite", async () => {
  const opts = options();
  const auth = await createPlatformAuth(opts);
  const db = new Database(join(opts.dataDir, "platform.sqlite"));
  try {
    let login = await flow(auth, "admin@example.com");
    let actor = await auth.user(sessionRequest(auth, login.cookie));
    assert.ok(actor);
    assert.equal(auth.sessionActive(actor.sessionId, actor.id), true);
    assert.equal(auth.sessionActive(actor.sessionId, "another-user"), false);
    db.prepare('UPDATE session SET "createdAt" = ?, "expiresAt" = ? WHERE id = ?').run(Date.now() - 30 * 86400_000 - 1, Date.now() + 7 * 86400_000, actor.sessionId);
    assert.equal(auth.sessionActive(actor.sessionId, actor.id), false);
    assert.equal(await auth.user(sessionRequest(auth, login.cookie)), null);
    login = await flow(auth, "admin@example.com");
    actor = await auth.user(sessionRequest(auth, login.cookie));
    assert.ok(actor);
    db.prepare('UPDATE session SET "updatedAt" = ?, "expiresAt" = ? WHERE id = ?').run(Date.now() - 2 * 86400_000, Date.now() + 5 * 86400_000, actor.sessionId);
    const refreshRequest = sessionRequest(auth, login.cookie);
    assert.ok(await auth.user(refreshRequest));
    assert.ok(auth.responseHeaders(refreshRequest).getSetCookie().some((cookie) => cookie.includes("session_token=")), "sliding refresh cookies are available to the HTTP platform wrapper");
    const production = await createPlatformAuth(options({ environment: "production", baseURL: "https://production.example" }));
    const noNetwork = mock.method(globalThis, "fetch", async () => { throw new Error("anonymous or foreign-environment sessions must not contact Google"); });
    try {
      assert.equal(await production.user(sessionRequest(production, login.cookie)), null);
      assert.equal((await production.status(new Request(production.baseURL))).authenticated, false);
      assert.equal(noNetwork.mock.calls.length, 0);
    } finally { noNetwork.mock.restore(); production.close(); }
    const out = await auth.handler(new Request(`${ORIGIN}/api/auth/sign-out`, { method: "POST", headers: { origin: ORIGIN, cookie: login.cookie, "content-type": "application/json" }, body: "{}" }));
    assert.equal(out.status, 200);
    assert.equal(auth.sessionActive(actor.sessionId, actor.id), false);
    assert.equal(await auth.user(sessionRequest(auth, login.cookie)), null);
  } finally { db.close(); auth.close(); }
  await assert.rejects(createPlatformAuth({ ...opts, environment: "production" }), /另一个环境/);
});


test("signed Google tokens with a wrong issuer or audience are rejected", async () => {
  const auth = await createPlatformAuth(options());
  try {
    for (const claims of [{ aud: "another-client" }, { iss: "https://attacker.example" }, { nonce: "wrong-nonce" }]) {
      const attempt = await flow(auth, "admin@example.com", "google-admin-sub", true, claims);
      assert.equal(await auth.user(sessionRequest(auth, attempt.cookie)), null);
      assert.match(attempt.response.headers.get("location")!, /auth=error/);
    }
  } finally { auth.close(); }
});

test("Turnstile hostname and action cannot be replayed across environments or forms", async () => {
  const auth = await createPlatformAuth(options());
  try {
    for (const answer of [{ success: true, hostname: "production.example", action: "platform-login" }, { success: true, hostname: new URL(ORIGIN).hostname, action: "another-form" }]) {
      const network = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0]) => {
        if (String(input).includes(".well-known")) return Response.json({ issuer: "https://accounts.google.com", authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth", token_endpoint: "https://oauth2.googleapis.com/token", jwks_uri: "https://www.googleapis.com/oauth2/v3/certs" });
        assert.equal(String(input), "https://challenges.cloudflare.com/turnstile/v0/siteverify");
        return Response.json(answer);
      });
      try {
        const response = await auth.handler(new Request(`${ORIGIN}/api/auth/sign-in/social`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", "x-captcha-response": "wrong-context" }, body: JSON.stringify({ provider: "google", callbackURL: `${ORIGIN}/` }) }));
        assert.equal(response.status, 403);
        assert.equal(await auth.user(new Request(ORIGIN)), null);
      } finally { network.mock.restore(); }
    }
  } finally { auth.close(); }
});

const asError = (status: number) => (error: unknown) => error instanceof PlatformAuthError && error.status === status;

test("member nickname and Telegram ID are validated, editable for every member and dropped on removal", async () => {
  const auth = await createPlatformAuth(options());
  try {
    const login = await flow(auth, "admin@example.com");
    const admin = (await auth.user(sessionRequest(auth, login.cookie)))!;
    assert.deepEqual(auth.listAllowlist(admin).map((e) => [e.nickname, e.tgId]), [["", ""]]);
    const added = auth.addAllowed(admin, "member@example.com", { nickname: " Alice ", tgId: "200300400" });
    assert.equal(added.nickname, "Alice");
    assert.equal(added.tgId, "200300400");
    assert.equal(auth.updateMember(admin, "ADMIN@example.com", { nickname: "我" }).nickname, "我", "environment admins can edit their own profile");
    assert.equal(auth.updateMember(admin, "member@example.com", { tgId: "" }).tgId, "", "empty clears the ID");
    assert.equal(auth.updateMember(admin, "member@example.com", { tgId: "" }).nickname, "Alice", "omitted fields stay unchanged");
    for (const tgId of ["1234", "1234567890123456", "12ab5", "@alice", 12345]) assert.throws(() => auth.updateMember(admin, "member@example.com", { tgId }), asError(400), String(tgId));
    assert.throws(() => auth.updateMember(admin, "member@example.com", { nickname: "字".repeat(21) }), asError(400));
    assert.throws(() => auth.addAllowed(admin, "bad@example.com", { tgId: "abc" }), asError(400));
    assert.equal(auth.isAllowed("bad@example.com"), false, "a rejected profile must not leave the member added");
    assert.throws(() => auth.updateMember(admin, "stranger@example.com", { nickname: "x" }), asError(404));
    const memberLogin = await flow(auth, "member@example.com");
    const member = (await auth.user(sessionRequest(auth, memberLogin.cookie)))!;
    assert.throws(() => auth.updateMember(member, "member@example.com", { nickname: "x" }), asError(403));
    auth.updateMember(admin, "member@example.com", { tgId: "200300400" });
    auth.removeAllowed(admin, "member@example.com");
    assert.deepEqual(auth.addAllowed(admin, "member@example.com").tgId, "", "removal drops the stored profile");
  } finally { auth.close(); }
});

test("session lifetime settings are admin-only, validated, applied to new sessions and persisted", async () => {
  const opts = options();
  let auth = await createPlatformAuth(opts);
  const dbPath = join(opts.dataDir, "platform.sqlite");
  try {
    const login = await flow(auth, "admin@example.com");
    const admin = (await auth.user(sessionRequest(auth, login.cookie)))!;
    assert.deepEqual(auth.sessionSettings(admin), { idleDays: 7, maxDays: 30 });
    const memberAdded = auth.addAllowed(admin, "member@example.com");
    const memberLogin = await flow(auth, memberAdded.email);
    const member = (await auth.user(sessionRequest(auth, memberLogin.cookie)))!;
    assert.throws(() => auth.sessionSettings(member), asError(403));
    assert.throws(() => auth.setSessionSettings(member, { idleDays: 1, maxDays: 2 }), asError(403));
    for (const bad of [{ idleDays: 0, maxDays: 30 }, { idleDays: 7, maxDays: 366 }, { idleDays: 1.5, maxDays: 30 }, { idleDays: "7", maxDays: 30 }, { idleDays: 31, maxDays: 30 }, {}]) assert.throws(() => auth.setSessionSettings(admin, bad), asError(400), JSON.stringify(bad));
    assert.deepEqual(auth.sessionSettings(admin), { idleDays: 7, maxDays: 30 }, "rejected input changes nothing");
    assert.deepEqual(auth.setSessionSettings(admin, { idleDays: 3, maxDays: 10 }), { idleDays: 3, maxDays: 10 });
    const fresh = await flow(auth, "admin@example.com");
    assert.match(fresh.setCookies.find((cookie) => cookie.startsWith("__Secure-googlefi-test.session_token="))!, /max-age=259200/i, "new sessions use the new idle lifetime");
    const db = new Database(dbPath);
    try {
      db.prepare('UPDATE session SET "createdAt" = ? WHERE id = ?').run(Date.now() - 11 * 86400_000, admin.sessionId);
      assert.equal(auth.sessionActive(admin.sessionId, admin.id), false, "the new absolute limit applies to existing sessions");
    } finally { db.close(); }
  } finally { auth.close(); }
  auth = await createPlatformAuth(opts);
  try {
    const login = await flow(auth, "admin@example.com");
    const admin = (await auth.user(sessionRequest(auth, login.cookie)))!;
    assert.deepEqual(auth.sessionSettings(admin), { idleDays: 3, maxDays: 10 }, "settings survive a restart");
  } finally { auth.close(); }
});

test("member tags are validated, ordered, persisted, shared across members and dropped on removal", async () => {
  const opts = options();
  let auth = await createPlatformAuth(opts);
  try {
    const login = await flow(auth, "admin@example.com");
    const admin = (await auth.user(sessionRequest(auth, login.cookie)))!;
    assert.deepEqual(auth.listAllowlist(admin)[0].tags, []);
    const added = auth.addAllowed(admin, "member@example.com", { tags: [" 朋友 ", "#测试"] });
    assert.deepEqual(added.tags, ["朋友", "测试"], "trimmed, leading # dropped, order kept");
    assert.deepEqual(auth.updateMember(admin, "member@example.com", { nickname: "A" }).tags, ["朋友", "测试"], "omitted tags stay unchanged");
    assert.deepEqual(auth.updateMember(admin, "member@example.com", { tags: ["测试", "家人"] }).tags, ["测试", "家人"], "tags are replaced as a whole");
    assert.deepEqual(auth.updateMember(admin, "admin@example.com", { tags: ["测试"] }).tags, ["测试"], "environment admins can be tagged too");
    for (const tags of [["a", "a"], ["1", "2", "3", "4", "5", "6"], ["字".repeat(11)], [""], ["#"], [1], "x", null]) assert.throws(() => auth.updateMember(admin, "member@example.com", { tags }), asError(400), JSON.stringify(tags));
    assert.deepEqual(auth.listAllowlist(admin).find((e) => e.email === "member@example.com")!.tags, ["测试", "家人"], "rejected input changes nothing");
    assert.throws(() => auth.addAllowed(admin, "bad@example.com", { tags: ["a", "a"] }), asError(400));
    assert.equal(auth.isAllowed("bad@example.com"), false, "a rejected tag list must not leave the member added");
    const memberLogin = await flow(auth, "member@example.com");
    const member = (await auth.user(sessionRequest(auth, memberLogin.cookie)))!;
    assert.throws(() => auth.updateMember(member, "member@example.com", { tags: [] }), asError(403));
    assert.throws(() => auth.renameTag(member, "测试", "x"), asError(403));
    assert.throws(() => auth.deleteTag(member, "测试"), asError(403));
    auth.close();
    auth = await createPlatformAuth(opts);
    const again = await flow(auth, "admin@example.com");
    const admin2 = (await auth.user(sessionRequest(auth, again.cookie)))!;
    assert.deepEqual(auth.listAllowlist(admin2).find((e) => e.email === "member@example.com")!.tags, ["测试", "家人"], "tags survive a restart");
    auth.removeAllowed(admin2, "member@example.com");
    assert.deepEqual(auth.addAllowed(admin2, "member@example.com").tags, [], "removal drops the member's tags");
  } finally { auth.close(); }
});

test("renaming or deleting a tag applies to every member and respects the rules", async () => {
  const auth = await createPlatformAuth(options());
  try {
    const login = await flow(auth, "admin@example.com");
    const admin = (await auth.user(sessionRequest(auth, login.cookie)))!;
    auth.addAllowed(admin, "a@example.com", { tags: ["朋友", "测试"] });
    auth.addAllowed(admin, "b@example.com", { tags: ["测试"] });
    const tagsOf = (email: string) => auth.listAllowlist(admin).find((e) => e.email === email)!.tags;
    auth.renameTag(admin, "测试", "内测");
    assert.deepEqual([tagsOf("a@example.com"), tagsOf("b@example.com")], [["朋友", "内测"], ["内测"]], "rename reaches every member and keeps order");
    assert.throws(() => auth.renameTag(admin, "内测", "朋友"), asError(409), "renaming into an existing tag is refused");
    assert.throws(() => auth.renameTag(admin, "内测", "字".repeat(11)), asError(400));
    assert.throws(() => auth.renameTag(admin, "内测", " "), asError(400));
    assert.throws(() => auth.renameTag(admin, "没有", "x"), asError(404));
    auth.renameTag(admin, "内测", "内测");
    assert.deepEqual(tagsOf("b@example.com"), ["内测"], "renaming to the same name is a no-op");
    auth.deleteTag(admin, "内测");
    assert.deepEqual([tagsOf("a@example.com"), tagsOf("b@example.com")], [["朋友"], []], "delete removes the tag from every member only");
    assert.equal(auth.isAllowed("b@example.com"), true, "members stay in the allowlist");
    assert.throws(() => auth.deleteTag(admin, "内测"), asError(404));
  } finally { auth.close(); }
});
