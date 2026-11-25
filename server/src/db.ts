import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { MIGRATIONS, migrate } from "./schema.ts";
export { MIGRATIONS, migrate, type DB } from "./schema.ts";

export function openDb(file: string, upTo = MIGRATIONS.length): Database.Database {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
  migrate(db, upTo);
  return db;
}

export function openDataDb(dataDir: string): Database.Database {
  mkdirSync(dataDir, { recursive: true });
  return openDb(join(dataDir, "googlefi-monitor.db"));
}
