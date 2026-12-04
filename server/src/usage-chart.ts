import { Resvg } from "@resvg/resvg-js";
import type { DB } from "./db.ts";
import { accountLabel, latestSample } from "./events.ts";
import { msg, readerOf, render, type Reader } from "./i18n.ts";
import { cycleDay, formatGb, percentOf } from "./rules.ts";
import { now, type CardRow } from "./store.ts";

// Layout of the approved mockup (docs/design/mockups/telegram/usage-chart.html), in CSS pixels; the PNG is drawn at 2x.
const WIDTH = 600;
const PAD = 26;
const TRACK = WIDTH - PAD * 2;
const ROW = 74;
const BAR_H = 16;
const SCALE = 2;
// The web progress bar's light-theme colours; a photo has no dark mode, so it always uses the light set.
const COLORS = { bg: "#ffffff", fg: "#202833", muted: "#596575", track: "#edf0f5", ok: "#1f8f4e", warn: "#d29a00", bad: "#d32f2f" };
// Debian's fonts-noto-cjk in the image; PingFang lets the same SVG render on a Mac during development.
const FONT = "'Noto Sans CJK SC', 'PingFang SC', sans-serif";
const NAME_MAX = 22;

const esc = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clip = (text: string) => ([...text].length > NAME_MAX ? `${[...text].slice(0, NAME_MAX - 1).join("")}…` : text);

interface Row { name: string; used: string | null; limit: number; percent: number | null; warning: number }
interface Group { start: number; end: number; previous: boolean; rows: Row[] }

/** Cards grouped by billing cycle (normally one), each sorted by usage, highest first; null when nothing was read yet. */
function groups(db: DB, cards: CardRow[], t: number): { groups: Group[]; collectedAt: number } | null {
  const byCycle = new Map<string, Group>();
  const unread: Row[] = [];
  let collectedAt = 0;
  for (const card of cards) {
    const s = latestSample(db, card.id);
    if (!s) {
      unread.push({ name: card.displayName, used: null, limit: card.limitGb, percent: null, warning: card.warningPercent });
      continue;
    }
    collectedAt = Math.max(collectedAt, s.collected_at);
    const key = `${s.cycle_start}:${s.cycle_end}`;
    const group = byCycle.get(key) ?? { start: s.cycle_start, end: s.cycle_end, previous: s.cycle_end <= t, rows: [] };
    group.rows.push({ name: card.displayName, used: formatGb(s.usage_bytes), limit: card.limitGb, percent: percentOf(s.usage_bytes, card.limitGb), warning: card.warningPercent });
    byCycle.set(key, group);
  }
  if (!collectedAt) return null;
  const list = [...byCycle.values()].sort((a, b) => b.end - a.end);
  for (const group of list) group.rows.sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0));
  list[0].rows.push(...unread);
  return { groups: list, collectedAt };
}

function periodText(reader: Reader, group: Group, t: number, collectedAt?: number) {
  const span = { start: { fiDate: group.start }, end: { fiDate: group.end - 1 } };
  if (group.previous) return render(reader, msg("chart.previousPeriod", span));
  const period = render(reader, msg("chart.period", { ...span, ...cycleDay(group.start, group.end, t) }));
  return collectedAt ? render(reader, msg("chart.periodCollected", { period, at: { beijingTime: collectedAt } })) : period;
}

function rowSvg(row: Row, y: number, id: number, reader: Reader) {
  const warn = Math.min(Math.max(row.warning, 0), 100);
  const value = Math.min(Math.max(row.percent ?? 0, 0), 100);
  const detail = row.used === null ? render(reader, msg("chart.noReading")) : `${row.used} / ${row.limit} GB`;
  const fill = row.percent === null ? "" : `<rect x="${PAD}" y="${y + 36}" width="${Math.max(BAR_H * 0.4, (TRACK * value) / 100).toFixed(1)}" height="${BAR_H}" rx="${BAR_H / 2}" fill="url(#g${id})"/>`;
  return `<linearGradient id="g${id}" gradientUnits="userSpaceOnUse" x1="${PAD}" y1="0" x2="${PAD + TRACK}" y2="0"><stop offset="0" stop-color="${COLORS.ok}"/><stop offset="0.4" stop-color="${COLORS.ok}"/><stop offset="${warn / 100}" stop-color="${COLORS.warn}"/><stop offset="1" stop-color="${COLORS.bad}"/></linearGradient>
<text x="${PAD}" y="${y + 24}" font-size="21" fill="${COLORS.fg}"><tspan font-weight="700">${esc(clip(row.name))}</tspan><tspan dx="10" font-size="18" fill="${COLORS.muted}">${esc(detail)}</tspan></text>
${row.percent === null ? "" : `<text x="${WIDTH - PAD}" y="${y + 24}" font-size="20" font-weight="700" text-anchor="end" fill="${COLORS.fg}">${Math.round(row.percent)}%</text>`}
<rect x="${PAD}" y="${y + 36}" width="${TRACK}" height="${BAR_H}" rx="${BAR_H / 2}" fill="${COLORS.track}"/>
${fill}
<rect x="${(PAD + (TRACK * warn) / 100 - 1).toFixed(1)}" y="${y + 32}" width="2" height="${BAR_H + 8}" rx="1" fill="${COLORS.muted}" opacity="0.55"/>`;
}

/** The chart as SVG; exported for tests, which check the text without decoding pixels. */
export function usageChartSvg(db: DB, cards: CardRow[], t = now()): string | null {
  const accounts = new Map<string, CardRow[]>();
  for (const card of cards) {
    const list = accounts.get(card.accountId) ?? [];
    list.push(card);
    accounts.set(card.accountId, list);
  }
  const sections = [...accounts].map(([accountId, list]) => ({ accountId, cards: list, data: groups(db, list, t) }));
  if (!sections.some((section) => section.data)) return null;
  const reader = readerOf(db);
  const multiple = accounts.size > 1;
  const parts: string[] = [`<text x="${PAD}" y="${PAD + 26}" font-size="26" font-weight="700" fill="${COLORS.fg}">${esc(render(reader, msg("chart.title")))}</text>`];
  let y = PAD + 58;
  const line = (text: string) => {
    parts.push(`<text x="${PAD}" y="${y}" font-size="18" fill="${COLORS.muted}">${esc(text)}</text>`);
    y += 14;
  };
  let id = 0;
  for (const section of sections) {
    if (multiple) {
      y += 18;
      parts.push(`<text x="${PAD}" y="${y}" font-size="21" font-weight="700" fill="${COLORS.fg}">${esc(render(reader, accountLabel(db, section.accountId)))}</text>`);
      y += 28;
    }
    const data = section.data;
    if (!data) {
      for (const card of section.cards) {
        parts.push(rowSvg({ name: card.displayName, used: null, limit: card.limitGb, percent: null, warning: card.warningPercent }, y, id++, reader));
        y += ROW;
      }
      continue;
    }
    const single = data.groups.length === 1;
    if (single) line(periodText(reader, data.groups[0], t, data.collectedAt));
    else line(render(reader, msg("chart.collected", { at: { beijingTime: data.collectedAt } })));
    for (const group of data.groups) {
      if (!single) {
        y += 18;
        line(periodText(reader, group, t));
      }
      for (const row of group.rows) {
        parts.push(rowSvg(row, y, id++, reader));
        y += ROW;
      }
    }
  }
  const height = y + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" font-family="${FONT}"><rect width="${WIDTH}" height="${height}" fill="${COLORS.bg}"/>${parts.join("\n")}</svg>`;
}

/** The /usage reply as a PNG, or null when none of these cards has a reading yet. */
export function usageChartPng(db: DB, cards: CardRow[], t = now()): Buffer | null {
  const svg = usageChartSvg(db, cards, t);
  if (!svg) return null;
  return new Resvg(svg, { fitTo: { mode: "zoom", value: SCALE }, font: { loadSystemFonts: true, defaultFontFamily: "Noto Sans CJK SC" } }).render().asPng();
}
