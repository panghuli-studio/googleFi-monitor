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

  const cardInfo = new Gauge({
    name: "googlefi_card_info",
    help: "Current card display name and account suffix; usage series retain their stable card identity",
    labelNames: [...labelNames, "display_name", "account"],
    registers: [registry],
  });
  const usage = g("googlefi_usage_bytes", "Latest valid usage in the current billing cycle (bytes)");
  const limit = g("googlefi_limit_bytes", "Card limit (bytes)");
  const warning = g("googlefi_warning_ratio", "Warning threshold ratio");
  const lastSuccess = g("googlefi_last_success_timestamp_seconds", "Last successful collection time for the card");
  const success = g("googlefi_collection_success", "Whether the card's last round succeeded");
  const cycleStart = g("googlefi_cycle_start_timestamp_seconds", "Start of the current billing cycle");
  const disconnected = g("googlefi_disconnected", "Confirmed disconnected");
  const actionState = new Gauge({
    name: "googlefi_action_state",
    help: "State of the card's last disconnect action",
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
  const hosting = scalar("googlefi_hosting_enabled", "Whether server-hosted login is enabled (1 = enabled)");
  const ready = scalar("googlefi_config_ready", "Whether the config is ready and collection is running (0 = collection paused)");
  const intervalSeconds = scalar("googlefi_collection_interval_seconds", "Configured collection interval (seconds)");
  const timeoutSeconds = scalar("googlefi_collection_timeout_seconds", "Configured per-round collection timeout (seconds)");
  const staleAfter = scalar("googlefi_stale_after_seconds", "Data is stale after this long without a successful collection: 2 × interval + timeout (seconds)");
  const outboxPending = scalar("googlefi_outbox_pending_messages", "Pending Telegram notifications (including those awaiting retry)");
  const outboxOverdue = scalar("googlefi_outbox_oldest_due_age_seconds", "Seconds the oldest due but unsent notification has waited; 0 when there is no backlog");

  const cardGauge = (name: string, help: string) => new Gauge({ name, help, labelNames, registers: [registry] });
  const consecutiveFailures = cardGauge("googlefi_card_consecutive_failures", "Consecutive failed collection rounds for the card");
  const cardStale = cardGauge("googlefi_card_stale", "Whether the card has gone past the stale limit without a successful collection (same rule as the app)");

  const roundsTotal = new Counter({ name: "googlefi_collection_rounds_total", help: "Finished collection rounds, by account and result", labelNames: ["account", "result"] as const, registers: [registry] });
  const durationTotal = new Counter({ name: "googlefi_collection_duration_seconds_total", help: "Total duration of finished collection rounds (seconds); divide by the round count for the average", labelNames: ["account"] as const, registers: [registry] });
  const outboxTotal = new Counter({ name: "googlefi_outbox_messages_total", help: "Notification outbox messages by status", labelNames: ["status"] as const, registers: [registry] });
  const relayTotal = new Counter({ name: "googlefi_relay_messages_total", help: "Extension relay messages by status", labelNames: ["status"] as const, registers: [registry] });
  const incidentsOpen = new Gauge({ name: "googlefi_incidents_open", help: "Open incidents, by incident type", labelNames: ["type"] as const, registers: [registry] });

  const perCard = [cardInfo, usage, limit, warning, lastSuccess, success, cycleStart, disconnected, actionState, consecutiveFailures, cardStale];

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
        cardInfo.set({ ...labels, display_name: card.displayName, account: card.accountId.slice(-4) }, 1);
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
      accountGauge("googlefi_unconfigured_cards", "Unconfigured cards found by the last full inventory check", accounts.filter((a) => a.inventory).map((a) => [a.label, a.inventory!.unconfigured]));
      accountGauge("googlefi_inventory_last_success_timestamp_seconds", "Time of the last full inventory check", accounts.filter((a) => a.inventory).map((a) => [a.label, a.inventory!.lastSuccessAt]));
      accountGauge("googlefi_login_ok", "Whether the account login state is valid", accounts.filter((a) => a.loginOk !== null).map((a) => [a.label, Number(a.loginOk)]));
      const lastRounds = accounts.flatMap((a) => {
        const r = db.prepare("SELECT started_at, finished_at, ok FROM rounds WHERE account_id = ? AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1").get(a.id) as { started_at: number; finished_at: number; ok: number } | undefined;
        return r ? [{ label: a.label, ...r }] : [];
      });
      accountGauge("googlefi_collection_last_round_ok", "Whether the account's last collection round succeeded", lastRounds.map((r) => [r.label, r.ok]));
      accountGauge("googlefi_collection_last_round_duration_seconds", "Duration of the account's last collection round (seconds)", lastRounds.map((r) => [r.label, r.finished_at - r.started_at]));
      accountGauge("googlefi_collection_last_round_timestamp_seconds", "End time of the account's last collection round", lastRounds.map((r) => [r.label, r.finished_at]));
  };

  return {
    contentType: registry.contentType,
    async render() {
      refresh();
      return registry.metrics();
    },
  };
}
