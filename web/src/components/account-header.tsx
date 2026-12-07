"use client"

import { useState } from "react"
import { useNativeClient } from "@/lib/native-platform"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { AccountForm } from "@/components/account-controls"
import { CardSim, ChevronDown, MoreHorizontal } from "lucide-react"

import { AccountDelete, AccountName, DetectContactsToggle, LoginMenu } from "@/components/account-controls"
import { Button } from "@/components/ui/button"
import { AccountRefresh } from "@/components/account-refresh"
import { AccountPeriodBar } from "@/components/account-period-bar"
import { IconButton, IconTip } from "@/components/icon-tip"
import { cn } from "cn"
import { type AccountView, type AppState } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"
import { accountCards, accountName, listedCards } from "@/lib/usage-view"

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
  const { t } = useTranslation()
  const native = useNativeClient()
  const [settings, setSettings] = useState(false)
  const shown = listedCards(state, account)
  const name = accountName(state, account)
  if (native) return <div className="mobile-account-header">
    <div className="mobile-account-top"><h2><span className="mobile-account-dot" style={{ backgroundColor: `var(--acct-${(index % 5) + 1})` }} />{name}<small>{shown.length} {t("mobileUi.cards")}</small></h2><div className="mobile-account-refresh"><AccountRefresh account={account} refresh={refresh} now={state.now} /></div><Button variant="ghost" size="icon" aria-label={t("account.renameLabel", { name })} title={t("mobileUi.editHint")} onDoubleClick={() => setSettings(true)} onClick={(e) => { if (e.detail === 0) setSettings(true) }}><MoreHorizontal /></Button></div>
    <AccountPeriodBar account={account} cards={accountCards(state, account)} now={state.now} />
    <Dialog open={settings} onOpenChange={setSettings}><DialogContent><AccountForm account={account} name={name} onClose={() => setSettings(false)} refresh={refresh} /><div className="mobile-account-actions"><LoginMenu account={account} refresh={refresh} relogin={relogin} /><DetectContactsToggle account={account} refresh={refresh} /><AccountRefresh account={account} refresh={refresh} now={state.now} /><Button variant="outline" onClick={rescan}><CardSim />{t("account.scan", { name, count: shown.length })}</Button><AccountDelete account={account} name={name} refresh={refresh} /></div></DialogContent></Dialog>
  </div>
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-4 gap-y-1 md:grid-cols-[auto_minmax(0,1fr)_auto]">
      <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2 text-lg max-md:gap-1">
        <IconButton tip={expanded ? "fold_open" : "fold_shut"} label={t(expanded ? "account.collapse" : "account.expand", { name })} aria-expanded={expanded} aria-controls={tableId} className="text-muted-foreground hover:text-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-muted" icon={<ChevronDown className={cn("size-[18px]", !expanded && "-rotate-90")} />} onClick={onToggle} />
        <IconTip id="acct" label={name} className="shrink-0"><span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: `var(--acct-${(index % 5) + 1})` }} /></IconTip>
        <AccountName state={state} account={account} refresh={refresh} />
        <Button variant="outline" size="sm" className="rounded-full px-2 text-[0.8125rem]" aria-label={t("account.scan", { name, count: shown.length })}
 onClick={rescan}><CardSim className="size-3.5" aria-hidden />{shown.length}</Button>
      </div>
      <div className="row-start-2 md:col-start-2 md:row-start-1">
        <AccountPeriodBar account={account} cards={accountCards(state, account)} now={state.now} />
      </div>
      <div className="row-start-3 flex items-center gap-1 justify-self-end md:col-start-3 md:row-start-1">
        <LoginMenu account={account} refresh={refresh} relogin={relogin} />
        <DetectContactsToggle account={account} refresh={refresh} />
        <AccountRefresh account={account} refresh={refresh} now={state.now} />
        <AccountDelete account={account} name={name} refresh={refresh} />
      </div>
    </div>
  )
}
