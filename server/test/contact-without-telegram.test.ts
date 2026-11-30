import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { linkContactsFromNames } from "../src/cards.ts";
import { issueInvite, redeemInvite } from "../src/contacts.ts";
import { listCards, listContacts, loadConfig, now } from "../src/store.ts";
import { ACCOUNT, configuredDb, fakeFetcher, FIXTURE } from "./helpers.ts";

test("a contact can be added before any Telegram bot exists; only the invite needs one", async () => {
  const db = configuredDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "fi-contact-")), fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} } });
  try {
    const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
    const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json", host: "gf.local" }, body: JSON.stringify(body) });
    const created = await post("/api/contacts", { name: "No bot yet", cardIds: [] });
    assert.equal(created.status, 200);
    const { contactKey, link } = await created.json() as { contactKey: string; link: string | null };
    assert.equal(link, null);
    assert.ok(listContacts(db).some((c) => c.key === contactKey && c.name === "No bot yet"));
    assert.equal((await post(`/api/contacts/${contactKey}/invite`, {})).status, 400);
  } finally { svc.stop(); db.close(); }
});

test("adding the contact for one card leaves the other cards alone", async () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET contact = NULL, display_name = 'tg-sample_a' WHERE id = 'data_a'").run();
  db.prepare("UPDATE cards SET contact = NULL, display_name = 'tg-sample_b' WHERE id = 'data_b'").run();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "fi-one-contact-")), fetcher: fakeFetcher([FIXTURE]), sender: { async send() {} }, telegram: false });
  try {
    const app = createApp(svc, svc.login, createMetrics(db), "/nonexistent");
    const response = await app.request(`/api/accounts/${ACCOUNT}/link-contacts`, { method: "POST", headers: { "content-type": "application/json", host: "gf.local" }, body: JSON.stringify({ cardId: "data_a" }) });
    assert.equal(response.status, 200);
    const cards = new Map(listCards(db).map((c) => [c.id, c.contact]));
    assert.ok(cards.get("data_a"));
    assert.equal(cards.get("data_b"), null);
  } finally { svc.stop(); db.close(); }
});

test("a main card's tg- name creates the administrator's contact, still unconnected and bound to that account only", () => {
  const db = configuredDb();
  db.prepare("UPDATE cards SET contact = NULL, display_name = 'tg-sample_admin' WHERE id = 'main'").run();
  try {
    linkContactsFromNames(db, ACCOUNT);
    const key = listCards(db).find((c) => c.id === "main")!.contact!;
    assert.ok(key);
    assert.deepEqual(db.prepare("SELECT tg_id, tg_source, chat_id FROM contacts WHERE key = ?").get(key), { tg_id: "sample_admin", tg_source: "name", chat_id: null });
    assert.deepEqual(loadConfig(db).adminContacts, [key]);
    const invite = issueInvite(db, key);
    assert.equal(redeemInvite(db, invite.token, "1", now(), "someone_else").ok, false);
    assert.equal(redeemInvite(db, invite.token, "2", now(), "sample_admin").ok, true);
  } finally { db.close(); }
});
