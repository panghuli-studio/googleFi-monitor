import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PlatformRegistry } from "../src/platform-registry.ts";
import { PLATFORM_AUTH_MIGRATIONS } from "../src/platform-auth-schema.ts";
import { purgeTenant } from "../src/purge-tenant.ts";

const TENANT = "a".repeat(32);

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "fi-purge-"));
  const auth = new Database(join(dir, "platform.sqlite"));
  for (const sql of PLATFORM_AUTH_MIGRATIONS) auth.exec(sql);
  for (const [id, email] of [["u1", "friend@example.test"], ["u2", "keep@example.test"], ["u3", "admin@example.test"]]) {
    auth.prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, 'n', ?, 1, 0, 0)`).run(id, email);
    auth.prepare(`INSERT INTO "session" (id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?, 0, ?, 0, 0, ?)`).run(`s-${id}`, `t-${id}`, id);
    auth.prepare("INSERT INTO platform_allowlist (email, created_at) VALUES (?, 0)").run(email);
  }
  auth.prepare("INSERT INTO platform_member_profile (email, nickname) VALUES ('friend@example.test', '朋友')").run();
  auth.prepare("INSERT INTO platform_member_tag (email, tag) VALUES ('friend@example.test', '家人')").run();
  auth.close();
  const registry = new PlatformRegistry(dir);
  registry.db.prepare("INSERT INTO platform_tenants (id, user_id, email) VALUES (?, 'u1', 'friend@example.test')").run(TENANT);
  registry.db.prepare("INSERT INTO platform_tenants (id, user_id, email) VALUES (?, 'u2', 'keep@example.test')").run("b".repeat(32));
  registry.db.prepare("INSERT INTO platform_bot_claims (token_hash, tenant_id) VALUES ('h', ?)").run(TENANT);
  registry.close();
  for (const id of [TENANT, "b".repeat(32)]) {
    mkdirSync(join(dir, "tenants", id, "profile"), { recursive: true });
    writeFileSync(join(dir, "tenants", id, "googlefi-monitor.db"), "x");
    writeFileSync(join(dir, "tenants", id, "profile", "cookies.sqlite"), "x");
  }
  return dir;
}

const count = (dir: string, file: string, sql: string) => {
  const db = new Database(join(dir, file), { readonly: true });
  try { return (db.prepare(sql).get() as { n: number }).n; } finally { db.close(); }
};
const opts = (dir: string, email: string, confirm = false) => ({ dataDir: dir, email, adminEmails: "Admin@example.test", confirm });

test("dry-run lists what would be deleted and deletes nothing", () => {
  const dir = setup();
  const { plan, deleted } = purgeTenant(opts(dir, "Friend@Example.test"));
  assert.equal(deleted, false);
  assert.equal(plan.tenantId, TENANT);
  assert.equal(plan.tenantFiles, 2);
  assert.deepEqual([plan.allowlist, plan.profile, plan.tags, plan.users, plan.sessions], [true, true, 1, 1, 1]);
  assert.ok(existsSync(join(dir, "tenants", TENANT)));
  assert.equal(count(dir, "platform.sqlite", `SELECT COUNT(*) AS n FROM "user"`), 3);
  assert.equal(count(dir, "registry.sqlite", "SELECT COUNT(*) AS n FROM platform_tenants"), 2);
});

test("--confirm removes the tenant data, sessions, allowlist entry, profile and tags of that user only", () => {
  const dir = setup();
  assert.equal(purgeTenant(opts(dir, "friend@example.test", true)).deleted, true);
  assert.ok(!existsSync(join(dir, "tenants", TENANT)));
  assert.ok(existsSync(join(dir, "tenants", "b".repeat(32))));
  assert.equal(count(dir, "platform.sqlite", `SELECT COUNT(*) AS n FROM "user" WHERE email = 'friend@example.test'`), 0);
  assert.equal(count(dir, "platform.sqlite", `SELECT COUNT(*) AS n FROM "session"`), 2);
  assert.equal(count(dir, "platform.sqlite", "SELECT COUNT(*) AS n FROM platform_allowlist"), 2);
  assert.equal(count(dir, "platform.sqlite", "SELECT COUNT(*) AS n FROM platform_member_profile"), 0);
  assert.equal(count(dir, "platform.sqlite", "SELECT COUNT(*) AS n FROM platform_member_tag"), 0);
  assert.equal(count(dir, "registry.sqlite", "SELECT COUNT(*) AS n FROM platform_tenants"), 1);
  assert.equal(count(dir, "registry.sqlite", "SELECT COUNT(*) AS n FROM platform_bot_claims"), 0);
});

test("administrators from ADMIN_EMAILS are refused, even with --confirm", () => {
  const dir = setup();
  assert.throws(() => purgeTenant(opts(dir, "admin@example.test", true)), /管理员/);
  assert.equal(count(dir, "platform.sqlite", `SELECT COUNT(*) AS n FROM "user"`), 3);
});

test("an unknown email is an error", () => {
  const dir = setup();
  assert.throws(() => purgeTenant(opts(dir, "nobody@example.test", true)), /没有找到该用户/);
});
