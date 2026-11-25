import { Gauge, Registry } from "prom-client";
import type { DB } from "./db.ts";
import { latestSample } from "./events.ts";
import { limitBytes } from "./rules.ts";
import { listAccounts, listCards, now } from "./store.ts";

const ACTION_STATES = ["none", "pending", "submitted", "confirmed", "failed", "unknown"] as const;

/** Gauges are refilled from SQLite on every scrape; scraping never contacts Fi. */
export function createMetrics(db: DB) {
  const registry = new Registry();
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

  const perCard = [usage, limit, warning, lastSuccess, success, cycleStart, disconnected, actionState];

  const refresh = () => {
      for (const m of perCard) m.reset();
      const t = now();
      for (const card of listCards(db)) {
        const labels = { card_id: card.id, role: card.role };
        limit.set(labels, limitBytes(card));
        warning.set(labels, card.warningPercent / 100);
        disconnected.set(labels, card.disconnected ? 1 : 0);
        for (const s of ACTION_STATES) actionState.set({ ...labels, state: s }, s === "none" ? 1 : 0);
        const st = db.prepare("SELECT last_success_at, last_ok FROM card_state WHERE card_id = ?").get(card.id) as
          | { last_success_at: number | null; last_ok: number | null }
          | undefined;
        if (st?.last_ok !== null && st?.last_ok !== undefined) success.set(labels, st.last_ok);
        if (st?.last_success_at) lastSuccess.set(labels, st.last_success_at);
        const s = latestSample(db, card.id);
        if (s && s.cycle_end > t) {
          usage.set(labels, s.usage_bytes);
          cycleStart.set(labels, s.cycle_start);
        }
      }
      const accounts = listAccounts(db).map((a) => ({ label: a.id.slice(-4), inventory: a.inventory, loginOk: a.loginOk }));
      accountGauge("googlefi_unconfigured_cards", "最近一次完整列表核验的未配置卡数", accounts.filter((a) => a.inventory).map((a) => [a.label, a.inventory!.unconfigured]));
      accountGauge("googlefi_inventory_last_success_timestamp_seconds", "最近完整列表核验时间", accounts.filter((a) => a.inventory).map((a) => [a.label, a.inventory!.lastSuccessAt]));
      accountGauge("googlefi_login_ok", "账号登录态是否有效", accounts.filter((a) => a.loginOk !== null).map((a) => [a.label, Number(a.loginOk)]));
  };

  return {
    contentType: registry.contentType,
    async render() {
      refresh();
      return registry.metrics();
    },
  };
}
