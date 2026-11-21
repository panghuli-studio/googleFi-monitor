import { Gauge, Registry } from "prom-client";
import type { DB } from "./db.ts";
import { latestSample } from "./events.ts";
import { limitBytes } from "./rules.ts";
import { getSetting, listCards, now } from "./store.ts";

const ACTION_STATES = ["none", "pending", "submitted", "confirmed", "failed", "unknown"] as const;

/** Gauges are refilled from SQLite on every scrape; scraping never contacts Fi. */
export function createMetrics(db: DB) {
  const registry = new Registry();
  const labelNames = ["card_id", "role"] as const;
  const g = (name: string, help: string) => new Gauge({ name, help, labelNames, registers: [registry] });

  const usage = g("googlefi_usage_bytes", "本账期最近有效用量（字节）");
  const limit = g("googlefi_limit_bytes", "该卡限额（字节）");
  const warning = g("googlefi_warning_ratio", "提醒阈值比例");
  const action = g("googlefi_action_ratio", "处理阈值比例");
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
  // Unlabelled prom-client gauges always export 0 after reset, so these are registered only once known.
  const optionalGauge = (name: string, help: string, value: number | null) => {
    registry.removeSingleMetric(name);
    if (value !== null) new Gauge({ name, help, registers: [registry] }).set(value);
  };

  const perCard = [usage, limit, warning, action, lastSuccess, success, cycleStart, disconnected, actionState];

  const refresh = () => {
      for (const m of perCard) m.reset();
      const t = now();
      for (const card of listCards(db)) {
        const labels = { card_id: card.id, role: card.role };
        limit.set(labels, limitBytes(card));
        warning.set(labels, card.warningPercent / 100);
        action.set(labels, card.actionPercent / 100);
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
      const inv = getSetting(db, "inventory");
      const v = inv ? (JSON.parse(inv) as { lastSuccessAt: number; unconfigured: number }) : null;
      optionalGauge("googlefi_unconfigured_cards", "最近一次完整列表核验的未配置卡数", v?.unconfigured ?? null);
      optionalGauge("googlefi_inventory_last_success_timestamp_seconds", "最近完整列表核验时间", v?.lastSuccessAt ?? null);
      const login = getSetting(db, "login_ok");
      optionalGauge("googlefi_login_ok", "账号登录态是否有效", login === null ? null : Number(login));
  };

  return {
    contentType: registry.contentType,
    async render() {
      refresh();
      return registry.metrics();
    },
  };
}
