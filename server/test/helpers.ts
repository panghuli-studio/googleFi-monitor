import { readFileSync } from "node:fs";
import { openDb, type DB } from "../src/db.ts";
import type { FetchResult, StorageState } from "../src/fetcher.ts";
import { bindAccount, currentVersion, loadConfig, saveConfig, setSetting, UNBOUND_ACCOUNT, type BusinessConfig } from "../src/store.ts";

export const FIXTURE = readFileSync(new URL("./fixtures/account-2026-11.html", import.meta.url), "utf8");
export const MAIN = "device-1000000000000000001";
export const DATA_A = "device-1000000000000000002";
export const DATA_B = "device-1000000000000000003";
export const DATA_C = "device-1000000000000000004";
export const CYCLE_START = 1795161600;
export const CYCLE_END = 1797753600;
export const GiB = 1024 ** 3;

const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const encode = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Rewrites the page data of the sanitized fixture, e.g. to set non-zero usage. */
export function variant(mutate: (text: string) => string, html = FIXTURE): string {
  return html.replace(/data-d="([^"]*)"/, (_m, d: string) => `data-d="${encode(mutate(decode(d)))}"`);
}

const SPREAD = [0.4, 0.2, 0.1, 0.15, 0.05, 0.1];

/** Sets the first day of a card's "Device" series to the given byte count; `spread` splits it over the first days so charts get a multi-day shape. */
export function withUsage(usage: Record<string, number>, html = FIXTURE, spread = false): string {
  return variant((text) => {
    const data = JSON.parse(text);
    const details = data["3"][27][10] as [string, unknown][];
    for (const [id, detail] of details) {
      if (!(id in usage)) continue;
      const stack: unknown[] = [detail];
      while (stack.length) {
        const n = stack.pop();
        if (!Array.isArray(n)) continue;
        if (Array.isArray(n[2]) && n[2][1] === "Device" && Array.isArray(n[3])) {
          n[3] = n[3].map(() => 0);
          n[3][0] = usage[id];
          if (spread) {
            const shift = Object.keys(usage).indexOf(id);
            const parts = SPREAD.map((_, i) => Math.round(usage[id] * SPREAD[(i + shift) % SPREAD.length]));
            parts.forEach((v, i) => { if (i < n[3].length) n[3][i] = v; });
            n[3][0] += usage[id] - parts.reduce((a, b) => a + b, 0);
          }
        }
        stack.push(...n);
      }
    }
    return JSON.stringify(data);
  }, html);
}

/** One entry of the page's "Devices" section, shaped as on the live page (2026-12-01); a removed device has no ID. */
export function devicesSectionEntry(name: string, status: string, id?: string): unknown[] {
  const text = (t: string) => [null, ["en_US", [null, t]]];
  return [null, null, null, [null, [text(name), [text(status)]], id ? [...Array(26).fill(null), [id]] : null, null, null, [null, id ? 6 : 3, 0, "100000000009"]]];
}

/**
 * Drops cards as Fi does when they are removed from the account, and adds the "Devices" section the live page shows
 * then: the remaining devices plus `removedEntries` anonymous "(Removed device)" entries. The sanitized fixtures
 * predate any removal and have no such section.
 */
export function withRemoved(ids: string[], removedEntries = ids.length, html = FIXTURE): string {
  return variant((text) => {
    const d = JSON.parse(text);
    const page = d["3"][27];
    const list = (page[4][0][1][5][1] as unknown[]).filter((e) => !ids.some((id) => JSON.stringify(e).includes(id)));
    page[4][0][1][5][1] = list;
    page[10] = (page[10] as [string, unknown][]).filter(([id]) => !ids.includes(id));
    const remaining = list.flatMap((e) => {
      const [, entry] = e as [unknown, [unknown, [[unknown, [unknown, [unknown, string]]]], unknown[]]];
      const id = entry?.[2]?.[26] as [string] | undefined;
      return id ? [devicesSectionEntry(entry[1][0][1][1][1], "Active", id[0])] : [];
    });
    page.push([[null, null, null, null, null, null, null, ["en_US", "Devices"]], ...remaining, ...Array.from({ length: removedEntries }, () => devicesSectionEntry("(Removed device)", "Inactive"))]);
    return JSON.stringify(d);
  }, html);
}

/** Replaces the status text Fi shows under a card in the device list (for example "Inactive"). */
export function withStatus(id: string, status: string, html = FIXTURE): string {
  return variant((text) => {
    const d = JSON.parse(text);
    const entry = (d["3"][27][4][0][1][5][1] as unknown[]).find((e) => JSON.stringify(e).includes(id));
    if (!entry) throw new Error(`no list entry for ${id}`);
    let node = entry as unknown[];
    for (const i of [1, 1, 1, 0, 1, 1]) node = node[i] as unknown[];
    node[1] = status;
    return JSON.stringify(d);
  }, html);
}

/** Moves the billing cycle (day starts and cycle end) by whole seconds. */
export function shiftCycle(offset: number, html = FIXTURE): string {
  const known = new Set<number>([CYCLE_END]);
  for (let t = CYCLE_START; t < CYCLE_END; t += 86400) known.add(t);
  return variant((text) => text.replace(/\b17\d{8}\b/g, (m) => (known.has(Number(m)) ? String(Number(m) + offset) : m)), html);
}

// Browser tests keep real clocks; historical samples must still belong to the current cycle.
export function currentCycle(html = FIXTURE): string {
  const start = Math.floor(Date.now() / 86_400_000) * 86400 - 86400;
  return shiftCycle(start - CYCLE_START, html);
}

export function fakeFetcher(pages: (string | Error)[]) {
  let i = 0;
  const calls: number[] = [];
  const fn = async (state: StorageState): Promise<FetchResult> => {
    calls.push(i);
    const p = pages[Math.min(i++, pages.length - 1)];
    if (p instanceof Error) throw p;
    return { html: p, finalUrl: "https://fi.google.com/account", status: 200, storageState: state };
  };
  return Object.assign(fn, { calls });
}

export const ACCOUNT = "100000000001";

export function freshDb(): DB {
  const db = openDb(":memory:");
  setSetting(db, "storage_state", JSON.stringify({ cookies: [{ name: "SID", value: "x", domain: ".google.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" }], origins: [] }));
  return db;
}

/** Test-only: pretend the stored account is a different one (null = not identified yet). */
export function setBoundAccount(db: DB, id: string | null) {
  const to = id ?? UNBOUND_ACCOUNT;
  db.prepare("UPDATE cards SET account_id = ?").run(to);
  db.prepare("UPDATE accounts SET id = ?").run(to);
}

/** Account bound + four cards configured with contacts and an admin. */
export function configuredDb(overrides: (cfg: BusinessConfig) => void = () => {}): DB {
  const db = freshDb();
  bindAccount(db, ACCOUNT);
  const cfg: BusinessConfig = {
    adminContacts: ["admin"],
    intervalHours: 6,
    timeoutMinutes: 10,
    contacts: [
      { key: "admin", name: "管理员", chatId: "1001" },
      { key: "c1", name: "联系人 1", chatId: "1002" },
      { key: "c2", name: "联系人 2", chatId: "1003" },
    ],
    cards: [
      { id: "main", accountId: ACCOUNT, fiDeviceId: MAIN, displayName: "主卡", role: "main", limitGb: 10, warningPercent: 90, autoDisconnect: false, alertsEnabled: true, contact: "admin" },
      { id: "data_a", accountId: ACCOUNT, fiDeviceId: DATA_A, displayName: "副卡 A", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c1" },
      { id: "data_b", accountId: ACCOUNT, fiDeviceId: DATA_B, displayName: "副卡 B", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c2" },
      { id: "data_c", accountId: ACCOUNT, fiDeviceId: DATA_C, displayName: "副卡 C", role: "data_only", limitGb: 10, warningPercent: 90, autoDisconnect: true, alertsEnabled: true, contact: "c2" },
    ],
  };
  overrides(cfg);
  saveConfig(db, cfg, currentVersion(db));
  bindChats(db, cfg.contacts);
  return db;
}

/** Turns the per-account auto-adding of scanned cards off. */
export function manualScan(db: DB) {
  db.prepare("UPDATE accounts SET auto_scan = 0").run();
}

/** Stands in for contacts opening their invite links; config saves never set chat ids. */
export function bindChats(db: DB, contacts: { key: string; chatId: string | null }[]) {
  for (const c of contacts) db.prepare("UPDATE contacts SET chat_id = ?, connected_at = 1 WHERE key = ?").run(c.chatId, c.key);
}

export function updateConfig(db: DB, mutate: (cfg: BusinessConfig) => void) {
  const cfg = loadConfig(db);
  mutate(cfg);
  saveConfig(db, cfg, currentVersion(db));
}

export function outbox(db: DB) {
  return db.prepare("SELECT o.contact_key, o.status, o.target_kind, e.kind, e.level, e.card_id, e.incident_key FROM outbox o JOIN events e ON e.id = o.event_id ORDER BY o.id").all() as {
    contact_key: string;
    status: string;
    target_kind: string;
    kind: string;
    level: string | null;
    card_id: string | null;
    incident_key: string | null;
  }[];
}
