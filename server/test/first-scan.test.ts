import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Service } from "../src/service.ts";
import { listAccounts, listCards } from "../src/store.ts";
import { ACCOUNT, fakeFetcher, FIXTURE, freshDb } from "./helpers.ts";

test("the first read after signing in on a new install leaves one account that owns every card", async () => {
  const db = freshDb();
  const svc = new Service({ db, dataDir: mkdtempSync(join(tmpdir(), "fi-first-")), fetcher: fakeFetcher([FIXTURE, FIXTURE]), sender: { async send() {} }, telegram: false });
  try {
    await svc.acceptStorageState({ cookies: [{ name: "SID", value: "sample", domain: ".google.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" }], origins: [] });
    assert.equal((await svc.collectNow()).ok, true);
    assert.deepEqual(listAccounts(db).map((a) => a.id), [ACCOUNT]);
    const cards = listCards(db);
    assert.ok(cards.length > 0);
    assert.deepEqual([...new Set(cards.map((c) => c.accountId))], [ACCOUNT]);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM samples").get() as { n: number }).n, cards.length);
  } finally { svc.stop(); db.close(); }
});
