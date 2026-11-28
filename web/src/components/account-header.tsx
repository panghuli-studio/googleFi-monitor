"use client"

import { CardSim, ChevronDown } from "lucide-react"

import { AccountName, DetectContactsToggle, LoginMenu, ScanMenu } from "@/components/account-controls"
import { Button } from "@/components/ui/button"
import { AccountRefresh } from "@/components/account-refresh"
import { AccountPeriodBar } from "@/components/account-period-bar"
import { IconButton, IconTip } from "@/components/icon-tip"
import { cn } from "cn"
import { isExtensionRuntime, type AccountView, type AppState } from "@/lib/api"
import { accountCards, accountName } from "@/lib/usage-view"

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
    <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-4 gap-y-1 md:grid-cols-[auto_minmax(0,1fr)_auto]">
      <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2 text-lg max-md:gap-1">
        <IconButton tip={expanded ? "fold_open" : "fold_shut"} label={`${expanded ? "折叠" : "展开"} ${name}`} aria-expanded={expanded} aria-controls={tableId} className="text-muted-foreground hover:text-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-muted" icon={<ChevronDown className={cn("size-[18px]", !expanded && "-rotate-90")} />} onClick={onToggle} />
        <IconTip id="acct" label={name} className="shrink-0"><span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: `var(--acct-${(index % 5) + 1})` }} /></IconTip>
        <AccountName state={state} account={account} refresh={refresh} />
        {isExtensionRuntime() ? <Button variant="outline" size="sm" className="rounded-full px-2 text-[0.8125rem]" aria-label={`扫描 ${name} 的 ${cards.length} 张卡`} onClick={rescan}><CardSim className="size-3.5" aria-hidden />{cards.length}</Button> : <IconTip id="cards_n" v={cards.length} label={count} className="shrink-0 items-center gap-1 text-[0.8125rem] font-normal text-muted-foreground">
          <CardSim className="size-4" aria-hidden />
          {cards.length}
        </IconTip>}
      </div>
      <div className="row-start-2 md:col-start-2 md:row-start-1">
        <AccountPeriodBar account={account} cards={cards} now={state.now} />
      </div>
      <div className="row-start-3 flex items-center gap-1 justify-self-end md:col-start-3 md:row-start-1">
        <LoginMenu account={account} refresh={refresh} relogin={relogin} />
        <DetectContactsToggle account={account} refresh={refresh} />
        {isExtensionRuntime() ? <AccountRefresh account={account} refresh={refresh} now={state.now} /> : <ScanMenu account={account} refresh={refresh} rescan={rescan} />}
      </div>
    </div>
  )
}
