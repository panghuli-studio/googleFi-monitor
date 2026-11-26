"use client"

import { ChevronDown } from "lucide-react"

import { AccountName, DetectContactsToggle, LoginMenu, ScanMenu } from "@/components/account-controls"
import { cn } from "cn"
import { fmtDay, type AccountView, type AppState } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { accountCards, accountName, daysLeft, totalGb } from "@/lib/usage-view"

export function AccountHeader({ state, account, index, expanded, tableId, onToggle, refresh, relogin, rescan }: {
  state: AppState
  account: AccountView
  index: number
  expanded: boolean
  tableId: string
  onToggle: () => void
  refresh: () => void
  relogin: () => void
  rescan: () => void
}) {
  const cards = accountCards(state, account)
  const left = daysLeft(account, state.now)
  const name = accountName(state, account)
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="grid min-w-0 basis-full grid-cols-[36px_16px_minmax(0,1fr)] items-center gap-x-2 sm:flex-1 sm:basis-0">
        <button type="button" className="inline-flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground" aria-expanded={expanded} aria-controls={tableId} aria-label={`${expanded ? "折叠" : "展开"} ${name}`} title={expanded ? "折叠" : "展开"} onClick={onToggle}>
          <ChevronDown className={cn("size-[18px]", !expanded && "-rotate-90")} />
        </button>
        <span aria-hidden className="size-2.5 justify-self-center rounded-full" style={{ backgroundColor: `var(--acct-${(index % 5) + 1})` }} />
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-lg">
          <AccountName state={state} account={account} refresh={refresh} />
          <span className="text-[0.8125rem] font-normal text-muted-foreground">{cards.length} 张卡</span>
        </div>
        <p className="col-start-3 text-[0.8125rem] text-muted-foreground">
          {account.cycle ? `本账期 ${fmtDay(account.cycle.start)} – ${fmtDay(account.cycle.end - 1)} · 还剩 ${left} 天` : "还没有本账期的读数"}
        </p>
      </div>
      <div className="ml-auto flex items-center gap-1">
        <LoginMenu account={account} refresh={refresh} relogin={relogin} />
        <DetectContactsToggle account={account} refresh={refresh} />
        <ScanMenu account={account} refresh={refresh} rescan={rescan} />
        <p className="ml-3 text-[1.75rem] font-semibold leading-tight tabular-nums">
          {formatGb(totalGb(cards))}
          <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground">GB</span>
        </p>
      </div>
    </div>
  )
}
