import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { handleMessage } from "../src/bot.ts";
import { collectRound } from "../src/collector.ts";
import { writeLocale } from "../src/locale-store.ts";
import { setAuthuser } from "../src/store.ts";
import { ACCOUNT, configuredDb, GiB, manualScan, updateConfig, variant, withUsage } from "./helpers.ts";

const SECOND = "200000000002";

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
