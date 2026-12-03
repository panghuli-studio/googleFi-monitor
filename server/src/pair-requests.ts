import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { msg, render, type Message } from "./i18n.ts";

const TTL_MS = 10 * 60_000;
const MAX_PENDING = 200;
const MAX_CODE_ATTEMPTS = 5;
const hash = (value: string) => createHash("sha256").update(value).digest();

export type PairStatus = "pending" | "approved" | "denied";
interface PairRequest {
  id: string;
  code: string;
  label: string;
  secretHash: Buffer;
  expiresAt: number;
  owner: string | null;
  codeAttempts: number;
  status: PairStatus;
  credential?: { token: string; clientId: string; botUsername?: string };
}

export class PairError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 410 | 429;
  readonly detail: Message;
  // No database here: routes render `detail` in the saved language; `message` keeps the Chinese text it always had.
  constructor(status: 400 | 403 | 404 | 409 | 410 | 429, code: string) { const detail = msg(code); super(render("zh", detail)); this.status = status; this.detail = detail; }
}

/** Short-lived, in-memory requests: a restart only makes the plugin ask again. */
export class PairRequests {
  private readonly requests = new Map<string, PairRequest>();
  private readonly clock: () => number;
  constructor(clock: () => number = Date.now) { this.clock = clock; }

  private sweep() {
    for (const [id, r] of this.requests) if (r.expiresAt <= this.clock()) this.requests.delete(id);
  }

  start(label: unknown) {
    if (typeof label !== "string" || !label.trim() || label.length > 80 || [...label].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) throw new PairError(400, "pair.badLabel");
    this.sweep();
    if (this.requests.size >= MAX_PENDING) throw new PairError(429, "pair.tooMany");
    const used = new Set([...this.requests.values()].map((r) => r.code));
    let code = String(randomInt(1000, 10000));
    while (used.has(code)) code = String(randomInt(1000, 10000));
    const id = randomBytes(24).toString("hex");
    const deviceSecret = randomBytes(32).toString("base64url");
    const expiresAt = this.clock() + TTL_MS;
    this.requests.set(id, { id, code, label: label.trim(), secretHash: hash(deviceSecret), expiresAt, owner: null, codeAttempts: 0, status: "pending" });
    return { id, code, deviceSecret, expiresAt: Math.floor(expiresAt / 1000), intervalSeconds: 5 };
  }

  /** The browser reads a request first; the first reader's session owns it. */
  read(id: string, session: string) {
    const r = this.find(id);
    if (r.owner && r.owner !== session) throw new PairError(403, "pair.otherSession");
    if (r.expiresAt <= this.clock()) return { ...this.view(r), status: "expired" as const };
    r.owner ??= session;
    return this.view(r);
  }

  /** Returns the request once the user has confirmed; `credential` is created by the caller only after this passes. */
  begin(id: string, session: string, body: { code?: unknown; confirmed?: unknown } | null, approve: boolean) {
    const r = this.find(id);
    if (r.expiresAt <= this.clock()) throw new PairError(410, "pair.expired");
    if (r.owner !== session) throw new PairError(r.owner ? 403 : 409, r.owner ? "pair.otherSession" : "pair.readFirst");
    if (r.status !== "pending") throw new PairError(409, "pair.handled");
    if (approve && body?.code !== r.code) {
      r.codeAttempts++;
      if (r.codeAttempts >= MAX_CODE_ATTEMPTS) {
        r.status = "denied";
        throw new PairError(429, "pair.tooManyAttempts");
      }
      throw new PairError(400, "pair.confirmCode");
    }
    if (approve && body?.confirmed !== true) throw new PairError(400, "pair.confirmCode");
    return r;
  }

  approve(r: PairRequest, credential: NonNullable<PairRequest["credential"]>) { r.status = "approved"; r.credential = credential; }
  deny(r: PairRequest) { r.status = "denied"; }

  /** Plugin polling with the device secret; an approved credential is handed out once. */
  poll(id: string, secret: string) {
    const r = this.requests.get(id);
    if (!r || !timingSafeEqual(r.secretHash, hash(secret))) throw new PairError(404, "pair.invalid");
    if (r.expiresAt <= this.clock()) { this.requests.delete(id); return { status: "expired" as const }; }
    if (r.status === "pending") return { status: "pending" as const, intervalSeconds: 5 };
    this.requests.delete(id);
    return r.status === "denied" ? { status: "denied" as const } : { status: "approved" as const, ...r.credential! };
  }

  private find(id: string) {
    const r = /^[a-f0-9]{48}$/.test(id) ? this.requests.get(id) : undefined;
    if (!r) throw new PairError(404, "pair.missing");
    return r;
  }

  private view(r: PairRequest) { return { id: r.id, label: r.label, status: r.status, expiresAt: Math.floor(r.expiresAt / 1000) }; }
}
