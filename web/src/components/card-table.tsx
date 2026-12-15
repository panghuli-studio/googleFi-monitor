"use client"

import { useState } from "react"
import { Bell, BellOff, Check, ClipboardList, Trash2, TriangleAlert, UserCheck, UserPlus } from "lucide-react"
import { toast } from "sonner"
import { useNativeClient } from "@/lib/native-platform"
import { CardAlertToggle } from "@/components/card-alert-toggle"
import { CardConnectionStatus } from "@/components/card-connection-status"
import { CardContactPicker } from "@/components/card-contact-picker"
import { CardNumberField } from "@/components/card-number-field"
import { CardName } from "@/components/card-name"
import { IconButton, IconTip } from "@/components/icon-tip"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { UsageBar } from "@/components/usage-bar"
import { api, type AccountView, type AppState, type CardView } from "@/lib/api"
import { removeCard } from "@/lib/card-actions"
import { formatGb } from "@/lib/format-gb"
import { bySeverity, telegramIdOf } from "@/lib/usage-view"
import { useTranslation } from "@/lib/i18n"
import { cn } from "cn"

function PaymentToggle({ state, card, refresh, readOnly }: { state: AppState; card: CardView; refresh: () => void; readOnly: boolean }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [chosen, setChosen] = useState<{ from: boolean; cycle: number; value: boolean } | null>(null)
  const target = card.nextCyclePayment
  const received = target && chosen?.cycle === target.cycleStart && chosen.from === target.received ? chosen.value : target?.received ?? false
  const label = t(received ? "pricing.payment.paid" : "pricing.payment.unpaid")
  const toggle = async () => {
    if (!target || busy) return
    setBusy(true)
    try {
      await api(`/api/cards/${encodeURIComponent(card.id)}/payment`, { method: "PUT", body: { baseVersion: state.configVersion, cycleStart: target.cycleStart, received: !received } })
      setChosen({ from: target.received, cycle: target.cycleStart, value: !received }); refresh()
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  return <IconButton tip={received ? "payment_paid" : "payment_unpaid"} label={label} disabled={readOnly || busy || !target} content={!target ? t("pricing.payment.noCycle") : label} aria-pressed={received} data-testid={`payment-${card.id}`} className={received ? "text-(--ok)" : "text-muted-foreground"} icon={received ? <Check /> : <ClipboardList />} onClick={() => void toggle()} />
}

function CardRemove({ state, card, refresh }: { state: AppState; card: CardView; refresh: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  return <AlertDialog>
    <AlertDialogTrigger render={<IconButton tip="del" label={t("common.deleteName", { name: card.displayName })} disabled={busy} icon={<Trash2 />} />} />
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>{t("common.deleteConfirm", { name: card.displayName })}</AlertDialogTitle><AlertDialogDescription>{t("card.removeBody")}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={async () => { setBusy(true); try { await removeCard(state, card, refresh) } finally { setBusy(false) } }}>{t("common.delete")}</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}

export function CardTable({ state, account, cards, flashed, onEdit, refresh, readOnly = false, canRemove = true }: {
  state: AppState; account: AccountView; cards: CardView[]; flashed?: string | null; onEdit?: (card: CardView) => void; refresh: () => void; readOnly?: boolean; canRemove?: boolean
}) {
  const { t } = useTranslation()
  const native = useNativeClient()
  return <Table className="w-full border-collapse md:table-fixed" data-testid="card-table" data-account={account.id}>
    <TableHeader className="sr-only md:not-sr-only"><TableRow className="h-0 border-0">
      {[t("tips.th_smartphone.tip"), t("tips.th_gauge.tip"), t("pricing.monthlyFee"), t("pricing.payment.column"), t("tips.th_wrench.tip")].map((label, i) => <TableHead key={i} className={cn("h-0 p-0", i === 1 ? "w-[248px]" : i === 2 ? "w-32" : i > 2 ? "w-12" : "")}><span className="sr-only">{label}</span></TableHead>)}
    </TableRow></TableHeader>
    <TableBody>
      {bySeverity(cards).map((card) => <TableRow key={card.id} id={`card-${card.id}`} data-card={card.id} data-focused={flashed === card.id || undefined} className="border-b last:border-b-0 hover:bg-transparent data-focused:bg-secondary max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto_auto] max-md:items-center max-md:gap-x-2 max-md:py-3">
        <TableCell className="sim-name-cell min-w-0 p-3 font-semibold max-md:col-span-3 max-md:row-start-1 max-md:p-0">
          <span className="inline-flex max-w-full items-center gap-1">
            {onEdit && !readOnly ? <Button variant="ghost" className="h-auto min-h-9 min-w-0 justify-start p-0 font-semibold text-inherit hover:bg-transparent hover:underline" aria-label={t("common.editName", { name: card.displayName })} onDoubleClick={() => { if (native) onEdit(card) }} onClick={(e) => { if (!native || e.detail === 0) onEdit(card) }}><CardName card={card} index={state.cards.indexOf(card)} keySlot={!native} /></Button> : <CardName card={card} index={state.cards.indexOf(card)} keySlot={!native} />}
            {card.status === "unavailable" && <IconTip id="unavail" className="text-(--warn)"><TriangleAlert className="size-[18px]" /></IconTip>}
            {state.telegram.enabled && (!readOnly ? <CardContactPicker state={state} card={card} refresh={refresh} /> : <IconTip id={card.contact ? "rec_ok" : "rec_add"} label={t(`pricing.contact.${card.contact ? "linked" : telegramIdOf(card.displayName) ? "candidate" : "unset"}`, { name: state.contacts.find((c) => c.key === card.contact)?.name ?? telegramIdOf(card.displayName) ?? card.displayName })} className={card.contact ? "text-(--ok)" : telegramIdOf(card.displayName) ? "text-(--warn)" : "text-muted-foreground"}>{card.contact ? <UserCheck className="size-[18px]" /> : <UserPlus className="size-[18px]" />}</IconTip>)}
          </span>
        </TableCell>
        <TableCell className="sim-usage-cell p-3 max-md:col-span-3 max-md:row-start-2 max-md:p-0">
          <div className="w-[224px] max-w-full text-[0.8125rem] tabular-nums">
            <div className="sim-usage-actions flex min-h-9 items-center gap-1"><span className="inline-flex items-center gap-1 whitespace-nowrap">{card.usageGb === null ? "—" : formatGb(card.usageGb)} / <CardNumberField state={state} card={card} field="limitGb" refresh={refresh} readOnly={readOnly} onEdit={onEdit ? () => onEdit(card) : undefined} /></span>
              <span className="inline-flex shrink-0 items-center">{readOnly ? <IconTip id={card.alertsEnabled ? "alert_on" : "alert_off"} className={card.alertsEnabled ? "text-(--ok)" : "text-muted-foreground"}>{card.alertsEnabled ? <Bell className="size-[18px]" /> : <BellOff className="size-[18px]" />}</IconTip> : <CardAlertToggle state={state} card={card} refresh={refresh} />}{!readOnly && <CardConnectionStatus card={card} control={state.cardControl} refresh={refresh} />}</span>
            </div>
            <div className="flex items-center gap-2 leading-[14px]"><UsageBar className="w-36 shrink-0 md:w-40" percent={card.percent} warningPercent={card.warningPercent} label={t("card.barLabel", { name: card.displayName, percent: card.warningPercent })} /><span className="text-muted-foreground">{card.percent === null ? "—" : `${Math.round(card.percent)}%`}</span></div>
            {card.status === "unavailable" && card.statusReason && <p className="mt-1 text-xs text-muted-foreground">{card.statusReason}</p>}
          </div>
        </TableCell>
        <TableCell className="sim-fee-cell p-3 text-sm tabular-nums max-md:col-start-1 max-md:row-start-3 max-md:p-0"><CardNumberField state={state} card={card} field="monthlyFeeCents" refresh={refresh} readOnly={readOnly} onEdit={onEdit ? () => onEdit(card) : undefined} /></TableCell>
        <TableCell className="sim-payment-cell px-0 py-3 text-center max-md:col-start-2 max-md:row-start-3 max-md:py-0"><PaymentToggle state={state} card={card} refresh={refresh} readOnly={readOnly} /></TableCell>
        <TableCell className="sim-delete-cell p-3 text-right max-md:col-start-3 max-md:row-start-3 max-md:p-0">{!readOnly && canRemove && card.role === "data_only" && <CardRemove state={state} card={card} refresh={refresh} />}</TableCell>
      </TableRow>)}
    </TableBody>
  </Table>
}
