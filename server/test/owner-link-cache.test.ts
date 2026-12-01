import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { TelegramRelay } from "../../extension/src/telegram-relay.ts";
import { createApi } from "../src/api-core.ts";
import { handleIncomingMessage } from "../src/bot.ts";
import { createRelayApi, issueRelayPairing } from "../src/relay.ts";
import { Service } from "../src/service.ts";
import { currentVersion, getSetting, loadConfig, saveConfig, setSetting } from "../src/store.ts";
import { configuredDb } from "./helpers.ts";

const CACHE = "telegram_relay_main_invite";
const T = 1_800_000_000;
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T * 1000 }));
afterEach(() => mock.timers.reset());

async function setup() {
  const hub = configuredDb();
  const local = configuredDb();
  setSetting(hub, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  setSetting(hub, "telegram_bot_username", "shared_bot");
  const app = new Hono().route("/relay", createRelayApi(hub));
  const requests: { path: string; method: string; body: string }[] = [];
  let failInvite = false;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://hub.example");
    requests.push({ path: url.pathname, method: init?.method ?? "GET", body: String(init?.body ?? "") });
    if (failInvite && url.pathname === "/relay/invites") return Response.json({ error: "simulated generation failure" }, { status: 503 });
    return app.request(String(input), init);
  };
  let persisted = 0;
  const instance = () => new TelegramRelay(local, async () => { persisted++; }, request);
  const relay = instance();
  const pair = () => relay.pair("https://hub.example", issueRelayPairing(hub).code);
  await pair();
  const generated = () => requests.filter((r) => r.path === "/relay/invites").length;
  const bound = () => (hub.prepare("SELECT COUNT(*) AS n FROM relay_contacts WHERE chat_id IS NOT NULL").get() as { n: number }).n;
  return { hub, local, relay, app, requests, pair, instance, generated, bound, persisted: () => persisted, fail(value: boolean) { failInvite = value; }, close() { local.close(); hub.close(); } };
}

test("the owner link is reused across calls and relay restarts without entering snapshots or config exports", async () => {
  const f = await setup();
  try {
    const first = await f.relay.invite("admin");
    const again = await f.relay.invite("admin");
    const restored = await f.instance().invite("admin");
    assert.ok(first.link === again.link && first.link === restored.link, "the same pairing and main-card contact keep a valid connect link");
    assert.equal(f.generated(), 1);
    assert.ok(getSetting(f.local, CACHE));
    assert.ok(f.persisted() > 0);
    const svc = Object.assign(new Service({ db: f.local, dataDir: tmpdir() }), { telegram: f.relay });
    const api = createApi(svc, svc.login, { contentType: "text/plain", async render() { return ""; } });
    const exported = await (await api.request("/api/config/export")).text();
    assert.ok(!exported.includes(first.link) && !exported.includes(CACHE));
    const uploads = f.requests.filter((r) => r.path === "/relay/snapshot");
    assert.ok(uploads.every((r) => !r.body.includes(first.link) && !r.body.includes(CACHE)), "the link is stored only in local settings");
  } finally { f.close(); }
});

test("concurrent owner-link requests share one generated result", async () => {
  const f = await setup();
  try {
    const results = await Promise.all(Array.from({ length: 5 }, () => f.relay.invite("admin")));
    assert.equal(f.generated(), 1);
    assert.equal(new Set(results.map((r) => r.link)).size, 1);
    assert.ok(results.every((r) => r === results[0]), "concurrent requests get the same generated result");
  } finally { f.close(); }
});

test("an expired owner link is replaced, while a failed re-pair preserves the existing link", async () => {
  const f = await setup();
  try {
    const first = await f.relay.invite("admin");
    await assert.rejects(() => f.relay.pair("https://hub.example", "invalid-code"));
    assert.ok((await f.relay.invite("admin")).link === first.link);
    mock.timers.tick((first.expiresAt - T) * 1000);
    const replacement = await f.relay.invite("admin");
    assert.ok(replacement.link !== first.link);
    assert.equal(f.generated(), 2);
  } finally { f.close(); }
});

test("successful re-pairing clears the previous owner link and uses the new client identity", async () => {
  const f = await setup();
  try {
    const first = await f.relay.invite("admin");
    const oldClient = getSetting(f.local, "telegram_relay_client");
    await f.pair();
    assert.equal(getSetting(f.local, CACHE), null);
    assert.ok(getSetting(f.local, "telegram_relay_client") !== oldClient);
    const replacement = await f.relay.invite("admin");
    assert.ok(replacement.link !== first.link);
    assert.equal(f.generated(), 2);
  } finally { f.close(); }
});

test("changing the main contact invalidates the cached owner link", async () => {
  const f = await setup();
  try {
    const first = await f.relay.invite("admin");
    const cfg = loadConfig(f.local);
    cfg.cards.find((c) => c.role === "main")!.contact = "c1";
    saveConfig(f.local, cfg, currentVersion(f.local), { allowIncomplete: true });
    await f.relay.sync();
    assert.equal(getSetting(f.local, CACHE), null);
    const replacement = await f.relay.invite("c1");
    assert.equal(replacement.contactKey, "c1");
    assert.ok(replacement.link !== first.link);
  } finally { f.close(); }
});

test("a revoked client cannot reuse a cached owner link", async () => {
  const f = await setup();
  try {
    await f.relay.invite("admin");
    const token = getSetting(f.local, "telegram_relay_token")!;
    const revoked = await f.app.request("/relay/client", { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
    assert.equal(revoked.status, 200);
    await assert.rejects(() => f.relay.invite("admin"), /凭据无效/);
    assert.equal(getSetting(f.local, CACHE), null);
    assert.equal(f.generated(), 1);
  } finally { f.close(); }
});

test("only the parameterized owner Start binds the plugin and clears the local cached link", async () => {
  const f = await setup();
  try {
    const first = await f.relay.invite("admin");
    handleIncomingMessage(f.hub, "1001", "/start");
    await f.relay.sync();
    assert.equal(f.bound(), 0);
    assert.ok((await f.relay.invite("admin")).link === first.link);
    const token = new URL(first.link).searchParams.get("start");
    assert.match(handleIncomingMessage(f.hub, "1001", `/start ${token}`), /已连接/);
    await f.relay.sync();
    assert.equal(f.bound(), 1);
    assert.ok((f.local.prepare("SELECT chat_id FROM contacts WHERE key='admin'").get() as { chat_id: string | null }).chat_id);
    assert.equal(getSetting(f.local, CACHE), null);
  } finally { f.close(); }
});

test("generation failures are not cached and do not leave owner requests stuck in flight", async () => {
  const f = await setup();
  try {
    f.fail(true);
    await assert.rejects(() => f.relay.invite("admin"), /simulated generation failure/);
    assert.equal(getSetting(f.local, CACHE), null);
    f.fail(false);
    const successful = await f.relay.invite("admin");
    assert.ok((await f.relay.invite("admin")).link === successful.link);
    assert.equal(f.generated(), 2);
  } finally { f.close(); }
});

test("a data-only contact still gets a replacement link when invited again", async () => {
  const f = await setup();
  try {
    const first = await f.relay.invite("c1");
    const second = await f.relay.invite("c1");
    assert.ok(second.link !== first.link);
    assert.equal(f.generated(), 2);
    assert.equal(getSetting(f.local, CACHE), null);
  } finally { f.close(); }
});
