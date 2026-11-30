import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { listCards, listContacts } from "../src/store.ts";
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
