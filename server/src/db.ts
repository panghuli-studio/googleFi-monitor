import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export type DB = Database.Database;

export const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE config_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL,
    summary TEXT NOT NULL,
    snapshot TEXT NOT NULL
  );
  CREATE TABLE contacts (key TEXT PRIMARY KEY, name TEXT NOT NULL, chat_id TEXT NOT NULL);
  CREATE TABLE cards (
    id TEXT PRIMARY KEY,
    fi_device_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('main', 'data_only')),
    limit_gb REAL NOT NULL,
    warning_percent REAL NOT NULL,
    action_percent REAL NOT NULL,
    on_action TEXT CHECK (on_action IN ('disconnect', 'notify')),
    contact TEXT,
    first_configured_at INTEGER NOT NULL,
    disconnected INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    ok INTEGER NOT NULL DEFAULT 0,
    error TEXT
  );
  CREATE TABLE samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id INTEGER NOT NULL,
    card_id TEXT NOT NULL,
    collected_at INTEGER NOT NULL,
    cycle_start INTEGER NOT NULL,
    cycle_end INTEGER NOT NULL,
    usage_bytes INTEGER NOT NULL,
    tethered_bytes INTEGER,
    display_text TEXT,
    day_starts TEXT NOT NULL,
    device_daily TEXT NOT NULL
  );
  CREATE INDEX samples_card ON samples (card_id, collected_at);
  CREATE TABLE card_state (
    card_id TEXT PRIMARY KEY,
    last_success_at INTEGER,
    last_attempt_at INTEGER,
    last_ok INTEGER,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
  );
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL,
    kind TEXT NOT NULL,
    card_id TEXT,
    level TEXT,
    cycle_start INTEGER,
    usage_bytes INTEGER,
    limit_bytes INTEGER,
    warning_percent REAL,
    action_percent REAL,
    config_version INTEGER,
    incident_key TEXT,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    dedup_key TEXT UNIQUE
  );
  CREATE TABLE outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    target_kind TEXT NOT NULL CHECK (target_kind IN ('contact', 'admin')),
    contact_key TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL,
    last_error TEXT,
    sent_at INTEGER,
    dedup_key TEXT NOT NULL UNIQUE
  );
  CREATE INDEX outbox_pending ON outbox (status, next_attempt_at);
  CREATE TABLE incidents (
    key TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    scope TEXT NOT NULL,
    open INTEGER NOT NULL,
    seq INTEGER NOT NULL DEFAULT 1,
    opened_at INTEGER NOT NULL,
    closed_at INTEGER,
    detail TEXT NOT NULL
  );
  `,
  // Contacts are created before they are reachable: chat_id stays NULL until the invite link is used.
  `
  CREATE TABLE contacts_new (key TEXT PRIMARY KEY, name TEXT NOT NULL, chat_id TEXT, connected_at INTEGER);
  INSERT INTO contacts_new (key, name, chat_id, connected_at) SELECT key, name, chat_id, NULL FROM contacts;
  DROP TABLE contacts;
  ALTER TABLE contacts_new RENAME TO contacts;
  CREATE TABLE invites (
    token_hash TEXT PRIMARY KEY,
    contact_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  );
  CREATE INDEX invites_contact ON invites (contact_key);
  `,
  `
  CREATE TABLE main_device_usage (
    card_id TEXT NOT NULL,
    cycle_start INTEGER NOT NULL,
    fi_device_id TEXT NOT NULL,
    day_starts TEXT NOT NULL,
    device_daily TEXT NOT NULL,
    tethered_bytes INTEGER,
    PRIMARY KEY (card_id, cycle_start, fi_device_id)
  );
  INSERT INTO main_device_usage
    SELECT s.card_id, s.cycle_start, c.fi_device_id, s.day_starts, s.device_daily, s.tethered_bytes
    FROM samples s JOIN cards c ON c.id = s.card_id
    WHERE c.role = 'main' AND s.id = (
      SELECT MAX(p.id) FROM samples p WHERE p.card_id = s.card_id AND p.cycle_start = s.cycle_start
    );
  `,
];

export function openDb(file: string, upTo = MIGRATIONS.length): DB {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
  migrate(db, upTo);
  return db;
}

export function openDataDb(dataDir: string): DB {
  mkdirSync(dataDir, { recursive: true });
  return openDb(join(dataDir, "googlefi-monitor.db"));
}

export function migrate(db: DB, upTo = MIGRATIONS.length) {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let v = current; v < upTo; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}
