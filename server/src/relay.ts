import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { Mutex } from "async-mutex";
import { Api } from "grammy";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import type { DB } from "./db.ts";
import { INVITE_TTL_SECONDS, verifiedTelegramUsername, type Invite } from "./contacts.ts";
import { classifyError, telegramSender, type Sender } from "./notifier.ts";
import { hostingEnabled, hostingStatus } from "./hosting.ts";
import { parseLocale } from "./locale.ts";
import { localizedError, tr } from "./i18n.ts";
import { writeLocale } from "./locale-store.ts";
import { parseTimeZone, writeTimeZone } from "./time-zone.ts";
import { ConfigError, getSetting, now } from "./store.ts";
import { applyHandover, handoverConflict, heldBy, parseHandover, releaseHandover, sameBot } from "./telegram-handover.ts";
import type { HostedContactsData } from "./hosting-protocol.ts";
import type { RelayContactSnapshot, RelayPairing, RelayState } from "./relay-protocol.ts";

const hash = (text: string) => bytesToHex(sha256(new TextEncoder().encode(text)));
const secret = (size = 24) => randomBytes(size).toBase64({ alphabet: "base64url", omitPadding: true });
const PAIRING_TTL = 10 * 60;
const deliveryLocks = new WeakMap<DB, Mutex>();

function botUsername(db: DB): string {
  const name = getSetting(db, "telegram_bot_username");
  if (!name || !getSetting(db, "telegram_token")) throw localizedError(db, "relay.botFirst");
  return name;
}

export function issueRelayPairing(db: DB, at = now()): RelayPairing {
  botUsername(db);
  const code = secret();
  db.prepare("DELETE FROM relay_pairings WHERE expires_at <= ? OR used_at IS NOT NULL").run(at);
  db.prepare("INSERT INTO relay_pairings (code_hash, expires_at) VALUES (?, ?)").run(hash(code), at + PAIRING_TTL);
  return { code, expiresAt: at + PAIRING_TTL };
}

/** A client credential alone: hosting reads the server with it and needs no bot. */
export function createRelayClient(db: DB, name: string): { clientId: string; token: string } {
  const clientId = secret(12), token = secret(32);
  db.prepare("INSERT INTO relay_clients (id, token_hash, name) VALUES (?, ?, ?)").run(clientId, hash(token), name.trim());
  return { clientId, token };
}

export function relayState(db: DB, clientId: string, at = now()): RelayState {
  const client = db.prepare("SELECT last_synced_at FROM relay_clients WHERE id = ?").get(clientId) as { last_synced_at: number | null };
  const rows = db.prepare(`SELECT c.contact_key, c.chat_id, c.connected_at, c.telegram_username,
    (SELECT MAX(expires_at) FROM relay_invites i WHERE i.client_id=c.client_id AND i.contact_key=c.contact_key AND i.used_at IS NULL) AS invite_expires_at
    FROM relay_contacts c WHERE c.client_id = ? ORDER BY c.contact_key`).all(clientId) as { contact_key: string; chat_id: string | null; connected_at: number | null; telegram_username: string | null; invite_expires_at: number | null }[];
  return {
    botUsername: botUsername(db), lastSyncedAt: client.last_synced_at,
    contacts: rows.map((c) => ({ key: c.contact_key, chatId: c.chat_id, connectedAt: c.connected_at, telegramUsername: c.telegram_username, invitePending: (c.invite_expires_at ?? 0) > at, inviteExpiresAt: c.invite_expires_at })),
  };
}

function isObject(x: unknown): x is Record<string, unknown> { return Boolean(x) && typeof x === "object" && !Array.isArray(x); }
function exactKeys(x: Record<string, unknown>, keys: string[]) { return Object.keys(x).every((key) => keys.includes(key)) && keys.every((key) => key in x); }
function str(x: unknown, max: number): x is string { return typeof x === "string" && x.trim().length > 0 && x.length <= max; }
function snapshot(body: unknown): RelayContactSnapshot[] | null {
  if (!isObject(body) || !exactKeys(body, ["contacts"]) || !Array.isArray(body.contacts) || body.contacts.length > 100) return null;
  const keys = new Set<string>();
  for (const contact of body.contacts) {
    if (!isObject(contact) || !exactKeys(contact, ["key", "name", "isMain", "scopeKey", "usageText"]) || !str(contact.key, 100) || !str(contact.name, 100) || typeof contact.isMain !== "boolean" || typeof contact.scopeKey !== "string" || !/^[a-f0-9]{64}$/.test(contact.scopeKey) || !str(contact.usageText, 3500) || keys.has(contact.key)) return null;
    keys.add(contact.key);
  }
  return body.contacts as RelayContactSnapshot[];
}

export interface RelayOptions {
  hostingContacts?: () => HostedContactsData;
  hostingHandler?: (path: string, init: RequestInit) => Promise<Response>;
  onClientRevoked?: () => Promise<void>;
  /** Restarts (or, without a token, stops) the server bot after a handover or a release. */
  onTelegramAdopted?: () => void;
  /** Stops the server bot for good and returns the offset the extension resumes from. */
  releaseBot?: () => Promise<number>;
  telegramApi?: (token: string) => Pick<Api, "getMe" | "getUpdates">;
}

export function createRelayApi(db: DB, { onClientRevoked, onTelegramAdopted, hostingContacts, hostingHandler, releaseBot = async () => 0, telegramApi = (token) => new Api(token) }: RelayOptions = {}) {
  const app = new Hono<{ Variables: { clientId: string } }>();
  app.use("*", bodyLimit({ maxSize: 400_000, onError: (c) => c.json({ error: tr(db, "relay.tooLarge") }, 413) }));
  app.use("*", cors({ origin: (origin) => /^chrome-extension:\/\/[a-p]{32}$/.test(origin) ? origin : null, allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"], allowHeaders: ["Authorization", "Content-Type", "X-Googlefi-Environment"], maxAge: 600 }));
  app.onError(() => new Response(JSON.stringify({ error: tr(db, "relay.unavailable") }), { status: 503, headers: { "Content-Type": "application/json" } }));
  app.use("*", async (c, next) => {
    if (c.req.path.endsWith("/pair")) return next();
    const authorization = c.req.header("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    const client = token ? db.prepare("SELECT id FROM relay_clients WHERE token_hash = ?").get(hash(token)) as { id: string } | undefined : undefined;
    if (!client) return c.json({ error: tr(db, "relay.badCredentials") }, 401);
    c.set("clientId", client.id);
    await next();
  });
  app.post("/pair", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (!isObject(body) || !exactKeys(body, ["code", "name"]) || !str(body.code, 100) || !str(body.name, 80)) return c.json({ error: tr(db, "relay.badPairing") }, 400);
    const bot = botUsername(db);
    const paired = db.transaction(() => {
      const code = db.prepare("SELECT expires_at, used_at FROM relay_pairings WHERE code_hash = ?").get(hash(body.code as string)) as { expires_at: number; used_at: number | null } | undefined;
      if (!code || code.used_at !== null || code.expires_at <= now()) return null;
      db.prepare("UPDATE relay_pairings SET used_at = ? WHERE code_hash = ?").run(now(), hash(body.code as string));
      return { ...createRelayClient(db, body.name as string), botUsername: bot };
    })();
    return paired ? c.json(paired) : c.json({ error: tr(db, "relay.pairingInvalid") }, 400);
  });
  app.get("/state", (c) => c.json(relayState(db, c.get("clientId"))));
  app.get("/hosting", (c) => hostingEnabled(db) ? c.json(hostingStatus(db)) : c.json({ error: tr(db, "relay.hostingOff") }, 404));
  app.use("/hosting/*", async (c, next) => {
    const path = c.req.path.replace(/^\/relay(?=\/)/, "");
    if (!["/hosting/contacts", "/hosting/events", "/hosting/telegram/test"].includes(path) && !/^\/hosting\/contacts\/[A-Za-z0-9_-]{1,100}(?:\/invite)?$/.test(path) && !/^\/hosting\/cards\/[A-Za-z0-9_-]{1,100}\/(?:settings|payment)$/.test(path)) return next();
    const client = db.prepare("SELECT hosting FROM relay_clients WHERE id = ?").get(c.get("clientId")) as { hosting: number };
    if (!client.hosting || !hostingEnabled(db)) return c.json({ error: tr(db, "relay.enableHostingInExtension") }, 409);
    return next();
  });
  app.get("/hosting/contacts", (c) => hostingContacts ? c.json(hostingContacts()) : c.json({ error: tr(db, "relay.hostingOff") }, 404));
  app.all("/hosting/*", async (c) => {
    const path = c.req.path.replace(/^\/relay(?=\/)/, "");
    const method = c.req.method;
    const cardSettings = /^\/hosting\/cards\/[A-Za-z0-9_-]{1,100}\/(?:settings|payment)$/.test(path) && method === "PUT";
    const events = path === "/hosting/events" && method === "GET";
    const test = path === "/hosting/telegram/test" && method === "POST";
    const create = path === "/hosting/contacts" && method === "POST";
    const update = /^\/hosting\/contacts\/[A-Za-z0-9_-]{1,100}$/.test(path) && ["PUT", "DELETE"].includes(method);
    const invite = /^\/hosting\/contacts\/[A-Za-z0-9_-]{1,100}\/invite$/.test(path) && method === "POST";
    if (!hostingHandler || !(events || test || create || update || invite || cardSettings)) return c.json({ error: tr(db, "relay.contactMissing") }, 404);
    const input = events ? undefined : await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (create || update) {
      if (!input || !Number.isSafeInteger(input.baseVersion) || Number(input.baseVersion) < 0) return c.json({ error: tr(db, "contacts.badVersion") }, 400);
      const keys = method === "DELETE" ? ["baseVersion"] : ["baseVersion", "name", "cardIds", "telegramUsername", "wechat"];
      if (Object.keys(input).some((key) => !keys.includes(key)) || (method !== "DELETE" && (typeof input.name !== "string" || input.name.length > 100)) || (input.cardIds !== undefined && (!Array.isArray(input.cardIds) || input.cardIds.length > 1000 || input.cardIds.some((id) => typeof id !== "string" || id.length > 100))) || (input.telegramUsername !== undefined && typeof input.telegramUsername !== "string") || (input.wechat !== undefined && (typeof input.wechat !== "string" || input.wechat.length > 100))) return c.json({ error: tr(db, "relay.badContact") }, 400);
    }
    const target = path.replace("/hosting/", "/api/");
    return hostingHandler(events ? `${target}?limit=200` : target, {
      method,
      headers: { "content-type": "application/json" },
      ...(input == null ? {} : { body: JSON.stringify(input) }),
    });
  });
  app.put("/client/hosting", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (body?.enabled !== true || !hostingEnabled(db)) return c.json({ error: tr(db, "relay.enableHostingOnWeb") }, 409);
    const id = c.get("clientId");
    db.transaction(() => {
      db.prepare("UPDATE relay_clients SET hosting = 1 WHERE id = ?").run(id);
      db.prepare("UPDATE relay_messages SET status = 'cancelled' WHERE client_id = ? AND status = 'queued'").run(id);
    })();
    return c.json({ ok: true });
  });
  // Only an extension that already switched to hosting may hand its bot to this server: then nothing else polls it there.
  app.put("/client/telegram", async (c) => {
    const row = db.prepare("SELECT hosting FROM relay_clients WHERE id = ?").get(c.get("clientId")) as { hosting: number } | undefined;
    if (!row?.hosting || !hostingEnabled(db)) return c.json({ error: tr(db, "relay.enableHostingInExtension") }, 409);
    const handover = parseHandover(await c.req.json().catch(() => null));
    if (!handover) return c.json({ error: tr(db, "relay.badHandover") }, 400);
    const conflict = handoverConflict(db, handover);
    if (conflict) return c.json({ error: tr(db, conflict) }, 409);
    let username = getSetting(db, "telegram_bot_username") ?? "";
    // The server's own poll would be cut off by a second getUpdates, so the bot is only contacted when it is new here.
    if (!sameBot(db, handover)) {
      try {
        const api = telegramApi(handover.token);
        username = (await api.getMe()).username ?? "";
        if (!username) throw new Error("bot without username");
        // Acknowledges what the extension already answered; Telegram would otherwise deliver it to this server again.
        if (handover.offset) await api.getUpdates({ offset: handover.offset, timeout: 0, limit: 1 });
      } catch {
        return c.json({ error: tr(db, "relay.handoverBotFailed") }, 502);
      }
    }
    try {
      const conflictNow = db.transaction(() => {
        const late = handoverConflict(db, handover);
        if (!late) applyHandover(db, handover, username, c.get("clientId"));
        return late;
      })();
      if (conflictNow) return c.json({ error: tr(db, conflictNow) }, 409);
    } catch (error) {
      if (error instanceof ConfigError) return c.json({ error: error.message }, 400);
      throw error;
    }
    onTelegramAdopted?.();
    return c.json({ ok: true, botUsername: username, held: heldBy(db, c.get("clientId")) });
  });
  // Only the client whose handover brought the bot here gets it back; a bot set up on the web app stays.
  app.delete("/client/telegram", async (c) => {
    if (!heldBy(db, c.get("clientId"))) return c.json({ error: tr(db, "relay.releaseNotHeld") }, 409);
    let offset: number;
    try {
      offset = await releaseBot();
    } catch {
      // The bot stays here: the extension remains hosted, so exactly one side keeps receiving.
      onTelegramAdopted?.();
      return c.json({ error: tr(db, "relay.releaseFailed") }, 502);
    }
    const release = db.transaction(() => releaseHandover(db, offset))();
    onTelegramAdopted?.();
    return c.json(release);
  });
  // Only a hosting extension speaks for this server's user; a relay-only client renders its own messages.
  app.put("/locale", async (c) => {
    const row = db.prepare("SELECT hosting FROM relay_clients WHERE id = ?").get(c.get("clientId")) as { hosting: number } | undefined;
    if (!row?.hosting) return c.json({ error: tr(db, "relay.enableHostingInExtension") }, 409);
    const locale = parseLocale(await c.req.json().catch(() => null));
    if (!locale) return c.json({ error: tr(db, "error.badLocale") }, 400);
    writeLocale(db, locale);
    return c.json(locale);
  });
  app.put("/time-zone", async (c) => {
    const row = db.prepare("SELECT hosting FROM relay_clients WHERE id = ?").get(c.get("clientId")) as { hosting: number } | undefined;
    if (!row?.hosting) return c.json({ error: tr(db, "relay.enableHostingInExtension") }, 409);
    const timeZone = parseTimeZone(await c.req.json().catch(() => null));
    if (!timeZone) return c.json({ error: tr(db, "error.badTimeZone") }, 400);
    writeTimeZone(db, timeZone);
    return c.json({ timeZone });
  });
  app.delete("/client", (c) => {
    db.prepare("DELETE FROM relay_clients WHERE id = ?").run(c.get("clientId"));
    void onClientRevoked?.();
    return c.json({ ok: true });
  });
  app.put("/snapshot", async (c) => {
    const contacts = snapshot(await c.req.json().catch(() => null));
    if (!contacts) return c.json({ error: tr(db, "relay.badSnapshot") }, 400);
    const id = c.get("clientId");
    db.transaction(() => {
      db.prepare("UPDATE relay_clients SET hosting = 0 WHERE id = ?").run(id);
      const old = db.prepare("SELECT contact_key FROM relay_contacts WHERE client_id = ?").all(id) as { contact_key: string }[];
      const keys = new Set(contacts.map((ct) => ct.key));
      for (const row of old) if (!keys.has(row.contact_key)) db.prepare("DELETE FROM relay_contacts WHERE client_id = ? AND contact_key = ?").run(id, row.contact_key);
      const upsert = db.prepare(`INSERT INTO relay_contacts (client_id, contact_key, name, is_main, scope_key, usage_text) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (client_id, contact_key) DO UPDATE SET name=excluded.name, is_main=excluded.is_main, scope_key=excluded.scope_key, usage_text=excluded.usage_text`);
      for (const ct of contacts) {
        upsert.run(id, ct.key, ct.name, ct.isMain ? 1 : 0, ct.scopeKey, ct.usageText);
        db.prepare("UPDATE relay_messages SET status='cancelled' WHERE client_id=? AND contact_key=? AND status='queued' AND scope_key<>?").run(id, ct.key, ct.scopeKey);
      }
      db.prepare("UPDATE relay_clients SET last_synced_at = ? WHERE id = ?").run(now(), id);
    })();
    return c.json(relayState(db, id));
  });
  app.post("/invites", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (!isObject(body) || !exactKeys(body, ["contactKey"]) || !str(body.contactKey, 100)) return c.json({ error: tr(db, "relay.badContact") }, 400);
    const id = c.get("clientId");
    if (!db.prepare("SELECT 1 FROM relay_contacts WHERE client_id = ? AND contact_key = ?").get(id, body.contactKey)) return c.json({ error: tr(db, "relay.contactMissing") }, 404);
    const token = `r_${secret(18)}`, expiresAt = now() + INVITE_TTL_SECONDS;
    const name = botUsername(db);
    db.transaction(() => {
      db.prepare("DELETE FROM relay_invites WHERE client_id = ? AND contact_key = ?").run(id, body.contactKey);
      db.prepare("INSERT INTO relay_invites (token_hash, client_id, contact_key, expires_at) VALUES (?, ?, ?, ?)").run(hash(token), id, body.contactKey, expiresAt);
    })();
    const invite: Invite = { contactKey: body.contactKey, token, link: `https://t.me/${name}?start=${token}`, expiresAt };
    return c.json(invite);
  });
  app.post("/messages", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (!isObject(body) || !exactKeys(body, ["contactKey", "text", "dedupKey"]) || !str(body.contactKey, 100) || !str(body.text, 4096) || !str(body.dedupKey, 200)) return c.json({ error: tr(db, "relay.badMessage") }, 400);
    const id = c.get("clientId");
    if ((db.prepare("SELECT hosting FROM relay_clients WHERE id = ?").get(id) as { hosting: number }).hosting) return c.json({ error: tr(db, "relay.hostingStopsAlerts") }, 409);
    const contact = db.prepare("SELECT chat_id, scope_key FROM relay_contacts WHERE client_id = ? AND contact_key = ?").get(id, body.contactKey) as { chat_id: string | null; scope_key: string } | undefined;
    if (!contact?.chat_id) return c.json({ error: tr(db, "relay.contactNotConnected") }, 409);
    const prior = db.prepare("SELECT contact_key, text, status FROM relay_messages WHERE client_id = ? AND dedup_key = ?").get(id, body.dedupKey) as { contact_key: string; text: string; status: string } | undefined;
    if (prior && (prior.contact_key !== body.contactKey || prior.text !== body.text)) return c.json({ error: tr(db, "relay.dedupConflict") }, 409);
    if (!prior) db.prepare("INSERT INTO relay_messages (client_id, contact_key, chat_id, scope_key, dedup_key, text, next_attempt_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, body.contactKey, contact.chat_id, contact.scope_key, body.dedupKey, body.text, now());
    const status = prior?.status ?? "queued";
    return c.json({ ok: status === "queued" || status === "sent", status });
  });
  app.get("/messages", (c) => {
    const key = c.req.query("dedupKey");
    if (!str(key, 200)) return c.json({ error: tr(db, "relay.badDedup") }, 400);
    const row = db.prepare("SELECT status FROM relay_messages WHERE client_id = ? AND dedup_key = ?").get(c.get("clientId"), key) as { status: string } | undefined;
    return row ? c.json(row) : c.json({ error: tr(db, "relay.messageMissing") }, 404);
  });
  return app;
}

/** Same as refreshTelegramUsername, for contacts of standalone extensions that use this server's bot. */
export function refreshRelayUsername(db: DB, chatId: string, username: string | null | undefined) {
  const name = verifiedTelegramUsername(username);
  if (!name) return;
  const rows = db.prepare("SELECT client_id, contact_key, telegram_username FROM relay_contacts WHERE chat_id = ?").all(chatId) as { client_id: string; contact_key: string; telegram_username: string | null }[];
  for (const row of rows) {
    if (row.telegram_username === name) continue;
    if (db.prepare("SELECT 1 FROM relay_contacts WHERE client_id = ? AND telegram_username = ? AND contact_key <> ?").get(row.client_id, name, row.contact_key)) {
      console.warn(`Telegram username of relay contact ${row.contact_key} not updated: another contact already uses the new one`);
      continue;
    }
    db.prepare("UPDATE relay_contacts SET telegram_username = ? WHERE client_id = ? AND contact_key = ?").run(name, row.client_id, row.contact_key);
  }
}

export function handleRelayMessage(db: DB, chatId: string, text: string, at = now(), username?: string | null): string | null {
  const [raw, arg] = text.trim().split(/\s+/);
  const cmd = raw.replace(/@\w+$/, "").toLowerCase();
  if (cmd === "/start" && arg?.startsWith("r_")) {
    return db.transaction(() => {
      const invite = db.prepare(`SELECT i.client_id, i.contact_key, i.expires_at, i.used_at, c.name
        FROM relay_invites i JOIN relay_contacts c ON c.client_id=i.client_id AND c.contact_key=i.contact_key WHERE i.token_hash = ?`).get(hash(arg)) as { client_id: string; contact_key: string; expires_at: number; used_at: number | null; name: string } | undefined;
      if (!invite || invite.used_at !== null || invite.expires_at <= at) return tr(db, "relay.invalidInvite");
      db.prepare("UPDATE relay_invites SET used_at = ? WHERE token_hash = ?").run(at, hash(arg));
      db.prepare("UPDATE relay_contacts SET chat_id = ?, connected_at = ?, telegram_username = ? WHERE client_id = ? AND contact_key = ?").run(chatId, at, verifiedTelegramUsername(username), invite.client_id, invite.contact_key);
      return tr(db, "relay.connected", { name: invite.name });
    })();
  }
  // A web invite must still be redeemed by the web contact store.
  if (cmd === "/start" && arg) return null;
  const rows = db.prepare(`SELECT c.usage_text
    FROM relay_contacts c JOIN relay_clients p ON p.id=c.client_id WHERE c.chat_id = ? AND p.hosting = 0 ORDER BY p.id, c.contact_key`).all(chatId) as { usage_text: string }[];
  if (!rows.length) return null;
  if (cmd === "/disconnect") return tr(db, "bot.disconnectNotReleased");
  if (cmd === "/daily") return tr(db, "relay.dailyUnavailable");
  if (cmd === "/remind") return tr(db, "relay.remindUnavailable");
  if (cmd !== "/usage") return tr(db, "relay.help");
  return [...new Set(rows.map((row) => row.usage_text))].join("\n\n");
}

export async function flushRelayMessages(db: DB, sender: Sender = telegramSender, at = now()) {
  let lock = deliveryLocks.get(db);
  if (!lock) { lock = new Mutex(); deliveryLocks.set(db, lock); }
  await lock.runExclusive(() => deliverRelayMessages(db, sender, at));
}

async function deliverRelayMessages(db: DB, sender: Sender, at: number) {
  const token = getSetting(db, "telegram_token");
  if (!token) return;
  const rows = db.prepare(`SELECT id, text, chat_id, scope_key, attempts FROM relay_messages
    WHERE status='queued' AND next_attempt_at <= ? ORDER BY id LIMIT 50`).all(at) as { id: number; text: string; chat_id: string; scope_key: string; attempts: number }[];
  for (const row of rows) {
    // A previous network send can yield long enough for a snapshot to revoke the next queued recipient.
    const current = db.prepare(`SELECT m.status, c.chat_id, c.scope_key FROM relay_messages m
      JOIN relay_contacts c ON c.client_id=m.client_id AND c.contact_key=m.contact_key WHERE m.id=?`).get(row.id) as { status: string; chat_id: string | null; scope_key: string } | undefined;
    if (!current || current.status !== "queued") continue;
    if (!current.chat_id || current.chat_id !== row.chat_id || row.scope_key !== current.scope_key) {
      db.prepare("UPDATE relay_messages SET status='cancelled' WHERE id=?").run(row.id);
      continue;
    }
    try {
      await sender.send(token, row.chat_id, row.text);
      db.prepare("UPDATE relay_messages SET status='sent', attempts=attempts+1 WHERE id=?").run(row.id);
    } catch (error) {
      const permanent = classifyError(error) === "permanent";
      db.prepare("UPDATE relay_messages SET status=?, attempts=attempts+1, next_attempt_at=? WHERE id=?").run(permanent ? "failed" : "queued", at + Math.min(30 * 2 ** row.attempts, 3600), row.id);
    }
  }
}
