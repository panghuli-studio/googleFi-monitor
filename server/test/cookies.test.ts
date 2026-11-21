import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { storageStateFromFirefoxCookies } from "../src/cookies.ts";

test("converts Firefox moz_cookies rows to a Playwright storageState", () => {
  const file = join(mkdtempSync(join(tmpdir(), "gf-cookies-")), "cookies.sqlite");
  const db = new Database(file);
  db.exec(`CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT, name TEXT, value TEXT, host TEXT, path TEXT,
    expiry INTEGER, lastAccessed INTEGER, creationTime INTEGER, isSecure INTEGER, isHttpOnly INTEGER, inBrowserElement INTEGER,
    sameSite INTEGER, schemeMap INTEGER, isPartitionedAttributeSet INTEGER, updateTime INTEGER)`);
  const ins = db.prepare("INSERT INTO moz_cookies (name, value, host, path, expiry, isSecure, isHttpOnly, sameSite) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  ins.run("SID", "a", ".google.com", "/", 1829756911340, 0, 0, 256);
  ins.run("OSID", "b", "fi.google.com", "/", 1829756914, 1, 1, 0);
  ins.run("other", "c", ".example.com", "/", 1829756914, 1, 1, 1);
  db.close();
  const state = storageStateFromFirefoxCookies(file);
  assert.deepEqual(state.cookies, [
    { name: "SID", value: "a", domain: ".google.com", path: "/", expires: 1829756911.34, httpOnly: false, secure: false, sameSite: "Lax" },
    { name: "OSID", value: "b", domain: "fi.google.com", path: "/", expires: 1829756914, httpOnly: true, secure: true, sameSite: "None" },
  ]);
});
