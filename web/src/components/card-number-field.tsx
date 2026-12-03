"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { saveCardSettings, type AppState, type CardView } from "@/lib/api"
import { parseCardNumber } from "@/lib/card-numbers"
import { useTranslation } from "@/lib/i18n"

export function CardNumberField({ state, card, field, refresh, readOnly = false }: { state: AppState; card: CardView; field: "limitGb" | "monthlyFeeCents"; refresh: () => void; readOnly?: boolean }) {
  const { t } = useTranslation()
  const value = card[field] ?? null
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [chosen, setChosen] = useState<{ from: number | null; value: number | null } | null>(null)
  const pending = useRef(false)
  const cancelling = useRef(false)
  const shown = chosen?.from === value ? chosen.value : value
  const display = field === "limitGb" ? `${shown} GB` : shown === null ? t("pricing.unset") : t("pricing.perMonth", { amount: shown / 100 })
  const label = t(field === "limitGb" ? "pricing.allowance" : "pricing.monthlyFee")
  const save = async () => {
    if (pending.current || cancelling.current) return
    const next = parseCardNumber(field, draft)
    if (next === undefined) { setError(true); return }
    if (next === shown) { setEditing(false); return }
    pending.current = true; setSaving(true)
    try {
      await saveCardSettings(state, card.id, { [field]: next })
      setChosen({ from: value, value: next }); setEditing(false); refresh()
      toast.success(t("pricing.saved"))
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
    finally { pending.current = false; setSaving(false) }
  }
  if (readOnly) return <span className="whitespace-nowrap">{display}</span>
  if (!editing) return <Button variant="ghost" className="h-9 min-w-0 rounded-md p-0 font-normal text-inherit hover:bg-transparent hover:text-(--brand-text)" aria-label={`${display}${t("common.comma")}${t("pricing.edit", { field: label, name: card.displayName })}`} title={label} data-testid={`${field}-${card.id}`} onClick={() => { cancelling.current = false; setDraft(shown === null ? "" : String(field === "monthlyFeeCents" ? shown / 100 : shown)); setError(false); setEditing(true) }}>{display}</Button>
  return <span className="inline-flex flex-col">
    <Input autoFocus type="number" step={field === "limitGb" ? "any" : "0.01"} min={0} aria-label={label} aria-invalid={error} disabled={saving} className="h-9 w-24 tabular-nums" value={draft} onFocus={(e) => e.currentTarget.select()} onChange={(e) => { setDraft(e.target.value); setError(false) }} onBlur={() => void save()} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void save() } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelling.current = true; setEditing(false) } }} />
    {error && <span role="alert" className="text-xs text-destructive">{t(field === "limitGb" ? "pricing.allowanceError" : "pricing.feeError")}</span>}
  </span>
}
