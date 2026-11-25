import type { DB } from "./db.ts";
import { closeIncident, evaluateCard, isIncidentOpen, latestSample, openIncident } from "./events.ts";
import type { FetchResult } from "./fetcher.ts";
import { parseStorageState, type StorageState } from "./storage-state.ts";
import { LoginRequiredError, parseAccountHtml, StructureError, type ParsedAccount } from "./parser.ts";
import { currentVersion, getSetting, listCards, loadConfig, now, saveConfig, setSetting } from "./store.ts";

export type PageFetcher = (state: StorageState, timeoutMs: number) => Promise<FetchResult>;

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
export async function readAccount(state: StorageState, fetcher: PageFetcher, timeoutMs: number): Promise<{ parsed: ParsedAccount; fetched: FetchResult }> {
  const fetched = await fetcher(state, timeoutMs);
  if (fetched.status >= 400) throw new Error(`账户页返回 HTTP ${fetched.status}`);
  return { parsed: parseAccountHtml(fetched.html, fetched.finalUrl), fetched };
}

/** The bound member account has one logical main line; its handset ID can change. */
export function mainDeviceReplacement(db: DB, parsed: ParsedAccount) {
  if (getSetting(db, "account_id") !== parsed.accountId) return null;
  const cards = listCards(db);
  const mains = cards.filter((c) => c.role === "main");
  const candidates = parsed.cards.filter((c) => c.role === "main");
  if (mains.length !== 1 || candidates.length !== 1) return null;
  const card = mains[0];
  const device = candidates[0];
  if (card.disconnected || parsed.cards.some((c) => c.fiDeviceId === card.fiDeviceId)) return null;
  if (cards.some((c) => c.fiDeviceId === device.fiDeviceId)) return null;
  return { card, device };
}

function markCardsAttempt(db: DB, error: string) {
  const t = now();
  for (const c of listCards(db)) {
    db.prepare(
      `INSERT INTO card_state (card_id, last_attempt_at, last_ok, last_error) VALUES (?, ?, 0, ?)
       ON CONFLICT(card_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at, last_ok = 0, last_error = excluded.last_error`,
    ).run(c.id, t, error);
  }
}

/**
 * One collection round. Samples, the threshold events they produce and admin incidents are
 * written in a single transaction (outbox); sending happens elsewhere.
 */
export async function collectRound(db: DB, fetcher: PageFetcher, state = loadStorageState(db)): Promise<RoundResult> {
  const startedAt = now();
  const roundId = Number(db.prepare("INSERT INTO rounds (started_at) VALUES (?)").run(startedAt).lastInsertRowid);
  const finish = (ok: boolean, error?: string) =>
    db.prepare("UPDATE rounds SET finished_at = ?, ok = ?, error = ? WHERE id = ?").run(now(), ok ? 1 : 0, error ?? null, roundId);

  if (!state) {
    finish(false, "尚未登录 Google");
    return { ok: false, error: "尚未登录 Google" };
  }
  const cfg = loadConfig(db);
  let result: { parsed: ParsedAccount; fetched: FetchResult };
  try {
    result = await readAccount(state, fetcher, cfg.timeoutMinutes * 60_000);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    db.transaction(() => {
      if (err instanceof LoginRequiredError) {
        setSetting(db, "login_ok", "0");
        openIncident(db, "login", "account", `${msg}。所有卡暂停更新，请在管理页面重新登录 Google。`);
      } else if (err instanceof StructureError) {
        openIncident(db, "inventory", "account", `${msg}。本轮没有写入任何读数。`);
      } else {
        openIncident(db, "inventory", "account", `读取账户页失败：${msg}`);
      }
      markCardsAttempt(db, msg);
      finish(false, msg);
    })();
    return { ok: false, error: msg };
  }

  const { parsed, fetched } = result;
  const t = now();
  const outcome = db.transaction((): RoundResult => {
    saveStorageState(db, fetched.storageState);
    setSetting(db, "login_ok", "1");
    setSetting(db, "login_checked_at", String(t));
    closeIncident(db, "login", "account", "账户页已能正常读取。");

    const bound = getSetting(db, "account_id");
    if (bound && bound !== parsed.accountId) {
      openIncident(db, "account_mismatch", "account", "读到的 Google Fi 账号与绑定的账号不同，本轮不写入任何读数。");
      markCardsAttempt(db, "账号与绑定不符");
      finish(false, "账号与绑定不符");
      return { ok: false, error: "账号与绑定不符" };
    }
    closeIncident(db, "account_mismatch", "account", "账号与绑定一致。");
    closeIncident(db, "inventory", "account", "完整卡列表核验成功。");

    const replacement = mainDeviceReplacement(db, parsed);
    if (replacement) {
      const config = loadConfig(db);
      config.cards = config.cards.map((c) => c.id === replacement.card.id ? { ...c, fiDeviceId: replacement.device.fiDeviceId } : c);
      saveConfig(db, config, currentVersion(db), { allowIncomplete: true });
    }
    const cards = listCards(db);
    const configured = new Map(cards.map((c) => [c.fiDeviceId, c]));
    const seen = new Set(parsed.cards.map((c) => c.fiDeviceId));
    let unconfigured = 0;
    for (const pc of parsed.cards) {
      if (configured.has(pc.fiDeviceId)) continue;
      unconfigured++;
      openIncident(
        db,
        "unconfigured",
        pc.fiDeviceId,
        `账号下有一张未配置的${pc.role === "main" ? "主卡" : "Data-only SIM"}「${pc.name}」，请在管理页面点“扫描卡片”后添加。`,
      );
    }
    const openUnconfigured = db.prepare("SELECT scope FROM incidents WHERE type = 'unconfigured' AND open = 1").all() as { scope: string }[];
    for (const { scope } of openUnconfigured) {
      if (configured.has(scope)) closeIncident(db, "unconfigured", scope, "该卡已加入配置。");
      else if (!seen.has(scope)) closeIncident(db, "unconfigured", scope, "该卡已不在账号的卡列表中。");
    }
    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('inventory', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run(JSON.stringify({ lastSuccessAt: t, unconfigured }));

    const insSample = db.prepare(
      `INSERT INTO samples (round_id, card_id, collected_at, cycle_start, cycle_end, usage_bytes, tethered_bytes, display_text, day_starts, device_daily)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const parsedById = new Map(parsed.cards.map((c) => [c.fiDeviceId, c]));
    for (const card of cards) {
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
          openIncident(db, "card_failure", card.id, `${card.displayName} 连续 ${row.consecutive_failures} 轮无法读取：${reason}。`);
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
