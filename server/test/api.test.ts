import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { handleMessage } from "../src/bot.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setSetting } from "../src/store.ts";
import { bindChats, configuredDb, MAIN, variant, CYCLE_START, DATA_A, fakeFetcher, FIXTURE, freshDb, GiB, withUsage } from "./helpers.ts";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
});

function setup(pages = [FIXTURE]) {
  const db = freshDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-api-")), fetcher: fakeFetcher(pages), sender: { send: async () => {} } });
  after(() => svc.stop());
  const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method, headers: { "content-type": "application/json", host: "gf.local", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, svc, call };
}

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
  assert.equal(state.readiness.ready, false);
  assert.deepEqual(state.cards.map((c) => c.limitGb), [10, 10, 10, 10]);
  const switches = (state.cards as unknown as { role: string; autoDisconnect: boolean }[]).map((c) => [c.role, c.autoDisconnect]);
  assert.deepEqual(switches.sort(), [["data_only", true], ["data_only", true], ["data_only", true], ["main", false]]);

  const cfg = (await (await call("GET", "/api/config/export")).json()) as { version: number; config: { adminContact: string | null; contacts: unknown[]; cards: { contact: string | null }[] } };
  cfg.config.contacts = [{ key: "admin", name: "管理员", chatId: "1001" }];
  cfg.config.adminContact = "admin";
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

test("disconnect endpoints report the feature as not released", async () => {
  const { call } = setup();
  assert.equal((await call("PUT", "/api/auto-disconnect", { enabled: true })).status, 409);
  assert.equal((await call("POST", "/api/cards/data_a/disconnect", {})).status, 409);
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
