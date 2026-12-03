import assert from "node:assert/strict";
import { test } from "node:test";
import { configuredDb } from "./helpers.ts";
import { currentVersion, listCards, loadConfig, saveConfig, validateConfig } from "../src/store.ts";
import { hostingStatus } from "../src/hosting.ts";

test("monthly USD fees persist per card independently of allowance and survive old clients", () => {
  const db = configuredDb();
  try {
    const cfg = loadConfig(db);
    cfg.cards[0].monthlyFeeCents = 3050;
    cfg.cards[1].monthlyFeeCents = 0;
    saveConfig(db, cfg, currentVersion(db));
    const updated = loadConfig(db);
    updated.cards[0].limitGb = 25;
    saveConfig(db, updated, currentVersion(db));
    assert.equal(listCards(db).find((c) => c.id === cfg.cards[0].id)?.monthlyFeeCents, 3050);
    assert.equal(listCards(db).find((c) => c.id === cfg.cards[1].id)?.monthlyFeeCents, 0);
    const legacy = loadConfig(db);
    for (const card of legacy.cards) delete card.monthlyFeeCents;
    saveConfig(db, legacy, currentVersion(db));
    assert.equal(loadConfig(db).cards[0].monthlyFeeCents, 3050);
    const cleared = loadConfig(db); cleared.cards[0].monthlyFeeCents = null;
    saveConfig(db, cleared, currentVersion(db));
    assert.equal(loadConfig(db).cards[0].monthlyFeeCents, null);
  } finally { db.close(); }
});

test("monthly fee validation accepts integer cents only and hosting carries zero and paid fees", () => {
  const db = configuredDb();
  try {
    const cfg = loadConfig(db);
    for (const invalid of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN]) {
      cfg.cards[0].monthlyFeeCents = invalid;
      assert.ok(validateConfig(cfg)["cards.0.monthlyFeeCents"]);
    }
    cfg.cards[0].monthlyFeeCents = 3050; cfg.cards[1].monthlyFeeCents = 0;
    saveConfig(db, cfg, currentVersion(db));
    const snapshot = hostingStatus(db);
    assert.equal(snapshot.cards.find((c) => c.id === cfg.cards[0].id)?.monthlyFeeCents, 3050);
    assert.equal(snapshot.cards.find((c) => c.id === cfg.cards[1].id)?.monthlyFeeCents, 0);
  } finally { db.close(); }
});
