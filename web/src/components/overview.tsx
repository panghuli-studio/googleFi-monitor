"use client"

import { CardTable } from "@/components/card-table"

import { Button } from "@/components/ui/button"
import { useEffect, useId, useState } from "react"
import { Plus } from "lucide-react"

import { AccountHeader } from "@/components/account-header"
import { IgnoredList } from "@/components/account-controls"
import { CardEditDialog } from "@/components/card-edit-dialog"
import { DailyChart } from "@/components/daily-chart"

import { IconButton, IconTip } from "@/components/icon-tip"
import { cn } from "cn"
import { type AccountView, type AppState, type CardView } from "@/lib/api"
import { accountName, bySeverity, listedCards, cardsWithoutContact, levelOf, type CardFocus, type GoTo, isAllClear } from "@/lib/usage-view"
import { useTranslation } from "@/lib/i18n"
import { useNativeClient } from "@/lib/native-platform"

const CHIP: Record<string, string> = {
  ok: "bg-(--ok-bg) text-(--ok)",
  warn: "bg-(--warn-bg) text-(--warn)",
  bad: "bg-(--bad-bg) text-(--bad)",
  muted: "bg-secondary text-muted-foreground",
}

function Chip({ tone, title, children }: { tone: keyof typeof CHIP; title?: string; children: React.ReactNode }) {
  return (
    <span data-usage-chip title={title} className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.8125rem]", CHIP[tone])}>
      {children}
    </span>
  )
}



export function Overview({ state, goTo, focus, collect, refresh, addAccount, toolbar, scanAccount, signIn, empty }: {
  toolbar: React.ReactNode
  scanAccount?: (accountId: string) => void
  state: AppState
  goTo: GoTo
  focus?: CardFocus | null
  collect: () => void
  refresh: () => void
  addAccount: (accountId?: string) => void
  /** Set on the self-hosted page: offers Google sign-in where it is missing or expired. */
  signIn?: (accountId?: string) => void
  /** Replaces the sign-in button of the empty page. */
  empty?: React.ReactNode
}) {
  const { t } = useTranslation()
  const native = useNativeClient()
  const [edit, setEdit] = useState<CardView | null>(null)
  const [chartAccount, setChartAccount] = useState<string | null>(null)
  const accounts = state.accounts
  const worst = bySeverity(state.cards).find((c) => levelOf(c) !== "ok")
  const noContact = state.telegram.enabled ? cardsWithoutContact(state) : []
  const allClear = isAllClear(state)
  const chosen = accounts.find((a) => a.id === chartAccount) ?? accounts.find((a) => a.daily.length) ?? accounts[0]

  return (
    <div className="flex flex-col gap-6">
      {toolbar}

      {state.incidents.map((i) => (
        <div key={i.key} role="alert" className="flex items-center gap-2 rounded-[10px] bg-(--bad-bg) px-3 py-2 text-[0.8125rem]">
          <span aria-hidden className="text-(--bad)">!</span>
          <span className="grow"><b>{i.title}</b> · {i.detail}</span>
          {signIn && i.type === "login" && <Button size="sm" className="shrink-0" onClick={() => signIn(i.key.slice("login:".length))}>{t("account.relogin")}</Button>}
        </div>
      ))}
      {!native && (worst || allClear || noContact.length > 0) && (
        <section className="flex flex-wrap items-center gap-3 rounded-[20px] bg-card p-6" aria-label={t("overview.status")}>
          {worst && <Chip tone={levelOf(worst)}>▲ {t(`overview.worst.${levelOf(worst) === "bad" ? "bad" : "warn"}`, { name: worst.displayName, percent: Math.round(worst.percent ?? 0) })}</Chip>}
          {!worst && allClear && <Chip tone="ok">✓ {t("overview.allClear")}</Chip>}
          {noContact.length > 0 && (
            <Chip tone="warn">
              <IconTip id="no_contact" label={null} render={<span tabIndex={0} />}>{t("overview.noContact", { count: noContact.length })}</IconTip>
              <IconButton tip="go_add" label={t("overview.goAdd")} size="icon-xs" className="size-5 text-(--brand-text)" icon={<Plus />} onClick={() => goTo("contacts")} />
            </Chip>
          )}
        </section>
      )}

      {accounts.length === 0 && (
        <section className="flex flex-col items-center gap-3 rounded-[20px] bg-card px-4 py-12 text-center">
          <h2 className="text-lg font-semibold">{t("overview.empty")}</h2>
          {empty !== undefined ? empty : signIn && <Button onClick={() => signIn()}>{t("overview.signIn")}</Button>}
        </section>
      )}

      {accounts.map((account, i) => (
        <AccountGroup key={account.id} state={state} account={account} index={i} focus={focus} onEdit={setEdit} refresh={refresh} relogin={() => addAccount(account.id)} rescan={() => scanAccount ? scanAccount(account.id) : collect()} />
      ))}

      {chosen && <DailyChart state={state} account={chosen} accounts={accounts} onPick={setChartAccount} />}
      <IgnoredList state={state} refresh={refresh} />
      <CardEditDialog state={state} card={edit} onClose={() => setEdit(null)} onSaved={refresh} />
    </div>
  )
}

export function AccountGroup({ state, account, index, focus, onEdit, refresh, relogin, rescan }: {
  state: AppState
  account: AccountView
  index: number
  focus?: CardFocus | null
  onEdit: (c: CardView) => void
  refresh: () => void
  relogin: () => void
  rescan: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const tableId = useId()
  const cards = listedCards(state, account)
  const name = accountName(state, account)
  const [flashed, setFlashed] = useState<string | null>(null)

  const [seenFocus, setSeenFocus] = useState<CardFocus | null | undefined>(null)
  if (focus !== seenFocus) {
    setSeenFocus(focus)
    if (focus && cards.some((c) => c.id === focus.cardId)) {
      setExpanded(true)
      setFlashed(focus.cardId)
    }
  }

  useEffect(() => {
    if (!flashed) return
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
    document.getElementById(`card-${flashed}`)?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" })
    const timer = setTimeout(() => setFlashed(null), 1500)
    return () => clearTimeout(timer)
  }, [flashed])

  return (
    <section className="account-group flex flex-col gap-4 rounded-[20px] bg-card p-6" aria-label={name}>
      <AccountHeader state={state} account={account} index={index} expanded={expanded} tableId={tableId} onToggle={() => setExpanded(!expanded)} refresh={refresh} relogin={relogin} rescan={rescan} />
      <div id={tableId} hidden={!expanded} className="overflow-x-auto">
        <CardTable state={state} account={account} cards={cards} flashed={flashed} onEdit={onEdit} refresh={refresh} />
      </div>
    </section>
  )
}
