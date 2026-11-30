import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../src/api.ts";
import { createMetrics } from "../src/metrics.ts";
import { Service } from "../src/service.ts";
import { listContacts } from "../src/store.ts";
import { configuredDb, fakeFetcher, FIXTURE } from "./helpers.ts";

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
