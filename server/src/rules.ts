// Two account-page totals (189,246,221 and 193,378,205) are both shown as "0.18 GB";
// only 1024^3 bytes per GB reproduces that with normal rounding (10^9 would give 0.19).
// See the usage-unit risk in docs/architecture.md.
export const BYTES_PER_GB = 1024 ** 3;

export type Level = "none" | "warning" | "action";

export interface Thresholds {
  limitGb: number;
  warningPercent: number;
}

export function limitBytes(t: Thresholds): number {
  return Math.round(t.limitGb * BYTES_PER_GB);
}

export function levelFor(usageBytes: number, t: Thresholds): Level {
  const limit = t.limitGb * BYTES_PER_GB;
  if (usageBytes >= limit) return "action";
  if (usageBytes >= (limit * t.warningPercent) / 100) return "warning";
  return "none";
}

export function percentOf(usageBytes: number, limitGb: number): number {
  return (usageBytes / (limitGb * BYTES_PER_GB)) * 100;
}

export function staleAfterSeconds(intervalHours: number, timeoutMinutes: number): number {
  return 2 * intervalHours * 3600 + timeoutMinutes * 60;
}

/** Start of the staleness clock: last success, or when the card first entered the config. */
export function isStale(lastSuccessAt: number | null, firstConfiguredAt: number, nowSec: number, intervalHours: number, timeoutMinutes: number): boolean {
  const start = lastSuccessAt ?? firstConfiguredAt;
  return nowSec - start > staleAfterSeconds(intervalHours, timeoutMinutes);
}

// Half-up on hundredths; keep in sync with web/src/lib/format-gb.ts (rules.test.ts checks both agree).
export const formatGb = (bytes: number) => (Math.round((bytes * 100) / BYTES_PER_GB) / 100).toFixed(2);

/** Day N of a cycle of `days` days; `end` is exclusive, as Fi reports it. */
export function cycleDay(start: number, end: number, t: number) {
  const days = Math.round((end - start) / 86400);
  return { day: Math.min(days, Math.max(1, Math.floor((t - start) / 86400) + 1)), days };
}
