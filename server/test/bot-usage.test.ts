import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { MIGRATIONS, migrate, openDb } from "../src/db.ts";
import { dailyText, handleMessage, usageText } from "../src/bot.ts";
import { collectRound } from "../src/collector.ts";
import { writeLocale } from "../src/locale-store.ts";
import { setAuthuser } from "../src/store.ts";
import { ACCOUNT, configuredDb, DATA_A, DATA_B, GiB, fakeFetcher, manualScan, updateConfig, variant, withRemoved, withUsage } from "./helpers.ts";

const SECOND = "200000000002";

for (const command of ["/usage", "/daily"]) {
  test(`${command} hides disconnected SIMs while retaining history and restores reconnected SIMs`, async (t) => {
    const db = configuredDb();
    t.after(() => db.close());
    const page = withUsage({ [DATA_A]: GiB });
    const fetcher = fakeFetcher([page, withRemoved([DATA_A, DATA_B], 2, page), page]);
    assert.equal((await collectRound(db, fetcher)).ok, true);
    assert.match(handleMessage(db, "1001", command), /Data SIM A/);
    assert.equal((await collectRound(db, fetcher)).ok, true);
    assert.deepEqual(db.prepare("SELECT disconnected FROM cards WHERE id = 'data_a'").get(), { disconnected: 1 });
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM samples WHERE card_id = 'data_a'").get() as { n: number }).n, 1);
    const admin = handleMessage(db, "1001", command);
    assert.doesNotMatch(admin, /Data SIM A|Data SIM B/);
    assert.match(admin, /Data SIM C/);
    assert.equal(handleMessage(db, "1002", command), "没有关联的卡。");
    assert.match(handleMessage(db, "1003", command), /Data SIM C/);
    assert.doesNotMatch(handleMessage(db, "1003", command), /Data SIM B/);
    const render = command === "/usage" ? usageText : dailyText;
    assert.doesNotMatch(render(db, null), /Data SIM A|Data SIM B/);
    assert.equal(render(db, new Set(["data_a", "data_b"])), "没有关联的卡。");
    assert.equal((await collectRound(db, fetcher)).ok, true);
    assert.match(handleMessage(db, "1002", command), /Data SIM A/);
  });
}

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 3, 2, 35) }));
afterEach(() => mock.timers.reset());

async function setup() {
  const db = configuredDb();
  updateConfig(db, (cfg) => {
    cfg.cards[0].displayName = "Shared phone";
    cfg.cards.push({ ...cfg.cards[0], id: "main_x", accountId: SECOND, fiDeviceId: "device-2000000000000000001" });
  });
  setAuthuser(db, 1, SECOND);
  manualScan(db);
  const first = withUsage({ "device-1000000000000000001": GiB });
  const second = variant((text) => text.replaceAll(ACCOUNT, SECOND).replaceAll("device-1000000000000000", "device-2000000000000000"), withUsage({ "device-1000000000000000001": 2 * GiB }));
  assert.equal((await collectRound(db, async (_state, _timeout, authuser) => ({ html: authuser === 1 ? second : first, finalUrl: "https://fi.google.com/account", status: 200, storageState: { cookies: [], origins: [] } }))).ok, true);
  db.prepare("UPDATE cards SET display_name = 'Shared phone' WHERE role = 'main'").run();
  return db;
}

test("usage separates accounts with the same cycle and SIM name, using overview names", async () => {
  const db = await setup();
  try {
    const text = handleMessage(db, "1001", "/usage");
    assert.match(text, /^我的 Fi\n\n账期 /);
    assert.match(text, /Shared phone\n█{2}░{14} 10%\n1\.00 \/ 10 GB/);
    assert.match(text, /\n\nFi 账号 2\n\n账期 [\s\S]*Shared phone\n█{3}░{13} 20%\n2\.00 \/ 10 GB/);
    assert.equal(text.match(/数据采集于/g)?.length, 2);
    db.prepare("UPDATE accounts SET name = 'Family' WHERE id = ?").run(SECOND);
    assert.match(handleMessage(db, "1001", "/usage"), /\n\nFamily\n\n账期 /);
    writeLocale(db, { preference: "en", language: "en" });
    const english = handleMessage(db, "1001", "/usage");
    assert.match(english, /^My Fi\n\nCycle /);
    assert.match(english, /\n\nFamily\n\nCycle /);
  } finally { db.close(); }
});

test("usage keeps unread cards within their account and does not expose other accounts to a contact", async () => {
  const db = await setup();
  try {
    db.prepare("DELETE FROM samples WHERE card_id = 'main_x'").run();
    const text = handleMessage(db, "1001", "/usage");
    assert.match(text, /\n\nFi 账号 2\n\nShared phone：暂无采样$/);
    const contact = handleMessage(db, "1002", "/usage");
    assert.doesNotMatch(contact, /Shared phone|Fi 账号 2|我的 Fi/);
    assert.match(contact, /^账期 [\s\S]*Data SIM A/);
  } finally { db.close(); }
});

test("/usage history includes disconnected SIMs only within the caller's scope", async (t) => {
  const db = configuredDb();
  t.after(() => db.close());
  const page = withUsage({ [DATA_A]: GiB });
  const fetcher = fakeFetcher([page, withRemoved([DATA_A, DATA_B], 2, page)]);
  for (let i = 0; i < 2; i++) assert.equal((await collectRound(db, fetcher)).ok, true);
  const mine = handleMessage(db, "1002", "/usage@FiBot HISTORY");
  assert.match(mine, /Data SIM A（已断开）\n[^\n]+10%\n1\.00 \/ 10 GB\n数据采集于/);
  assert.doesNotMatch(mine, /Data SIM [BC]/);
  assert.match(handleMessage(db, "1001", "/usage history"), /Data SIM B（已断开）/);
  assert.match(handleMessage(db, "1001", "/usage history"), /Data SIM C\n/);
  assert.equal(handleMessage(db, "1002", "/usage history extra"), "没有关联的卡。");
  assert.equal(handleMessage(db, "999", "/usage history"), handleMessage(db, "999", "/usage"));
  assert.match(handleMessage(db, "1002", "/help"), /\/usage history/);
  writeLocale(db, { preference: "en", language: "en" });
  assert.match(handleMessage(db, "1002", "/usage history"), /Data SIM A \(disconnected\)/);
});

test("/usage history keeps the last linked reading and hides subsequent changes", async (t) => {
  const db = configuredDb();
  t.after(() => db.close());
  const fetcher = fakeFetcher([withUsage({ [DATA_A]: GiB }), withUsage({ [DATA_A]: 5 * GiB })]);
  assert.equal((await collectRound(db, fetcher)).ok, true);
  updateConfig(db, (cfg) => {
    cfg.cards.find((c) => c.id === "data_a")!.contact = "c2";
    cfg.cards.find((c) => c.id === "data_b")!.contact = "c1";
  });
  assert.equal((await collectRound(db, fetcher)).ok, true);
  db.prepare("UPDATE cards SET display_name = 'New owner' WHERE id = 'data_a'").run();
  const active = handleMessage(db, "1002", "/usage");
  assert.match(active, /Data SIM B/);
  assert.doesNotMatch(active, /Data SIM A|New owner/);
  assert.equal(handleMessage(db, "1002", "/usage all"), active);
  const history = handleMessage(db, "1002", "/usage history");
  assert.match(history, /Data SIM A（已解除关联）[\s\S]*1\.00 \/ 10 GB/);
  assert.match(history, /Data SIM B/);
  assert.doesNotMatch(history, /New owner|5\.00 \/ 10 GB|Data SIM C/);
  assert.match(handleMessage(db, "1003", "/usage"), /New owner/);
  db.prepare("UPDATE contacts SET chat_id = '9999' WHERE key = 'c1'").run();
  assert.doesNotMatch(handleMessage(db, "9999", "/usage history"), /Data SIM A/);
  assert.match(handleMessage(db, "1002", "/usage history"), /邀请链接/);
});

test("history migration limits former SIM readings to the verified chat and link interval", (t) => {
  const db = openDb(":memory:", MIGRATIONS.findIndex((sql) => sql.includes("CREATE TABLE telegram_card_history")));
  t.after(() => db.close());
  db.prepare("INSERT INTO contacts (key, name, chat_id, connected_at) VALUES ('c', 'Contact', '1002', 20)").run();
  const version = db.prepare("INSERT INTO config_versions (created_at, summary, snapshot) VALUES (?, '', ?)");
  const card = { id: "old", contact: "c", displayName: "Old SIM", limitGb: 10 };
  version.run(10, JSON.stringify({ cards: [card, { ...card, id: "other", displayName: "Other SIM", contact: "other" }] }));
  version.run(40, JSON.stringify({ cards: [] }));
  const sample = db.prepare(`INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, day_starts, device_daily)
    VALUES (1, 'old', ?, 1, 100, ?, '[]', '[]')`);
  for (const at of [15, 30, 40, 50]) sample.run(at, at * GiB);
  migrate(db);
  const history = handleMessage(db, "1002", "/usage history");
  assert.match(history, /Old SIM（已解除关联）[\s\S]*30\.00 \/ 10 GB/);
  assert.doesNotMatch(history, /Other SIM|50\.00|40\.00|15\.00/);
  db.prepare("DELETE FROM samples WHERE collected_at = 30").run();
  assert.match(handleMessage(db, "1002", "/usage history"), /Old SIM（已解除关联）：暂无采样/);
});
