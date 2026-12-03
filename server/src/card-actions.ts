import type { PageFetcher } from "./collector.ts";
import { DISCONNECTED_STATUS_TEXTS, parseAccountIdentity } from "./parser.ts";
import type { DB } from "./db.ts";
import { insertEvent } from "./events.ts";
import { errorMessage, languageOf, msg, render, tr, type Message } from "./i18n.ts";
import type { StorageState } from "./storage-state.ts";
import { getSetting, listAccounts, listCards, loadConfig, now, setSetting, type CardRow } from "./store.ts";

export interface DisconnectTarget {
  cardId: string;
  fiDeviceId: string;
  accountId: string;
  authuser: number | null;
  displayName: string;
}

/** `unknown` means the request may have reached Google: the caller must not treat it as success or as failure. */
export type ActionOutcome = "success" | "failed" | "unknown";
export interface ActionResult {
  outcome: ActionOutcome;
  message?: Message | string;
}

/** The only place that would talk to Google Fi to disconnect a card. Everything else in this module is executor-agnostic. */
export interface FiCardActionClient {
  /** False when no real executor is wired in; the API then refuses before doing anything. */
  readonly available: boolean;
  disconnect(target: DisconnectTarget, page: { html: string }): Promise<ActionResult>;
}

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not implemented`);
    this.name = "NotImplementedError";
  }
}

export class ActionTimeoutError extends Error {
  constructor() {
    super("Request timed out");
    this.name = "ActionTimeoutError";
  }
}

/** Default executor: nothing is wired in, so nothing is ever sent. */
export class UnavailableClient implements FiCardActionClient {
  readonly available = false;
  async disconnect(): Promise<ActionResult> {
    return { outcome: "failed", message: msg("disconnect.notConnected") };
  }
}

export { RealFiClient } from "./fi-disconnect.ts";

export type MockBehavior = ActionOutcome | "timeout" | "throw" | "hang";

/** Test executor; never touches the network. */
export class MockClient implements FiCardActionClient {
  readonly available = true;
  readonly calls: DisconnectTarget[] = [];
  behavior: MockBehavior;
  delayMs: number;
  constructor(behavior: MockBehavior = "success", delayMs = 0) {
    this.behavior = behavior;
    this.delayMs = delayMs;
  }
  async disconnect(target: DisconnectTarget): Promise<ActionResult> {
    this.calls.push(target);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.behavior === "timeout") throw new ActionTimeoutError();
    if (this.behavior === "throw") throw new Error("mock failure");
    if (this.behavior === "hang") await new Promise(() => {});
    return { outcome: this.behavior as ActionOutcome, message: this.behavior === "success" ? undefined : `mock ${this.behavior}` };
  }
}

/** The text Fi shows under a connected data-only SIM in the sanitized fixtures; what a disconnected card shows has not been observed. */
export const CONNECTED_STATUS_TEXT = "Active";
export const ACTION_TIMEOUT_MS = 30_000;
const DISCONNECTING_STALE_SECONDS = 600;

export type ActionState = "disconnecting" | "failed" | "unknown";
export interface CardActionState {
  state: ActionState;
  message: string | null;
  at: number;
}

const stateKey = (cardId: string) => `card_action:${cardId}`;

export function cardActionState(db: DB, cardId: string, t = now()): CardActionState | null {
  const raw = getSetting(db, stateKey(cardId));
  if (!raw) return null;
  const s = JSON.parse(raw) as StoredState;
  // A process that died mid-action leaves "disconnecting" behind; that is an unknown outcome, not a running one.
  if (s.state === "disconnecting" && t - s.at > DISCONNECTING_STALE_SECONDS) return { state: "unknown", message: tr(db, "disconnect.interrupted"), at: s.at };
  return { ...s, message: s.message === null ? null : render(languageOf(db), s.message) };
}

/** The outcome message is kept as data so the page shows it in the language saved when it is read. */
type StoredState = Omit<CardActionState, "message"> & { message: Message | string | null };

function writeState(db: DB, cardId: string, s: StoredState | null) {
  setSetting(db, stateKey(cardId), s ? JSON.stringify(s) : null);
}

type Observed = { kind: "connected"; html: string; cardIds: string[] } | { kind: "changed"; text: string } | { kind: "absent"; cardIds: string[] } | { kind: "unverifiable"; reason: Message | string };

export interface CardActionDeps {
  db: DB;
  fetcher: PageFetcher;
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
  loginStorageState(accountId?: string): StorageState | null;
  cardActions?: FiCardActionClient;
}

/** One GET of the account page; says whether Fi still shows the card as connected. Never throws. */
async function observe(deps: CardActionDeps, card: CardRow, authuser: number | null): Promise<Observed> {
  const state = deps.loginStorageState(card.accountId);
  if (!state) return { kind: "unverifiable", reason: msg("readiness.notSignedIn") };
  try {
    const fetched = await deps.fetcher(state, loadConfig(deps.db).timeoutMinutes * 60_000, authuser ?? undefined);
    if (fetched.status !== 200) return { kind: "unverifiable", reason: msg("disconnect.accountPageStatus", { status: fetched.status }) };
    const parsed = parseAccountIdentity(fetched.html, fetched.finalUrl);
    if (parsed.accountId !== card.accountId) return { kind: "unverifiable", reason: msg("disconnect.accountMismatch") };
    const pc = parsed.cards.find((c) => c.fiDeviceId === card.fiDeviceId);
    if (!pc) return { kind: "absent", cardIds: parsed.cards.map((c) => c.fiDeviceId) };
    if (pc.role !== "data_only") return { kind: "unverifiable", reason: msg("disconnect.roleMismatch") };
    if (pc.statusText === null) return { kind: "unverifiable", reason: msg("disconnect.noStatusField") };
    if (pc.statusText === CONNECTED_STATUS_TEXT) return { kind: "connected", html: fetched.html, cardIds: parsed.cards.map((c) => c.fiDeviceId) };
    if (DISCONNECTED_STATUS_TEXTS.has(pc.statusText)) return { kind: "changed", text: pc.statusText };
    return { kind: "unverifiable", reason: msg("disconnect.noConfirmableState") };
  } catch (err) {
    return { kind: "unverifiable", reason: err instanceof Error ? errorMessage(err) : msg("disconnect.readFailed") };
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ActionTimeoutError()), ms); });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export interface DisconnectReply {
  status: 200 | 400 | 403 | 404 | 409 | 502;
  body: Record<string, unknown>;
}

/**
 * Disconnects one data-only card. Gates in order: card exists, not the main line, an executor is wired in,
 * the caller confirmed. Then, serialized with collection: read the account page,
 * send the request, read the page again. Success is only reported when the second read shows the card changed.
 */
export async function disconnectCard(deps: CardActionDeps, cardId: string, confirm: unknown, timeoutMs = ACTION_TIMEOUT_MS): Promise<DisconnectReply> {
  const db = deps.db;
  const find = () => listCards(db).find((c) => c.id === cardId);
  const first = find();
  if (!first) return { status: 404, body: { error: tr(db, "disconnect.cardMissing") } };
  if (first.role !== "data_only") return { status: 403, body: { error: tr(db, "disconnect.mainRefused") } };
  const client = deps.cardActions;
  if (!client?.available) return { status: 409, body: { error: tr(db, "disconnect.unavailable") } };
  if (confirm !== true) return { status: 400, body: { error: tr(db, "disconnect.confirmRequired") } };

  return deps.exclusive(async (): Promise<DisconnectReply> => {
    const card = find();
    if (!card) return { status: 404, body: { error: tr(db, "disconnect.cardMissing") } };
    if (card.disconnected) return { status: 200, body: { ok: true, state: "disconnected", already: true } };
    const previous = cardActionState(db, card.id);
    // Persisted in-flight actions may have been sent by a worker that has since restarted.
    if (previous?.state === "unknown" || previous?.state === "disconnecting") return { status: 502, body: { error: tr(db, "disconnect.previousUnknown"), state: "unknown" } };
    const account = listAccounts(db).find((a) => a.id === card.accountId);
    const authuser = account?.authuser ?? null;
    const record = (result: "success" | "failed" | "unknown", message: Message): DisconnectReply => {
      const label = msg(result === "success" ? "event.disconnectSuccess" : result === "failed" ? "event.disconnectFailed" : "event.disconnectUnknown");
      insertEvent(db, { kind: "card_disconnect", params: { result: label, card: card.displayName, message }, cardId: card.id });
      if (result === "success") {
        db.prepare("UPDATE cards SET disconnected = 1 WHERE id = ?").run(card.id);
        writeState(db, card.id, null);
        return { status: 200, body: { ok: true, state: "disconnected" } };
      }
      writeState(db, card.id, { state: result, message, at: now() });
      return { status: result === "failed" ? 409 : 502, body: { error: render(languageOf(db), message), state: result } };
    };

    writeState(db, card.id, { state: "disconnecting", message: null, at: now() });
    const before = await observe(deps, card, authuser);
    if (before.kind !== "connected") {
      return record("failed", before.kind === "changed" ? msg("disconnect.notConnectedNow", { text: before.text }) : before.kind === "absent" ? msg("disconnect.absent") : msg("disconnect.unverifiable", { reason: before.reason }));
    }

    let result: ActionResult;
    try {
      result = await withTimeout(client.disconnect({ cardId: card.id, fiDeviceId: card.fiDeviceId, accountId: card.accountId, authuser, displayName: card.displayName }, { html: before.html }), timeoutMs);
    } catch (err) {
      result = { outcome: "unknown", message: err instanceof ActionTimeoutError ? msg("disconnect.timeout") : msg("disconnect.executorError", { name: err instanceof Error ? err.name : msg("disconnect.unknownName") }) };
    }

    const after = await observe(deps, card, authuser);
    const note = result.message ? msg("disconnect.note", { message: result.message }) : "";
    const onlyTargetRemoved = after.kind === "absent" && after.cardIds.length === before.cardIds.length - 1 && before.cardIds.filter((id) => id !== card.fiDeviceId).every((id) => after.cardIds.includes(id));
    if (after.kind === "changed" || onlyTargetRemoved) {
      const observed = after.kind === "changed" ? msg("disconnect.stateChanged", { text: after.text }) : msg("disconnect.removedOthersRemain");
      return result.outcome === "failed"
        ? record("unknown", msg("disconnect.executorFailedBut", { observed, note }))
        : record("success", observed);
    }
    if (result.outcome === "failed") return record("failed", msg("disconnect.failed", { note }));
    if (after.kind === "connected") return record("unknown", msg("disconnect.stillConnected", { note }));
    return record("unknown", msg("disconnect.cannotVerify", { reason: after.kind === "absent" ? msg("disconnect.otherChanges") : after.reason, note }));
  });
}
