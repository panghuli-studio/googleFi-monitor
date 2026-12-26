export interface SqlStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

export interface DB {
  prepare(sql: string): SqlStatement;
  exec(sql: string): unknown;
  pragma(sql: string, options?: { simple?: boolean }): unknown;
  transaction<T>(fn: () => T): () => T;
  close(): unknown;
}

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
  // The limit itself is the second level now: no separate action percent, no per-card action switch.
  `
  CREATE TABLE cards_new (
    id TEXT PRIMARY KEY,
    fi_device_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('main', 'data_only')),
    limit_gb REAL NOT NULL,
    warning_percent REAL NOT NULL,
    contact TEXT,
    first_configured_at INTEGER NOT NULL,
    disconnected INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO cards_new (id, fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at, disconnected)
    SELECT id, fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at, disconnected FROM cards;
  DROP TABLE cards;
  ALTER TABLE cards_new RENAME TO cards;
  `,
  // Accounts become rows. The single-account settings move in; a login or cards without an identified
  // account belong to the placeholder account 'unbound'. login_checked_at was written but never read.
  `
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    authuser INTEGER,
    login_ok INTEGER,
    inventory_json TEXT,
    created_at INTEGER NOT NULL
  );
  INSERT INTO accounts (id, authuser, login_ok, inventory_json, created_at)
    SELECT COALESCE((SELECT value FROM settings WHERE key = 'account_id'), 'unbound'),
           (SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'browser_authuser'),
           (SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'login_ok'),
           (SELECT value FROM settings WHERE key = 'inventory'),
           CAST(strftime('%s', 'now') AS INTEGER)
    WHERE EXISTS (SELECT 1 FROM settings WHERE key IN ('account_id', 'browser_authuser', 'login_ok', 'inventory'))
       OR EXISTS (SELECT 1 FROM cards);
  CREATE TABLE cards_new (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    fi_device_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('main', 'data_only')),
    limit_gb REAL NOT NULL,
    warning_percent REAL NOT NULL,
    contact TEXT,
    first_configured_at INTEGER NOT NULL,
    disconnected INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO cards_new (id, account_id, fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at, disconnected)
    SELECT id, (SELECT id FROM accounts ORDER BY created_at, id LIMIT 1), fi_device_id, display_name, role, limit_gb, warning_percent, contact, first_configured_at, disconnected FROM cards;
  DROP TABLE cards;
  ALTER TABLE cards_new RENAME TO cards;
  DELETE FROM settings WHERE key IN ('account_id', 'browser_authuser', 'login_ok', 'login_checked_at', 'inventory');
  `,
  // Per-card switch: disconnect the card once usage reaches the limit. Data-only SIMs default on, main lines off.
  `
  ALTER TABLE cards ADD COLUMN auto_disconnect INTEGER NOT NULL DEFAULT 0;
  UPDATE cards SET auto_disconnect = 1 WHERE role = 'data_only';
  `,
  // Account-level incidents are scoped by the Fi account id instead of the literal 'account'.
  `
  INSERT INTO accounts (id, created_at)
    SELECT 'unbound', CAST(strftime('%s', 'now') AS INTEGER)
    WHERE NOT EXISTS (SELECT 1 FROM accounts) AND EXISTS (SELECT 1 FROM incidents WHERE scope = 'account');
  UPDATE events
    SET incident_key = substr(incident_key, 1, length(incident_key) - 8) || ':' || (SELECT id FROM accounts ORDER BY created_at, id LIMIT 1)
    WHERE incident_key LIKE '%:account';
  UPDATE incidents
    SET key = type || ':' || (SELECT id FROM accounts ORDER BY created_at, id LIMIT 1),
        scope = (SELECT id FROM accounts ORDER BY created_at, id LIMIT 1)
    WHERE scope = 'account';
  `,
  // Incidents and collection rounds remember which account they belong to, so admins are routed and rounds
  // are read per account. Card-scoped incidents take the account of their card.
  `
  ALTER TABLE incidents ADD COLUMN account_id TEXT;
  UPDATE incidents SET account_id = scope WHERE scope IN (SELECT id FROM accounts);
  UPDATE incidents SET account_id = (SELECT account_id FROM cards WHERE id = incidents.scope) WHERE type = 'card_failure';
  UPDATE incidents SET account_id = (SELECT id FROM accounts ORDER BY created_at, id LIMIT 1) WHERE type = 'unconfigured';
  ALTER TABLE rounds ADD COLUMN account_id TEXT;
  UPDATE rounds SET account_id = (SELECT id FROM accounts ORDER BY created_at, id LIMIT 1);
  `,
  // Per-account switches, cards the user removed (never added back by a scan) and the Telegram id read from a card name.
  `
  ALTER TABLE accounts ADD COLUMN auto_scan INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE accounts ADD COLUMN detect_contacts INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE accounts ADD COLUMN open_login INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE contacts ADD COLUMN tg_id TEXT;
  CREATE TABLE ignored_cards (
    fi_device_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('main', 'data_only')),
    ignored_at INTEGER NOT NULL
  );
  `,
  `ALTER TABLE accounts ADD COLUMN name TEXT;`,

  `
  CREATE TABLE relay_pairings (
    code_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  );
  CREATE TABLE relay_clients (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    last_synced_at INTEGER
  );
  CREATE TABLE relay_contacts (
    client_id TEXT NOT NULL REFERENCES relay_clients(id) ON DELETE CASCADE,
    contact_key TEXT NOT NULL,
    name TEXT NOT NULL,
    is_main INTEGER NOT NULL,
    usage_text TEXT NOT NULL,
    chat_id TEXT,
    connected_at INTEGER,
    PRIMARY KEY (client_id, contact_key)
  );
  CREATE TABLE relay_invites (
    token_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    contact_key TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    FOREIGN KEY (client_id, contact_key) REFERENCES relay_contacts(client_id, contact_key) ON DELETE CASCADE
  );
  CREATE TABLE relay_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT NOT NULL,
    contact_key TEXT NOT NULL,
    dedup_key TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'cancelled')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL,
    UNIQUE (client_id, dedup_key),
    FOREIGN KEY (client_id, contact_key) REFERENCES relay_contacts(client_id, contact_key) ON DELETE CASCADE
  );
  `,
  `
  ALTER TABLE relay_contacts ADD COLUMN scope_key TEXT NOT NULL DEFAULT '';
  ALTER TABLE relay_messages ADD COLUMN scope_key TEXT NOT NULL DEFAULT '';
  `,
  `ALTER TABLE relay_contacts ADD COLUMN telegram_username TEXT;`,
  `UPDATE contacts SET name = substr(name, 4) WHERE tg_id IS NOT NULL AND lower(name) = 'tg-' || tg_id;`,
  `ALTER TABLE cards ADD COLUMN alerts_enabled INTEGER NOT NULL DEFAULT 1;`,
  // Where tg_id came from: 'verified' (Telegram, via an invite), 'manual' (typed by the user), 'name' (read from a card name).
  // Only a chat-bound contact with a non-numeric id can have got it from an invite; everything else is not trusted.
  `
  ALTER TABLE contacts ADD COLUMN tg_source TEXT;
  UPDATE contacts SET tg_source = CASE WHEN chat_id IS NOT NULL AND tg_id GLOB '*[^0-9]*' THEN 'verified' ELSE 'name' END WHERE tg_id IS NOT NULL;
  `,
  // Google plan size in GB typed by the user; null means the overview bar falls back to the sum of card limits.
  `ALTER TABLE accounts ADD COLUMN plan_gb INTEGER;`,
  `ALTER TABLE relay_clients ADD COLUMN hosting INTEGER NOT NULL DEFAULT 0;`,
  `CREATE TABLE IF NOT EXISTS telegram_replies (
    update_id INTEGER PRIMARY KEY, chat_id TEXT NOT NULL, text TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0
  );
  ALTER TABLE telegram_replies ADD COLUMN command_text TEXT NOT NULL DEFAULT '';
  ALTER TABLE telegram_replies ADD COLUMN next_part INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE telegram_replies ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE telegram_replies ADD COLUMN next_attempt_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE telegram_replies ADD COLUMN last_error TEXT;`,
  `ALTER TABLE accounts ADD COLUMN collect_interval_minutes INTEGER CHECK (collect_interval_minutes IS NULL OR collect_interval_minutes IN (0,15,30,60,360));`,
  // Messages kept as data (catalog code + JSON params) so they render in the language saved when they are read or sent.
  // Rows from before keep only the rendered text in title/detail/text, which is shown as is.
  `ALTER TABLE events ADD COLUMN code TEXT;
  ALTER TABLE events ADD COLUMN params TEXT;
  ALTER TABLE outbox ADD COLUMN code TEXT;
  ALTER TABLE outbox ADD COLUMN params TEXT;
  ALTER TABLE incidents ADD COLUMN detail_message TEXT;`,
  // Set only by the contact through the bot's /remind; off until they opt in.
  `ALTER TABLE contacts ADD COLUMN payment_reminder INTEGER NOT NULL DEFAULT 0;`,
  `CREATE TABLE account_sessions (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE CASCADE,
    storage_state TEXT NOT NULL
  );
  INSERT INTO account_sessions (account_id, storage_state)
    SELECT a.id, s.value FROM accounts a JOIN settings s ON s.key = 'storage_state';`,
  `ALTER TABLE cards ADD COLUMN monthly_fee_cents INTEGER CHECK (monthly_fee_cents IS NULL OR (typeof(monthly_fee_cents) = 'integer' AND monthly_fee_cents >= 0));`,
  `CREATE TABLE card_payments (
    fi_device_id TEXT NOT NULL,
    cycle_start INTEGER NOT NULL CHECK (cycle_start > 0),
    received INTEGER NOT NULL CHECK (received IN (0, 1)),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(fi_device_id, cycle_start)
  );`,
  `CREATE TABLE broadcast_drafts (
    id TEXT PRIMARY KEY,
    owner_chat TEXT NOT NULL,
    text TEXT NOT NULL,
    audience TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'queued', 'cancelled')),
    receipt_id INTEGER
  );
  CREATE TABLE broadcast_targets (
    draft_id TEXT NOT NULL REFERENCES broadcast_drafts(id) ON DELETE CASCADE,
    outbox_id INTEGER NOT NULL UNIQUE,
    chat_id TEXT NOT NULL,
    PRIMARY KEY (draft_id, chat_id)
  );`,
  `ALTER TABLE contacts ADD COLUMN wechat TEXT;`,
  `CREATE TABLE telegram_card_history (
    chat_id TEXT NOT NULL,
    card_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    limit_gb REAL NOT NULL,
    sample_id INTEGER REFERENCES samples(id) ON DELETE SET NULL,
    PRIMARY KEY (chat_id, card_id)
  );
  CREATE INDEX telegram_history_sample ON telegram_card_history(sample_id);

  -- Only the current verified binding proves ownership. Snapshot chat IDs can come from a client.
  WITH versions AS (
    SELECT id, snapshot, created_at, LEAD(created_at, 1, 9223372036854775807) OVER (ORDER BY id) AS ended
    FROM config_versions
  ), links AS (
    SELECT v.id, ct.chat_id, c.value ->> 'id' AS card_id, c.value ->> 'displayName' AS name,
      c.value ->> 'limitGb' AS quota, MAX(v.created_at, ct.connected_at) AS started, v.ended
    FROM versions v, json_each(CASE WHEN json_valid(v.snapshot) THEN v.snapshot END, '$.cards') c
    JOIN contacts ct ON ct.key = (c.value ->> 'contact')
    WHERE ct.chat_id IS NOT NULL AND ct.connected_at < v.ended
      AND v.created_at < v.ended
  )
  INSERT OR REPLACE INTO telegram_card_history
  SELECT chat_id, card_id, name, quota,
    (SELECT s.id FROM samples s WHERE s.card_id = links.card_id
      AND s.collected_at >= started AND s.collected_at < ended
      ORDER BY s.collected_at DESC, s.id DESC LIMIT 1) AS reading
  FROM links WHERE card_id IS NOT NULL AND name IS NOT NULL AND quota > 0
  ORDER BY reading IS NOT NULL, id;

  CREATE TRIGGER record_telegram_usage AFTER INSERT ON samples BEGIN
    INSERT OR REPLACE INTO telegram_card_history
    SELECT ct.chat_id, c.id, c.display_name, c.limit_gb, NEW.id
    FROM cards c JOIN contacts ct ON ct.key = c.contact
    WHERE c.id = NEW.card_id AND ct.chat_id IS NOT NULL;
  END;`,
  `CREATE TABLE sim_bindings (
    account_id TEXT NOT NULL,
    fi_device_id TEXT NOT NULL,
    sim_id TEXT NOT NULL,
    card_id TEXT NOT NULL,
    contact_key TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    first_seen INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    PRIMARY KEY (account_id, fi_device_id, sim_id, card_id, contact_key, chat_id)
  );`,
];


export function migrate(db: DB, upTo = MIGRATIONS.length) {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let v = current; v < upTo; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}
