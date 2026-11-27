import type { HostingEnvironment } from "../../server/src/environment-protocol.ts";
import type { SqlJsConfig } from "sql.js";
import { getSetting } from "../../server/src/store.ts";
import { openPortableDb } from "./database.ts";

export const environmentDatabaseKey = (environment: HostingEnvironment["environment"]) => `monitor-database:${environment}`;

export async function loadEnvironmentDatabase(profile: HostingEnvironment, read: (key: string) => Promise<Uint8Array | undefined>, save: (key: string, value: Uint8Array) => Promise<void>, options?: SqlJsConfig) {
  const key = environmentDatabaseKey(profile.environment);
  const current = await read(key);
  if (current || profile.environment !== "test") return current;
  const legacy = await read("monitor-database");
  if (!legacy) return undefined;
  const db = await openPortableDb(legacy, options);
  try {
    if (getSetting(db, "telegram_relay_url") !== profile.origin) return undefined;
    await save(key, legacy);
    return legacy;
  } finally { db.close(); }
}
