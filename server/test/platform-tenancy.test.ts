import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, mock } from "node:test";
import { BotRunner } from "../src/bot.ts";
import { HostingPlatform, platformDataDirectory } from "../src/platform.ts";
import { PlatformAuthError } from "../src/platform-auth.ts";
import type { PlatformIdentityProvider, PlatformUser } from "../src/platform-contract.ts";
import { Service } from "../src/service.ts";
import type { LoginSession } from "../src/login.ts";
import { bindAccount, currentVersion, getSetting, loadConfig, saveConfig, setSetting } from "../src/store.ts";
import { configuredDb, ACCOUNT } from "./helpers.ts";

const profile = { environment: "test" as const, label: "测试环境", origin: "https://test.example" };
const users: Record<string, PlatformUser> = {
  alice: { id: "google-alice", email: "alice@example.test", admin: true, sessionId: "alice-session" },
  bob: { id: "google-bob", email: "bob@example.test", admin: false, sessionId: "bob-session" },
  aliceOtherSession: { id: "google-alice", email: "alice@example.test", admin: true, sessionId: "other-session" },
};

function setup() {
  const allowed = new Set([users.alice.email, users.bob.email]);
  const services = new Map<string, Service>();
  const sends: { token: string | null; chat: string; text: string }[] = [];
  const auth: PlatformIdentityProvider = {
    configured: true,
    handler: async () => Response.json({ error: "auth handled elsewhere" }, { status: 401 }),
    user: async (request) => {
      const user = users[request.headers.get("x-test-user") ?? ""];
      return user && allowed.has(user.email) ? user : null;
    },
    status: async () => ({ configured: true, authenticated: false }),
    responseHeaders: () => new Headers(),
    isAllowed: (email) => allowed.has(email),
    sessionActive: (sessionId, userId) => Object.values(users).some((user) => user.sessionId === sessionId && user.id === userId && allowed.has(user.email)),
    listAllowlist: () => [], addAllowed: () => { throw new Error("unused"); }, updateMember: () => { throw new Error("unused"); }, removeAllowed: () => {}, renameTag: () => { throw new Error("unused"); }, deleteTag: () => { throw new Error("unused"); }, sessionSettings: () => ({ idleDays: 7, maxDays: 30 }), setSessionSettings: () => { throw new Error("unused"); },
  };
  const root = mkdtempSync(join(tmpdir(), "fi-platform-test-"));
  let localReads = 0;
  const platform = new HostingPlatform({ auth, profile, dataRoot: root, encryptionKey: Buffer.alloc(32, 7), staticRoot: "/nonexistent", officialBotToken: "111111:OFFICIAL_TOKEN_FOR_TEST_ONLY", officialBotUsername: "official_example_bot",
    verifyBot: async (token) => ({ username: token.startsWith("111111:") ? "official_example_bot" : "custom_example_bot" }),
    sender: { async send(token, chat, text) { sends.push({ token, chat, text }); } },
    serviceFactory(options) {
      const svc = new Service({ ...options, fetcher: async () => { localReads++; throw new Error("test forbids Google requests"); } });
      svc.login.start = async () => {
        svc.loginSession = { id: "fake-session", startedAt: Date.now(), websockifyPort: 12345, async close() {}, touch() {} } as unknown as LoginSession;
        return svc.loginSession;
      };
      services.set(options.dataDir.split("/").at(-1)!, svc);
      return svc;
    },
  });
  const call = (user: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => platform.app.request(path, {
    method,
    headers: { host: "test.example", origin: profile.origin, "content-type": "application/json", ...(user ? { "x-test-user": user } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const svcFor = (user: string) => services.get(platform.registry.list().find((row) => row.userId === users[user].id)!.id)!;
  const seed = (user: string) => {
    const svc = svcFor(user);
    const source = configuredDb((cfg) => { for (const card of cfg.cards) card.displayName = `${user}-${card.displayName}`; });
    saveConfig(svc.db, loadConfig(source), currentVersion(svc.db));
    bindAccount(svc.db, ACCOUNT);
    setSetting(svc.db, "storage_state", JSON.stringify({ cookies: [{ name: "SID", value: `${user}-session-cookie-secret`, domain: ".google.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" }], origins: [] }));
    source.close();
  };
  return { platform, auth, root, services, allowed, call, svcFor, seed, sends, reads: () => localReads };
}

test("platform authenticates each request and isolates users, secrets, pairing, bots and revoked membership", async (t) => {
  const s = setup();
  t.after(() => s.platform.close());
  const { call } = s;
  assert.equal((await call(null, "GET", "/api/state")).status, 401);
  assert.equal((await call(null, "POST", "/relay/pair", { code: "x".repeat(1024 * 1024) })).status, 413);
  assert.equal((await call("alice", "PUT", "/api/platform/bot", { mode: "official" }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await call("alice", "GET", "/healthz")).status, 404);
  for (const user of ["alice", "bob"]) { assert.equal((await call(user, "GET", "/api/state")).status, 200); s.seed(user); }
  const a = s.svcFor("alice"), b = s.svcFor("bob");
  assert.notEqual(a.db, b.db);
  assert.notEqual(a.dataDir, b.dataDir);
  assert.match(getSetting(a.db, "storage_state")!, /alice-session-cookie-secret/);
  const aEncrypted = (a.db.prepare("SELECT value FROM settings WHERE key='storage_state'").get() as { value: string }).value;
  const bEncrypted = (b.db.prepare("SELECT value FROM settings WHERE key='storage_state'").get() as { value: string }).value;
  b.db.prepare("UPDATE settings SET value=? WHERE key='storage_state'").run(aEncrypted);
  assert.throws(() => getSetting(b.db, "storage_state"), "another tenant cannot decrypt this ciphertext");
  b.db.prepare("UPDATE settings SET value=? WHERE key='storage_state'").run(bEncrypted);
  assert.match((a.db.prepare("SELECT value FROM settings WHERE key='storage_state'").get() as { value: string }).value, /^enc:v1:/);
  assert.doesNotMatch(readFileSync(join(a.dataDir, "googlefi-monitor.db")).toString(), /alice-session-cookie-secret/);
  const stateA = await (await call("alice", "GET", "/api/state")).text();
  assert.match(stateA, /alice-主卡/);
  assert.doesNotMatch(stateA, /bob-主卡|OFFICIAL_TOKEN|session-cookie-secret/);
  await call("alice", "PUT", `/api/accounts/${ACCOUNT}`, { name: "Alice plan" });
  const stateB = await (await call("bob", "GET", "/api/state")).text();
  assert.doesNotMatch(stateB, /Alice plan|alice-主卡/);
  const bot = await (await call("alice", "GET", "/api/platform/bot")).json() as { mode: string; configured: boolean };
  assert.equal(bot.mode, "official"); assert.equal(bot.configured, true);
  const inviteA = await (await call("alice", "POST", "/api/contacts/main/invite")).json() as { link: string };
  const inviteB = await (await call("bob", "POST", "/api/contacts/main/invite")).json() as { link: string };
  const startA = new URL(inviteA.link).searchParams.get("start")!;
  const startB = new URL(inviteB.link).searchParams.get("start")!;
  assert.ok(startA.length <= 64);
  assert.match(s.platform.handleOfficialMessage("1001", `/start ${startA}`), /已接通/);
  assert.match(s.platform.handleOfficialMessage("1002", `/start ${startB}`), /已接通/);
  assert.match(s.platform.handleOfficialMessage("1001", "/usage"), /alice-主卡/);
  assert.doesNotMatch(s.platform.handleOfficialMessage("1001", "/usage"), /bob-主卡/);
  assert.doesNotMatch(s.platform.handleOfficialMessage("1002", "/usage"), /alice-主卡/);
  const codeA = (await (await call("alice", "POST", "/api/telegram/relay/pairing")).json() as { code: string }).code;
  const codeB = (await (await call("bob", "POST", "/api/telegram/relay/pairing")).json() as { code: string }).code;
  assert.notEqual(codeA.split(".")[0], codeB.split(".")[0]);
  assert.equal((await call(null, "POST", "/relay/pair", { code: codeA, name: "plugin" }, { "x-googlefi-environment": "production" })).status, 409);
  const pairA = await (await call(null, "POST", "/relay/pair", { code: codeA, name: "plugin" }, { "x-googlefi-environment": "test" })).json() as { token: string };
  const pairB = await (await call(null, "POST", "/relay/pair", { code: codeB, name: "plugin" }, { "x-googlefi-environment": "test" })).json() as { token: string };
  assert.match(pairA.token, /^[a-f0-9]{32}\./);
  const relay = (token: string) => call(null, "GET", "/relay/state", undefined, { "x-googlefi-environment": "test", authorization: `Bearer ${token}` });
  assert.equal((await relay(pairA.token)).status, 200);
  assert.equal((await call(null, "GET", "/api/state", undefined, { authorization: `Bearer ${pairA.token}` })).status, 401, "plugin credentials never authorize management APIs");
  assert.equal((await relay(pairB.token.split(".")[0] + "." + pairA.token.split(".")[1])).status, 401, "tenant prefix is only a router, not authority");
  const customToken = "222222:ABCDEFGHIJKLMNOPQRSTUVWX";
  assert.equal((await call("alice", "PUT", "/api/platform/bot", { mode: "custom", token: customToken })).status, 200);
  assert.equal((await call("bob", "PUT", "/api/platform/bot", { mode: "custom", token: customToken })).status, 409);
  assert.equal((await call("bob", "PUT", "/api/platform/bot", { mode: "custom", token: "111111:OFFICIAL_TOKEN_FOR_TEST_ONLY" })).status, 409);
  assert.match(s.platform.handleOfficialMessage("1002", "/usage"), /bob-主卡/, "another user's bot switch cannot clear Bob's binding");
  assert.doesNotMatch(s.platform.handleOfficialMessage("1001", "/usage"), /alice-主卡/);
  assert.match((a.db.prepare("SELECT value FROM settings WHERE key='telegram_token'").get() as { value: string }).value, /^enc:v1:/);
  assert.equal((await call("alice", "PUT", "/api/telegram/token", { token: customToken })).status, 409);
  s.allowed.delete(users.alice.email);
  assert.equal((await call("alice", "GET", "/api/state")).status, 401);
  assert.equal((await relay(pairA.token)).status, 401);
  assert.equal((await a.collectNow()).ok, false);
  assert.equal(s.reads(), 0);
});

test("noVNC is bound to both authenticated user and initiating app session", async (t) => {
  const s = setup(); t.after(() => s.platform.close());
  assert.equal((await s.call("alice", "POST", "/api/login/start")).status, 200);
  const request = (user: string, origin = profile.origin) => new Request(profile.origin + "/api/login/vnc", { headers: { "x-test-user": user, origin } });
  assert.equal(await s.platform.vncPort(request("alice")), 12345);
  assert.equal(await s.platform.vncPort(request("bob")), null);
  assert.equal(await s.platform.vncPort(request("aliceOtherSession")), null);
  assert.equal(await s.platform.vncPort(request("alice", "https://evil.example")), null);
  assert.equal((await s.call("aliceOtherSession", "POST", "/api/login/cancel")).status, 409);
  s.allowed.delete(users.alice.email);
  assert.equal(await s.platform.vncPort(request("alice")), null);
});

test("test and production data roots and encrypted tenant settings cannot be reused", async (t) => {
  const s = setup(); t.after(() => s.platform.close());
  await s.call("alice", "GET", "/api/state"); s.seed("alice");
  const testDir = platformDataDirectory(s.root, profile);
  const prodDir = platformDataDirectory(s.root, { ...profile, environment: "production", origin: "https://production.example" });
  assert.notEqual(testDir, prodDir);
  writeFileSync(join(prodDir, ".hosting-environment"), "test");
  assert.throws(() => platformDataDirectory(s.root, { ...profile, environment: "production" }), /另一个环境/);
  const wrongRoot = mkdtempSync(join(tmpdir(), "fi-platform-wrong-"));
  symlinkSync(realpathSync(testDir), join(wrongRoot, "production"));
  assert.throws(() => platformDataDirectory(wrongRoot, { ...profile, environment: "production" }), /另一个环境/);
});


test("two official-bot users start only one Telegram poller", async (t) => {
  const s = setup();
  t.after(() => s.platform.close());
  const tokens: (string | null)[] = [];
  const restart = mock.method(BotRunner.prototype, "restart", async (token: string | null) => { tokens.push(token); });
  t.after(() => restart.mock.restore());
  await s.call("alice", "GET", "/api/state");
  await s.call("bob", "GET", "/api/state");
  await s.platform.start();
  await s.platform.start();
  assert.deepEqual(tokens, ["111111:OFFICIAL_TOKEN_FOR_TEST_ONLY"]);
});

test("member profile and session settings routes require a session and the same origin, and map errors to their status", async (t) => {
  const s = setup();
  t.after(() => s.platform.close());
  const seen: unknown[] = [];
  s.auth.updateMember = (actor, email, profileInput) => { seen.push([actor.email, email, profileInput]); if (email === "ghost@example.test") throw new PlatformAuthError("这个邮箱不在白名单里", 404); return { email, admin: false, source: "database", createdAt: 1, nickname: "N", tgId: "123456", tags: [] }; };
  s.auth.setSessionSettings = (_actor, input) => { seen.push(input); if (input.idleDays === 99) throw new PlatformAuthError("空闲天数不能超过最长天数", 400); return { idleDays: 3, maxDays: 10 }; };
  assert.equal((await s.call(null, "PATCH", "/platform/allowlist/bob%40example.test", { nickname: "N" })).status, 401);
  assert.equal((await s.call(null, "PUT", "/platform/settings", { idleDays: 3, maxDays: 10 })).status, 401);
  assert.equal((await s.call("alice", "PATCH", "/platform/allowlist/bob%40example.test", { nickname: "N" }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await s.call("alice", "PUT", "/platform/settings", { idleDays: 3, maxDays: 10 }, { origin: "https://evil.example" })).status, 403);
  assert.equal(seen.length, 0, "rejected requests never reach the provider");
  const patched = await s.call("alice", "PATCH", "/platform/allowlist/bob%40example.test", { nickname: "N", tgId: "123456" });
  assert.equal(patched.status, 200);
  assert.deepEqual(seen[0], ["alice@example.test", "bob@example.test", { nickname: "N", tgId: "123456" }]);
  assert.equal((await s.call("alice", "PATCH", "/platform/allowlist/ghost%40example.test", {})).status, 404);
  assert.equal((await s.call("alice", "GET", "/platform/settings")).status, 200);
  assert.equal((await s.call("alice", "PUT", "/platform/settings", { idleDays: 3, maxDays: 10 })).status, 200);
  assert.equal((await s.call("alice", "PUT", "/platform/settings", { idleDays: 99, maxDays: 10 })).status, 400);
});

test("tag routes require a session and the same origin, and map errors to their status", async (t) => {
  const s = setup();
  t.after(() => s.platform.close());
  const seen: unknown[] = [];
  s.auth.renameTag = (actor, from, to) => { seen.push(["rename", actor.email, from, to]); if (from === "ghost") throw new PlatformAuthError("没有这个标签", 404); if (to === "taken") throw new PlatformAuthError("已经有这个标签", 409); };
  s.auth.deleteTag = (actor, tag) => { seen.push(["delete", actor.email, tag]); if (tag === "ghost") throw new PlatformAuthError("没有这个标签", 404); };
  assert.equal((await s.call(null, "PATCH", "/platform/tags/a", { name: "b" })).status, 401);
  assert.equal((await s.call(null, "DELETE", "/platform/tags/a")).status, 401);
  assert.equal((await s.call("alice", "PATCH", "/platform/tags/a", { name: "b" }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await s.call("alice", "DELETE", "/platform/tags/a", undefined, { origin: "https://evil.example" })).status, 403);
  assert.equal(seen.length, 0, "rejected requests never reach the provider");
  assert.equal((await s.call("alice", "PATCH", "/platform/tags/%E6%9C%8B%E5%8F%8B", { name: "亲友" })).status, 200);
  assert.deepEqual(seen[0], ["rename", "alice@example.test", "朋友", "亲友"]);
  assert.equal((await s.call("alice", "PATCH", "/platform/tags/ghost", { name: "x" })).status, 404);
  assert.equal((await s.call("alice", "PATCH", "/platform/tags/a", { name: "taken" })).status, 409);
  assert.equal((await s.call("alice", "DELETE", "/platform/tags/ghost")).status, 404);
  assert.equal((await s.call("alice", "DELETE", "/platform/tags/%E6%B5%8B%E8%AF%95")).status, 200);
  assert.deepEqual(seen.at(-1), ["delete", "alice@example.test", "测试"]);
});

test("each hosted user controls only their own notification switch", async (t) => {
  const s = setup();
  t.after(() => s.platform.close());
  const { call } = s;
  assert.equal((await call(null, "PUT", "/api/notify", { enabled: false })).status, 401);
  assert.equal((await call("alice", "PUT", "/api/notify", { enabled: "off" })).status, 400);
  assert.deepEqual(await (await call("alice", "PUT", "/api/notify", { enabled: false })).json(), { enabled: false });
  const notify = async (user: string) => ((await (await call(user, "GET", "/api/state")).json()) as { telegram: { notify: boolean } }).telegram.notify;
  assert.equal(await notify("alice"), false);
  assert.equal(await notify("bob"), true);
});
