import assert from "node:assert/strict";
import { test } from "node:test";
import { collectRound } from "../src/collector.ts";
import { linkContactsFromNames, telegramIdFromName } from "../src/cards.ts";
import { loadConfig, saveConfig, currentVersion } from "../src/store.ts";
import { ACCOUNT, configuredDb, DATA_B, fakeFetcher, FIXTURE, manualScan, outbox, variant } from "./helpers.ts";

const without = (id: string) => (cfg: { cards: { fiDeviceId: string }[] }) => ((cfg as { cards: unknown[] }).cards = cfg.cards.filter((c) => c.fiDeviceId !== id));

test("a card found by a scan is added with the defaults and nothing is reported", async () => {
  const db = configuredDb(without(DATA_B));
  await collectRound(db, fakeFetcher([FIXTURE]));
  const added = loadConfig(db).cards.find((c) => c.fiDeviceId === DATA_B)!;
  assert.deepEqual([added.accountId, added.limitGb, added.warningPercent, added.autoDisconnect, added.contact], [ACCOUNT, 10, 90, true, null]);
  assert.equal(outbox(db).length, 0);
});

test("with auto-scan off a new card only raises the unconfigured alert", async () => {
  const db = configuredDb(without(DATA_B));
  manualScan(db);
  await collectRound(db, fakeFetcher([FIXTURE]));
  assert.equal(loadConfig(db).cards.some((c) => c.fiDeviceId === DATA_B), false);
});

test("a removed card is ignored by later scans until it is restored", async () => {
  const db = configuredDb();
  const cfg = loadConfig(db);
  cfg.cards = cfg.cards.filter((c) => c.fiDeviceId !== DATA_B);
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  assert.deepEqual(db.prepare("SELECT fi_device_id, name FROM ignored_cards").all(), [{ fi_device_id: DATA_B, name: "副卡 B" }]);
  await collectRound(db, fakeFetcher([FIXTURE]));
  assert.equal(loadConfig(db).cards.some((c) => c.fiDeviceId === DATA_B), false);
  assert.equal(outbox(db).length, 0);
  db.prepare("DELETE FROM ignored_cards").run();
  await collectRound(db, fakeFetcher([FIXTURE]));
  assert.equal(loadConfig(db).cards.some((c) => c.fiDeviceId === DATA_B), true);
});

test("reading the Telegram id from a card name", () => {
  assert.equal(telegramIdFromName("小王 tg-123456789"), "123456789");
  assert.equal(telegramIdFromName("TG-98765"), "98765");
  assert.equal(telegramIdFromName("tg-12"), null);
  assert.equal(telegramIdFromName("副卡 B"), null);
});

test("a tg id in a card name links the card to a contact, creating it unconnected", () => {
  const db = configuredDb();
  const cfg = loadConfig(db);
  const a = cfg.cards.find((c) => c.id === "data_a")!;
  const b = cfg.cards.find((c) => c.id === "data_b")!;
  a.displayName = "小王 tg-555555"; a.contact = null;
  b.displayName = "tg-555555 备用"; b.contact = null;
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  linkContactsFromNames(db, ACCOUNT);
  const after = loadConfig(db);
  const ca = after.cards.find((c) => c.id === "data_a")!.contact;
  assert.ok(ca);
  assert.equal(after.cards.find((c) => c.id === "data_b")!.contact, ca);
  const contact = after.contacts.find((c) => c.key === ca)!;
  assert.doesNotMatch(contact.name, /tg-/);
  assert.equal(contact.chatId, null);
  assert.equal((db.prepare("SELECT tg_id FROM contacts WHERE key = ?").get(ca) as { tg_id: string }).tg_id, "555555");
});

test("a tg id matching a connected contact uses it, and the switch turns detection off", async () => {
  const db = configuredDb();
  const cfg = loadConfig(db);
  const card = cfg.cards.find((c) => c.id === "data_a")!;
  card.displayName = "小王 tg-100200";
  card.contact = null;
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  db.prepare("UPDATE contacts SET chat_id = '100200' WHERE key = 'c1'").run();
  db.prepare("UPDATE accounts SET detect_contacts = 0").run();
  await collectRound(db, fakeFetcher([variant((t) => t.replaceAll("Data SIM A", "小王 tg-100200"))]));
  assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a")!.contact, null);
  db.prepare("UPDATE accounts SET detect_contacts = 1").run();
  linkContactsFromNames(db, ACCOUNT);
  assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a")!.contact, "c1");
});

test("a tg-<username> card name links to a contact, one contact per username and ignoring case", () => {
  const db = configuredDb();
  const cfg = loadConfig(db);
  const a = cfg.cards.find((c) => c.id === "data_a")!;
  const b = cfg.cards.find((c) => c.id === "data_b")!;
  a.displayName = "tg-sample_tg01"; a.contact = null;
  b.displayName = "tg-SAMPLE_TG01"; b.contact = null;
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  assert.equal(telegramIdFromName("tg-SampleUser"), "sampleuser");
  assert.equal(telegramIdFromName("tg-ab"), null);
  linkContactsFromNames(db, ACCOUNT);
  const after = loadConfig(db);
  const ca = after.cards.find((c) => c.id === "data_a")!.contact;
  assert.ok(ca);
  assert.equal(after.cards.find((c) => c.id === "data_b")!.contact, ca);
  assert.equal((db.prepare("SELECT tg_id FROM contacts WHERE key = ?").get(ca) as { tg_id: string }).tg_id, "sample_tg01");
  assert.equal(after.contacts.find((c) => c.key === ca)!.chatId, null);
});

test("a card named only tg-<username> creates a contact named without the prefix", () => {
  const db = configuredDb();
  const cfg = loadConfig(db);
  const a = cfg.cards.find((c) => c.id === "data_a")!;
  a.displayName = "tg-Sample_tg01"; a.contact = null;
  saveConfig(db, cfg, currentVersion(db), { allowIncomplete: true });
  linkContactsFromNames(db, ACCOUNT);
  const after = loadConfig(db);
  const contact = after.contacts.find((c) => c.key === after.cards.find((x) => x.id === "data_a")!.contact)!;
  assert.equal(contact.name, "Sample_tg01");
  assert.equal((db.prepare("SELECT tg_id FROM contacts WHERE key = ?").get(contact.key) as { tg_id: string }).tg_id, "sample_tg01");
  a.contact = null;
  saveConfig(db, after, currentVersion(db), { allowIncomplete: true });
  linkContactsFromNames(db, ACCOUNT);
  assert.equal(loadConfig(db).cards.find((c) => c.id === "data_a")!.contact, contact.key);
});


test("known card names always follow Fi while preserving thresholds and contacts", async () => {
  const db = configuredDb();
  const before = loadConfig(db).cards.find((c) => c.id === "main")!;
  const renamed = variant((text) => text.replaceAll("Main Phone", "tg-owner_sample"));
  assert.equal((await collectRound(db, fakeFetcher([renamed]))).ok, true);
  const after = loadConfig(db).cards.find((c) => c.id === "main")!;
  assert.equal(after.displayName, "tg-owner_sample");
  assert.equal(after.limitGb, before.limitGb);
  assert.equal(after.warningPercent, before.warningPercent);
  assert.equal(after.contact, before.contact);
  const version = currentVersion(db);
  await collectRound(db, fakeFetcher([renamed]));
  assert.equal(currentVersion(db), version);
  assert.equal(loadConfig(db).cards.length, 4);
  db.close();
});

test("disabling automatic card additions still synchronizes the names of known cards", async () => {
  const db = configuredDb(without(DATA_B));
  manualScan(db);
  const renamed = variant((text) => text.replaceAll("Main Phone", "tg-owner_sample"));
  await collectRound(db, fakeFetcher([renamed]));
  assert.equal(loadConfig(db).cards.find((c) => c.id === "main")?.displayName, "tg-owner_sample");
  assert.equal(loadConfig(db).cards.length, 3);
  db.close();
});
