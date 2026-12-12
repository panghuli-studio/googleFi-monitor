import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { collectRound } from "../src/collector.ts";
import { createMetrics } from "../src/metrics.ts";
import { configuredDb, CYCLE_START, DATA_A, fakeFetcher, GiB, withUsage } from "./helpers.ts";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
});

test("before the first successful round no usage or login value is exported", async () => {
  const db = configuredDb();
  const text = await createMetrics(db).render();
  assert.doesNotMatch(text, /^googlefi_usage_bytes\{/m);
  assert.doesNotMatch(text, /^googlefi_login_ok\{/m);
  assert.doesNotMatch(text, /^googlefi_unconfigured_cards\{/m);
  assert.match(text, /^googlefi_limit_bytes\{card_id="data_a",role="data_only"\} 10737418240$/m);
  assert.match(text, /^googlefi_action_state\{card_id="data_a",role="data_only",state="none"\} 1$/m);
});

test("after a round the per-card series match the stored sample", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 3 * GiB })]));
  const m = createMetrics(db);
  const text = await m.render();
  assert.match(text, new RegExp(`^googlefi_usage_bytes\\{card_id="data_a",role="data_only"\\} ${3 * GiB}$`, "m"));
  assert.match(text, /^googlefi_warning_ratio\{card_id="data_a",role="data_only"\} 0.9$/m);
  assert.match(text, new RegExp(`^googlefi_cycle_start_timestamp_seconds\\{card_id="main",role="main"\\} ${CYCLE_START}$`, "m"));
  assert.match(text, /^googlefi_collection_success\{card_id="main",role="main"\} 1$/m);
  assert.match(text, /^googlefi_login_ok\{account="0001"\} 1$/m);
  assert.match(text, /^googlefi_unconfigured_cards\{account="0001"\} 0$/m);
  assert.doesNotMatch(text.split("\n").filter((l) => l.startsWith("googlefi_")).join("\n"), /SID|device-|chat/i);
  const own = (t: string) => t.split("\n").filter((l) => l.startsWith("googlefi_")).join("\n");
  assert.equal(own(await m.render()), own(text), "rendering twice gives the same output");
});

test("card metadata tracks renames without changing usage series identity", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: GiB })]));
  db.prepare("UPDATE cards SET display_name = ? WHERE id = ?").run("副卡 A", "data_a");
  const metrics = createMetrics(db);
  const before = await metrics.render();
  assert.match(before, /^googlefi_card_info\{card_id="data_a",role="data_only",display_name="副卡 A",account="0001"\} 1$/m);
  db.prepare("UPDATE cards SET display_name = ? WHERE id = ?").run('新名 "A"', "data_a");
  const after = await metrics.render();
  assert.ok(after.includes('display_name="新名 \\"A\\""'));
  assert.ok(!after.includes('display_name="副卡 A"'));
  assert.deepEqual(after.split("\n").filter(l => l.startsWith("googlefi_usage_bytes{")), before.split("\n").filter(l => l.startsWith("googlefi_usage_bytes{")));
  db.close();
});

test("card metadata identifies accounts without exposing full account IDs", async () => {
  const db = configuredDb();
  db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").run("private-account-0002", CYCLE_START);
  db.prepare("UPDATE cards SET account_id = ? WHERE id = ?").run("private-account-0002", "data_b");
  const text = await createMetrics(db).render();
  assert.match(text, /googlefi_card_info\{card_id="data_a",role="data_only",display_name="副卡 A",account="0001"\} 1/);
  assert.match(text, /googlefi_card_info\{card_id="data_b",role="data_only",display_name="副卡 B",account="0002"\} 1/);
  assert.ok(!text.includes("private-account-0002"));
  db.close();
});
