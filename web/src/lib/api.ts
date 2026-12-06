import i18next from "i18next"
import useSWR from "swr"

export type Role = "main" | "data_only"
export type CardStatus = "ok" | "warning" | "action" | "disconnected" | "unavailable" | "no_data"

export interface CardConfig {
  id: string
  accountId: string
  fiDeviceId: string
  displayName: string
  role: Role
  limitGb: number
  monthlyFeeCents?: number | null
  warningPercent: number
  autoDisconnect: boolean
  alertsEnabled: boolean
  contact: string | null
}

export interface CardView extends CardConfig {
  nextCyclePayment?: { cycleStart: number; received: boolean } | null
  action?: { state: "disconnecting" | "failed" | "unknown"; message: string | null; at: number } | null
  firstConfiguredAt: number
  disconnected: boolean
  usageBytes: number | null
  usageGb: number | null
  percent: number | null
  displayText: string | null
  sampleFromPreviousCycle: boolean
  status: CardStatus
  stale: boolean
  lastSuccessAt: number | null
  lastError: string | null
  statusReason: string | null
}

export interface Contact {
  key: string
  name: string
}

export interface ContactView extends Contact {
  wechat?: string | null
  connected: boolean
  connectedAt: number | null
  telegramUsername: string | null
  telegramSource: "verified" | "manual" | "name" | null
  isMain: boolean
  cardIds: string[]
  invitePending: boolean
  inviteExpiresAt: number | null
}

export interface Invite {
  contactKey: string
  link: string
  expiresAt: number
}

export interface Incident {
  key: string
  type: string
  scope: string
  openedAt: number
  detail: string
  title: string
}

export interface BusinessConfig {
  adminContacts: string[]
  intervalHours: number
  timeoutMinutes: number
  contacts: Contact[]
  cards: CardConfig[]
}

export interface AccountView {
  collecting?: boolean
  nextCollectAt?: number | null
  id: string
  authuser: number | null
  name: string | null
  loginOk: boolean | null
  autoScan: boolean
  detectContacts: boolean
  openLogin: boolean
  planGb: number | null
  collectIntervalMinutes: number | null
  cardIds: string[]
  cycle: { start: number; end: number } | null
  daily: Record<string, number | string>[]
  lastSuccessAt: number | null
}

export interface IgnoredCard {
  fiDeviceId: string
  accountId: string
  name: string
  role: Role
  ignoredAt: number
}

export interface AppState {
  environment?: { environment: "test" | "production"; label: string }

  hosting?: import("../../../server/src/hosting-protocol").BrowserHostingState

  now: number
  configVersion: number
  readiness: { ready: boolean; missing: string[] }
  accounts: AccountView[]
  ignored: IgnoredCard[]
  account: { id: string | null; loginStored: boolean; loginOk: boolean | null }
  telegram: { transport?: "direct"; enabled: boolean; notify: boolean; configured: boolean; last4: string | null; botUsername: string | null; relayUrl?: string | null; cleanupWarning?: string | null; error: string | null }
  autoDisconnect: { available: boolean; enabled: boolean }
  cardControl: { available: boolean }
  intervalHours: number
  timeoutMinutes: number
  adminContacts: string[]
  contacts: ContactView[]
  cycle: { start: number; end: number } | null
  lastRound: { started_at: number; finished_at: number | null; ok: number; error: string | null } | null
  lastSuccessAt: number | null
  pendingNotifications: number
  incidents: Incident[]
  cards: CardView[]
  daily: Record<string, number | string>[]
  loginSession: { active: boolean; startedAt?: number }
  locale: import("../../../server/src/locale").Locale
  /** IANA zone Telegram messages show collection times in; absent from servers older than the time zone route. */
  timeZone?: string
}

export interface EventRow {
  id: number
  createdAt: number
  kind: string
  cardId: string | null
  level: string | null
  title: string
  detail: string
  configVersion: number | null
  deliveries: string | null
}

export interface ScanCard {
  fiDeviceId: string
  name: string
  role: Role
  statusText: string | null
  usageGb: number
  configuredAs: string | null
  roleConflict: boolean
}

export interface ScanResult {
  accountId: string
  accountBound: boolean
  cards: ScanCard[]
}

export class ApiError extends Error {
  fields?: Record<string, string>
  /** HTTP status when known, so callers branch on it rather than on the (translated) message. */
  status?: number
  constructor(message: string, fields?: Record<string, string>, status?: number) {
    super(message)
    this.fields = fields
    this.status = status
  }
}

type ApiInit = { method?: string; body?: unknown }
type ApiTransport = (path: string, init?: ApiInit) => Promise<unknown>
let transport: ApiTransport | null = null
let environment: "web" | "extension" = "web"

export function setApiTransport(value: ApiTransport, kind: "web" | "extension") {
  transport = value
  environment = kind
}

export function isExtensionRuntime() { return environment === "extension" }

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  if (transport) return await transport(path, init) as T
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    headers: init?.body === undefined ? undefined : { "content-type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const data = res.ok ? await res.json() : await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? i18next.t("api.httpError", { status: res.status }), (data as { fields?: Record<string, string> }).fields, res.status)

  return data as T
}

const fetcher = <T,>(path: string) => api<T>(path)

// A scheduled read lasts seconds, so polling speeds up around the due time (alarms can fire late) to show it.
function statePollMs(s?: AppState) {
  const near = (at?: number | null) => at != null && at - Date.now() / 1000 < 35 && Date.now() / 1000 - at < 60
  if (s?.accounts.some((a) => a.collecting || near(a.nextCollectAt))) return 1_000
  return s?.contacts.some((c) => c.invitePending) ? 3_000 : 30_000
}

export function useAppState() {
  // Poll fast while an invite is waiting so the "connected" status shows up right after the contact taps Start.
  // Must be a new function each render: SWR only re-reads the interval from fresh data when this reference changes.
  return useSWR<AppState>("/api/state", fetcher, { refreshInterval: (s) => statePollMs(s) })
}

export function useEvents(enabled = true) {
  return useSWR<EventRow[]>(enabled ? "/api/events?limit=200" : null, fetcher, { refreshInterval: 60_000 })
}

export function configFromState(s: AppState): BusinessConfig {
  return {
    adminContacts: s.adminContacts,
    intervalHours: s.intervalHours,
    timeoutMinutes: s.timeoutMinutes,
    contacts: s.contacts.map((c) => ({ key: c.key, name: c.name })),
    cards: s.cards.map((c) => ({
      id: c.id,
      accountId: c.accountId,
      fiDeviceId: c.fiDeviceId,
      displayName: c.displayName,
      role: c.role,
      limitGb: c.limitGb,
      monthlyFeeCents: c.monthlyFeeCents,
      warningPercent: c.warningPercent,
      autoDisconnect: c.autoDisconnect,
      alertsEnabled: c.alertsEnabled,
      contact: c.contact,
    })),
  }
}

export async function saveConfig(s: AppState, mutate: (cfg: BusinessConfig) => void) {
  const cfg = configFromState(s)
  mutate(cfg)
  return api<{ version: number }>("/api/config", { method: "PUT", body: { baseVersion: s.configVersion, config: cfg } })
}

export function saveCardSettings(state: AppState, cardId: string, settings: Partial<Pick<CardConfig, "limitGb" | "monthlyFeeCents" | "contact" | "alertsEnabled">>) {
  return api<{ version: number }>(`/api/cards/${encodeURIComponent(cardId)}/settings`, { method: "PUT", body: { baseVersion: state.configVersion, settings } })
}

const FI_TZ = "America/Los_Angeles"

/** The Intl locale for the interface language. Fi dates stay in Fi's zone; collection times use this browser's zone. */
export const intlLocale = () => (i18next.language === "en" ? "en-US" : "zh-CN")

export function fmtTime(sec: number | null | undefined) {
  if (!sec) return "—"
  return new Date(sec * 1000).toLocaleString(intlLocale(), { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
}

export function fmtDay(sec: number) {
  return new Date(sec * 1000).toLocaleDateString(intlLocale(), { timeZone: FI_TZ, month: "long", day: "numeric" })
}

export function fmtAgo(sec: number | null, now: number) {
  if (!sec) return i18next.t("ago.never")
  const d = now - sec
  if (d < 60) return i18next.t("ago.now")
  if (d < 3600) return i18next.t("ago.minutes", { count: Math.floor(d / 60) })
  if (d < 86400) return i18next.t("ago.hours", { count: Math.floor(d / 3600) })
  return i18next.t("ago.days", { count: Math.floor(d / 86400) })
}

