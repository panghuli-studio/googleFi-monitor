"use client"

import { useId, useState } from "react"
import { ChevronDown, Gauge, Plus, RefreshCw, Smartphone, Plug, TriangleAlert, User } from "lucide-react"

import { AccountName, DetectContactsToggle, IgnoredList, LoginMenu, RecMark, ScanMenu } from "@/components/account-controls"
import { CardConnectionStatus } from "@/components/card-connection-status"
import { CardEditDialog } from "@/components/card-edit-dialog"
import { CardName } from "@/components/card-name"
import { toast } from "sonner"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { UsageBar } from "@/components/usage-bar"
import { cn } from "cn"
import { fmtAgo, fmtDay, saveConfig, type AccountView, type AppState, type CardView } from "@/lib/api"
import { accountCards, accountName, bySeverity, cardsWithoutContact, daysLeft, LEVEL_TEXT, levelOf, totalGb } from "@/lib/usage-view"

const CHIP: Record<string, string> = {
  ok: "bg-(--ok-bg) text-(--ok)",
  warn: "bg-(--warn-bg) text-(--warn)",
  bad: "bg-(--bad-bg) text-(--bad)",
  muted: "bg-secondary text-muted-foreground",
}

function Chip({ tone, title, children }: { tone: keyof typeof CHIP; title?: string; children: React.ReactNode }) {
  return (
    <span title={title} className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.8125rem]", CHIP[tone])}>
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
  if (!isMain) items.push({ value: "", label: "未设置联系人", disabled: false })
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
      <SelectTrigger size="sm" aria-label={`联系人 ${card.displayName}`} aria-busy={saving} className={cn("w-full min-w-32", value === "" && "border-(--warn) bg-(--warn-bg) text-(--warn)")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((c) => <SelectItem key={c.value} value={c.value} disabled={c.disabled} title={c.disabled ? "需先接通 Telegram" : undefined} className="data-disabled:pointer-events-auto">{c.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

function IconTh({ icon: Icon, label, className, lead }: { icon: typeof Gauge; label: string; className?: string; lead?: boolean }) {
  return (
    <th className={cn("border-b px-3 py-2 text-left text-[0.8125rem] font-medium text-muted-foreground", className)}>
      <span className="relative inline-flex items-center gap-1" title={label}>
        {lead && <span aria-hidden className="invisible inline-flex size-4" />}
        <Icon className="size-4" />
        <span className="sr-only">{label}</span>
      </span>
    </th>
  )
}

export function Overview({ state, goTo, collect, collecting, refresh, title, addAccount }: {
  title?: string
  state: AppState
  goTo: (tab: string) => void
  collect: () => void
  collecting: boolean
  refresh: () => void
  addAccount: () => void
}) {
  const [edit, setEdit] = useState<CardView | null>(null)
  const [chartAccount, setChartAccount] = useState<string | null>(null)
  const accounts = state.accounts
  const worst = bySeverity(state.cards).find((c) => levelOf(c) !== "ok")
  const noContact = state.telegram.enabled ? cardsWithoutContact(state) : []
  const chosen = accounts.find((a) => a.id === chartAccount) ?? accounts.find((a) => a.daily.length) ?? accounts[0]
  const canCollect = state.account.loginStored

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {title && <h1 className="text-[1.75rem] font-semibold tracking-[-0.01em]">{title}</h1>}
          <p className="text-muted-foreground">{accounts.length > 1 ? `${accounts.length} 个 Fi 账号 · ${state.cards.length} 张卡` : ""}</p>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" className="inline-flex size-9 items-center justify-center rounded-full border hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50" aria-label="添加另一个 Fi 账号" title="添加另一个 Fi 账号" disabled={accounts.length >= 5} onClick={addAccount}>
            <Plus className="size-[18px]" />
          </button>
          <span className="text-[0.8125rem] text-muted-foreground">上次更新 {fmtAgo(state.lastSuccessAt, state.now)}</span>
          <button
            type="button"
            className="inline-flex size-9 items-center justify-center rounded-full border border-primary bg-primary text-primary-foreground hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="立即更新"
            title="立即更新"
            disabled={collecting || !canCollect}
            onClick={collect}
          >
            {collecting ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <RefreshCw className="size-[18px]" />}
          </button>
        </div>
      </div>

      {state.incidents.map((i) => (
        <div key={i.key} role="alert" className="flex items-center gap-2 rounded-[10px] bg-(--bad-bg) px-3 py-2 text-[0.8125rem]">
          <span aria-hidden className="text-(--bad)">!</span>
          <span className="grow"><b>{i.title}</b> · {i.detail}</span>
        </div>
      ))}
      <section className="flex flex-wrap items-center gap-3 rounded-[20px] bg-card p-6" aria-label="状态">
        {worst ? (
          <Chip tone={levelOf(worst)}>▲ {worst.displayName} 已用 {Math.round(worst.percent ?? 0)}%，{LEVEL_TEXT[levelOf(worst)]}</Chip>
        ) : (
          <Chip tone="ok">✓ 一切正常</Chip>
        )}
        {noContact.length > 0 && (
          <Chip tone="warn">
            {noContact.length} 张卡没有联系人，提醒发不出去 ·
            <button type="button" className="inline-flex align-middle text-(--brand-text)" aria-label="去添加" title="去添加" onClick={() => goTo("contacts")}>
              <Plus className="size-4" />
            </button>
          </Chip>
        )}
      </section>

      {accounts.length === 0 && (
        <section className="flex flex-col items-center gap-3 rounded-[20px] bg-card px-4 py-12 text-center">
          <h2 className="text-lg font-semibold">还没有用量数据</h2>
        </section>
      )}

      {accounts.map((account, i) => (
        <AccountGroup key={account.id} state={state} account={account} index={i} onEdit={setEdit} refresh={refresh} relogin={addAccount} rescan={collect} />
      ))}

      {chosen && <DailyChart state={state} account={chosen} accounts={accounts} onPick={setChartAccount} />}
      <IgnoredList state={state} refresh={refresh} />
      <CardEditDialog state={state} card={edit} onClose={() => setEdit(null)} onSaved={refresh} />
    </div>
  )
}

function AccountGroup({ state, account, index, onEdit, refresh, relogin, rescan }: {
  state: AppState
  account: AccountView
  index: number
  onEdit: (c: CardView) => void
  refresh: () => void
  relogin: () => void
  rescan: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const tableId = useId()
  const cards = accountCards(state, account)
  const left = daysLeft(account, state.now)
  const name = accountName(state, account)
  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6" aria-label={name}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-lg">
            <button type="button" className="inline-flex size-9 items-center justify-center rounded-full hover:bg-secondary" aria-expanded={expanded} aria-controls={tableId} aria-label={`${expanded ? "折叠" : "展开"} ${name}`} title={expanded ? "折叠" : "展开"} onClick={() => setExpanded(!expanded)}>
              <ChevronDown className={cn("size-[18px]", !expanded && "-rotate-90")} />
            </button>
            <span aria-hidden style={{ color: `var(--acct-${(index % 5) + 1})` }}>●</span>
            <AccountName state={state} account={account} refresh={refresh} />
            <span className="text-[0.8125rem] font-normal text-muted-foreground">· {cards.length} 张卡</span>
          </div>
          <p className="text-[0.8125rem] text-muted-foreground">
            {account.cycle ? `本账期 ${fmtDay(account.cycle.start)} – ${fmtDay(account.cycle.end - 1)} · 还剩 ${left} 天` : "还没有本账期的读数"}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <LoginMenu account={account} refresh={refresh} relogin={relogin} />
          <DetectContactsToggle account={account} refresh={refresh} />
          <ScanMenu account={account} refresh={refresh} rescan={rescan} />
        </div>
        <p className="text-[1.75rem] font-semibold leading-tight tabular-nums">
          {totalGb(cards).toFixed(2)}
          <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground">GB</span>
        </p>
      </div>
      <div id={tableId} hidden={!expanded} className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <IconTh icon={Smartphone} label="卡" className="min-w-[190px]" lead />
              <IconTh icon={Gauge} label="用量" className="w-[34%]" />
              {state.telegram.enabled && <IconTh icon={User} label="联系人" className="hidden md:table-cell" />}
              <IconTh icon={Plug} label="连接状态" className="text-center" />
            </tr>
          </thead>
          <tbody>
            {bySeverity(cards).map((c) => (
              <tr key={c.id} className="border-b last:border-b-0">
                <td className="whitespace-nowrap p-3 font-semibold">
                  <button type="button" className="inline-flex min-w-0 max-w-full rounded-md text-left hover:underline" aria-label={`编辑 ${c.displayName}`} onClick={() => onEdit(c)}>
                    <CardName card={c} index={state.cards.indexOf(c)} />
                  </button>
                  {c.status === "unavailable" && <span role="img" aria-label="无法更新" title={c.statusReason ?? "无法更新"} className="ml-2 inline-flex align-middle text-(--warn)"><TriangleAlert className="size-[18px]" /></span>}
                  <RecMark state={state} card={c} account={account} refresh={refresh} />
                </td>
                <td className="p-3">
                  <div className="mb-1 flex justify-between text-[0.8125rem] tabular-nums">
                    <span>{c.usageGb === null ? "—" : c.usageGb.toFixed(2)} / {c.limitGb} GB</span>
                    <span className="text-muted-foreground">{c.percent === null ? "" : `${Math.round(c.percent)}%`}</span>
                  </div>
                  <UsageBar percent={c.percent} warningPercent={c.warningPercent} label={`${c.displayName}（${c.warningPercent}% 时提醒）`} />
                  {c.status === "unavailable" && c.statusReason && <p className="mt-1 text-xs text-muted-foreground">{c.statusReason}</p>}
                </td>
                {state.telegram.enabled && (
                  <td className="hidden p-3 md:table-cell">
                    <ContactSelect state={state} card={c} refresh={refresh} />
                  </td>
                )}
                <td className="p-3 text-center">
                  <CardConnectionStatus card={c} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** Per-day total of the account's cards: bars take the green → yellow → red gradient by height. */
function DailyChart({ state, account, accounts, onPick }: { state: AppState; account: AccountView; accounts: AccountView[]; onPick: (id: string) => void }) {
  const ids = new Set(accountCards(state, account).map((c) => c.id))
  const days = account.daily.map((row) => ({ day: String(row.day), gb: Object.entries(row).reduce((sum, [k, v]) => (ids.has(k) && typeof v === "number" ? sum + v : sum), 0) }))
  const max = Math.max(0.1, ...days.map((d) => d.gb))
  const slot = days.length ? 400 / days.length : 0
  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold" title="Google Fi 的数据约延迟一天，最近两天还会变">每日用量（GB）</h2>
        {accounts.length > 1 && (
          <select
            aria-label="账号"
            className="min-h-9 rounded-[10px] border bg-card px-2"
            value={account.id}
            onChange={(e) => onPick(e.target.value)}
          >
            {accounts.map((a) => <option key={a.id} value={a.id}>{accountName(state, a)}</option>)}
          </select>
        )}
      </div>
      {days.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">还没有本账期的读数</p>
      ) : (
        <>
          <svg viewBox="0 0 400 120" role="img" aria-label={`每日用量 ${accountName(state, account)}`} className="h-auto w-full">
            <defs>
              <linearGradient id="daily-gradient" gradientUnits="userSpaceOnUse" x1="0" y1="110" x2="0" y2="10">
                <stop offset="0" style={{ stopColor: "var(--bar-g)" }} />
                <stop offset="0.4" style={{ stopColor: "var(--bar-g)" }} />
                <stop offset="0.75" style={{ stopColor: "var(--bar-y)" }} />
                <stop offset="1" style={{ stopColor: "var(--bar-r)" }} />
              </linearGradient>
            </defs>
            <line x1="0" y1="110.5" x2="400" y2="110.5" style={{ stroke: "var(--border)" }} />
            {days.map((d, i) => {
              const h = Math.max(d.gb > 0 ? 2 : 0, (d.gb / max) * 100)
              return (
                <rect key={i} x={i * slot + slot * 0.15} y={110 - h} width={slot * 0.7} height={h} rx="2" fill="url(#daily-gradient)">
                  <title>{`${d.day}：${d.gb.toFixed(2)} GB`}</title>
                </rect>
              )
            })}
          </svg>
          <div className="flex justify-between text-[0.8125rem] text-muted-foreground">
            <span>{days[0].day}</span>
            <span>最高 {max.toFixed(1)} GB / 天</span>
            <span>{days.length} 天</span>
          </div>
        </>
      )}
    </section>
  )
}
