import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, mock, test } from "node:test";
import { createOpsApp } from "../src/api-core.ts";
import { createApp } from "../src/api.ts";
import { collectRound } from "../src/collector.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { setSetting } from "../src/store.ts";
import { ACCOUNT, configuredDb, CYCLE_START, DATA_A, fakeFetcher, GiB, MAIN, withUsage } from "./helpers.ts";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: (CYCLE_START + 86400) * 1000 });
});

const ALLOWED_LABELS = new Set(["card_id", "role", "display_name", "state", "account", "result", "status", "type", "le", "quantile", "version", "major", "minor", "patch", "gctype", "space"]);

function labelsOf(text: string) {
  const out: { name: string; value: string }[] = [];
  for (const m of text.matchAll(/^[a-z_:][a-zA-Z0-9_:]*\{([^}]*)\}/gm)) {
    for (const l of m[1].matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g)) out.push({ name: l[1], value: l[2] });
  }
  return out;
}

test("service-level metrics exist before and after a round", async () => {
  const db = configuredDb();
  const before = await createMetrics(db).render();
  for (const line of [
    "googlefi_hosting_enabled 0",
    "googlefi_config_ready 1",
    "googlefi_collection_interval_seconds 21600",
    "googlefi_collection_timeout_seconds 600",
    "googlefi_stale_after_seconds 43800",
    "googlefi_outbox_pending_messages 0",
    "googlefi_outbox_oldest_due_age_seconds 0",
  ]) assert.match(before, new RegExp(`^${line}$`, "m"), line);
  assert.match(before, /^googlefi_incidents_open\{type="login"\} 0$/m);
  assert.match(before, /^googlefi_outbox_messages_total\{status="failed"\} 0$/m);
  assert.match(before, /^googlefi_card_consecutive_failures\{card_id="main",role="main"\} 0$/m);
  assert.match(before, /^process_start_time_seconds /m);
  assert.doesNotMatch(before, /^googlefi_collection_rounds_total\{/m);

  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: GiB })]));
  const after = await createMetrics(db).render();
  assert.match(after, /^googlefi_collection_rounds_total\{account="0001",result="ok"\} 1$/m);
  assert.match(after, /^googlefi_collection_last_round_ok\{account="0001"\} 1$/m);
  assert.match(after, /^googlefi_collection_last_round_duration_seconds\{account="0001"\} \d+$/m);
  assert.match(after, /^googlefi_card_stale\{card_id="data_a",role="data_only"\} 0$/m);
});

test("a failed round and queued notifications show up as counters and backlog", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([new Error("boom")]));
  db.prepare("INSERT INTO events (created_at, kind, title, detail) VALUES (1, 'x', 't', 'd')").run();
  const eventId = (db.prepare("SELECT MAX(id) AS id FROM events").get() as { id: number }).id;
  const queued = (db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'pending'").get() as { n: number }).n;
  const insert = db.prepare("INSERT INTO outbox (event_id, target_kind, contact_key, text, status, next_attempt_at, dedup_key) VALUES (?, 'admin', 'admin', 'secret-text', ?, 100, ?)");
  insert.run(eventId, "pending", "a");
  insert.run(eventId, "failed", "b");
  const text = await createMetrics(db).render();
  assert.match(text, /^googlefi_collection_rounds_total\{account="0001",result="failed"\} 1$/m);
  assert.match(text, new RegExp(`^googlefi_outbox_pending_messages ${queued + 1}$`, "m"));
  assert.match(text, new RegExp(`^googlefi_outbox_oldest_due_age_seconds ${CYCLE_START + 86400 - 100}$`, "m"));
  assert.match(text, /^googlefi_outbox_messages_total\{status="failed"\} 1$/m);
  assert.match(text, /^googlefi_incidents_open\{type="inventory"\} 1$/m);
  assert.doesNotMatch(text, /boom|secret-text/);
});

test("labels are limited to the allowlist and carry no secrets", async () => {
  const db = configuredDb();
  setSetting(db, "telegram_token", "123456:ABCDEFGHIJKLMNOPQRSTUVWX");
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: GiB })]));
  const text = await createMetrics(db).render();
  const labels = labelsOf(text);
  assert.ok(labels.length > 20);
  for (const { name, value } of labels) {
    assert.ok(ALLOWED_LABELS.has(name), `unexpected label ${name}`);
    if (name === "account") assert.match(value, /^[0-9A-Za-z_-]{1,4}$/, "account is at most 4 characters");
  }
  assert.ok(text.split("\n").filter(line => line.includes("display_name=")).every(line => line.startsWith("googlefi_card_info{")));
  assert.doesNotMatch(text, /cookie|token|device-|@/i);
  for (const secret of [ACCOUNT, MAIN, DATA_A, "123456:ABCDEFGH", "SID"]) assert.ok(!text.includes(secret), `leaked ${secret}`);
});

test("with ops disabled the main app has no /metrics or /healthz; the ops app serves only those", async () => {
  const db = configuredDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "gf-ops-")), telegram: false });
  const metrics = createMetrics(db);
  const main = createApp(svc, svc.login, metrics, "/nonexistent", { ops: false });
  assert.equal((await main.request("/metrics")).status, 404);
  assert.equal((await main.request("/healthz")).status, 404);
  assert.equal((await createApp(svc, svc.login, metrics, "/nonexistent").request("/healthz")).status, 200);
  const ops = createOpsApp(metrics);
  assert.equal((await ops.request("/healthz")).status, 200);
  assert.match(await (await ops.request("/metrics")).text(), /^googlefi_limit_bytes\{/m);
  assert.equal((await ops.request("/api/state")).status, 404);
  svc.stop();
});
