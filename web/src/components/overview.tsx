"use client"

import { Button } from "@/components/ui/button"
import { useEffect, useId, useState } from "react"
import { Gauge, Plus, RefreshCw, Smartphone, TriangleAlert, User, Wrench } from "lucide-react"

import { AccountHeader } from "@/components/account-header"
import { IgnoredList, RecMark } from "@/components/account-controls"
import { CardAlertToggle } from "@/components/card-alert-toggle"
import { CardConnectionStatus } from "@/components/card-connection-status"
import { CardEditDialog } from "@/components/card-edit-dialog"
import { CardName } from "@/components/card-name"
import { DailyChart } from "@/components/daily-chart"
import { NotifyControls } from "@/components/notify-controls"
import { toast } from "sonner"

import { IconButton, IconTip, tipText } from "@/components/icon-tip"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { UsageBar } from "@/components/usage-bar"
import { cn } from "cn"
import { fmtAgo, isExtensionRuntime, saveConfig, type AccountView, type AppState, type CardView } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { usePlatform } from "@/lib/platform"
import { accountCards, accountName, bySeverity, cardsWithoutContact, LEVEL_TEXT, levelOf, type CardFocus, type GoTo, isAllClear } from "@/lib/usage-view"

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

function ContactSelect({ state, card, refresh }: { state: AppState; card: CardView; refresh: () => void }) {
  const [saving, setSaving] = useState(false)
  const [chosen, setChosen] = useState<{ value: string; from: string | null } | null>(null)
  const isMain = card.role === "main"
  // 主卡联系人即管理员，必须已接通 Telegram，且不能清空；当前值即使未接通也保持可见
  const items = [...state.contacts]
    .sort((a, b) => Number(b.isMain) - Number(a.isMain))
    .map((c) => ({ value: c.key, label: c.name, disabled: isMain && !c.connected && c.key !== card.contact }))
  if (!isMain) items.push({ value: "", label: "未知", disabled: false })
  // 保存成功后保留所选值，直到刷新带回新的 card.contact，避免闪回旧值
  const value = chosen && chosen.from === card.contact ? chosen.value : card.contact ?? ""
  const change = async (v: string | null) => {
    const next = v ?? ""
    if (next === value) return
    setChosen({ value: next, from: card.contact })
    setSaving(true)
    try {
      await saveConfig(state, (cfg) => {
        cfg.cards[state.cards.findIndex((x) => x.id === card.id)].contact = next || null
      })
      refresh()
    } catch (e) {
      setChosen(null)
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Select items={items} value={value} disabled={saving} onValueChange={(v) => void change(v)}>
      <SelectTrigger size="sm" aria-label={`联系人 ${card.displayName}`} aria-busy={saving} className={cn(value === "" && "border-(--warn) bg-(--warn-bg) text-(--warn)")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((c) => <SelectItem key={c.value} value={c.value} disabled={c.disabled} title={c.disabled ? "需先接通 Telegram" : undefined} className="data-disabled:pointer-events-auto">{c.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

function IconTh({ icon: Icon, tip, className, lead }: { icon: typeof Gauge; tip: "th_smartphone" | "th_gauge" | "th_user" | "th_wrench"; className?: string; lead?: boolean }) {
  return (
    <th className={cn("border-b px-3 py-2 text-left text-[0.8125rem] font-medium text-muted-foreground", className, isExtensionRuntime() && "h-0 border-0 py-0")}>
      {isExtensionRuntime() ? <span className="sr-only">{tipText(tip)}</span> : <IconTip id={tip} className="items-center gap-1">
        {lead && <span aria-hidden className="invisible inline-flex size-4" />}
        <Icon className="size-4" />
      </IconTip>}
    </th>
  )
}

export function Overview({ state, goTo, focus, collect, collecting, refresh, addAccount, toolbar, scanAccount, signIn, empty }: {
  toolbar?: React.ReactNode
  scanAccount?: (accountId: string) => void
  state: AppState
  goTo: GoTo
  focus?: CardFocus | null
  collect: () => void
  collecting: boolean
  refresh: () => void
  addAccount: () => void
  /** Set on the self-hosted page: offers Google sign-in where it is missing or expired. */
  signIn?: () => void
  /** Replaces the sign-in button of the empty page. */
  empty?: React.ReactNode
}) {
  const [edit, setEdit] = useState<CardView | null>(null)
  const [chartAccount, setChartAccount] = useState<string | null>(null)
  const accounts = state.accounts
  const worst = bySeverity(state.cards).find((c) => levelOf(c) !== "ok")
  const noContact = state.telegram.enabled ? cardsWithoutContact(state) : []
  const allClear = isAllClear(state)
  const chosen = accounts.find((a) => a.id === chartAccount) ?? accounts.find((a) => a.daily.length) ?? accounts[0]
  const canCollect = state.account.loginStored
  const platform = usePlatform()

  return (
    <div className="flex flex-col gap-6">
      {toolbar ?? <div className="flex flex-wrap items-center justify-between gap-3">
        {platform && <NotifyControls state={state} refresh={refresh} />}
        <div className="ml-auto flex items-center gap-3">
          <IconButton tip="add_acct" label="添加另一个 Fi 账号" variant="outline" icon={<Plus />} disabled={accounts.length >= 5} onClick={addAccount} />
          <span className="text-[0.8125rem] text-muted-foreground">上次更新 {fmtAgo(state.lastSuccessAt, state.now)}</span>
          <IconButton tip="update" variant="default" className="hover:bg-primary/80" icon={<RefreshCw className={collecting ? "animate-spin" : ""} />} disabled={collecting || !canCollect} aria-busy={collecting} onClick={collect} />
        </div>
      </div>

      }

      {state.incidents.map((i) => (
        <div key={i.key} role="alert" className="flex items-center gap-2 rounded-[10px] bg-(--bad-bg) px-3 py-2 text-[0.8125rem]">
          <span aria-hidden className="text-(--bad)">!</span>
          <span className="grow"><b>{i.title}</b> · {i.detail}</span>
          {signIn && i.type === "login" && <Button size="sm" className="shrink-0" onClick={signIn}>重新登录</Button>}
        </div>
      ))}
      {(worst || allClear || noContact.length > 0) && (
        <section className="flex flex-wrap items-center gap-3 rounded-[20px] bg-card p-6" aria-label="状态">
          {worst && <Chip tone={levelOf(worst)}>▲ {worst.displayName} 已用 {Math.round(worst.percent ?? 0)}%，{LEVEL_TEXT[levelOf(worst)]}</Chip>}
          {!worst && allClear && <Chip tone="ok">✓ 一切正常</Chip>}
          {noContact.length > 0 && (
            <Chip tone="warn">
              <IconTip id="no_contact" label={null} render={<span tabIndex={0} />}>{noContact.length} 张卡联系人未知</IconTip>
              <IconButton tip="go_add" label="去添加" size="icon-xs" className="size-5 text-(--brand-text)" icon={<Plus />} onClick={() => goTo("contacts")} />
            </Chip>
          )}
        </section>
      )}

      {accounts.length === 0 && (
        <section className="flex flex-col items-center gap-3 rounded-[20px] bg-card px-4 py-12 text-center">
          <h2 className="text-lg font-semibold">还没有用量数据</h2>
          {empty !== undefined ? empty : signIn && <Button onClick={signIn}>登录 Google Fi</Button>}
        </section>
      )}

      {accounts.map((account, i) => (
        <AccountGroup key={account.id} state={state} account={account} index={i} focus={focus} onEdit={setEdit} refresh={refresh} relogin={addAccount} rescan={() => scanAccount ? scanAccount(account.id) : collect()} />
      ))}

      {chosen && <DailyChart state={state} account={chosen} accounts={accounts} onPick={setChartAccount} />}
      <IgnoredList state={state} refresh={refresh} />
      <CardEditDialog state={state} card={edit} onClose={() => setEdit(null)} onSaved={refresh} />
    </div>
  )
}

function AccountGroup({ state, account, index, focus, onEdit, refresh, relogin, rescan }: {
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
  const cards = accountCards(state, account)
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
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6" aria-label={name}>
      <AccountHeader state={state} account={account} index={index} expanded={expanded} tableId={tableId} onToggle={() => setExpanded(!expanded)} refresh={refresh} relogin={relogin} rescan={rescan} />
      <div id={tableId} hidden={!expanded} className="overflow-x-auto">
        <table className="w-full border-collapse md:table-fixed">
          <thead className="max-md:hidden">
            <tr>
              <IconTh icon={Smartphone} tip="th_smartphone" className="w-[30%] min-w-[190px]" lead />
              <IconTh icon={Gauge} tip="th_gauge" className="w-[34%]" />
              {state.telegram.enabled && <IconTh icon={User} tip="th_user" className="hidden w-[24%] md:table-cell" />}
              <IconTh icon={Wrench} tip="th_wrench" className="w-28 text-center" />
            </tr>
          </thead>
          <tbody>
            {bySeverity(cards).map((c) => (
              <tr key={c.id} id={`card-${c.id}`} data-focused={flashed === c.id || undefined} className="border-b last:border-b-0 data-focused:bg-secondary max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-2 max-md:px-1 max-md:py-3">
                <td className="min-w-0 whitespace-nowrap p-3 font-semibold max-md:col-start-1 max-md:row-start-1 max-md:p-0">
                  <button type="button" className="inline-flex min-w-0 max-w-full rounded-md text-left hover:underline" aria-label={`编辑 ${c.displayName}`} onClick={() => onEdit(c)}>
                    <CardName card={c} index={state.cards.indexOf(c)} />
                  </button>
                  {c.status === "unavailable" && <IconTip id="unavail" className="ml-2 align-middle text-(--warn)"><TriangleAlert className="size-[18px]" /></IconTip>}
                  <RecMark state={state} card={c} account={account} refresh={refresh} />
                </td>
                <td className="p-3 max-md:col-span-2 max-md:row-start-2 max-md:p-0">
                  <div className="mb-1 flex justify-between gap-3 text-[0.8125rem] tabular-nums">
                    <span className="whitespace-nowrap">{c.usageGb === null ? "—" : formatGb(c.usageGb)} / {c.limitGb} GB</span>
                    <span className="whitespace-nowrap text-muted-foreground">{c.percent === null ? "" : `${Math.round(c.percent)}%`}</span>
                  </div>
                  <UsageBar percent={c.percent} warningPercent={c.warningPercent} label={`${c.displayName}（${c.warningPercent}% 时提醒）`} />
                  {c.status === "unavailable" && c.statusReason && <p className="mt-1 text-xs text-muted-foreground">{c.statusReason}</p>}
                </td>
                {state.telegram.enabled && (
                  <td className="hidden p-3 md:table-cell">
                    <ContactSelect state={state} card={c} refresh={refresh} />
                  </td>
                )}
                <td className="p-3 text-center max-md:col-start-2 max-md:row-start-1 max-md:p-0">
                  <span className="inline-flex items-center justify-end">
                    <CardAlertToggle state={state} card={c} refresh={refresh} />
                    <CardConnectionStatus card={c} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
