import type { AccountView, AppState, CardView, ContactView } from "@/lib/api"

export type Level = "ok" | "warn" | "bad"

export const levelOf = (c: CardView): Level => (c.status === "action" ? "bad" : c.status === "warning" ? "warn" : "ok")
export const LEVEL_TEXT: Record<Level, string> = { ok: "正常", warn: "接近限额", bad: "已达限额" }
const SEVERITY: Record<Level, number> = { ok: 0, warn: 1, bad: 2 }

/** Low usage alone is not "all clear": a broken login or an unread card has no usage level at all. */
export const isAllClear = (state: AppState) =>
  state.cards.length > 0 &&
  state.incidents.length === 0 &&
  state.accounts.every((a) => a.loginOk !== false) &&
  state.cards.every((c) => c.status === "ok" || c.status === "disconnected")

/** Worst first, then the fullest. */
export const bySeverity = (cards: CardView[]) =>
  [...cards].sort((a, b) => SEVERITY[levelOf(b)] - SEVERITY[levelOf(a)] || (b.percent ?? 0) - (a.percent ?? 0))

/** The first account gets the default "My Fi" name; the others are numbered (Fi has no account name we can read). */
export const accountName = (state: AppState, account: AccountView) => {
  if (account.name) return account.name
  const i = state.accounts.findIndex((a) => a.id === account.id)
  return i <= 0 ? "我的 Fi" : `Fi 账号 ${i + 1}`
}

export const accountCards = (state: AppState, account: AccountView) => state.cards.filter((c) => c.accountId === account.id)
/** Card lists and the card count hide disconnected cards; account totals still use `accountCards`, since usage before the disconnect counts toward Fi's cycle. */
export const listedCards = (state: AppState, account: AccountView) => accountCards(state, account).filter((c) => !c.disconnected)
export const totalGb = (cards: CardView[]) => cards.reduce((sum, c) => sum + (c.usageGb ?? 0), 0)

export const daysLeft = (account: AccountView, now: number) => (account.cycle ? Math.max(0, Math.ceil((account.cycle.end - now) / 86400)) : null)

export const cardsWithoutContact = (state: AppState) => state.cards.filter((c) => c.role === "data_only" && !c.disconnected && !c.contact && c.alertsEnabled)

/** The account's cycle: used over the plan size the user typed, or over the sum of its cards' limits when none is set. Cards without a reading for this cycle add nothing to `used`. */
export const periodUsage = (cards: CardView[], planGb: number | null) => {
  const used = cards.reduce((sum, c) => sum + (c.usageGb ?? 0), 0)
  const limit = planGb ?? cards.reduce((sum, c) => sum + c.limitGb, 0)
  return { used, limit, percent: limit > 0 ? (used / limit) * 100 : 0 }
}

/** `11/20–12/19`: the cycle's first and last day in Fi's time zone. */
export const cycleRange = (account: AccountView) => {
  if (!account.cycle) return null
  const day = (sec: number) => new Date(sec * 1000).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "numeric", day: "numeric" })
  return `${day(account.cycle.start)}–${day(account.cycle.end - 1)}`
}

/** The three first-run steps; the accounts page shows the checklist until all are done. */
export const setupSteps = (state: AppState) => [
  state.accounts.some((a) => a.loginOk === true),
  state.cards.length > 0,
  // The bot belongs to the Chrome extension; the server has no Telegram step.
  !state.telegram.enabled || (state.telegram.configured && state.contacts.some((c) => c.isMain && c.connected)),
]
export const setupDone = (state: AppState) => setupSteps(state).every(Boolean)

/** The Telegram id or username written into a card name as `tg-<handle>`, as the server reads it. */
export const telegramIdOf = (name: string) => /\btg-([A-Za-z0-9_]{5,32})\b/i.exec(name)?.[1].toLowerCase() ?? null

/** Display-only handle for a connected contact: the verified username, else a `tg-<handle>` card name (never stored, never an identity). Digit-only handles are chat ids, not usernames. */
export function connectedHandle(state: AppState, contact: ContactView) {
  if (contact.telegramUsername) return contact.telegramUsername
  const cards = state.cards.filter((c) => (contact.isMain ? c.role === "main" && c.contact === contact.key : contact.cardIds.includes(c.id)))
  for (const card of cards) {
    const handle = telegramIdOf(card.displayName)
    if (handle && !/^\d+$/.test(handle)) return handle
  }
  return null
}

export type CardFocus = { cardId: string; nonce: number }
export type GoTo = (tab: string, opts?: { cardId?: string }) => void
