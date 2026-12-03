import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { environmentDatabaseKey } from "../../extension/src/environment-storage.ts";
import { relayOrigin, TelegramRelay } from "../../extension/src/telegram-relay.ts";
import { createApp } from "../src/api.ts";
import { createAuth } from "../src/auth.ts";
import { openDataDb } from "../src/db.ts";
import { hostingEnabled } from "../src/hosting.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { getSetting, setSetting } from "../src/store.ts";

const ORIGIN = "https://fi.example.com";

test("test and production builds keep separate local databases", () => {
  assert.notEqual(environmentDatabaseKey("test"), environmentDatabaseKey("production"));
});

test("a server address must be https unless it is private, and must be a bare home page", () => {
  for (const ok of ["https://fi.example.com", "http://localhost:8080", "http://192.168.1.10:8080", "http://100.64.0.1", "http://nas.local", "http://box.tail1234.ts.net"]) assert.equal(relayOrigin(ok), new URL(ok).origin);
  for (const bad of ["http://fi.example.com", "http://8.8.8.8", "ftp://nas.local", "https://user:pw@fi.example.com", "https://fi.example.com/path"]) assert.throws(() => relayOrigin(bad), /https/, bad);
});

/** The extension's client talking to a real self-hosted app. */
async function server({ bot = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "fi-pair-"));
  const db = openDataDb(dir);
  if (bot) { setSetting(db, "telegram_token", "123456:test-token"); setSetting(db, "telegram_bot_username", "sample_bot"); }
  const svc = new Service({ db, dataDir: dir });
  svc.bot.syncCommands = async () => {};
  const auth = createAuth({ dataDir: dir, publicUrl: ORIGIN, password: "correct horse battery" });
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent", { auth });
  const send = (path: string, body?: unknown, cookie = "") => app.request(`${ORIGIN}${path}`, body === undefined ? { headers: { cookie } } : { method: "POST", headers: { origin: ORIGIN, host: new URL(ORIGIN).host, cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  const admin = async () => {
    return (await send("/auth/login", { password: "correct horse battery" })).headers.getSetCookie().map((c) => c.split(";", 1)[0]).join("; ");
  };
  const request = (async (input: string, init?: RequestInit) => app.request(input, init)) as typeof fetch;
  const pluginDb = await openPortableDb();
  return { db, send, admin, pluginDb, relay: new TelegramRelay(pluginDb, async () => {}, request) };
}
const idOf = (url: string) => new URL(url.replace("/#", "")).searchParams.get("id")!;

test("pairing stores a working credential only after the signed-in admin approves", async () => {
  const s = await server();
  const started = await s.relay.startDevicePair(ORIGIN);
  assert.match(started.code, /^\d{4}$/);
  const id = idOf(started.verificationUrl);
  assert.equal((await s.send(`/api/pair/${id}`)).status, 401, "the confirmation page needs the admin session");
  assert.equal((await s.send(`/api/pair/${id}/approve`, { code: started.code, confirmed: true })).status, 401);
  assert.deepEqual(await s.relay.pollDevicePair(), { status: "pending", intervalSeconds: 5 });
  const cookie = await s.admin();
  const viewed = await s.send(`/api/pair/${id}`, undefined, cookie);
  assert.equal(viewed.status, 200);
  assert.equal(Object.hasOwn(await viewed.json() as object, "code"), false);
  assert.equal((await s.send(`/api/pair/${id}/approve`, { code: "0000", confirmed: true }, cookie)).status, 400);
  assert.equal((await s.send(`/api/pair/${id}/approve`, { code: started.code, confirmed: true }, cookie)).status, 200);
  assert.equal(hostingEnabled(s.db), true);
  assert.deepEqual(await s.relay.pollDevicePair(), { status: "approved", cleanupWarning: null });
  assert.equal(getSetting(s.pluginDb, "telegram_relay_url"), ORIGIN);
  assert.equal(getSetting(s.pluginDb, "telegram_bot_username"), null, "hosting pairing leaves the standalone bot alone");
  await s.relay.call("/relay/hosting");
});

test("a denied request leaves no credential", async () => {
  const s = await server();
  const started = await s.relay.startDevicePair(ORIGIN);
  const id = idOf(started.verificationUrl), cookie = await s.admin();
  await s.send(`/api/pair/${id}`, undefined, cookie);
  await s.send(`/api/pair/${id}/deny`, {}, cookie);
  assert.deepEqual(await s.relay.pollDevicePair(), { status: "denied" });
  assert.equal(getSetting(s.pluginDb, "telegram_relay_token"), null);
});

test("a plugin can be approved on a server that has no Telegram bot", async () => {
  const s = await server({ bot: false });
  const started = await s.relay.startDevicePair(ORIGIN);
  const id = idOf(started.verificationUrl), cookie = await s.admin();
  await s.send(`/api/pair/${id}`, undefined, cookie);
  const response = await s.send(`/api/pair/${id}/approve`, { code: started.code, confirmed: true }, cookie);
  assert.deepEqual(await response.json(), { ok: true, status: "approved" });
  assert.equal(hostingEnabled(s.db), true);
  assert.equal((await s.relay.pollDevicePair()).status, "approved");
  assert.equal((await s.relay.call<{ enabled: boolean }>("/relay/hosting")).enabled, true);
});

test("an address that is unreachable, not this app, or advertising another origin is refused", async () => {
  const db = await openPortableDb();
  const relay = (request: () => Promise<Response>) => new TelegramRelay(db, async () => {}, request as typeof fetch);
  await assert.rejects(relay(async () => { throw new TypeError("offline"); }).startDevicePair(ORIGIN), /连不上/);
  await assert.rejects(relay(async () => new Response("<html>")).startDevicePair(ORIGIN), /不是 Usage Monitor for Google Fi™/);
  const s = await server();
  await assert.rejects(s.relay.startDevicePair("https://other.example.com"), /PUBLIC_URL/);
  assert.equal(getSetting(s.pluginDb, "hosting_pair_request"), null);
});
