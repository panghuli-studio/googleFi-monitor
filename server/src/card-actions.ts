import type { PageFetcher } from "./collector.ts";
import { parseAccountIdentity } from "./parser.ts";
import type { DB } from "./db.ts";
import { insertEvent } from "./events.ts";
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
  message?: string;
}

/** The only place that would talk to Google Fi to disconnect a card. Everything else in this module is executor-agnostic. */
export interface FiCardActionClient {
  /** False when no real executor is wired in; the API then refuses before doing anything. */
  readonly available: boolean;
  disconnect(target: DisconnectTarget, page: { html: string }): Promise<ActionResult>;
}

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} 尚未实现`);
    this.name = "NotImplementedError";
  }
}

export class ActionTimeoutError extends Error {
  constructor() {
    super("请求超时");
    this.name = "ActionTimeoutError";
  }
}

/** Default executor: nothing is wired in, so nothing is ever sent. */
export class UnavailableClient implements FiCardActionClient {
  readonly available = false;
  async disconnect(): Promise<ActionResult> {
    return { outcome: "failed", message: "尚未接入" };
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
const enabledKey = "card_disconnect_enabled";

export const cardDisconnectEnabled = (db: DB) => getSetting(db, enabledKey) === "1";
export const setCardDisconnectEnabled = (db: DB, enabled: boolean) => setSetting(db, enabledKey, enabled ? "1" : "0");

export function cardActionState(db: DB, cardId: string, t = now()): CardActionState | null {
  const raw = getSetting(db, stateKey(cardId));
  if (!raw) return null;
  const s = JSON.parse(raw) as CardActionState;
  // A process that died mid-action leaves "disconnecting" behind; that is an unknown outcome, not a running one.
  if (s.state === "disconnecting" && t - s.at > DISCONNECTING_STALE_SECONDS) return { state: "unknown", message: "操作被中断，结果未知", at: s.at };
  return s;
}

function writeState(db: DB, cardId: string, s: CardActionState | null) {
  setSetting(db, stateKey(cardId), s ? JSON.stringify(s) : null);
}

type Observed = { kind: "connected"; html: string; cardIds: string[] } | { kind: "changed"; text: string } | { kind: "absent"; cardIds: string[] } | { kind: "unverifiable"; reason: string };

export interface CardActionDeps {
  db: DB;
  fetcher: PageFetcher;
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
  loginStorageState(): StorageState | null;
  cardActions?: FiCardActionClient;
}

/** One GET of the account page; says whether Fi still shows the card as connected. Never throws. */
async function observe(deps: CardActionDeps, card: CardRow, authuser: number | null): Promise<Observed> {
  const state = deps.loginStorageState();
  if (!state) return { kind: "unverifiable", reason: "尚未登录 Google" };
  try {
    const fetched = await deps.fetcher(state, loadConfig(deps.db).timeoutMinutes * 60_000, authuser ?? undefined);
    if (fetched.status !== 200) return { kind: "unverifiable", reason: `账户页返回 HTTP ${fetched.status}` };
    const parsed = parseAccountIdentity(fetched.html, fetched.finalUrl);
    if (parsed.accountId !== card.accountId) return { kind: "unverifiable", reason: "账号与绑定不符" };
    const pc = parsed.cards.find((c) => c.fiDeviceId === card.fiDeviceId);
    if (!pc) return { kind: "absent", cardIds: parsed.cards.map((c) => c.fiDeviceId) };
    if (pc.role !== "data_only") return { kind: "unverifiable", reason: "卡类型与配置不符" };
    if (pc.statusText === null) return { kind: "unverifiable", reason: "账户页没有这张卡的状态字段" };
    if (pc.statusText === CONNECTED_STATUS_TEXT) return { kind: "connected", html: fetched.html, cardIds: parsed.cards.map((c) => c.fiDeviceId) };
    if (pc.statusText === "Inactive" || pc.statusText === "Disconnected") return { kind: "changed", text: pc.statusText };
    return { kind: "unverifiable", reason: "账户页未显示可确认的断开状态" };
  } catch (err) {
    return { kind: "unverifiable", reason: err instanceof Error ? err.message : "读取失败" };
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
 * the global switch is on, the caller confirmed. Then, serialized with collection: read the account page,
 * send the request, read the page again. Success is only reported when the second read shows the card changed.
 */
export async function disconnectCard(deps: CardActionDeps, cardId: string, confirm: unknown, timeoutMs = ACTION_TIMEOUT_MS): Promise<DisconnectReply> {
  const db = deps.db;
  const find = () => listCards(db).find((c) => c.id === cardId);
  const first = find();
  if (!first) return { status: 404, body: { error: "卡不存在" } };
  if (first.role !== "data_only") return { status: 403, body: { error: "主卡不可断开" } };
  const client = deps.cardActions;
  if (!client?.available) return { status: 409, body: { error: "功能未接入" } };
  if (!cardDisconnectEnabled(db)) return { status: 409, body: { error: "断开功能未开启" } };
  if (confirm !== true) return { status: 400, body: { error: "需要确认" } };

  return deps.exclusive(async (): Promise<DisconnectReply> => {
    const card = find();
    if (!card) return { status: 404, body: { error: "卡不存在" } };
    if (card.disconnected) return { status: 200, body: { ok: true, state: "disconnected", already: true } };
    if (cardActionState(db, card.id)?.state === "unknown") return { status: 502, body: { error: "前次结果未知，请先核对 Google Fi 状态；未重复发送请求", state: "unknown" } };
    const account = listAccounts(db).find((a) => a.id === card.accountId);
    const authuser = account?.authuser ?? null;
    const record = (result: "success" | "failed" | "unknown", message: string): DisconnectReply => {
      const label = result === "success" ? "已断开" : result === "failed" ? "失败" : "结果未知";
      insertEvent(db, { kind: "card_disconnect", title: `断开副卡${label}`, detail: `${card.displayName}：${message}`, cardId: card.id });
      if (result === "success") {
        db.prepare("UPDATE cards SET disconnected = 1 WHERE id = ?").run(card.id);
        writeState(db, card.id, null);
        return { status: 200, body: { ok: true, state: "disconnected" } };
      }
      writeState(db, card.id, { state: result, message, at: now() });
      return { status: result === "failed" ? 409 : 502, body: { error: message, state: result } };
    };

    writeState(db, card.id, { state: "disconnecting", message: null, at: now() });
    const before = await observe(deps, card, authuser);
    if (before.kind !== "connected") {
      return record("failed", before.kind === "changed" ? `账户页显示“${before.text}”，不是已连接，未发送请求` : before.kind === "absent" ? "账户页里没有这张卡，未发送请求" : `无法核对当前状态（${before.reason}），未发送请求`);
    }

    let result: ActionResult;
    try {
      result = await withTimeout(client.disconnect({ cardId: card.id, fiDeviceId: card.fiDeviceId, accountId: card.accountId, authuser, displayName: card.displayName }, { html: before.html }), timeoutMs);
    } catch (err) {
      result = { outcome: "unknown", message: err instanceof ActionTimeoutError ? "请求超时，结果未知" : `执行器出错（${err instanceof Error ? err.name : "未知"}），结果未知` };
    }

    const after = await observe(deps, card, authuser);
    const note = result.message ? `（${result.message}）` : "";
    const onlyTargetRemoved = after.kind === "absent" && after.cardIds.length === before.cardIds.length - 1 && before.cardIds.filter((id) => id !== card.fiDeviceId).every((id) => after.cardIds.includes(id));
    if (after.kind === "changed" || onlyTargetRemoved) {
      const observed = after.kind === "changed" ? `账户页状态已变为“${after.text}”` : "账户页已移除此副卡，其余设备均仍存在";
      return result.outcome === "failed"
        ? record("unknown", `执行器报告失败，但${observed}${note}`)
        : record("success", observed);
    }
    if (result.outcome === "failed") return record("failed", `断开失败${note}`);
    if (after.kind === "connected") return record("unknown", `请求已发出，账户页仍显示已连接（页面数据可能有延迟）${note}`);
    return record("unknown", `请求已发出，但无法核对结果（${after.kind === "absent" ? "设备列表有其他变化" : after.reason}）${note}`);
  });
}
