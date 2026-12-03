import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Service } from "../src/service.ts";
import { loadStorageState } from "../src/collector.ts";
import { ensureAccount, listAccounts, listCards, registerAccount, setSetting } from "../src/store.ts";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { createApi } from "../src/api-core.ts";
import { deleteAccount } from "../src/account-delete.ts";
import { LoginRequiredError } from "../src/parser.ts";
import { LoginSession } from "../src/login.ts";
import { ACCOUNT, FIXTURE, freshDb, variant } from "./helpers.ts";
import type { StorageState } from "../src/storage-state.ts";

const SECOND = "200000000002";
const secondPage = variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000"));
const session = (value: string): StorageState => ({ cookies: [{ name: "SID", value, domain: ".google.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" }], origins: [] });

function setup(t: TestContext) {
  const db = freshDb();
  const dir = mkdtempSync(join(tmpdir(), "fi-account-sessions-"));
  const reads: string[] = [];
  const expired = new Set<string>();
  const svc = new Service({ db, dataDir: dir, telegram: false, sender: { async send() {} }, async fetcher(state) {
    const key = state.cookies[0]?.value;
    reads.push(key ?? "");
    if (expired.has(key ?? "")) throw new LoginRequiredError();
    return { html: key === "second" ? secondPage : FIXTURE, finalUrl: "https://fi.google.com/account", status: 200, storageState: state };
  } });
  t.after(() => { svc.stop(); db.close(); rmSync(dir, { recursive: true, force: true }); });
  return { db, svc, reads, dir, expired };
}

test("independent Google logins add two server accounts and each collection uses its own session", async (t) => {
  const { db, svc, reads } = setup(t);
  await svc.acceptStorageState(session("first"));
  assert.equal((await svc.collectNow()).ok, true);
  await svc.acceptStorageState(session("second"));
  assert.deepEqual(listAccounts(db).map((a) => a.id), [ACCOUNT, SECOND]);
  reads.length = 0;
  assert.equal((await svc.collectNow()).ok, true);
  assert.deepEqual(reads, ["first", "second"]);
  assert.equal(new Set(listCards(db).map((c) => c.accountId)).size, 2);
  assert.equal(loadStorageState(db, ACCOUNT)?.cookies[0].value, "first");
  assert.equal(loadStorageState(db, SECOND)?.cookies[0].value, "second");
});

test("server sessions survive reopening the database and a single expired login does not block the other", async (t) => {
  const { db, svc, dir, reads, expired } = setup(t);
  await svc.acceptStorageState(session("first"));
  await svc.acceptStorageState(session("second"));
  const file = join(dir, "restart.db");
  db.prepare("VACUUM INTO ?").run(file);
  const reopened = openDb(file);
  const restarted = new Service({ db: reopened, dataDir: dir, fetcher: svc.fetcher, telegram: false, sender: { async send() {} } });
  try {
    expired.add("first");
    reads.length = 0;
    assert.equal((await restarted.collectNow()).ok, false);
    assert.deepEqual(reads, ["first", "second"]);
    assert.deepEqual(listAccounts(reopened).map((a) => a.loginOk), [false, true]);
  } finally { restarted.stop(); reopened.close(); }
});

test("scanning a selected server account reads that account's credentials", async (t) => {
  const { db, svc, reads } = setup(t);
  await svc.acceptStorageState(session("first"));
  await svc.acceptStorageState(session("second"));
  const app = createApi(svc, svc.login, { contentType: "text/plain", async render() { return ""; } });
  reads.length = 0;
  const response = await app.request("/api/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accountId: SECOND }) });
  assert.equal(response.status, 200);
  assert.equal((await response.json() as { accountId: string }).accountId, SECOND);
  assert.deepEqual(reads, ["second"]);
  assert.equal(loadStorageState(db, ACCOUNT)?.cookies[0].value, "first");
});

test("a mismatched collection cannot replace an account's stored session", async (t) => {
  const { db, svc } = setup(t);
  await svc.acceptStorageState(session("first"));
  const { collectRound } = await import("../src/collector.ts");
  const result = await collectRound(db, async () => ({ html: secondPage, finalUrl: "https://fi.google.com/account", status: 200, storageState: session("second") }));
  assert.equal(result.ok, false);
  assert.equal(loadStorageState(db, ACCOUNT)?.cookies[0].value, "first");
});

test("deleting one server account erases only its session and keeps the remaining login usable", async (t) => {
  const { db, svc } = setup(t);
  await svc.acceptStorageState(session("first"));
  await svc.acceptStorageState(session("second"));
  assert.equal(deleteAccount(db, ACCOUNT), true);
  assert.equal(db.prepare("SELECT 1 FROM account_sessions WHERE account_id = ?").get(ACCOUNT), undefined);
  assert.equal(loadStorageState(db)?.cookies[0].value, "second");
  assert.equal((await svc.collectNow()).ok, true);
});

test("the session migration preserves legacy shared Google sessions for all existing accounts", () => {
  const db = openDb(":memory:", MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE account_sessions")));
  try {
    registerAccount(db, ACCOUNT);
    registerAccount(db, SECOND);
    setSetting(db, "storage_state", JSON.stringify(session("legacy")));
    migrate(db);
    assert.equal(loadStorageState(db, ACCOUNT)?.cookies[0].value, "legacy");
    assert.equal(loadStorageState(db, SECOND)?.cookies[0].value, "legacy");
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM account_sessions").get() as { n: number }).n, 2);
  } finally { db.close(); }
});

test("login API distinguishes adding an account from renewing an existing one", async (t) => {
  const { db, svc } = setup(t);
  await svc.acceptStorageState(session("first"));
  t.mock.method(LoginSession.prototype, "start", async () => {});
  t.mock.method(LoginSession.prototype, "finish", async () => session("second"));
  const app = createApi(svc, svc.login, { contentType: "text/plain", async render() { return ""; } });
  const call = (path: string, body = {}) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await call("/api/login/start", { accountId: "missing" })).status, 404);
  assert.equal((await call("/api/login/start", { accountId: ACCOUNT })).status, 200);
  assert.equal((await call("/api/login/start")).status, 500);
  assert.equal((await call("/api/login/finish")).status, 400);
  assert.deepEqual(listAccounts(db).map((a) => a.id), [ACCOUNT]);
  assert.equal((await call("/api/login/start")).status, 200);
  assert.equal((await call("/api/login/finish")).status, 200);
  assert.deepEqual(listAccounts(db).map((a) => a.id), [ACCOUNT, SECOND]);
});

test("signing in to a different account during a targeted renewal does not overwrite either session", async (t) => {
  const { db, svc } = setup(t);
  await svc.acceptStorageState(session("first"));
  await assert.rejects(svc.acceptStorageState(session("second"), ACCOUNT), /Google 账号/);
  assert.deepEqual(listAccounts(db).map((a) => a.id), [ACCOUNT]);
  assert.equal(loadStorageState(db, ACCOUNT)?.cookies[0].value, "first");
});

test("renewing an unidentified placeholder binds the first verified account", async (t) => {
  const { db, svc } = setup(t);
  const placeholder = ensureAccount(db);
  await svc.acceptStorageState(session("first"), placeholder.id);
  assert.deepEqual(listAccounts(db).map((a) => a.id), [ACCOUNT]);
  assert.equal(loadStorageState(db, ACCOUNT)?.cookies[0].value, "first");
});
