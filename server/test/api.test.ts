import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { createApp } from "../src/api.ts";
import { createAuth } from "../src/auth.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { handleMessage } from "../src/bot.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setSetting } from "../src/store.ts";
import { ACCOUNT, bindChats, configuredDb, MAIN, variant, CYCLE_START, DATA_A, fakeFetcher, FIXTURE, freshDb, GiB, withUsage } from "./helpers.ts";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
});

function setup(pages = [FIXTURE]) {
  const db = freshDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-api-")), fetcher: fakeFetcher(pages), sender: { send: async () => {} }, telegram: true });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, svc, call };
}

test("every response tells search engines not to index the dashboard", async () => {
  const root = mkdtempSync(join(tmpdir(), "gf-static-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "index.html"), "dashboard");
  writeFileSync(join(root, "privacy.html"), "privacy");
  const { svc, db } = setup();
  const auth = createAuth({ dataDir: mkdtempSync(join(tmpdir(), "gf-auth-")), publicUrl: "https://gf.local", password: "correct horse battery staple", log: () => {} });
  after(() => auth.close());
  for (const app of [createApp(svc, svc.login, createMetrics(db), root), createApp(svc, svc.login, createMetrics(db), root, { auth })]) {
    for (const path of ["/", "/privacy", "/missing", "/api/state", "/auth/status", "/healthz"]) {
      const response = await app.request(path);
      assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow", path);
      await response.arrayBuffer();
    }
  }
});

test("cross-site writes are rejected", async () => {
  const { call } = setup();
  const r = await call("POST", "/api/collect", {}, { origin: "https://evil.example" });
  assert.equal(r.status, 403);
});

test("first-run flow: scan, apply, contacts, save, then the state shows real cards", async () => {
  const { call, svc, db } = setup([withUsage({ [DATA_A]: 9.5 * GiB })]);
  const scan = (await (await call("POST", "/api/scan", {}, { origin: "http://gf.local" })).json()) as {
    accountId: string;
    cards: { fiDeviceId: string; name: string; role: "main" | "data_only" }[];
  };
  assert.equal(scan.cards.length, 4);
  const applied = await call("POST", "/api/scan/apply", { baseVersion: 0, accountId: scan.accountId, cards: scan.cards });
  assert.equal(applied.status, 200);
  let state = (await (await call("GET", "/api/state")).json()) as { configVersion: number; readiness: { ready: boolean }; cards: { id: string; limitGb: number; contact: string | null }[] };
  assert.equal(state.readiness.ready, true, "no Telegram setup is needed");
  assert.deepEqual(state.cards.map((c) => c.limitGb), [10, 10, 10, 10]);
  const switches = (state.cards as unknown as { role: string; autoDisconnect: boolean }[]).map((c) => [c.role, c.autoDisconnect]);
  assert.deepEqual(switches.sort(), [["data_only", true], ["data_only", true], ["data_only", true], ["main", false]]);

  const cfg = (await (await call("GET", "/api/config/export")).json()) as { version: number; config: { adminContacts: string[]; contacts: unknown[]; cards: { contact: string | null }[] } };
  cfg.config.contacts = [{ key: "admin", name: "管理员", chatId: "1001" }];
  cfg.config.adminContacts = ["admin"];
  for (const c of cfg.config.cards) c.contact = "admin";
  const saved = await call("PUT", "/api/config", { baseVersion: cfg.version, config: cfg.config });
  assert.equal(saved.status, 200);
  bindChats(db, [{ key: "admin", chatId: "1001" }]);
  const stale = await call("PUT", "/api/config", { baseVersion: cfg.version, config: cfg.config });
  assert.equal(stale.status, 409);

  await svc.collectNow();
  state = (await (await call("GET", "/api/state")).json()) as typeof state & { cards: { status: string; usageGb: number }[] };
  assert.equal(state.readiness.ready, true);
  const a = (state.cards as unknown as { fiDeviceId: string; status: string; usageGb: number }[]).find((c) => c.fiDeviceId === DATA_A);
  assert.equal(a?.status, "warning");
  assert.equal(a?.usageGb, 9.5);
  svc.stop();
});

test("automatic disconnect stays unavailable and unknown manual targets are rejected", async () => {
  const { call } = setup();
  assert.equal((await call("PUT", "/api/auto-disconnect", { enabled: true })).status, 409);
  assert.equal((await call("POST", "/api/cards/data_a/disconnect", {})).status, 404);
});

test("contacts are invited by link and only show as connected after /start", async () => {
  const { call, db } = setup();
  const scan = (await (await call("POST", "/api/scan")).json()) as { accountId: string; cards: { fiDeviceId: string; name: string; role: "main" | "data_only" }[] };
  await call("POST", "/api/scan/apply", { baseVersion: 0, accountId: scan.accountId, cards: scan.cards });
  assert.equal((await call("POST", "/api/contacts/main/invite")).status, 400, "needs a bot first");
  setSetting(db, "telegram_bot_username", "fi_bot");
  const main = (await (await call("POST", "/api/contacts/main/invite")).json()) as { contactKey: string; link: string };
  type S = { contacts: { key: string; connected: boolean; isMain: boolean; invitePending: boolean; cardIds: string[] }[]; cards: { id: string; role: string }[] };
  let state = (await (await call("GET", "/api/state")).json()) as S;
  assert.deepEqual(state.contacts.map((c) => [c.isMain, c.connected, c.invitePending]), [[true, false, true]]);
  handleMessage(db, "777", `/start ${new URL(main.link).searchParams.get("start")}`);
  state = (await (await call("GET", "/api/state")).json()) as S;
  assert.deepEqual(state.contacts.map((c) => [c.connected, c.invitePending]), [[true, false]]);

  const dataIds = state.cards.filter((c) => c.role === "data_only").map((c) => c.id).slice(0, 2);
  const sub = await call("POST", "/api/contacts", { name: "小明", cardIds: dataIds });
  assert.equal(sub.status, 200);
  const { contactKey } = (await sub.json()) as { contactKey: string };
  state = (await (await call("GET", "/api/state")).json()) as S;
  assert.deepEqual(state.contacts.find((c) => c.key === contactKey)?.cardIds.sort(), [...dataIds].sort());
  assert.equal((await call("POST", `/api/contacts/${contactKey}/invite`)).status, 200);
  assert.equal((await call("DELETE", `/api/contacts/${main.contactKey}`)).status, 400, "main contact can't be deleted");
  assert.equal((await call("DELETE", `/api/contacts/${contactKey}`)).status, 200);
  assert.equal((await call("GET", "/api/telegram/chats")).status, 404);
});


test("scan recognizes a replacement handset as the existing main card", async () => {
  const page = variant((text) => text.replaceAll(MAIN, "device-2000000000000000001"));
  const { db, call } = setup([page]);
  const source = configuredDb();
  saveConfig(db, loadConfig(source), currentVersion(db));
  source.close();
  bindAccount(db, "100000000001");
  const version = currentVersion(db);
  const response = await call("POST", "/api/scan");
  assert.equal(response.status, 200);
  const scan = await response.json() as { cards: { role: string; configuredAs: string | null }[] };
  assert.equal(scan.cards.find((c) => c.role === "main")?.configuredAs, "main");
  assert.equal(currentVersion(db), version, "scan does not invalidate an open config editor");
});

test("scanning a page of an account that is not registered offers it as a new account and apply registers it", async () => {
  const other = variant((t) => t.replaceAll(ACCOUNT, "200000000002").replaceAll("device-1000000000000000", "device-2000000000000000"));
  const { call: call2, db: db2 } = setup([other]);
  bindAccount(db2, ACCOUNT);
  const scan = await call2("POST", "/api/scan", { authuser: 1 });
  assert.equal(scan.status, 200);
  const body = (await scan.json()) as { accountId: string; accountBound: boolean; cards: { fiDeviceId: string; name: string; role: "main" | "data_only" }[] };
  assert.equal(body.accountId, "200000000002");
  assert.equal(body.accountBound, false);
  const applied = await call2("POST", "/api/scan/apply", { baseVersion: 0, accountId: body.accountId, authuser: 1, cards: body.cards });
  assert.equal(applied.status, 200);
  const rows = db2.prepare("SELECT id, authuser FROM accounts ORDER BY created_at, id").all();
  assert.deepEqual(rows, [{ id: ACCOUNT, authuser: null }, { id: "200000000002", authuser: 1 }]);
  assert.equal(loadConfig(db2).cards.filter((c) => c.accountId === "200000000002").length, 4);
});


test("HTML entry points revalidate after deployment while versioned assets remain cacheable", async () => {
  const root = mkdtempSync(join(tmpdir(), "gf-static-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "_next/static/chunks"), { recursive: true });
  writeFileSync(join(root, "index.html"), '<script src="/_next/static/chunks/old.js"></script>');
  writeFileSync(join(root, "connect.html"), "connect");
  writeFileSync(join(root, "privacy.html"), "privacy");
  writeFileSync(join(root, "_next/static/chunks/new.js"), "new release");
  const { svc, db } = setup();
  const app = createApp(svc, svc.login, createMetrics(db), root);
  for (const path of ["/", "/index.html", "/connect.html", "/privacy", "/privacy/"]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await app.request(path, { method });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-cache", `${method} ${path}`);
      await response.text();
    }
  }
  writeFileSync(join(root, "index.html"), '<script src="/_next/static/chunks/new.js"></script>');
  assert.match(await (await app.request("/")).text(), /new\.js/);
  const asset = await app.request("/_next/static/chunks/new.js");
  assert.equal(asset.headers.get("cache-control"), null);
  assert.equal(await asset.text(), "new release");
});
