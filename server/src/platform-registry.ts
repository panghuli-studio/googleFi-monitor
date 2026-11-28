import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { PlatformUser } from "./platform-contract.ts";

export interface TenantRow { id: string; userId: string; email: string }

export class PlatformRegistry {
  readonly db: Database.Database;
  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.db = new Database(join(dataDir, "registry.sqlite"));
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    const version = Number(this.db.pragma("user_version", { simple: true }));
    if (version > 1) { this.db.close(); throw new Error("平台目录数据库版本高于程序，已拒绝启动"); }
    if (version === 0) this.db.transaction(() => {
      this.db.exec(`CREATE TABLE platform_tenants (id TEXT PRIMARY KEY, user_id TEXT UNIQUE NOT NULL, email TEXT NOT NULL);
        CREATE TABLE platform_bot_claims (token_hash TEXT PRIMARY KEY, tenant_id TEXT UNIQUE NOT NULL REFERENCES platform_tenants(id));
        CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
      this.db.pragma("user_version = 1");
    })();
  }
  list() { return this.db.prepare("SELECT id, user_id AS userId, email FROM platform_tenants").all() as TenantRow[]; }
  find(id: string) { return this.db.prepare("SELECT id, user_id AS userId, email FROM platform_tenants WHERE id = ?").get(id) as TenantRow | undefined; }
  forUser(user: PlatformUser) {
    return this.db.transaction(() => {
      const existing = this.db.prepare("SELECT id FROM platform_tenants WHERE user_id = ?").get(user.id) as { id: string } | undefined;
      const id = existing?.id ?? randomBytes(16).toString("hex");
      this.db.prepare("INSERT INTO platform_tenants (id,user_id,email) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email").run(id, user.id, user.email.toLowerCase());
      return this.find(id)!;
    })();
  }
  close() { this.db.close(); }
}
