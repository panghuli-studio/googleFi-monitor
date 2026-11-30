import { cardIsStale } from "./account-schedule.ts";
import { cardActionState } from "./card-actions.ts";
import { collectDefaultMetrics, Counter, Gauge, Registry } from "prom-client";
import type { DB } from "./db.ts";
import { latestSample } from "./events.ts";
import { hostingEnabled } from "./hosting.ts";
import { limitBytes, staleAfterSeconds } from "./rules.ts";
import { configReadiness, listAccounts, listCards, loadConfig, now } from "./store.ts";

const INCIDENT_TYPES = ["login", "account_mismatch", "inventory", "card_failure", "stale", "unconfigured", "not_ready", "notify_failed"] as const;
const OUTBOX_STATUSES = ["pending", "sent", "cancelled", "failed"] as const;
const RELAY_STATUSES = ["queued", "sent", "failed", "cancelled"] as const;
const ACTION_STATES = ["none", "pending", "submitted", "confirmed", "failed", "unknown"] as const;

/** Gauges are refilled from SQLite on every scrape; scraping never contacts Fi. */
export function createMetrics(db: DB) {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  const labelNames = ["card_id", "role"] as const;
  const g = (name: string, help: string) => new Gauge({ name, help, labelNames, registers: [registry] });

  const usage = g("googlefi_usage_bytes", "本账期最近有效用量（字节）");
  const limit = g("googlefi_limit_bytes", "该卡限额（字节）");
  const warning = g("googlefi_warning_ratio", "提醒阈值比例");
  const lastSuccess = g("googlefi_last_success_timestamp_seconds", "该卡最近成功采集时间");
  const success = g("googlefi_collection_success", "该卡最近一轮是否成功");
  const cycleStart = g("googlefi_cycle_start_timestamp_seconds", "当前账期起点");
  const disconnected = g("googlefi_disconnected", "已确认下线");
  const actionState = new Gauge({
    name: "googlefi_action_state",
    help: "该卡最近一次下线动作状态",
    labelNames: ["card_id", "role", "state"] as const,
    registers: [registry],
  });
  // Account-level values carry an `account` label (the last 4 characters of the account id, never the full id).
  // A gauge is registered only once some account has a value, so unknown never exports as 0.
  const accountGauge = (name: string, help: string, values: [string, number][]) => {
    registry.removeSingleMetric(name);
    if (!values.length) return;
    const gauge = new Gauge({ name, help, labelNames: ["account"] as const, registers: [registry] });
    for (const [account, value] of values) gauge.set({ account }, value);
  };

  // Plain gauges without labels: they describe the whole service, never a person or a card.
  const scalar = (name: string, help: string) => new Gauge({ name, help, registers: [registry] });
  const hosting = scalar("googlefi_hosting_enabled", "后台托管登录是否开启（1 开启）");
  const ready = scalar("googlefi_config_ready", "配置是否就绪，采集是否在运行（0 表示采集已暂停）");
  const intervalSeconds = scalar("googlefi_collection_interval_seconds", "配置的采集间隔（秒）");
  const timeoutSeconds = scalar("googlefi_collection_timeout_seconds", "配置的单次采集超时（秒）");
  const staleAfter = scalar("googlefi_stale_after_seconds", "超过这个时长没有成功采集即视为过期：2 × 间隔 + 超时（秒）");
  const outboxPending = scalar("googlefi_outbox_pending_messages", "待发送的 Telegram 通知数（含等待重试）");
  const outboxOverdue = scalar("googlefi_outbox_oldest_due_age_seconds", "已到发送时间但仍未发出的最早一条通知已等待的秒数；没有积压为 0");

  const cardGauge = (name: string, help: string) => new Gauge({ name, help, labelNames, registers: [registry] });
  const consecutiveFailures = cardGauge("googlefi_card_consecutive_failures", "该卡连续采集失败的轮数");
  const cardStale = cardGauge("googlefi_card_stale", "该卡是否已超过过期时限没有成功采集（与应用内的过期判定一致）");

  const roundsTotal = new Counter({ name: "googlefi_collection_rounds_total", help: "已结束的采集轮次数，按账号和结果", labelNames: ["account", "result"] as const, registers: [registry] });
  const durationTotal = new Counter({ name: "googlefi_collection_duration_seconds_total", help: "已结束采集轮次的累计耗时（秒）；除以轮次数得平均时延", labelNames: ["account"] as const, registers: [registry] });
  const outboxTotal = new Counter({ name: "googlefi_outbox_messages_total", help: "通知发件箱按状态统计的消息数", labelNames: ["status"] as const, registers: [registry] });
  const relayTotal = new Counter({ name: "googlefi_relay_messages_total", help: "插件中继消息按状态统计的消息数", labelNames: ["status"] as const, registers: [registry] });
  const incidentsOpen = new Gauge({ name: "googlefi_incidents_open", help: "未关闭的事件数，按事件类型", labelNames: ["type"] as const, registers: [registry] });

  const perCard = [usage, limit, warning, lastSuccess, success, cycleStart, disconnected, actionState, consecutiveFailures, cardStale];

  // Counters are rebuilt from SQLite on each scrape, so they survive restarts and also count rounds run by the `collect` CLI.
  // A row pruned from the table would look like a counter reset, which `rate()` tolerates.
  const refreshCounters = (t: number) => {
    roundsTotal.reset();
    durationTotal.reset();
    outboxTotal.reset();
    relayTotal.reset();
    const rounds = db.prepare(
      `SELECT account_id, ok, COUNT(*) AS n, SUM(finished_at - started_at) AS secs FROM rounds WHERE finished_at IS NOT NULL GROUP BY account_id, ok`,
    ).all() as { account_id: string | null; ok: number; n: number; secs: number }[];
    for (const r of rounds) {
      const account = r.account_id ? r.account_id.slice(-4) : "none";
      roundsTotal.inc({ account, result: r.ok ? "ok" : "failed" }, r.n);
      durationTotal.inc({ account }, r.secs);
    }
    for (const status of OUTBOX_STATUSES) outboxTotal.inc({ status }, 0);
    for (const r of db.prepare("SELECT status, COUNT(*) AS n FROM outbox GROUP BY status").all() as { status: string; n: number }[]) outboxTotal.inc({ status: r.status }, r.n);
    for (const status of RELAY_STATUSES) relayTotal.inc({ status }, 0);
    for (const r of db.prepare("SELECT status, COUNT(*) AS n FROM relay_messages GROUP BY status").all() as { status: string; n: number }[]) relayTotal.inc({ status: r.status }, r.n);
    const pending = db.prepare("SELECT COUNT(*) AS n, MIN(CASE WHEN next_attempt_at <= ? THEN next_attempt_at END) AS due FROM outbox WHERE status = 'pending'").get(t) as { n: number; due: number | null };
    outboxPending.set(pending.n);
    outboxOverdue.set(pending.due === null ? 0 : t - pending.due);
    incidentsOpen.reset();
    for (const type of INCIDENT_TYPES) incidentsOpen.set({ type }, 0);
    for (const r of db.prepare("SELECT type, COUNT(*) AS n FROM incidents WHERE open = 1 GROUP BY type").all() as { type: string; n: number }[]) incidentsOpen.set({ type: r.type }, r.n);
  };

  const refresh = () => {
      for (const m of perCard) m.reset();
      const t = now();
      const cfg = loadConfig(db);
      hosting.set(Number(hostingEnabled(db)));
      ready.set(Number(configReadiness(db).ready));
      intervalSeconds.set(cfg.intervalHours * 3600);
      timeoutSeconds.set(cfg.timeoutMinutes * 60);
      staleAfter.set(staleAfterSeconds(cfg.intervalHours, cfg.timeoutMinutes));
      refreshCounters(t);
      for (const card of listCards(db)) {
        const labels = { card_id: card.id, role: card.role };
        limit.set(labels, limitBytes(card));
        warning.set(labels, card.warningPercent / 100);
        disconnected.set(labels, card.disconnected ? 1 : 0);
        const action = cardActionState(db, card.id, t)?.state;
        const state = card.disconnected ? "confirmed" : action === "disconnecting" ? "submitted" : action ?? "none";
        for (const s of ACTION_STATES) actionState.set({ ...labels, state: s }, s === state ? 1 : 0);
        const st = db.prepare("SELECT last_success_at, last_ok, consecutive_failures FROM card_state WHERE card_id = ?").get(card.id) as
          | { last_success_at: number | null; last_ok: number | null; consecutive_failures: number }
          | undefined;
        consecutiveFailures.set(labels, st?.consecutive_failures ?? 0);
        if (!card.disconnected) cardStale.set(labels, Number(cardIsStale(db, card, st?.last_success_at ?? null, t)));
        if (st?.last_ok !== null && st?.last_ok !== undefined) success.set(labels, st.last_ok);
        if (st?.last_success_at) lastSuccess.set(labels, st.last_success_at);
        const s = latestSample(db, card.id);
        if (s && s.cycle_end > t) {
          usage.set(labels, s.usage_bytes);
          cycleStart.set(labels, s.cycle_start);
        }
      }
      const accounts = listAccounts(db).map((a) => ({ id: a.id, label: a.id.slice(-4), inventory: a.inventory, loginOk: a.loginOk }));
      accountGauge("googlefi_unconfigured_cards", "最近一次完整列表核验的未配置卡数", accounts.filter((a) => a.inventory).map((a) => [a.label, a.inventory!.unconfigured]));
      accountGauge("googlefi_inventory_last_success_timestamp_seconds", "最近完整列表核验时间", accounts.filter((a) => a.inventory).map((a) => [a.label, a.inventory!.lastSuccessAt]));
      accountGauge("googlefi_login_ok", "账号登录态是否有效", accounts.filter((a) => a.loginOk !== null).map((a) => [a.label, Number(a.loginOk)]));
      const lastRounds = accounts.flatMap((a) => {
        const r = db.prepare("SELECT started_at, finished_at, ok FROM rounds WHERE account_id = ? AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1").get(a.id) as { started_at: number; finished_at: number; ok: number } | undefined;
        return r ? [{ label: a.label, ...r }] : [];
      });
      accountGauge("googlefi_collection_last_round_ok", "该账号最近一轮采集是否成功", lastRounds.map((r) => [r.label, r.ok]));
      accountGauge("googlefi_collection_last_round_duration_seconds", "该账号最近一轮采集耗时（秒）", lastRounds.map((r) => [r.label, r.finished_at - r.started_at]));
      accountGauge("googlefi_collection_last_round_timestamp_seconds", "该账号最近一轮采集的结束时间", lastRounds.map((r) => [r.label, r.finished_at]));
  };

  return {
    contentType: registry.contentType,
    async render() {
      refresh();
      return registry.metrics();
    },
  };
}
