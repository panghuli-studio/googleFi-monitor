import type { DB } from "./db.ts";
import { getSetting, setSetting } from "./store.ts";

/** Every message used Beijing time before browsers reported their zone, so it stays the zone until one does. */
export const DEFAULT_TIME_ZONE = "Asia/Shanghai";

const valid = (zone: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** Accepts only `{ timeZone }` holding an IANA zone this runtime knows. */
export function parseTimeZone(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { timeZone, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length || typeof timeZone !== "string" || timeZone.length > 64 || !valid(timeZone)) return null;
  return timeZone;
}

/** Telegram does not tell the bot where a chat is, so times follow the zone the managing browser last reported. */
export function readTimeZone(db: DB): string {
  const zone = getSetting(db, "time_zone");
  return zone && valid(zone) ? zone : DEFAULT_TIME_ZONE;
}

export function writeTimeZone(db: DB, zone: string) {
  setSetting(db, "time_zone", zone);
}
