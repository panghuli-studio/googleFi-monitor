"use client"

import { CardSim, ChevronDown } from "lucide-react"

import { AccountName, DetectContactsToggle, LoginMenu, ScanMenu } from "@/components/account-controls"
import { AccountPeriodBar } from "@/components/account-period-bar"
import { Button } from "@/components/ui/button"
import { cn } from "cn"
import { type AccountView, type AppState } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { accountCards, accountName, totalGb } from "@/lib/usage-view"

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
  const name = accountName(state, account)
  const count = `${cards.length} 张卡`
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 md:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
      <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2 text-lg max-md:gap-1">
        <Button type="button" variant="ghost" size="icon-lg" className="rounded-full text-muted-foreground hover:text-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-muted" aria-expanded={expanded} aria-controls={tableId} aria-label={`${expanded ? "折叠" : "展开"} ${name}`} title={expanded ? "折叠" : "展开"} onClick={onToggle}>
          <ChevronDown className={cn("size-[18px]", !expanded && "-rotate-90")} />
        </Button>
        <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: `var(--acct-${(index % 5) + 1})` }} />
        <AccountName state={state} account={account} refresh={refresh} />
        <span role="img" aria-label={count} title={count} className="inline-flex shrink-0 items-center gap-1 text-[0.8125rem] font-normal text-muted-foreground">
          <CardSim className="size-4" aria-hidden />
          {cards.length}
        </span>
      </div>
      <div className="col-span-2 row-start-2 md:col-span-1 md:col-start-2 md:row-start-1">
        <AccountPeriodBar account={account} cards={cards} now={state.now} />
      </div>
      <div className="col-span-2 row-start-3 flex items-center gap-1 justify-self-end md:col-span-1 md:col-start-3 md:row-start-1">
        <LoginMenu account={account} refresh={refresh} relogin={relogin} />
        <DetectContactsToggle account={account} refresh={refresh} />
        <ScanMenu account={account} refresh={refresh} rescan={rescan} />
      </div>
      <p className="col-start-2 row-start-1 justify-self-end text-[1.75rem] font-semibold leading-tight tabular-nums md:col-start-4">
        {formatGb(totalGb(cards))}
        <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground">GB</span>
      </p>
    </div>
  )
}
