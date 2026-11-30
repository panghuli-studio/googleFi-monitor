import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { createApp } from "../src/api.ts";
import { createAuth, type AuthOptions } from "../src/auth.ts";
import { openDataDb } from "../src/db.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";

const ORIGIN = "https://fi.example.com";
const PASSWORD = "correct horse battery";

function setup(overrides: Partial<AuthOptions> = {}, dir = mkdtempSync(join(tmpdir(), "fi-auth-"))) {
  const db = openDataDb(dir);
  const svc = new Service({ db, dataDir: dir });
  const logs: string[] = [];
  const auth = createAuth({ dataDir: dir, publicUrl: ORIGIN, log: (m) => logs.push(m), password: PASSWORD, ...overrides });
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent", { auth });
  const send = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(`${ORIGIN}${path}`, body === undefined ? { headers } : { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const cookieOf = (response: Response) => response.headers.getSetCookie().map((c) => c.split(";", 1)[0]).join("; ");
  const signIn = async () => {
    const response = await send("/auth/login", { password: PASSWORD });
    assert.equal(response.status, 200, await response.clone().text());
    return cookieOf(response);
  };
  return { auth, app, send, signIn, cookieOf, logs, dir };
}

test("management API, metrics and remote login are closed without a session", async () => {
  const { send } = setup();
  for (const path of ["/api/state", "/api/telegram/relay/clients", "/api/hosting", "/metrics"]) assert.equal((await send(path)).status, 401, path);
  for (const path of ["/api/login/start", "/api/collect", "/api/telegram/relay/pairing"]) assert.equal((await send(path, {})).status, 401, path);
  assert.equal((await send("/healthz")).status, 200);
});

test("relay keeps its own credentials", async () => {
  const response = await setup().send("/relay/hosting");
  assert.notEqual((await response.json() as { error?: string }).error, "请先登录");
});

test("password sign-in opens the API, writes need the configured origin, sign-out closes it", async () => {
  const { send, signIn } = setup();
  const cookie = await signIn();
  assert.equal((await send("/api/state", undefined, { cookie })).status, 200);
  assert.equal((await send("/api/telegram/relay/pairing", {}, { cookie, origin: "https://evil.example" })).status, 403);
  assert.equal((await send("/api/auth/sign-out", {}, { cookie })).status, 200);
  assert.equal((await send("/api/state", undefined, { cookie })).status, 401);
});

test("wrong passwords are rate limited even when the caller forges an address header", async () => {
  const { send, signIn } = setup();
  await signIn();
  const statuses: number[] = [];
  for (let i = 0; i < 8; i++) statuses.push((await send("/auth/login", { password: "wrong password" }, { "x-googlefi-client-ip": `10.0.0.${i}`, "x-forwarded-for": `10.1.0.${i}` })).status);
  assert.ok(statuses.includes(401), String(statuses));
  assert.equal(statuses.at(-1), 429, String(statuses));
});

test("Better Auth's own sign-up and email sign-in routes are not reachable", async () => {
  const { send } = setup();
  for (const path of ["/api/auth/sign-up/email", "/api/auth/sign-in/email"]) assert.equal((await send(path, { email: "a@example.com", password: PASSWORD, name: "a" })).status, 404, path);
});

test("without ADMIN_PASSWORD one is generated into a private file, kept across restarts and never logged", async () => {
  const first = setup({ password: undefined });
  const file = join(first.dir, "admin-password");
  const generated = readFileSync(file, "utf8").trim();
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(first.logs.some((l) => l.includes(file)));
  assert.ok(!first.logs.some((l) => l.includes(generated)));
  assert.equal((await first.send("/auth/login", { password: generated })).status, 200);
  const second = setup({ password: undefined }, first.dir);
  assert.equal(readFileSync(file, "utf8").trim(), generated);
  assert.equal((await second.send("/auth/login", { password: generated })).status, 200);
});

test("changing the deployed password replaces the old one and ends sessions", async () => {
  const before = setup();
  const cookie = await before.signIn();
  const unchanged = setup({}, before.dir);
  assert.equal((await unchanged.send("/api/state", undefined, { cookie })).status, 200, "a restart alone keeps the session");
  const after = setup({ password: "another long password" }, before.dir);
  assert.equal((await after.send("/api/state", undefined, { cookie })).status, 401);
  assert.equal((await after.send("/auth/login", { password: PASSWORD })).status, 401);
  assert.equal((await after.send("/auth/login", { password: "another long password" })).status, 200);
});

test("there is no way to set the password from the web", async () => {
  const { send } = setup();
  assert.equal((await send("/auth/setup", { code: "x", password: "attacker password" })).status, 404);
  assert.deepEqual(await (await send("/auth/status")).json(), { authenticated: false });
});

test("the privacy policy needs no sign-in", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fi-web-"));
  writeFileSync(join(dir, "privacy.html"), "<h1>policy</h1>");
  const db = openDataDb(dir);
  const svc = new Service({ db, dataDir: dir });
  const auth = createAuth({ dataDir: dir, publicUrl: ORIGIN, password: PASSWORD });
  const app = createApp(svc, svc.login, createMetrics(db), relative(process.cwd(), dir), { auth });
  assert.match(await (await app.request(`${ORIGIN}/privacy`)).text(), /policy/);
});

test("unsafe configuration refuses to start", () => {
  assert.throws(() => setup({ password: "short" }), /10/);
  assert.throws(() => setup({ publicUrl: "http://fi.example.com" }), /https/);
  setup({ publicUrl: "http://192.168.1.10:8080" }).auth.close();
});
