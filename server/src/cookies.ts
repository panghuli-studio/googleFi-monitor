import Database from "better-sqlite3";
import type { StorageState } from "./fetcher.ts";

type Cookie = StorageState["cookies"][number];

interface MozCookie {
  name: string;
  value: string;
  host: string;
  path: string;
  expiry: number;
  isSecure: number;
  isHttpOnly: number;
  sameSite: number;
}

// Firefox stores expiry in milliseconds since version ~130 and in seconds before that.
const toSeconds = (expiry: number) => (expiry > 1e11 ? expiry / 1000 : expiry);

// moz_cookies.sameSite: 0 None, 1 Lax, 2 Strict; 256 means the attribute was not set,
// which browsers treat as Lax.
function sameSite(v: number): Cookie["sameSite"] {
  if (v === 0) return "None";
  if (v === 2) return "Strict";
  return "Lax";
}

/** Reads Google cookies from a Firefox profile's cookies.sqlite (the -wal file next to it is applied). */
export function storageStateFromFirefoxCookies(file: string): StorageState {
  const db = new Database(file, { fileMustExist: true });
  try {
    const rows = db
      .prepare(
        `SELECT name, value, host, path, expiry, isSecure, isHttpOnly, sameSite FROM moz_cookies
         WHERE host = 'google.com' OR host LIKE '%.google.com' OR host = '.google.com'`,
      )
      .all() as MozCookie[];
    const cookies: Cookie[] = rows.map((r) => {
      const ss = sameSite(r.sameSite);
      return {
        name: r.name,
        value: r.value,
        domain: r.host,
        path: r.path,
        expires: toSeconds(r.expiry),
        httpOnly: r.isHttpOnly === 1,
        // Playwright rejects SameSite=None without Secure.
        secure: r.isSecure === 1 || ss === "None",
        sameSite: ss,
      };
    });
    return { cookies, origins: [] };
  } finally {
    db.close();
  }
}
