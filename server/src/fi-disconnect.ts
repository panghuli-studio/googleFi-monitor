import { extractPageData, parseAccountIdentity } from "./parser.ts";
import { msg } from "./i18n.ts";
import type { ActionResult, DisconnectTarget } from "./card-actions.ts";

export interface FiDisconnectRequest {
  url: string;
  body: string;
  pageToken: string;
}

function* arrays(value: unknown): Generator<unknown[]> {
  if (Array.isArray(value)) {
    yield value;
    for (const item of value) yield* arrays(item);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) yield* arrays(item);
  }
}

function at(value: unknown, ...path: number[]): unknown {
  for (const index of path) {
    if (!Array.isArray(value)) return undefined;
    value = value[index];
  }
  return value;
}

export function prepareFiDisconnect(html: string, target: DisconnectTarget): FiDisconnectRequest {
  const parsed = parseAccountIdentity(html, "https://fi.google.com/account");
  const card = parsed.cards.find((c) => c.fiDeviceId === target.fiDeviceId);
  if (parsed.accountId !== target.accountId || !card || card.role !== "data_only" || card.statusText !== "Active") throw new Error("Cannot verify that the data-only card is connected");
  const data = extractPageData(html);
  const rpcAccount = at(data["3"], 8, 1, 1);
  if (typeof rpcAccount !== "string" || !rpcAccount) throw new Error("Account page lacks the account selector for the disconnect request");
  const details = [...arrays(data)].filter((node) => node.length === 2 && node[0] === target.fiDeviceId && at(node, 1, 0, 1) === "Device details");
  if (details.length !== 1) throw new Error("Cannot uniquely identify the data-only card details");
  const controls = [...arrays(details[0][1])].filter((node) => at(node, 0, 1) === "Disconnect from Fi network");
  if (controls.length !== 1) throw new Error("Cannot uniquely identify the data-only card disconnect control");
  const confirmations = [...arrays(controls[0])].filter((node) => at(node, 0, 1) === "Yes, disconnect");
  const action = confirmations.length === 1 ? at(confirmations[0], 10, 4, 0) : undefined;
  const encodedToken = html.match(/"NF1pM"\s*:\s*("(?:\\.|[^"\\])*")/)?.[1];
  const pageToken: unknown = encodedToken ? JSON.parse(encodedToken) : null;
  const encodedXsrf = html.match(/"SNlM0e"\s*:\s*("(?:\\.|[^"\\])*")/)?.[1];
  const xsrf: unknown = encodedXsrf ? JSON.parse(encodedXsrf) : null;
  if (typeof action !== "string" || !action || typeof pageToken !== "string" || !pageToken || typeof xsrf !== "string" || !xsrf) throw new Error("Account page has no verifiable disconnect credentials");
  if (target.authuser !== null && (!Number.isInteger(target.authuser) || target.authuser < 0 || target.authuser > 99)) throw new Error("Invalid Google account index");
  const url = new URL("https://fi.google.com/xhr/c5eExd");
  // Fi's RPC selector differs from the account identity stored against the devices.
  url.searchParams.set("id", rpcAccount);
  url.searchParams.set("pli", "1");
  if (target.authuser !== null) url.searchParams.set("authuser", String(target.authuser));
  url.searchParams.set("xtdc2", xsrf);
  url.searchParams.set("rt", "r");
  return { url: url.href, body: JSON.stringify([null, null, action]), pageToken };
}

export type FiDisconnectTransport = (request: FiDisconnectRequest, target: DisconnectTarget) => Promise<{ status: number }>;

export class RealFiClient {
  readonly available = true;
  private readonly send: FiDisconnectTransport;

  constructor(send: FiDisconnectTransport) { this.send = send; }

  async disconnect(target: DisconnectTarget, page: { html: string }): Promise<ActionResult> {
    let request: FiDisconnectRequest;
    try { request = prepareFiDisconnect(page.html, target); }
    catch { return { outcome: "failed", message: msg("disconnect.credentials") }; }
    try {
      const { status } = await this.send(request, target);
      if ([400, 401, 403, 404].includes(status)) return { outcome: "failed", message: msg("disconnect.rejected", { status }) };
      return { outcome: "unknown", message: msg("disconnect.checkStatus", { status }) };
    } catch { return { outcome: "unknown", message: msg("disconnect.unconfirmed") }; }
  }
}
