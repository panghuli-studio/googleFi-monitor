import Database from "better-sqlite3";
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

export interface PurgePlan {
  email: string;
  tenantId: string | null;
  tenantDir: string | null;
  tenantFiles: number;
  allowlist: boolean;
  profile: boolean;
  tags: number;
  users: number;
  sessions: number;
  accounts: number;
}

const normalize = (value: string) => value.trim().toLowerCase();

function countFiles(dir: string): number {
  let n = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) n += entry.isDirectory() ? countFiles(join(dir, entry.name)) : 1;
  return n;
}

/** Offline operator tool: stop the platform first, and back the data directory up before `confirm`. */
export function purgeTenant(options: { dataDir: string; email: string; adminEmails: string; confirm: boolean }): { plan: PurgePlan; deleted: boolean } {
  const email = normalize(options.email);
  if (!email) throw new Error("请给出用户邮箱");
  if (options.adminEmails.split(",").map(normalize).filter(Boolean).includes(email)) throw new Error("不能清除管理员账号（ADMIN_EMAILS 中的邮箱）");
  const authPath = join(options.dataDir, "platform.sqlite");
  const registryPath = join(options.dataDir, "registry.sqlite");
  const auth = existsSync(authPath) ? new Database(authPath, { fileMustExist: true }) : null;
  const registry = existsSync(registryPath) ? new Database(registryPath, { fileMustExist: true }) : null;
  try {
    const count = (db: Database.Database | null, sql: string) => (db ? (db.prepare(sql).get(email) as { n: number }).n : 0);
    const tenant = registry?.prepare("SELECT id FROM platform_tenants WHERE lower(email) = ?").get(email) as { id: string } | undefined;
    if (tenant && !/^[0-9a-f]{32}$/.test(tenant.id)) throw new Error("租户标识格式异常，已拒绝清除");
    const tenantDir = tenant ? join(options.dataDir, "tenants", tenant.id) : null;
    const userIds = `SELECT id FROM "user" WHERE lower(email) = ?`;
    const plan: PurgePlan = {
      email,
      tenantId: tenant?.id ?? null,
      tenantDir: tenantDir && existsSync(tenantDir) ? tenantDir : null,
      tenantFiles: tenantDir && existsSync(tenantDir) && statSync(tenantDir).isDirectory() ? countFiles(tenantDir) : 0,
      allowlist: count(auth, "SELECT COUNT(*) AS n FROM platform_allowlist WHERE email = ?") > 0,
      profile: count(auth, "SELECT COUNT(*) AS n FROM platform_member_profile WHERE email = ?") > 0,
      tags: count(auth, "SELECT COUNT(*) AS n FROM platform_member_tag WHERE email = ?"),
      users: count(auth, `SELECT COUNT(*) AS n FROM "user" WHERE lower(email) = ?`),
      sessions: count(auth, `SELECT COUNT(*) AS n FROM "session" WHERE "userId" IN (${userIds})`),
      accounts: count(auth, `SELECT COUNT(*) AS n FROM "account" WHERE "userId" IN (${userIds})`),
    };
    const found = plan.tenantId || plan.allowlist || plan.profile || plan.tags || plan.users;
    if (!found) throw new Error(`没有找到该用户：${email}`);
    if (!options.confirm) return { plan, deleted: false };
    if (auth) auth.transaction(() => {
      auth.prepare(`DELETE FROM "session" WHERE "userId" IN (${userIds})`).run(email);
      auth.prepare(`DELETE FROM "account" WHERE "userId" IN (${userIds})`).run(email);
      auth.prepare(`DELETE FROM "user" WHERE lower(email) = ?`).run(email);
      auth.prepare("DELETE FROM platform_member_tag WHERE email = ?").run(email);
      auth.prepare("DELETE FROM platform_member_profile WHERE email = ?").run(email);
      auth.prepare("DELETE FROM platform_allowlist WHERE email = ?").run(email);
    })();
    if (registry && tenant) registry.transaction(() => {
      registry.prepare("DELETE FROM platform_bot_claims WHERE tenant_id = ?").run(tenant.id);
      registry.prepare("DELETE FROM platform_tenants WHERE id = ?").run(tenant.id);
    })();
    if (tenantDir) rmSync(tenantDir, { recursive: true, force: true });
    return { plan, deleted: true };
  } finally {
    auth?.close();
    registry?.close();
  }
}
