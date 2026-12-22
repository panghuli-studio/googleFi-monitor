import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { collectRound } from "../src/collector.ts";
import type { DB } from "../src/db.ts";
import { LoginRequiredError } from "../src/parser.ts";
import { buildState } from "../src/api-core.ts";
import { listAccounts, registerAccount, setAuthuser } from "../src/store.ts";
import { ACCOUNT, configuredDb, CYCLE_START, FIXTURE, GiB, outbox, shiftCycle, updateConfig, variant, withUsage } from "./helpers.ts";
import type { FetchResult, StorageState } from "../src/fetcher.ts";

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 }));
afterEach(() => mock.timers.reset());

const SECOND = "200000000002";
const second = (html: string) => variant((t) => t.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000"), html);

const count = (db: DB, sql: string) => (db.prepare(sql).get() as { n: number }).n;

function setup() {
  const db = configuredDb();
  updateConfig(db, (c) => {
    c.cards.push(
      { id: "main_x", accountId: SECOND, fiDeviceId: "device-2000000000000000001", displayName: "主卡 X", role: "main", limitGb: 10, warningPercent: 90, autoDisconnect: false, alertsEnabled: true, contact: "c1" },
      { id: "data_x", accountId: SECOND, fiDeviceId: "device-2000000000000000002", displayName: "副卡 X", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c2" },
    );
  });
  setAuthuser(db, 1, SECOND);
  return db;
}

/** One page (or error) per authuser; the default account is authuser undefined. */
function byAuthuser(pages: Record<string, string | Error>) {
  const asked: (number | undefined)[] = [];
  const fn = async (state: StorageState, _t: number, authuser?: number): Promise<FetchResult> => {
    asked.push(authuser);
    const p = pages[String(authuser)];
    if (p instanceof Error) throw p;
    return { html: p!, finalUrl: "https://fi.google.com/account", status: 200, storageState: state };
  };
  return Object.assign(fn, { asked });
}

test("each account is read with its own authuser and its cards get their own samples", async () => {
  const db = setup();
  const fetcher = byAuthuser({ undefined: withUsage({ "device-1000000000000000002": 2 * GiB }), "1": second(withUsage({ "device-1000000000000000002": 3 * GiB })) });
  const r = await collectRound(db, fetcher);
  assert.equal(r.ok, true);
  assert.deepEqual(fetcher.asked, [undefined, 1]);
  const usage = (id: string) => (db.prepare("SELECT usage_bytes FROM samples WHERE card_id = ?").get(id) as { usage_bytes: number }).usage_bytes;
  assert.equal(usage("data_a"), 2 * GiB);
  assert.equal(usage("data_x"), 3 * GiB);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM rounds WHERE account_id IS NOT NULL"), 2);
});

test("one account failing to log in leaves the other collected and alerts only its admin", async () => {
  const db = setup();
  const fetcher = byAuthuser({ undefined: FIXTURE, "1": new LoginRequiredError("需要登录") });
  const r = await collectRound(db, fetcher);
  assert.equal(r.ok, false);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM samples WHERE card_id LIKE 'data_a'"), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM samples WHERE card_id = 'data_x'"), 0);
  assert.deepEqual(outbox(db).map((o) => [o.incident_key, o.contact_key]), [[`login:${SECOND}`, "c1"]]);
  const state = buildState({ db } as never);
  const status = Object.fromEntries(state.cards.map((c) => [c.id, c.status]));
  assert.equal(status.data_a, "ok");
  assert.equal(status.data_x, "unavailable");
  assert.deepEqual(state.accounts.map((a) => [a.id, a.loginOk]), [[ACCOUNT, true], [SECOND, false]]);
});

test("accounts keep separate billing cycles", async () => {
  const db = setup();
  const fetcher = byAuthuser({ undefined: FIXTURE, "1": second(shiftCycle(86400 * 3)) });
  await collectRound(db, fetcher);
  const state = buildState({ db } as never);
  const cycles = Object.fromEntries(state.accounts.map((a) => [a.id, a.cycle?.start]));
  assert.equal(cycles[ACCOUNT], CYCLE_START);
  assert.equal(cycles[SECOND], CYCLE_START + 86400 * 3);
});

test("a page belonging to another account stops only that account's round", async () => {
  const db = setup();
  const fetcher = byAuthuser({ undefined: FIXTURE, "1": FIXTURE });
  const r = await collectRound(db, fetcher);
  assert.equal(r.ok, false);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM samples WHERE card_id = 'data_a'"), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM samples WHERE card_id = 'data_x'"), 0);
  assert.ok(outbox(db).some((o) => o.incident_key === `account_mismatch:${SECOND}`));
});

test("an authuser mismatch performs one GET and requires reconnection without probing other accounts", async () => {
  const db = setup();
  setAuthuser(db, 3, SECOND);
  const fetcher = byAuthuser({ undefined: FIXTURE, "0": FIXTURE, "1": second(FIXTURE), "3": FIXTURE });
  const r = await collectRound(db, fetcher);
  assert.equal(r.ok, false);
  assert.deepEqual(fetcher.asked, [undefined, 3]);
  assert.equal((db.prepare("SELECT authuser FROM accounts WHERE id = ?").get(SECOND) as { authuser: number }).authuser, 3);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM samples WHERE card_id = 'data_x'"), 0);
});

test("each account makes exactly one GET even when its index belongs to a different account", async () => {
  const db = setup();
  const fetcher = byAuthuser({ undefined: FIXTURE, "0": FIXTURE, "1": FIXTURE, "2": FIXTURE, "3": FIXTURE, "4": FIXTURE, "5": FIXTURE });
  await collectRound(db, fetcher);
  assert.deepEqual(fetcher.asked, [undefined, 1]);
});

test("registering accounts adds new ones up to the cap and re-registering only updates authuser", () => {
  const db = configuredDb();
  registerAccount(db, "200000000002", 1);
  registerAccount(db, "200000000002", 2);
  assert.equal(listAccounts(db).length, 2);
  assert.equal(listAccounts(db).find((a) => a.id === "200000000002")!.authuser, 2);
  for (const id of ["300000000003", "400000000004", "500000000005"]) registerAccount(db, id);
  assert.throws(() => registerAccount(db, "600000000006"), /最多监控 5 个账号/);
});
