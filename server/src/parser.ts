// Parses the page data embedded in the initial HTML of https://fi.google.com/account.
// The data is an HTML-entity-escaped JSON object of nested positional arrays without
// field names; see the data source and parsing section of docs/architecture.md.

export class LoginRequiredError extends Error {
  constructor(message = "Google 登录态失效：账户页跳转到了登录页") {
    super(message);
    this.name = "LoginRequiredError";
  }
}

export class StructureError extends Error {
  constructor(message: string) {
    super(`账户页结构无法识别：${message}`);
    this.name = "StructureError";
  }
}

export type Role = "main" | "data_only";

export interface ParsedCard {
  simId?: string;
  fiDeviceId: string;
  name: string;
  role: Role;
  statusText: string | null;
  dayStarts: number[];
  deviceDaily: number[];
  tetheredDaily: number[] | null;
  usageBytes: number;
  displayText: string | null;
}

export interface ParsedAccountDaily {
  dayStarts: number[];
  allDevices: number[];
  tethered: number[] | null;
}

export interface ParsedAccount {
  accountId: string;
  cycleStart: number;
  cycleEnd: number;
  cards: ParsedCard[];
  accountDaily: ParsedAccountDaily | null;
  /** Entries the "Devices" section keeps for devices removed from the account; they carry no device ID. */
  removedDevices: number;
}

/** Status texts under a data-only SIM that mean Fi no longer serves it. */
export const DISCONNECTED_STATUS_TEXTS: ReadonlySet<string> = new Set(["Inactive", "Disconnected"]);

type Node = unknown;

const DAY = 86400;

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|quot|amp|lt|gt|apos|#39);/gi, (_m, e: string) => {
    const k = e.toLowerCase();
    if (k === "quot") return '"';
    if (k === "amp") return "&";
    if (k === "lt") return "<";
    if (k === "gt") return ">";
    if (k === "apos" || k === "#39") return "'";
    if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16));
    return String.fromCodePoint(parseInt(k.slice(1), 10));
  });
}

export function looksLikeLoginPage(finalUrl: string, html: string): boolean {
  if (/^https:\/\/accounts\.google\.com\//.test(finalUrl)) return true;
  return !html.includes('data-d="') && /<form[^>]+(signin|ServiceLogin)/i.test(html);
}

export function extractPageData(html: string): Record<string, Node> {
  const m = html.match(/<span class="YW2M1e" data-d="([^"]*)"/);
  if (!m) throw new StructureError("找不到页面数据节点（YW2M1e data-d）");
  try {
    return JSON.parse(decodeEntities(m[1])) as Record<string, Node>;
  } catch {
    throw new StructureError("页面数据不是合法 JSON");
  }
}

function* walk(node: Node): Generator<Node[]> {
  if (!Array.isArray(node)) {
    if (node && typeof node === "object") for (const v of Object.values(node)) yield* walk(v);
    return;
  }
  yield node;
  for (const child of node) yield* walk(child);
}

function at(node: Node, ...path: number[]): Node {
  let cur = node;
  for (const i of path) {
    if (!Array.isArray(cur)) return undefined;
    cur = cur[i];
  }
  return cur;
}

const str = (v: Node): string | undefined => (typeof v === "string" ? v : undefined);
const isLabel = (v: Node, text: string) => Array.isArray(v) && v.length === 2 && v[1] === text;
const isNumArray = (v: Node): v is number[] =>
  Array.isArray(v) && v.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0);

interface ListEntry {
  fiDeviceId: string;
  name: string;
  subText: string | null;
  accountId: string | null;
}

// Entry shape: [null, [null, [[null, [loc, [null, name]]], [[null, [loc, [null, subtitle]]]]], [… 26: [id]], null, null, [null, typeCode, _, accountId]]]
function parseListEntries(root: Node): ListEntry[] {
  for (const arr of walk(root)) {
    const entries: ListEntry[] = [];
    for (const e of arr) {
      const id = str(at(e, 1, 2, 26, 0));
      const name = str(at(e, 1, 1, 0, 1, 1, 1));
      if (!id || name === undefined) continue;
      entries.push({
        fiDeviceId: id,
        name,
        subText: str(at(e, 1, 1, 1, 0, 1, 1, 1)) ?? null,
        accountId: str(at(e, 1, 5, 3)) ?? null,
      });
    }
    if (entries.some((x) => x.fiDeviceId.startsWith("device-"))) return entries;
  }
  throw new StructureError("找不到设备与订阅列表");
}

// The list above omits devices removed from the account. The page's "Devices" section wraps the same entry shape as
// [_, _, _, entry] and keeps one per removed device, labelled "(Removed device)" and without an ID (live page, 2026-12-01).
function countRemovedDevices(root: Node): number {
  for (const arr of walk(root)) {
    if (!arr.some((e) => str(at(e, 3, 2, 26, 0))?.startsWith("device-"))) continue;
    return arr.filter((e) => str(at(e, 3, 1, 0, 1, 1, 1)) === "(Removed device)" && at(e, 3, 2, 26, 0) === undefined).length;
  }
  return 0;
}

// Detail map entry: ["device-…", [["en_US", "Device details"], …]]
function parseDetails(root: Node): Map<string, Node> {
  const details = new Map<string, Node>();
  for (const arr of walk(root)) {
    if (arr.length === 2 && typeof arr[0] === "string" && isLabel(at(arr, 1, 0), "Device details")) {
      details.set(arr[0], arr[1]);
    }
  }
  return details;
}

interface DailySeries {
  dayStarts: number[];
  series: Map<string, number[]>;
}

// Chart node: [["en_US", "Daily"], null, [[null, dayStarts[], [[null, idx, [loc, label], values[], …], …], …]]]
function findDaily(node: Node): DailySeries | null {
  for (const arr of walk(node)) {
    if (!isLabel(arr[0], "Daily")) continue;
    const body = at(arr, 2, 0);
    const dayStarts = at(body, 1);
    const seriesList = at(body, 2);
    if (!isNumArray(dayStarts) || !Array.isArray(seriesList)) {
      throw new StructureError("Daily 序列缺少时间戳或用量数组");
    }
    const series = new Map<string, number[]>();
    for (const s of seriesList) {
      const label = str(at(s, 2, 1));
      const values = at(s, 3);
      if (!label || !isNumArray(values) || values.length !== dayStarts.length) {
        throw new StructureError("Daily 用量数组与时间戳长度不一致或含非数字");
      }
      series.set(label, values);
    }
    return { dayStarts, series };
  }
  return null;
}

// Summary entry: [null, null, null, [loc, label], …, [null, null, [null, [loc, [null, "<span>0.18 GB</span>"]]]]]
function findDisplayText(node: Node, label: string): string | null {
  for (const arr of walk(node)) {
    if (arr[0] === null && isLabel(arr[3], label)) {
      const html = str(at(arr, 8, 2, 1, 1, 1));
      if (html) return htmlToText(html);
    }
  }
  return null;
}

// One pass of tag stripping leaves markup from nested input such as "<<b>script>". Strip until
// nothing changes, then drop any lone angle bracket: the display text is a short usage figure.
export function htmlToText(html: string): string {
  let text = html;
  for (let prev = ""; prev !== text; ) {
    prev = text;
    text = text.replace(/<[^>]*>/g, "");
  }
  return text.replace(/[<>]/g, "").replace(/\u00a0/g, " ").trim();
}

function containsText(node: Node, text: string): boolean {
  for (const arr of walk(node)) if (arr.some((x) => typeof x === "string" && x === text)) return true;
  return false;
}

function findCycleEnd(root: Node): number {
  for (const arr of walk(root)) {
    const text = str(at(arr, 0, 1, 1, 1));
    if (text && text.startsWith("Cycle ends") && typeof arr[1] === "string" && /^\d{10}$/.test(arr[1])) {
      return Number(arr[1]);
    }
  }
  throw new StructureError("找不到账期终点（Cycle ends）");
}

interface DeviceUsageRecord {
  cycleStart: number;
  cycleEnd: number;
  dayStarts: number[];
  deviceDaily: number[];
}

function mergeCountryUsage(rows: Node[][]): Node[][] | null {
  const groups = new Map<string, Map<string, Node[]>>();
  for (const row of rows) {
    const country = row[4] ?? "";
    if (typeof country !== "string" || (country !== "" && !/^[A-Z]{2}$/.test(country))) return null;
    const values = row[20], total = at(row, 2, 1);
    if (!isNumArray(values) || typeof total !== "number" || sum(values) !== total) return null;
    const key = JSON.stringify([row[6], row[10]]);
    const countries = groups.get(key) ?? new Map<string, Node[]>();
    const previous = countries.get(country);
    if (previous && (previous[11] !== row[11] || JSON.stringify(previous[20]) !== JSON.stringify(values))) return null;
    countries.set(country, row);
    groups.set(key, countries);
  }
  const merged: Node[][] = [];
  for (const countries of groups.values()) {
    // An unclassified total may overlap country components; never add the two sources together.
    if (countries.size > 1 && countries.has("")) return null;
    const parts = [...countries.values()];
    if (parts.some((row) => row[11] !== parts[0][11])) return null;
    const daily = Array.from({ length: Math.max(...parts.map((row) => (row[20] as number[]).length)) },
      (_, i) => parts.reduce((total, row) => total + ((row[20] as number[])[i] ?? 0), 0));
    const row = [...parts[0]];
    row[2] = [null, sum(daily)];
    row[20] = daily;
    merged.push(row);
  }
  return merged;
}

function historicalUsageMatches(rows: Node[][], display: string | null, cycleStart: number): boolean {
  const shown = display?.match(/^(\d+(?:\.\d{1,6})?)\s*(GB|MB|KB|B)$/);
  if (!shown || !rows.length) return false;
  const merged = mergeCountryUsage(rows);
  if (!merged) return false;
  const periods = new Map<string, { start: number; end: number; total: number; values: string }>();
  for (const row of rows) {
    const start = row[10] as number, end = row[11] as number;
    const values = row[20], total = at(row, 2, 1);
    if (end > cycleStart || !isNumArray(values) || values.length < 27 || values.length > 32
      || typeof total !== "number" || sum(values) !== total) return false;
    const midnight = Temporal.Instant.fromEpochMilliseconds(start * 1000).toZonedDateTimeISO("America/Los_Angeles");
    if (midnight.hour !== 0 || midnight.minute !== 0 || midnight.second !== 0
      || midnight.add({ days: values.length }).epochMilliseconds / 1000 !== end) return false;
  }
  for (const row of merged) {
    const start = row[10] as number, end = row[11] as number;
    const values = row[20] as number[], total = at(row, 2, 1) as number;
    const key = `${start}/${end}`, encoded = JSON.stringify(values);
    const prior = periods.get(key);
    if (prior && prior.values !== encoded) return false;
    periods.set(key, { start, end, total, values: encoded });
  }
  const ordered = [...periods.values()].sort((a, b) => a.start - b.start);
  if (ordered.some((period, i) => i > 0 && ordered[i - 1].end > period.start)) return false;
  const total = ordered.reduce((sum, period) => sum + period.total, 0);
  const divisor = 1024 ** ["B", "KB", "MB", "GB"].indexOf(shown[2]);
  const decimals = shown[1].split(".")[1]?.length ?? 0;
  return Number((total / divisor).toFixed(decimals)) === Number(shown[1]);
}

function parseUsageRecords(root: Record<string, Node>, accountId: string, deviceIds: string[], details: Map<string, Node>): Map<string, DeviceUsageRecord> | null {
  const records = new Map<string, DeviceUsageRecord>();
  const candidates: Node[][] = [];
  // Later block-4 sections contain separate billing components and signed adjustments.
  const hasDeviceSummaries = Object.hasOwn(root, "4");
  const summary = at(root["4"], 1, 0);
  const copies = at(summary, 1);
  const sources = [at(summary, 0, 31, 3), ...(Array.isArray(copies) ? copies.map((copy) => at(copy, 1, 31, 3)) : [])];
  for (const arr of walk(hasDeviceSummaries ? sources : root)) {
    if (arr[0] !== 1 || typeof arr[6] !== "string" || !deviceIds.includes(`device-${arr[6]}`)) continue;
    if (arr[5] !== accountId) throw new StructureError("原始用量记录的账号与设备列表不一致");
    const start = arr[10];
    const end = arr[11];
    if (typeof start !== "number" || typeof end !== "number" || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start <= 0 || end <= start || end > 9999999999) {
      throw new StructureError("原始用量记录的账期边界不正确");
    }
    candidates.push(arr);
  }
  if (!candidates.length) {
    if (hasDeviceSummaries) throw new StructureError("设备合计用量来源没有可核对记录");
    return null;
  }
  // The page keeps historical records alongside this cycle; never combine their usage.
  const latestStart = Math.max(...candidates.map((arr) => arr[10] as number));
  const currentRows = candidates.filter((arr) => arr[10] === latestStart);
  // Validate every component before merging so a longer prefix cannot conceal invalid days.
  for (const arr of currentRows) {
    const start = arr[10] as number;
    const end = arr[11] as number;
    const values = arr[20];
    const total = at(arr, 2, 1);
    if (!isNumArray(values) || values.length < 1 || values.length > 32
      || typeof total !== "number" || sum(values) !== total) {
      throw new StructureError("原始用量记录的账期、每日数组或总量不一致");
    }
    const midnight = Temporal.Instant.fromEpochMilliseconds(start * 1000).toZonedDateTimeISO("America/Los_Angeles");
    const cycleDays = [27, 28, 29, 30, 31, 32].find((days) => midnight.add({ days }).epochMilliseconds / 1000 === end);
    if (midnight.hour !== 0 || midnight.minute !== 0 || midnight.second !== 0
      || cycleDays === undefined || values.length > cycleDays) {
      throw new StructureError("原始每日用量的天数与太平洋时间账期边界不一致");
    }
  }
  const merged = mergeCountryUsage(currentRows);
  if (!merged) throw new StructureError("同一设备存在冲突的原始用量记录");
  for (const arr of merged) {
    const start = arr[10] as number, end = arr[11] as number, values = arr[20] as number[];
    const midnight = Temporal.Instant.fromEpochMilliseconds(start * 1000).toZonedDateTimeISO("America/Los_Angeles");
    const dayStarts = values.map((_, i) => midnight.add({ days: i }).epochMilliseconds / 1000);
    records.set(`device-${arr[6]}`, { cycleStart: start, cycleEnd: end, dayStarts, deviceDaily: values });
  }
  if (records.size === 0) return null;
  if (new Set([...records.values()].map((r) => `${r.cycleStart}/${r.cycleEnd}`)).size !== 1) {
    throw new StructureError("各卡原始用量记录的账期不一致");
  }
  // Fi's displayed total can span cycles. A fully explained historical total is not current usage.
  const current = records.values().next().value!;
  for (const id of deviceIds) {
    if (records.has(id)) continue;
    const history = candidates.filter((row) => `device-${row[6]}` === id && (row[10] as number) < latestStart);
    if (historicalUsageMatches(history, findDisplayText(details.get(id), "Device"), latestStart)) {
      records.set(id, { cycleStart: current.cycleStart, cycleEnd: current.cycleEnd,
        dayStarts: current.dayStarts, deviceDaily: current.dayStarts.map(() => 0) });
    }
  }
  return records;
}

function checkDayStarts(dayStarts: number[]) {
  if (dayStarts.length === 0) throw new StructureError("Daily 时间戳为空");
  for (let i = 1; i < dayStarts.length; i++) {
    const gap = dayStarts[i] - dayStarts[i - 1];
    // Daylight saving changes shift local midnight by an hour.
    if (gap !== DAY && gap !== DAY - 3600 && gap !== DAY + 3600) {
      throw new StructureError(`Daily 时间戳间隔异常（${gap} 秒）`);
    }
  }
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * The signed-in Google account's email, used only to tell accounts apart when adding one. Google pages carry it in
 * WIZ_global_data (`oPEP7c`) and in the account button's label; returns null when neither is present.
 */
export function parseAccountEmail(html: string): string | null {
  const email = /"oPEP7c":"([^"\\]+@[^"\\]+)"/.exec(html)?.[1]
    ?? /aria-label="Google Account:[^"]*?\(\s*([^\s()"]+@[^\s()"]+)\s*\)"/.exec(html)?.[1];
  return email ?? null;
}

export function parseAccountIdentity(html: string, finalUrl = "https://fi.google.com/account"): { accountId: string; cards: Pick<ParsedCard, "fiDeviceId" | "name" | "role" | "statusText">[] } {
  if (looksLikeLoginPage(finalUrl, html)) throw new LoginRequiredError();
  const data = extractPageData(html);
  const entries = parseListEntries(data).filter((e) => e.fiDeviceId.startsWith("device-"));
  const ids = new Set(entries.map((e) => e.accountId));
  if (ids.size !== 1 || ids.has(null)) throw new StructureError("设备列表中的账号标识缺失或不一致");
  const details = parseDetails(data);
  return {
    accountId: [...ids][0] as string,
    cards: entries.map((entry) => {
      const detail = details.get(entry.fiDeviceId);
      if (!detail) throw new StructureError("设备详情缺失");
      const role: Role = containsText(detail, "Data-only SIM") ? "data_only" : "main";
      return { fiDeviceId: entry.fiDeviceId, name: entry.name, role, statusText: role === "data_only" ? entry.subText : null };
    }),
  };
}

// Fi can keep a device's list ID while filing its usage under another device record (seen on the live page,
// 2026-12-01, for a data-only SIM whose own ID had no record). The device's details then name that record at
// [1][1][0][2][3][1]; it is used only when the device has no record of its own and no listed device owns it.
function withReferencedRecords(root: Record<string, Node>, accountId: string, ownIds: string[], details: Map<string, Node>) {
  const refs = new Map<string, string>();
  const byRecord = new Map(details);
  const ambiguous = new Set<string>();
  for (const id of ownIds) {
    const ref = str(at(details.get(id), 1, 1, 0, 2, 3, 1));
    if (!ref || ownIds.includes(`device-${ref}`)) continue;
    const key = `device-${ref}`;
    if (byRecord.has(key)) ambiguous.add(key);
    refs.set(id, key);
    byRecord.set(key, details.get(id));
  }
  const records = parseUsageRecords(root, accountId, [...ownIds, ...refs.values()], byRecord);
  if (!records) return null;
  for (const [id, ref] of refs) {
    const record = records.get(ref);
    if (record && !records.has(id)) {
      if (ambiguous.has(ref)) throw new StructureError("设备用量引用不唯一");
      records.set(id, record);
    }
  }
  return records;
}

function simIdsForAccount(data: Record<string, Node>, accountId: string) {
  const members = at(data["3"], 4);
  const devices = Array.isArray(members) ? at(members.find((member) => at(member, 0) === accountId), 13) : null;
  const ids = new Map<string, string>();
  for (const device of Array.isArray(devices) ? devices : []) {
    const ref = str(at(device, 0));
    const sim = str(at(device, 2, 13));
    if (ref && sim && /^89\d{30}$/.test(sim)) ids.set(ref, sim);
  }
  return ids;
}

export function parseAccountHtml(html: string, finalUrl = "https://fi.google.com/account"): ParsedAccount {
  if (looksLikeLoginPage(finalUrl, html)) throw new LoginRequiredError();
  const data = extractPageData(html);

  const entries = parseListEntries(data);
  const removedDevices = countRemovedDevices(data);
  const deviceEntries = entries.filter((e) => e.fiDeviceId.startsWith("device-"));
  const accountIds = new Set(deviceEntries.map((e) => e.accountId));
  if (accountIds.size !== 1 || accountIds.has(null)) throw new StructureError("设备列表中的账号标识缺失或不一致");
  const accountId = [...accountIds][0] as string;

  const details = parseDetails(data);
  const ownIds = deviceEntries.map((e) => e.fiDeviceId);
  const usageRecords = withReferencedRecords(data, accountId, ownIds, details);
  const firstRecord = usageRecords?.values().next().value;
  const cycleEnd = firstRecord ? firstRecord.cycleEnd : findCycleEnd(data);

  const simIds = simIdsForAccount(data, accountId);
  const cards: ParsedCard[] = deviceEntries.map((e) => {
    const detail = details.get(e.fiDeviceId);
    if (!detail) throw new StructureError(`卡 ${e.fiDeviceId} 没有详情数据`);
    const ref = str(at(detail, 1, 1, 0, 2, 3, 1)) ?? e.fiDeviceId.slice(7);
    const rosterId = simIds.get(ref);
    const labelId = str(at(detail, 1, 1, 1, 1, 0, 0, 4, 1, 1, 0, 1, 1, 1))?.match(/^SIM ID: (89\d{30})$/)?.[1];
    if (rosterId && labelId && rosterId !== labelId) throw new StructureError("设备列表与详情中的 SIM ID 不一致");
    const record = usageRecords?.get(e.fiDeviceId);
    const displayText = findDisplayText(detail, "Device");
    let daily: DailySeries | null;
    if (usageRecords && firstRecord) {
      // Fi omits unused SIM records; require an explicit zero display and an independently verified cycle.
      if (!record && !/^0(?:\.0+)?\s*(?:GB|MB|KB|B)$/.test(displayText ?? "")) {
        throw new StructureError("卡片缺少原始用量记录，且详情未明确显示零用量");
      }
      daily = {
        dayStarts: record?.dayStarts ?? firstRecord.dayStarts,
        series: new Map([["Device", record?.deviceDaily ?? firstRecord.dayStarts.map(() => 0)]]),
      };
    } else {
      daily = findDaily(detail);
    }
    if (!daily) throw new StructureError(`卡 ${e.fiDeviceId} 没有 Daily 序列`);
    checkDayStarts(daily.dayStarts);
    const device = daily.series.get("Device");
    if (!device) throw new StructureError(`卡 ${e.fiDeviceId} 的 Daily 序列缺少 Device`);
    const role: Role = containsText(detail, "Data-only SIM") ? "data_only" : "main";
    return {
      simId: labelId ?? rosterId,
      fiDeviceId: e.fiDeviceId,
      name: e.name,
      role,
      statusText: role === "data_only" ? e.subText : null,
      dayStarts: daily.dayStarts,
      deviceDaily: device,
      tetheredDaily: daily.series.get("Tethered devices") ?? null,
      usageBytes: sum(device),
      displayText,
    };
  });

  const starts = new Set(cards.map((c) => c.dayStarts[0]));
  if (starts.size !== 1) throw new StructureError("各卡 Daily 序列的起点不一致，无法确定账期起点");
  const cycleStart = cards[0].dayStarts[0];
  const length = (cycleEnd - cycleStart) / DAY;
  if (length < 27 || length > 32) throw new StructureError(`账期长度异常（${length.toFixed(2)} 天）`);

  let accountDaily: ParsedAccountDaily | null = null;
  for (const arr of usageRecords ? [] : walk(data)) {
    if (!isLabel(arr[1], "Your daily activity")) continue;
    const d = findDaily(arr);
    const all = d?.series.get("All devices");
    if (d && all) accountDaily = { dayStarts: d.dayStarts, allDevices: all, tethered: d.series.get("Tethered devices") ?? null };
    break;
  }

  return { accountId, cycleStart, cycleEnd, cards, accountDaily, removedDevices };
}
