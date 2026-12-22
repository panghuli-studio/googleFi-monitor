import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test, type TestContext } from "node:test";
import { openPortableDb } from "../../extension/src/database.ts";
import { createHostingApi } from "../../extension/src/hosting-api.ts";
import { BrowserMonitor } from "../../extension/src/service.ts";
import { createApp } from "../src/api.ts";
import { setHostingEnabled } from "../src/hosting.ts";
import { createMetrics } from "../src/metrics.ts";
import { createRelayClient } from "../src/relay.ts";
import { Service } from "../src/service.ts";
import { currentVersion, getSetting, setSetting } from "../src/store.ts";
import type { HostedCache, HostedContactsData, HostedEvent } from "../src/hosting-protocol.ts";
import { CYCLE_START, configuredDb, fakeFetcher, FIXTURE } from "./helpers.ts";

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 }));
afterEach(() => mock.timers.reset());

async function setup(t: TestContext) {
  const server = configuredDb();
  setHostingEnabled(server, true);
  setSetting(server, "telegram_token", "123456:FAKETOKENFORTESTSONLYTEST");
  setSetting(server, "telegram_bot_username", "fixture_bot");
  const svc = new Service({ db: server, dataDir: mkdtempSync(join(tmpdir(), "gf-management-")), fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} }, telegram: true });
  svc.bot.syncCommands = async () => {};
  const app = createApp(svc, svc.login, createMetrics(server), "/nonexistent");
  const client = createRelayClient(server, "Test extension");
  server.prepare("UPDATE relay_clients SET hosting = 1 WHERE id = ?").run(client.clientId);
  const db = await openPortableDb();
  setSetting(db, "browser_hosting_enabled", "1");
  setSetting(db, "telegram_relay_url", "https://hub.example");
  setSetting(db, "telegram_relay_token", client.token);
  setSetting(db, "telegram_relay_client", client.clientId);
  const network = { offline: false };
  const fetch = mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(new URL(String(input)).origin, "https://hub.example");
    if (network.offline) throw new TypeError("offline");
    return app.request(new URL(String(input)).pathname + new URL(String(input)).search, init);
  });
  const ext = new BrowserMonitor(db, { async persist() {}, async alarm() {}, async clearAlarm() {}, async openFi() {} });
  const api = createHostingApi(ext);
  const request = async <T = unknown>(path: string, method = "GET", body?: unknown) => {
    const response = await api.request(path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) as T };
  };
  const relay = (path: string, method = "GET", body?: unknown, credential = client.token) => app.request(path, { method, headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  t.after(() => { fetch.mock.restore(); svc.stop(); db.close(); server.close(); });
  return { server, db, ext, api, client, network, request, relay };
}

test("hosted contacts read server records and never expose credentials or raw device identifiers", async (t) => {
  const s = await setup(t);
  const result = await s.request<HostedCache<HostedContactsData>>("/api/browser/hosting/contacts");
  assert.equal(result.status, 200);
  assert.ok(result.body.data!.contacts.length > 0);
  assert.equal(result.body.data!.telegram.botUsername, "fixture_bot");
  assert.equal(result.body.data!.configVersion, currentVersion(s.server));
  assert.equal(result.body.error, null);
  const text = JSON.stringify(result.body);
  assert.ok(!text.includes(getSetting(s.server, "telegram_token")!));
  assert.ok(!text.includes(s.client.token));
  for (const row of s.server.prepare("SELECT fi_device_id FROM cards").all() as { fi_device_id: string }[]) assert.ok(!text.includes(row.fi_device_id));
});

test("hosted create, edit, invite and delete update the same records the website reads", async (t) => {
  const s = await setup(t);
  await s.request<HostedCache<HostedContactsData>>("/api/browser/hosting/contacts");
  const created = await s.request<{ contactKey: string; link: string }>("/api/contacts", "POST", { name: "Remote contact", cardIds: [], baseVersion: currentVersion(s.server) });
  assert.equal(created.status, 200);
  assert.match(created.body.link, /^https:\/\/t.me\/fixture_bot\?start=/);
  const key = created.body.contactKey;
  assert.equal((s.server.prepare("SELECT name FROM contacts WHERE key = ?").get(key) as { name: string }).name, "Remote contact");
  assert.equal((s.db.prepare("SELECT COUNT(*) AS n FROM contacts").get() as { n: number }).n, 0);
  assert.equal((await s.request(`/api/contacts/${key}`, "PUT", { name: "Edited on extension", baseVersion: currentVersion(s.server) })).status, 200);
  assert.equal((await s.relay(`/relay/hosting/contacts/${key}/invite`, "POST")).status, 200);
  const read = await s.request<HostedCache<HostedContactsData>>("/api/browser/hosting/contacts");
  assert.equal(read.body.data!.contacts.find((c: { key: string }) => c.key === key)!.name, "Edited on extension");
  assert.equal(read.body.data!.contacts.find((c: { key: string }) => c.key === key)!.invitePending, true);
  assert.equal((await s.request(`/api/contacts/${key}`, "DELETE", { baseVersion: currentVersion(s.server) })).status, 200);
  assert.equal(s.server.prepare("SELECT key FROM contacts WHERE key = ?").get(key), undefined);
});

test("stale or repeated writes are refused and existing contact protections remain", async (t) => {
  const s = await setup(t);
  const version = currentVersion(s.server);
  assert.equal((await s.request("/api/contacts", "POST", { name: "New", cardIds: [], baseVersion: version })).status, 200);
  assert.equal((await s.request("/api/contacts", "POST", { name: "New", cardIds: [], baseVersion: version })).status, 409);
  assert.equal((await s.request("/api/contacts/admin", "DELETE", { baseVersion: currentVersion(s.server) })).status, 400);
  s.server.prepare("UPDATE contacts SET tg_id = 'verified_user', tg_source = 'verified' WHERE key = 'c1'").run();
  const updated = await s.request("/api/contacts/c1", "PUT", { name: "Updated", telegramUsername: "another_user", baseVersion: currentVersion(s.server) });
  assert.equal(updated.status, 400);
  assert.equal((s.server.prepare("SELECT tg_id FROM contacts WHERE key = 'c1'").get() as { tg_id: string }).tg_id, "verified_user");
});

test("hosted event reads preserve history, delivery status and server ordering", async (t) => {
  const s = await setup(t);
  const event = s.server.prepare("INSERT INTO events (created_at, kind, title, detail) VALUES (1, 'cycle_start', 'Server event', 'Server detail')").run();
  s.server.prepare("INSERT INTO outbox (event_id, target_kind, contact_key, text, status, next_attempt_at, dedup_key) VALUES (?, 'contact', 'admin', 'Fixture notification', 'sent', 0, 'hosted-test')").run(event.lastInsertRowid);
  const result = await s.request<HostedCache<HostedEvent[]>>("/api/browser/hosting/events");
  assert.equal(result.status, 200);
  assert.equal(result.body.data![0].title, "Server event");
  assert.equal(result.body.data![0].detail, "Server detail");
  assert.equal(result.body.data![0].deliveries, "sent");
  assert.equal(result.body.error, null);
});

test("offline cache is bound to the connection; failed writes never mutate local records", async (t) => {
  const s = await setup(t);
  const online = await s.request<HostedCache<HostedContactsData>>("/api/browser/hosting/contacts");
  assert.equal(online.status, 200);
  s.network.offline = true;
  const cached = await s.request<HostedCache<HostedContactsData>>("/api/browser/hosting/contacts");
  assert.deepEqual(cached.body.data, online.body.data);
  assert.ok(cached.body.error);
  assert.equal((await s.request("/api/contacts", "POST", { name: "Offline", cardIds: [], baseVersion: currentVersion(s.server) })).status, 503);
  assert.equal((s.db.prepare("SELECT COUNT(*) AS n FROM contacts").get() as { n: number }).n, 0);
  setSetting(s.db, "telegram_relay_client", "different-client");
  const changed = await s.request<HostedCache<HostedContactsData>>("/api/browser/hosting/contacts");
  assert.equal(changed.body.data, null);
});

test("only active hosted clients reach the explicit management routes", async (t) => {
  const s = await setup(t);
  assert.equal((await s.relay("/relay/hosting/contacts", "GET", undefined, "wrong")).status, 401);
  for (const path of ["/relay/hosting/config/export", "/relay/hosting/telegram/token", "/relay/hosting/auth/status"]) assert.equal((await s.relay(path)).status, 404);
  {
    s.server.prepare("UPDATE relay_clients SET hosting = 0 WHERE id = ?").run(s.client.clientId);
    assert.equal((await s.relay("/relay/hosting/contacts")).status, 409);
    s.server.prepare("UPDATE relay_clients SET hosting = 1 WHERE id = ?").run(s.client.clientId);
    setHostingEnabled(s.server, false);
    assert.equal((await s.relay("/relay/hosting/contacts")).status, 409);
  }
});

test("hosted card settings and accounting write the server database without overwriting local configuration", async (t) => {
  const { collectRound } = await import("../src/collector.ts");
  const { loadConfig } = await import("../src/store.ts");
  const { nextCyclePayment } = await import("../src/card-payments.ts");
  const s = await setup(t);
  await collectRound(s.server, fakeFetcher([FIXTURE]));
  const version = currentVersion(s.server);
  assert.equal((await s.request("/api/cards/data_a/settings", "PUT", { baseVersion: version, settings: { monthlyFeeCents: 2500, contact: "c2", limitGb: 15 } })).status, 200);
  assert.equal(loadConfig(s.server).cards.find((c) => c.id === "data_a")?.monthlyFeeCents, 2500);
  assert.equal(loadConfig(s.server).cards.find((c) => c.id === "data_a")?.contact, "c2");
  assert.equal(loadConfig(s.db).cards.length, 0);
  assert.equal((await s.request("/api/cards/data_a/settings", "PUT", { baseVersion: version, settings: { monthlyFeeCents: 0 } })).status, 409);
  const target = nextCyclePayment(s.server, "data_a")!;
  assert.equal((await s.request("/api/cards/data_a/payment", "PUT", { baseVersion: currentVersion(s.server), cycleStart: target.cycleStart, received: true })).status, 200);
  assert.equal(nextCyclePayment(s.server, "data_a")?.received, true);
  const path = "/relay/hosting/cards/data_a/settings";
  assert.equal((await s.relay(path, "PUT", { baseVersion: currentVersion(s.server), settings: { monthlyFeeCents: 0 } }, "invalid-token")).status, 401);
  s.server.prepare("UPDATE relay_clients SET hosting = 0 WHERE id = ?").run(s.client.clientId);
  assert.equal((await s.relay(path, "PUT", { baseVersion: currentVersion(s.server), settings: { monthlyFeeCents: 0 } })).status, 409);
});

test("hosted WeChat contact writes persist on the server and are returned to the extension", async (t) => {
  const s = await setup(t);
  const created = await s.request<{ contactKey: string }>("/api/contacts", "POST", { name: "WeChat contact", cardIds: [], wechat: " sample_wx ", baseVersion: currentVersion(s.server) });
  assert.equal(created.status, 200);
  const key = created.body.contactKey;
  const read = async () => (await s.request<HostedCache<HostedContactsData>>("/api/browser/hosting/contacts")).body.data!.contacts.find((c) => c.key === key)!.wechat;
  assert.equal(await read(), "sample_wx");
  assert.equal((await s.request(`/api/contacts/${key}`, "PUT", { name: "WeChat contact", wechat: "edited_wx", baseVersion: currentVersion(s.server) })).status, 200);
  assert.equal(await read(), "edited_wx");
  assert.equal((await s.request(`/api/contacts/${key}`, "PUT", { name: "WeChat contact", wechat: 42, baseVersion: currentVersion(s.server) })).status, 400);
  assert.equal(await read(), "edited_wx");
  assert.equal((await s.request(`/api/contacts/${key}`, "PUT", { name: "WeChat contact", wechat: "", baseVersion: currentVersion(s.server) })).status, 200);
  assert.equal(await read(), null);
});
