import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { test, mock } from "node:test";
import { PassThrough } from "node:stream";
import type { PlatformIdentityProvider, PlatformUser } from "../src/platform-contract.ts";
import { HostingPlatform } from "../src/platform.ts";
import { Service } from "../src/service.ts";
import type { LoginSession } from "../src/login.ts";

const profile = { environment: "test" as const, label: "测试环境", origin: "https://vnc.example.test" };
const users: Record<string, PlatformUser> = {
  first: { id: "alice", email: "alice@example.test", admin: true, sessionId: "session-a" },
  second: { id: "alice", email: "alice@example.test", admin: true, sessionId: "session-b" },
};

function setup(blockStart = false) {
  const sessions = new Set(["session-a", "session-b"]);
  const expires = new Map([["session-a", Date.now() + 86400_000], ["session-b", Date.now() + 86400_000]]);
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let opens = 0;
  let closes = 0;
  let service: Service;
  const auth: PlatformIdentityProvider & { sessionActive(id: string, userId: string): boolean } = {
    configured: true,
    handler: async (req) => { sessions.delete(users[req.headers.get("x-user") ?? "first"].sessionId); return Response.json({ success: true }); },
    user: async (req) => { const user = users[req.headers.get("x-user") ?? ""]; return user && sessions.has(user.sessionId) && Date.now() < expires.get(user.sessionId)! ? user : null; },
    sessionActive: (id, userId) => userId === "alice" && sessions.has(id) && Date.now() < expires.get(id)!,
    status: async () => ({}), responseHeaders: () => new Headers(),
    isAllowed: () => true,
    listAllowlist: () => [], addAllowed: () => { throw new Error("unused"); }, updateMember: () => { throw new Error("unused"); }, removeAllowed: () => {}, renameTag: () => { throw new Error("unused"); }, deleteTag: () => { throw new Error("unused"); }, sessionSettings: () => ({ idleDays: 7, maxDays: 30 }), setSessionSettings: () => { throw new Error("unused"); },
  };
  const platform = new HostingPlatform({ profile, auth, dataRoot: mkdtempSync(join(tmpdir(), "fi-vnc-regression-")), encryptionKey: Buffer.alloc(32, 6), staticRoot: "/nonexistent", serviceFactory(opts) {
    const svc = new Service(opts);
    svc.start = () => {};
    svc.login.start = async () => {
      if (svc.loginSession) return svc.loginSession;
      const id = `browser-${++opens}`;
      if (blockStart) await gate;
      const session = { id, startedAt: Date.now(), websockifyPort: 12345, touch() {}, async close() { closes++; } } as unknown as LoginSession;
      svc.loginSession = session;
      return session;
    };
    service = svc;
    return svc;
  } });
  const request = (who: string, path: string) => new Request(profile.origin + path, { method: path.endsWith("vnc") ? "GET" : "POST", headers: { origin: profile.origin, "x-user": who } });
  const call = (who: string, path: string) => platform.app.fetch(request(who, path));
  return { platform, sessions, expires, release, call, request, opens: () => opens, closes: () => closes, service: () => service };
}

test("concurrent login starts reuse one pending browser within an app session", async (t) => {
  const s = setup(true); t.after(() => s.platform.close());
  const first = s.call("first", "/api/login/start");
  const second = s.call("first", "/api/login/start");
  await setImmediate();
  const opened = s.opens();
  s.release();
  const results = await Promise.all([first, second]);
  assert.equal(opened, 1, "two pending starts must not launch two Firefox processes");
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
});

test("a competing app session cannot replace a pending browser owner", async (t) => {
  const s = setup(true); t.after(() => s.platform.close());
  const first = s.call("first", "/api/login/start");
  const second = s.call("second", "/api/login/start");
  await setImmediate();
  const opened = s.opens();
  s.release();
  const results = await Promise.all([first, second]);
  assert.equal(opened, 1, "the second app session must not open an orphaned browser");
  assert.deepEqual(results.map((r) => r.status), [200, 409]);
  assert.equal(await s.platform.vncPort(s.request("first", "/api/login/vnc")), 12345);
  assert.equal(await s.platform.vncPort(s.request("second", "/api/login/vnc")), null);
});

test("logging out closes a browser that already accepted a VNC handshake", async (t) => {
  const s = setup(); t.after(() => s.platform.close());
  assert.equal((await s.call("first", "/api/login/start")).status, 200);
  assert.equal(await s.platform.vncPort(s.request("first", "/api/login/vnc")), 12345);
  const socket = new PassThrough();
  assert.equal(await s.platform.attachVnc(s.request("first", "/api/login/vnc"), socket), 12345);
  assert.equal(socket.destroyed, false);
  assert.equal((await s.call("first", "/api/auth/sign-out")).status, 200);
  assert.equal(socket.destroyed, true, "the established VNC transport must close before logout returns");
  assert.equal(s.service().loginSession, null, "logout must close the existing Firefox, not just reject future handshakes");
  assert.equal(s.closes(), 1);
});


test("an expired owner session closes an established VNC transport and Firefox", async (t) => {
  mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  const s = setup(); t.after(async () => { await s.platform.close(); mock.timers.reset(); });
  await s.platform.start();
  assert.equal((await s.call("first", "/api/login/start")).status, 200);
  const socket = new PassThrough();
  assert.equal(await s.platform.attachVnc(s.request("first", "/api/login/vnc"), socket), 12345);
  s.expires.set("session-a", Date.now() + 3000);
  mock.timers.tick(5000);
  await setImmediate();
  assert.equal(socket.destroyed, true);
  assert.equal(s.service().loginSession, null);
  assert.equal(s.closes(), 1);
});

test("logging out while a browser is starting cannot leave a live orphan", async (t) => {
  const s = setup(true); t.after(() => s.platform.close());
  const started = s.call("first", "/api/login/start");
  await setImmediate();
  const loggedOut = s.call("first", "/api/auth/sign-out");
  await setImmediate();
  s.release();
  assert.equal((await started).status, 401);
  assert.equal((await loggedOut).status, 200);
  assert.equal(s.service().loginSession, null);
  assert.equal(s.closes(), 1);
});

test("GET requests to login lifecycle endpoints do not mutate the active browser", async (t) => {
  const s = setup(); t.after(() => s.platform.close());
  assert.equal((await s.call("first", "/api/login/start")).status, 200);
  for (const action of ["start", "finish", "cancel"]) {
    const response = await s.platform.app.request(`/api/login/${action}`, { headers: { "x-user": "first" } });
    assert.equal(response.status, 405);
    assert.ok(s.service().loginSession);
  }
  assert.equal(s.closes(), 0);
});


test("logout cuts the VNC transport while another login operation is pending", async (t) => {
  const s = setup(); t.after(() => s.platform.close());
  await s.call("first", "/api/login/start");
  const socket = new PassThrough();
  await s.platform.attachVnc(s.request("first", "/api/login/vnc"), socket);
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  s.service().login.finish = async () => { await gate; };
  const finished = s.call("first", "/api/login/finish");
  await setImmediate();
  const loggedOut = s.call("first", "/api/auth/sign-out");
  await setImmediate();
  const cutBeforeRelease = socket.destroyed;
  release();
  await Promise.all([finished, loggedOut]);
  assert.equal(cutBeforeRelease, true, "logout must not wait for the lifecycle lock before cutting the transport");
  assert.equal(s.service().loginSession, null);
});
