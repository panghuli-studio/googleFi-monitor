import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { MIGRATIONS } from "../src/db.ts";
import { collectRound } from "../src/collector.ts";
import { openIncident, reevaluateAll } from "../src/events.ts";
import { LoginRequiredError } from "../src/parser.ts";
import { checkStaleness } from "../src/service.ts";
import { boundAccountId, configReadiness, loadConfig, currentVersion, setSetting, type BusinessConfig } from "../src/store.ts";
import { ACCOUNT, configuredDb, manualScan, CYCLE_START, DATA_A, DATA_B, DATA_C, FIXTURE, MAIN, GiB, fakeFetcher, freshDb, outbox, setBoundAccount, shiftCycle, updateConfig, variant, withRemoved, withStatus, withUsage } from "./helpers.ts";

const DAY = 86400;
let clock = (CYCLE_START + 2 * DAY) * 1000;
beforeEach(() => {
  clock = (CYCLE_START + 2 * DAY) * 1000;
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: clock });
});
const advance = (sec: number) => mock.timers.tick(sec * 1000);

test("first round on a fresh install identifies the account and adds its cards without notifying", async () => {
  const db = freshDb();
  const r = await collectRound(db, fakeFetcher([FIXTURE]));
  assert.equal(r.ok, true);
  assert.equal(outbox(db).length, 0);
  assert.equal(boundAccountId(db), ACCOUNT);
  assert.equal(loadConfig(db).cards.length, 4);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM incidents WHERE open = 1").get() as { n: number }).n, 0);
  assert.equal(configReadiness(db).ready, true);
});

test("below thresholds: samples are written, no notifications", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([FIXTURE]));
  assert.equal((db.prepare("SELECT COUNT(*) n FROM samples").get() as { n: number }).n, 4);
  assert.deepEqual(outbox(db), []);
});

test("warning goes to the card contact once; reruns and restarts do not repeat it", async () => {
  const db = configuredDb();
  const page = withUsage({ [DATA_A]: 9.2 * GiB });
  await collectRound(db, fakeFetcher([page]));
  await collectRound(db, fakeFetcher([page]));
  reevaluateAll(db);
  const o = outbox(db);
  assert.equal(o.length, 1);
  assert.deepEqual([o[0].contact_key, o[0].level, o[0].card_id], ["c1", "warning", "data_a"]);
});

test("first sample already at the action level sends only the action message, to contact and admin", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.5 * GiB })]));
  const o = outbox(db).filter((x) => x.card_id === "data_a");
  assert.deepEqual(o.map((x) => [x.contact_key, x.level]).sort(), [["admin", "action"], ["c1", "action"]]);
  const text = (db.prepare("SELECT text FROM outbox LIMIT 1").get() as { text: string }).text;
  assert.match(text, /自动断开尚未上线/);
  assert.match(text, /延迟一天/);
});

test("main card at the action level alerts its contact only and keeps using", async () => {
  const db = configuredDb((cfg) => (cfg.cards[0].contact = "c1"));
  await collectRound(db, fakeFetcher([withUsage({ "device-1000000000000000001": 11 * GiB })]));
  const o = outbox(db);
  assert.deepEqual(o.map((x) => [x.contact_key, x.level]), [["c1", "action"]]);
});

test("the at-limit message says what the card's auto-disconnect switch means", async () => {
  const text = async (override: (cfg: BusinessConfig) => void, usage: Record<string, number>) => {
    const db = configuredDb(override);
    await collectRound(db, fakeFetcher([withUsage(usage)]));
    return (db.prepare("SELECT text FROM outbox ORDER BY id LIMIT 1").get() as { text: string }).text;
  };
  assert.match(await text(() => {}, { [DATA_A]: 11 * GiB }), /自动断开尚未上线，本次只通知/);
  assert.match(await text((cfg) => (cfg.cards[1].autoDisconnect = false), { [DATA_A]: 11 * GiB }), /未开启自动断开/);
  assert.match(await text(() => {}, { [MAIN]: 11 * GiB }), /未开启自动断开/);
  assert.match(await text((cfg) => (cfg.cards[0].autoDisconnect = true), { [MAIN]: 11 * GiB }), /未开启自动断开/);
});

test("same recipient for contact and admin gets a single message", async () => {
  const db = configuredDb((cfg) => (cfg.cards[1].contact = "admin"));
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10 * GiB })]));
  assert.equal(outbox(db).length, 1);
});

test("a data-only card may belong to the admin contact; the action message reaches that chat once", async () => {
  const db = configuredDb((cfg) => { cfg.cards.find((c) => c.id === "data_a")!.contact = "admin"; });
  assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a")!.contact, "admin");
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.5 * GiB })]));
  const o = outbox(db).filter((x) => x.card_id === "data_a");
  assert.deepEqual(o.map((x) => [x.contact_key, x.target_kind]), [["admin", "contact"]]);
});

test("warning then action produces both levels; a later downward revision does not resend", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.2 * GiB })]));
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 1 * GiB })]));
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 10.2 * GiB })]));
  const o = outbox(db).filter((x) => x.card_id === "data_a");
  assert.deepEqual(o.map((x) => `${x.level}:${x.contact_key}`), ["warning:c1", "action:c1", "action:admin"]);
});

test("a new billing cycle resets the dedup", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  advance(30 * DAY);
  await collectRound(db, fakeFetcher([shiftCycle(30 * DAY, withUsage({ [DATA_A]: 9.5 * GiB }))]));
  assert.equal(outbox(db).filter((x) => x.level === "warning").length, 2);
});

test("samples from a finished cycle are not re-evaluated after restart or config save", async () => {
  const db = configuredDb((cfg) => (cfg.cards[1].limitGb = 100));
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  advance(29 * DAY);
  updateConfig(db, (cfg) => (cfg.cards[1].limitGb = 10));
  reevaluateAll(db);
  assert.equal(outbox(db).length, 0);
});

test("lowering the limit re-evaluates the latest sample without a new fetch", async () => {
  const db = configuredDb((cfg) => (cfg.cards[1].limitGb = 100));
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  assert.equal(outbox(db).length, 0);
  updateConfig(db, (cfg) => (cfg.cards[1].limitGb = 10));
  reevaluateAll(db);
  assert.equal(outbox(db).length, 1);
});

test("changing the contact cancels the old pending message and notifies the new contact", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  updateConfig(db, (cfg) => (cfg.cards[1].contact = "c2"));
  reevaluateAll(db);
  const { flushOutbox } = await import("../src/notifier.ts");
  setSetting(db, "telegram_token", "1:abc");
  const sent: string[] = [];
  await flushOutbox(db, { send: async (_t, chat) => void sent.push(chat) });
  assert.deepEqual(sent, ["1003"]);
  assert.deepEqual(outbox(db).map((x) => `${x.contact_key}:${x.status}`), ["c1:cancelled", "c2:sent"]);
});

test("login failure opens one incident, writes no samples and recovers once", async () => {
  const db = configuredDb();
  const f = fakeFetcher([new LoginRequiredError(), new LoginRequiredError(), FIXTURE, new LoginRequiredError()]);
  await collectRound(db, f);
  await collectRound(db, f);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM samples").get() as { n: number }).n, 0);
  await collectRound(db, f);
  await collectRound(db, f);
  const kinds = outbox(db).filter((x) => x.incident_key === `login:${ACCOUNT}`).map((x) => x.kind);
  assert.deepEqual(kinds, ["incident_open", "incident_recover", "incident_open"]);
});

test("structure change is reported and never stored as zero", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([variant((t) => t.replaceAll('"Daily"', '"Hourly"'))]));
  assert.equal((db.prepare("SELECT COUNT(*) n FROM samples").get() as { n: number }).n, 0);
  assert.deepEqual(outbox(db).map((x) => x.incident_key), [`inventory:${ACCOUNT}`]);
});

test("account mismatch stops the round without writing samples", async () => {
  const db = configuredDb();
  setBoundAccount(db, "someone-else");
  const r = await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 11 * GiB })]));
  assert.equal(r.ok, false);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM samples").get() as { n: number }).n, 0);
  assert.deepEqual(outbox(db).map((x) => x.incident_key), ["account_mismatch:someone-else"]);
});

test("a card missing from the list alerts only after two consecutive rounds", async () => {
  const db = configuredDb();
  const missingC = variant((t) => {
    const d = JSON.parse(t);
    const list = d["3"][27][4][0][1][5][1] as unknown[][];
    d["3"][27][4][0][1][5][1] = list.filter((e) => !JSON.stringify(e).includes(DATA_C));
    return JSON.stringify(d);
  });
  const f = fakeFetcher([missingC, missingC, FIXTURE]);
  await collectRound(db, f);
  assert.equal(outbox(db).length, 0);
  await collectRound(db, f);
  await collectRound(db, f);
  assert.deepEqual(outbox(db).map((x) => `${x.incident_key}:${x.kind}`), ["card_failure:data_c:incident_open", "card_failure:data_c:incident_recover"]);
});

const cardRow = (db: ReturnType<typeof configuredDb>, id: string) =>
  db.prepare("SELECT c.disconnected, s.consecutive_failures FROM cards c LEFT JOIN card_state s ON s.card_id = c.id WHERE c.id = ?").get(id) as { disconnected: number; consecutive_failures: number | null };
const openIncidentKeys = (db: ReturnType<typeof configuredDb>) => (db.prepare("SELECT key FROM incidents WHERE open = 1").all() as { key: string }[]).map((r) => r.key);

test("a card removed in Google Fi is marked disconnected instead of failing", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([FIXTURE]));
  // An install that already counted the card as missing before it could recognise removals.
  openIncident(db, "card_failure", "data_c", "副卡 C 连续 2 轮无法读取：完整卡列表中没有这张卡。", { accountId: ACCOUNT });
  const removed = withRemoved([DATA_C], 2);
  const r1 = await collectRound(db, fakeFetcher([removed]));
  const r2 = await collectRound(db, fakeFetcher([removed]));
  assert.equal(r1.ok && r2.ok, true);
  assert.equal(cardRow(db, "data_c").disconnected, 1);
  assert.equal(cardRow(db, "data_c").consecutive_failures, 0);
  assert.deepEqual(openIncidentKeys(db), []);
  const events = db.prepare("SELECT kind, card_id, title, detail FROM events WHERE kind IN ('card_removed', 'incident_recover') ORDER BY id").all() as { kind: string; card_id: string | null; title: string; detail: string }[];
  assert.deepEqual(events.map((e) => [e.kind, e.card_id]), [["incident_recover", null], ["card_removed", "data_c"]]);
  assert.match(events[0].detail, /已在 Google Fi 中移除/);
  assert.match(events[1].title, /已在 Google Fi 中移除/);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM samples WHERE card_id = 'data_c'").get() as { n: number }).n, 1);
});

test("more missing cards than removed entries are still collection failures", async () => {
  const db = configuredDb();
  const page = withRemoved([DATA_B, DATA_C], 1);
  await collectRound(db, fakeFetcher([page]));
  await collectRound(db, fakeFetcher([page]));
  for (const id of ["data_b", "data_c"]) assert.deepEqual(cardRow(db, id), { disconnected: 0, consecutive_failures: 2 });
  assert.deepEqual(openIncidentKeys(db).sort(), ["card_failure:data_b", "card_failure:data_c"]);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM events WHERE kind = 'card_removed'").get() as { n: number }).n, 0);
});

test("a missing main card is never taken as removed", async () => {
  const db = configuredDb();
  const page = withRemoved([MAIN], 1);
  await collectRound(db, fakeFetcher([page]));
  await collectRound(db, fakeFetcher([page]));
  assert.deepEqual(cardRow(db, "main"), { disconnected: 0, consecutive_failures: 2 });
  assert.deepEqual(openIncidentKeys(db), ["card_failure:main"]);
});

test("a removed card that reappears in the list is collected again", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withRemoved([DATA_C], 1)]));
  assert.equal(cardRow(db, "data_c").disconnected, 1);
  await collectRound(db, fakeFetcher([withUsage({ [DATA_C]: 1 * GiB })]));
  assert.deepEqual(cardRow(db, "data_c"), { disconnected: 0, consecutive_failures: 0 });
  assert.equal((db.prepare("SELECT usage_bytes FROM samples WHERE card_id = 'data_c'").get() as { usage_bytes: number }).usage_bytes, GiB);
  assert.deepEqual(openIncidentKeys(db), []);
});

test("a listed card whose Fi status is disconnected is marked disconnected and stays so", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([FIXTURE]));
  const inactive = withStatus(DATA_C, "Inactive");
  await collectRound(db, fakeFetcher([inactive]));
  await collectRound(db, fakeFetcher([inactive]));
  assert.deepEqual(cardRow(db, "data_c"), { disconnected: 1, consecutive_failures: 0 });
  assert.deepEqual(openIncidentKeys(db), []);
  const titles = (db.prepare("SELECT title FROM events WHERE kind = 'card_removed'").all() as { title: string }[]).map((e) => e.title);
  assert.equal(titles.length, 1);
  assert.match(titles[0], /在 Google Fi 中已断开（Inactive）/);
  await collectRound(db, fakeFetcher([FIXTURE]));
  assert.equal(cardRow(db, "data_c").disconnected, 0);
});

test("an unconfigured card notifies the admin once, across rounds, and closes when configured", async () => {
  const db = configuredDb((cfg) => (cfg.cards = cfg.cards.filter((c) => c.fiDeviceId !== DATA_B)));
  manualScan(db);
  await collectRound(db, fakeFetcher([FIXTURE]));
  await collectRound(db, fakeFetcher([FIXTURE]));
  assert.deepEqual(outbox(db).map((x) => `${x.incident_key}:${x.contact_key}`), [`unconfigured:${DATA_B}:admin`]);
  updateConfig(db, (cfg) =>
    cfg.cards.push({ id: "data_b", accountId: ACCOUNT, fiDeviceId: DATA_B, displayName: "副卡 B", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c2" }),
  );
  await collectRound(db, fakeFetcher([FIXTURE]));
  assert.equal(outbox(db).at(-1)?.kind, "incident_recover");
});

test("staleness: a never-collected card goes stale from its configuration time and recovers once collected", async () => {
  const db = configuredDb();
  checkStaleness(db);
  assert.equal(outbox(db).length, 0);
  advance(12 * 3600 + 601);
  checkStaleness(db);
  checkStaleness(db);
  assert.deepEqual(outbox(db).map((x) => `${x.incident_key}:${x.kind}`), [`stale:${ACCOUNT}:incident_open`]);
  await collectRound(db, fakeFetcher([FIXTURE]));
  checkStaleness(db);
  assert.equal(outbox(db).at(-1)?.kind, "incident_recover");
});

test("every event stores the config version and thresholds in force when it fired", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [DATA_A]: 9.5 * GiB })]));
  const e = db.prepare("SELECT config_version, limit_bytes, warning_percent, usage_bytes FROM events WHERE kind = 'card_warning'").get();
  assert.deepEqual({ ...(e as object) }, { config_version: currentVersion(db), limit_bytes: 10 * GiB, warning_percent: 90, usage_bytes: Math.round(9.5 * GiB) });
});

test("main phone replacement preserves the logical card and resumes collection", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([FIXTURE]));
  const before = loadConfig(db);
  const version = currentVersion(db);
  const replacement = "device-2000000000000000001";
  const page = variant((text) => text.replaceAll(MAIN, replacement));
  openIncident(db, "card_failure", "main", "旧设备已不在列表", { accountId: ACCOUNT });
  openIncident(db, "unconfigured", replacement, "新主卡尚未关联", { accountId: ACCOUNT });
  await collectRound(db, fakeFetcher([page]));
  await collectRound(db, fakeFetcher([page]));
  const after = loadConfig(db);
  assert.deepEqual(after.cards, before.cards.map((c) => c.role === "main" ? { ...c, fiDeviceId: replacement } : c));
  assert.equal(currentVersion(db), version + 1);
  assert.equal((db.prepare("SELECT last_ok FROM card_state WHERE card_id = 'main'").get() as { last_ok: number }).last_ok, 1);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM samples WHERE card_id = 'main'").get() as { n: number }).n, 3);
  assert.deepEqual(db.prepare("SELECT type FROM incidents WHERE open = 1").all(), []);
});

test("replacement never crosses an account binding or changes data-only bindings", async () => {
  for (const bound of ["someone-else", "100000000001"]) {
    const db = configuredDb();
    manualScan(db);
    setBoundAccount(db, bound);
    const before = loadConfig(db);
    const page = variant((text) => text.replaceAll(DATA_A, "device-2000000000000000002"));
    await collectRound(db, fakeFetcher([page]));
    const comparable = (cfg: ReturnType<typeof loadConfig>) => ({ ...cfg,
      cards: cfg.cards.map((card) => ({ ...card, displayName: undefined })).sort((a, b) => a.id.localeCompare(b.id)),
    });
    assert.deepEqual(comparable(loadConfig(db)), comparable(before));
  }
});

test("an ambiguous main inventory does not rebind the configured main", async () => {
  const db = configuredDb();
  manualScan(db);
  const before = loadConfig(db);
  const page = variant((text) => text.replaceAll(MAIN, "device-2000000000000000001").replaceAll("Data-only SIM", "Phone"));
  await collectRound(db, fakeFetcher([page]));
  assert.deepEqual(loadConfig(db), before);
  assert.equal((db.prepare("SELECT last_ok FROM card_state WHERE card_id = 'main'").get() as { last_ok: number }).last_ok, 0);
});

test("a main replacement from a different account is never adopted", async () => {
  for (const bound of ["someone-else"]) {
    const db = configuredDb();
    setBoundAccount(db, bound);
    const before = loadConfig(db);
    await collectRound(db, fakeFetcher([variant((text) => text.replaceAll(MAIN, "device-2000000000000000001"))]));
    assert.deepEqual(loadConfig(db), before);
  }
});


test("main cycle usage accumulates per handset without double counting or crossing cycles", async () => {
  const db = configuredDb();
  const replacement = "device-2000000000000000001";
  const oldPage = withUsage({ [MAIN]: 2 * GiB });
  const newPage = variant((text) => text.replaceAll(MAIN, replacement), withUsage({ [MAIN]: GiB }));
  for (const page of [oldPage, newPage, newPage, oldPage]) {
    await collectRound(db, fakeFetcher([page]));
  }
  let sample = db.prepare("SELECT usage_bytes FROM samples WHERE card_id = 'main' ORDER BY id DESC LIMIT 1").get() as { usage_bytes: number };
  assert.equal(sample.usage_bytes, 3 * GiB, "returning to an old handset updates its contribution rather than adding it again");
  await collectRound(db, fakeFetcher([shiftCycle(30 * DAY, newPage)]));
  sample = db.prepare("SELECT usage_bytes FROM samples WHERE card_id = 'main' ORDER BY id DESC LIMIT 1").get() as { usage_bytes: number };
  assert.equal(sample.usage_bytes, GiB);
});


test("upgrade seeds the old handset from the last stored sample before replacement", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([withUsage({ [MAIN]: 2 * GiB })]));
  db.exec("DROP TABLE main_device_usage");
  db.exec(MIGRATIONS[2]);
  const replacement = variant((text) => text.replaceAll(MAIN, "device-2000000000000000001"), withUsage({ [MAIN]: 0 }));
  await collectRound(db, fakeFetcher([replacement]));
  const sample = db.prepare("SELECT usage_bytes FROM samples WHERE card_id = 'main' ORDER BY id DESC LIMIT 1").get() as { usage_bytes: number };
  assert.equal(sample.usage_bytes, 2 * GiB);
});

test("a sub card without a contact does not stop collection and only skips its own reminders", async () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET contact = NULL WHERE id = 'data_c'").run();
  assert.deepEqual(configReadiness(db), { ready: true, missing: [] });
  const r = await collectRound(db, fakeFetcher([withUsage({ [DATA_C]: 9.5 * GiB })]));
  assert.equal(r.ok, true);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM samples").get() as { n: number }).n, 4);
  assert.deepEqual(outbox(db), []);
});

test("collection that stops after a success opens a visible incident and recovers when ready again", async () => {
  const db = configuredDb();
  await collectRound(db, fakeFetcher([FIXTURE]));
  db.prepare("UPDATE cards SET role = 'main' WHERE id = 'data_a'").run();
  checkStaleness(db);
  checkStaleness(db);
  const open = db.prepare("SELECT key, detail FROM incidents WHERE open = 1").all() as { key: string; detail: string }[];
  assert.deepEqual(open.map((i) => i.key), ["not_ready:config"]);
  assert.match(open[0].detail, /多张主卡/);
  db.prepare("UPDATE cards SET role = 'data_only' WHERE id = 'data_a'").run();
  checkStaleness(db);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM incidents WHERE open = 1").get() as { n: number }).n, 0);
});

test("prior-cycle removals do not consume this cycle's anonymous removal entries", async () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET disconnected = 1 WHERE id = 'data_b'").run();
  db.prepare("INSERT INTO events(created_at, kind, card_id, title, detail, dedup_key) VALUES (?, 'card_removed', 'data_b', '', '', 'old')").run(CYCLE_START - 1);
  await collectRound(db, fakeFetcher([withRemoved([DATA_B, DATA_C], 1)]));
  assert.equal(cardRow(db, "data_c").disconnected, 1);
});

test("open incidents refresh their detail without repeating notifications", () => {
  const db = configuredDb();
  openIncident(db, "stale", ACCOUNT, "A, B");
  openIncident(db, "stale", ACCOUNT, "B");
  assert.equal((db.prepare("SELECT detail FROM incidents WHERE open = 1").get() as { detail: string }).detail, "B");
  assert.equal(outbox(db).length, 1);
});

test("SIM IDs stay internal and distinguish two same-name cards for different contacts", async () => {
  const db = configuredDb();
  const page = variant((text) => text.replaceAll("Data SIM B", "Data SIM A"));
  assert.equal((await collectRound(db, fakeFetcher([page]))).ok, true);
  const rows = db.prepare("SELECT card_id, contact_key, length(sim_id) AS digits FROM sim_bindings ORDER BY card_id").all();
  assert.deepEqual(rows, [
    { card_id: "data_a", contact_key: "c1", digits: 32 },
    { card_id: "data_b", contact_key: "c2", digits: 32 },
    { card_id: "data_c", contact_key: "c2", digits: 32 },
  ]);
  assert.doesNotMatch(JSON.stringify(loadConfig(db)), /89\d{30}/);
  updateConfig(db, cfg => { cfg.cards.find(c => c.id === "data_a")!.contact = "c2"; });
  await collectRound(db, fakeFetcher([page]));
  assert.equal((db.prepare("SELECT count(*) AS n FROM sim_bindings WHERE card_id = 'data_a'").get() as { n: number }).n, 2);
});
