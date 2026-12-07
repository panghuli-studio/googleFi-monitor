"use client"

import { useState } from "react"
import { toast } from "sonner"
import { useNativeClient } from "@/lib/native-platform"
import { UserCheck, UserPlus } from "lucide-react"
import { IconTip } from "@/components/icon-tip"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { saveCardSettings, type AppState, type CardView } from "@/lib/api"
import { telegramIdOf } from "@/lib/usage-view"
import { useTranslation } from "@/lib/i18n"
import { cn } from "cn"

export function CardContactPicker({ state, card, refresh }: { state: AppState; card: CardView; refresh: () => void }) {
  const { t } = useTranslation()
  const native = useNativeClient()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [chosen, setChosen] = useState<{ value: string; from: string | null } | null>(null)
  const isMain = card.role === "main"
  // A main card's contact is the administrator and cannot be cleared; the current value stays visible even when unconnected.
  const items = [...state.contacts]
    .sort((a, b) => Number(b.isMain) - Number(a.isMain))
    .map((c) => ({ value: c.key, label: c.name, disabled: isMain && !c.connected && c.key !== card.contact }))
  if (!isMain) items.push({ value: "", label: t("card.noContact"), disabled: false })
  // Keep the chosen value after saving until a refresh brings the new card.contact, so the old one does not flash back.
  const value = chosen && chosen.from === card.contact ? chosen.value : card.contact ?? ""
  const change = async (v: string | null) => {
    const next = v ?? ""
    if (next === value) return
    setChosen({ value: next, from: card.contact })
    setSaving(true)
    try {
      await saveCardSettings(state, card.id, { contact: next || null })
      refresh()
    } catch (e) {
      setChosen(null)
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }
  const associated = state.contacts.find((c) => c.key === value)
  const candidate = telegramIdOf(card.displayName)
  const status = associated ? "linked" : candidate ? "candidate" : "unset"
  const label = t(`pricing.contact.${status}`, { name: associated?.name ?? candidate ?? card.displayName })
  return (
    <Select {...(native ? { open, onOpenChange: (next: boolean) => { if (!next) setOpen(false) } } : {})} items={items} value={value} disabled={saving} onValueChange={(v) => void change(v)}>
      <IconTip id={associated ? "rec_ok" : "rec_add"} label={label} content={<span>{label}</span>} render={<SelectTrigger onDoubleClick={() => { if (native) setOpen(true) }} onKeyDown={(e) => { if (native && ["Enter", " ", "ArrowDown"].includes(e.key)) { e.preventDefault(); setOpen(true) } }} aria-label={label} aria-busy={saving} data-testid={`contact-${card.id}`} className={cn("size-9 shrink-0 justify-center border-0 p-0 [&>svg:last-child]:hidden", status === "linked" ? "text-(--ok)" : status === "candidate" ? "text-(--warn)" : "text-muted-foreground")} />}>
        <span>{associated ? <UserCheck className="size-[18px]" /> : <UserPlus className="size-[18px]" />}</span><SelectValue className="sr-only" />
      </IconTip>
      <SelectContent>{items.map((c) => <SelectItem key={c.value} value={c.value} disabled={c.disabled} title={c.disabled ? t("overview.needTelegram") : undefined}>{c.label}</SelectItem>)}</SelectContent>
    </Select>
  )
}
