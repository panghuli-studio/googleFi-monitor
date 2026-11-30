import type { DB } from "./db.ts";
import { addNewCards, linkContactsFromNames, listIgnored } from "./cards.ts";
import { closeIncident, evaluateCard, insertEvent, isIncidentOpen, latestSample, openIncident, recordCycleStart } from "./events.ts";
import type { FetchResult } from "./fetcher.ts";
import { parseStorageState, type StorageState } from "./storage-state.ts";
import { DISCONNECTED_STATUS_TEXTS, LoginRequiredError, parseAccountHtml, StructureError, type ParsedAccount } from "./parser.ts";
import { bindAccount, currentVersion, ensureAccount, hasAccount, getSetting, listAccounts, listCards, loadConfig, now, saveConfig, setInventory, setLoginOk, setSetting, UNBOUND_ACCOUNT, type AccountRow } from "./store.ts";

/** `authuser` selects one of the Google accounts signed in to the same browser. */
export type PageFetcher = (state: StorageState, timeoutMs: number, authuser?: number) => Promise<FetchResult>;

export interface RoundResult {
  ok: boolean;
  error?: string;
  cards?: number;
}

export function loadStorageState(db: DB): StorageState | null {
  const raw = getSetting(db, "storage_state");
  return raw ? parseStorageState(raw) : null;
}

export function saveStorageState(db: DB, state: StorageState) {
  setSetting(db, "storage_state", JSON.stringify(state));
}

/** Reads and parses the account page; does not write anything. */
export async function readAccount(state: StorageState, fetcher: PageFetcher, timeoutMs: number, authuser?: number): Promise<{ parsed: ParsedAccount; fetched: FetchResult }> {
  const fetched = await fetcher(state, timeoutMs, authuser);
  if (fetched.status >= 400) throw new Error(`账户页返回 HTTP ${fetched.status}`);
  return { parsed: parseAccountHtml(fetched.html, fetched.finalUrl), fetched };
}

/** A bound member account has one logical main line; its handset ID can change. */
export function mainDeviceReplacement(db: DB, accountId: string | null, parsed: ParsedAccount) {
  if (accountId === null || accountId !== parsed.accountId) return null;
  const cards = listCards(db);
  const mains = cards.filter((c) => c.accountId === accountId && c.role === "main");
  const candidates = parsed.cards.filter((c) => c.role === "main");
  if (mains.length !== 1 || candidates.length !== 1) return null;
  const card = mains[0];
  const device = candidates[0];
  if (card.disconnected || parsed.cards.some((c) => c.fiDeviceId === card.fiDeviceId)) return null;
  if (cards.some((c) => c.fiDeviceId === device.fiDeviceId)) return null;
  return { card, device };
}

function markCardsAttempt(db: DB, accountId: string, error: string) {
  const t = now();
  for (const c of listCards(db).filter((card) => card.accountId === accountId)) {
    db.prepare(
      `INSERT INTO card_state (card_id, last_attempt_at, last_ok, last_error) VALUES (?, ?, 0, ?)
       ON CONFLICT(card_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at, last_ok = 0, last_error = excluded.last_error`,
    ).run(c.id, t, error);
  }
}

/**
 * One collection round: every account is read in turn, each in its own round row and transaction, so one
 * account failing never rolls back or blocks another. The result is ok only when all accounts were.
 */
export async function collectRound(db: DB, fetcher: PageFetcher, state = loadStorageState(db), accountIds?: readonly string[]): Promise<RoundResult> {
  if (!state) {
    const roundId = Number(db.prepare("INSERT INTO rounds (started_at) VALUES (?)").run(now()).lastInsertRowid);
    db.prepare("UPDATE rounds SET finished_at = ?, ok = 0, error = ? WHERE id = ?").run(now(), "尚未登录 Google", roundId);
    return { ok: false, error: "尚未登录 Google" };
  }
  const accounts = listAccounts(db).filter((account) => accountIds === undefined || accountIds.includes(account.id));
  if (!accounts.length && accountIds === undefined) accounts.push(ensureAccount(db));
  const results: RoundResult[] = [];
  for (const account of accounts) results.push(await collectAccount(db, fetcher, state, account));
  const failed = results.filter((r) => !r.ok);
  return { ok: failed.length === 0, error: failed.length ? failed.map((r) => r.error).join("；") : undefined, cards: results.reduce((n, r) => n + (r.cards ?? 0), 0) };
}

// In memory on purpose: a restarted process is not collecting anything.
const inFlight = new WeakMap<DB, Set<string>>();
export const isCollecting = (db: DB, accountId: string) => inFlight.get(db)?.has(accountId) ?? false;

export async function collectAccount(db: DB, fetcher: PageFetcher, state: StorageState, account: AccountRow, prefetched?: { parsed: ParsedAccount; fetched: FetchResult }): Promise<RoundResult> {
  const running = inFlight.get(db) ?? new Set<string>();
  inFlight.set(db, running.add(account.id));
  try { return await readAndStore(db, fetcher, state, account, prefetched); } finally { running.delete(account.id); }
}

/** Samples, the threshold events they produce and admin incidents are written in one transaction (outbox); sending happens elsewhere. */
async function readAndStore(db: DB, fetcher: PageFetcher, state: StorageState, account: AccountRow, prefetched?: { parsed: ParsedAccount; fetched: FetchResult }): Promise<RoundResult> {
  let accountId = account.id;
  const roundId = Number(db.prepare("INSERT INTO rounds (started_at, account_id) VALUES (?, ?)").run(now(), accountId).lastInsertRowid);
  const finish = (ok: boolean, error?: string) =>
    db.prepare("UPDATE rounds SET finished_at = ?, ok = ?, error = ? WHERE id = ?").run(now(), ok ? 1 : 0, error ?? null, roundId);

  const cfg = loadConfig(db);
  let result: { parsed: ParsedAccount; fetched: FetchResult };
  try {
    result = prefetched ?? await readAccount(state, fetcher, cfg.timeoutMinutes * 60_000, account.authuser ?? undefined);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    db.transaction(() => {
      if (err instanceof LoginRequiredError) {
        setLoginOk(db, false, accountId);
        openIncident(db, "login", accountId, `${msg}。所有卡暂停更新，请在管理页面重新登录 Google。`);
      } else if (err instanceof StructureError) {
        openIncident(db, "inventory", accountId, `${msg}。本轮没有写入任何读数。`);
      } else {
        openIncident(db, "inventory", accountId, `读取账户页失败：${msg}`);
      }
      markCardsAttempt(db, accountId, msg);
      finish(false, msg);
    })();
    return { ok: false, error: msg };
  }

  const { parsed, fetched } = result;
  const t = now();
  const outcome = db.transaction((): RoundResult => {
    saveStorageState(db, fetched.storageState);
    setLoginOk(db, true, accountId);
    closeIncident(db, "login", accountId, "账户页已能正常读取。");

    // The first successful read of an install with no identified account names it, so scanning needs no separate step.
    if (accountId === UNBOUND_ACCOUNT && !hasAccount(db, parsed.accountId)) {
      bindAccount(db, parsed.accountId);
      accountId = parsed.accountId;
    }
    const bound = accountId === UNBOUND_ACCOUNT ? null : accountId;
    if (bound && bound !== parsed.accountId) {
      openIncident(db, "account_mismatch", accountId, "读到的 Google Fi 账号与绑定的账号不同，本轮不写入任何读数。");
      markCardsAttempt(db, accountId, "账号与绑定不符");
      finish(false, "账号与绑定不符");
      return { ok: false, error: "账号与绑定不符" };
    }
    closeIncident(db, "account_mismatch", accountId, "账号与绑定一致。");
    closeIncident(db, "inventory", accountId, "完整卡列表核验成功。");

    const replacement = mainDeviceReplacement(db, bound, parsed);
    if (replacement) {
      const config = loadConfig(db);
      config.cards = config.cards.map((c) => c.id === replacement.card.id ? { ...c, fiDeviceId: replacement.device.fiDeviceId } : c);
      saveConfig(db, config, currentVersion(db), { allowIncomplete: true });
    }
    // `account` still carries the placeholder id when this read has just bound it.
    const leftover = bound ? addNewCards(db, { ...account, id: bound }, parsed.cards) : parsed.cards;
    if (bound && account.detectContacts) linkContactsFromNames(db, accountId);
    const cards = listCards(db).filter((c) => c.accountId === accountId);
    const configured = new Map(cards.map((c) => [c.fiDeviceId, c]));
    const seen = new Set(parsed.cards.map((c) => c.fiDeviceId));
    const ignored = new Set(listIgnored(db).map((c) => c.fiDeviceId));
    let unconfigured = 0;
    for (const pc of leftover) {
      if (configured.has(pc.fiDeviceId)) continue;
      unconfigured++;
      openIncident(
        db,
        "unconfigured",
        pc.fiDeviceId,
        `账号下有一张未配置的${pc.role === "main" ? "主卡" : "Data-only SIM"}「${pc.name}」，请在管理页面点“扫描卡片”后添加。`,
        { accountId },
      );
    }
    const openUnconfigured = db.prepare("SELECT scope FROM incidents WHERE type = 'unconfigured' AND open = 1 AND account_id = ?").all(accountId) as { scope: string }[];
    for (const { scope } of openUnconfigured) {
      if (configured.has(scope) || ignored.has(scope)) closeIncident(db, "unconfigured", scope, "该卡已加入配置或已忽略。");
      else if (!seen.has(scope)) closeIncident(db, "unconfigured", scope, "该卡已不在账号的卡列表中。");
    }
    setInventory(db, { lastSuccessAt: t, unconfigured }, accountId);

    const insSample = db.prepare(
      `INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, tethered_bytes, display_text, day_starts, device_daily)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const previous = db.prepare("SELECT MAX(s.cycle_start) AS cycle FROM samples s JOIN cards c ON c.id = s.card_id WHERE c.account_id = ?").get(accountId) as { cycle: number | null };
    if (previous.cycle !== null && parsed.cycleStart > previous.cycle) recordCycleStart(db, accountId, parsed.cycleStart);
    const parsedById = new Map(parsed.cards.map((c) => [c.fiDeviceId, c]));
    // Fi drops a removed device's ID and leaves an anonymous "(Removed device)" entry, so absence is only taken as
    // removal when every configured card that is gone (already removed ones included) can be matched to such an entry.
    // Main lines are excluded: a handset change also leaves such an entry, and the replacement above handles it.
    const missing = cards.filter((c) => !parsedById.has(c.fiDeviceId));
    const removedNow = new Set(missing.length <= parsed.removedDevices ? missing.filter((c) => c.role !== "main").map((c) => c.id) : []);
    const setDisconnected = db.prepare("UPDATE cards SET disconnected = ? WHERE id = ?");
    for (const card of cards) {
      const listed = parsedById.get(card.fiDeviceId);
      const listedOff = listed?.role === "data_only" && listed.statusText !== null && DISCONNECTED_STATUS_TEXTS.has(listed.statusText);
      if (card.disconnected && listed && !listedOff) {
        setDisconnected.run(0, card.id);
        card.disconnected = false;
      }
      if (!card.disconnected && (removedNow.has(card.id) || listedOff)) {
        const what = listedOff ? `在 Google Fi 中已断开（${listed?.statusText}）` : "已在 Google Fi 中移除";
        setDisconnected.run(1, card.id);
        db.prepare("UPDATE card_state SET consecutive_failures = 0 WHERE card_id = ?").run(card.id);
        closeIncident(db, "card_failure", card.id, `${card.displayName} ${what}，标记为已断开，不再采集。`);
        insertEvent(db, { kind: "card_removed", title: `${card.displayName} ${what}`, detail: "标记为已断开，不再采集", cardId: card.id });
        continue;
      }
      if (card.disconnected) continue;
      const pc = parsedById.get(card.fiDeviceId);
      if (!pc || pc.role !== card.role) {
        const reason = pc ? "卡类型与配置不符" : "完整卡列表中没有这张卡";
        const row = db
          .prepare(
            `INSERT INTO card_state (card_id, last_attempt_at, last_ok, consecutive_failures, last_error) VALUES (?, ?, 0, 1, ?)
             ON CONFLICT(card_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at, last_ok = 0,
               consecutive_failures = consecutive_failures + 1, last_error = excluded.last_error
             RETURNING consecutive_failures`,
          )
          .get(card.id, t, reason) as { consecutive_failures: number };
        if (row.consecutive_failures >= 2) {
          openIncident(db, "card_failure", card.id, `${card.displayName} 连续 ${row.consecutive_failures} 轮无法读取：${reason}。`, { accountId });
        }
        continue;
      }
      let tethered = pc.tetheredDaily ? pc.tetheredDaily.reduce((a, b) => a + b, 0) : null;
      let daily = pc.deviceDaily;
      let displayText = pc.displayText;
      if (card.role === "main") {
        db.prepare(`INSERT INTO main_device_usage (card_id, cycle_start, fi_device_id, day_starts, device_daily, tethered_bytes)
          VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(card_id, cycle_start, fi_device_id) DO UPDATE SET
          day_starts = excluded.day_starts, device_daily = excluded.device_daily, tethered_bytes = excluded.tethered_bytes`)
          .run(card.id, parsed.cycleStart, pc.fiDeviceId, JSON.stringify(pc.dayStarts), JSON.stringify(pc.deviceDaily), tethered);
        const devices = db.prepare("SELECT day_starts, device_daily, tethered_bytes FROM main_device_usage WHERE card_id = ? AND cycle_start = ?")
          .all(card.id, parsed.cycleStart) as { day_starts: string; device_daily: string; tethered_bytes: number | null }[];
        const totals = new Map<number, number>();
        for (const device of devices) {
          const days = JSON.parse(device.day_starts) as number[];
          const values = JSON.parse(device.device_daily) as number[];
          days.forEach((day, i) => totals.set(day, (totals.get(day) ?? 0) + values[i]));
        }
        daily = pc.dayStarts.map((day) => totals.get(day) ?? 0);
        tethered = devices.some((d) => d.tethered_bytes === null) ? null : devices.reduce((sum, d) => sum + d.tethered_bytes!, 0);
        // A handset's display text does not describe the logical line after replacement.
        if (devices.length > 1) displayText = null;
      }
      insSample.run(
        roundId,
        card.id,
        t,
        parsed.cycleStart,
        parsed.cycleEnd,
        daily.reduce((sum, value) => sum + value, 0),
        tethered,
        displayText,
        JSON.stringify(pc.dayStarts),
        JSON.stringify(daily),
      );
      db.prepare(
        `INSERT INTO card_state (card_id, last_success_at, last_attempt_at, last_ok, consecutive_failures, last_error) VALUES (?, ?, ?, 1, 0, NULL)
         ON CONFLICT(card_id) DO UPDATE SET last_success_at = excluded.last_success_at, last_attempt_at = excluded.last_attempt_at,
           last_ok = 1, consecutive_failures = 0, last_error = NULL`,
      ).run(card.id, t, t);
      if (isIncidentOpen(db, `card_failure:${card.id}`)) closeIncident(db, "card_failure", card.id, `${card.displayName} 已恢复采集。`);
      const sample = latestSample(db, card.id);
      if (sample) evaluateCard(db, card, sample);
    }
    finish(true);
    return { ok: true, cards: parsed.cards.length };
  })();
  return outcome;
}
