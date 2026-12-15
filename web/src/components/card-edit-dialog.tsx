"use client"

import { useState } from "react"
import { toast } from "sonner"


import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { useTranslation } from "@/lib/i18n"
import { useNativeClient } from "@/lib/native-platform"
import { parseCardNumber } from "@/lib/card-numbers"
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select"
import { ApiError, saveConfig, type AppState, type CardView } from "@/lib/api"

export function CardEditDialog({ state, card, onClose, onSaved }: { state: AppState; card: CardView | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={!!card} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="card-edit-dialog">{card && <EditForm key={card.id} state={state} card={card} onClose={onClose} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  )
}

function EditForm({ state, card, onClose, onSaved }: { state: AppState; card: CardView; onClose: () => void; onSaved: () => void }) {
  const native = useNativeClient()
  const [draft, setDraft] = useState({
    limitGb: String(card.limitGb),
    warningPercent: String(card.warningPercent),
    autoDisconnect: card.autoDisconnect,
    monthlyFee: card.monthlyFeeCents == null ? "" : String(card.monthlyFeeCents / 100),
    contact: card.contact ?? "",
  })
  const { t } = useTranslation()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const idx = state.cards.findIndex((c) => c.id === card.id)
  const err = (f: string) => errors[`cards.${idx}.${f}`]

  const save = async () => {
    const fee = parseCardNumber("monthlyFeeCents", draft.monthlyFee)
    if (native && fee === undefined) { setErrors({ monthlyFee: t("pricing.feeError") }); return }
    setSaving(true)
    try {
      await saveConfig(state, (cfg) => {
        const c = cfg.cards[idx]
        c.limitGb = draft.limitGb.trim() === "" ? Number.NaN : Number(draft.limitGb)
        c.warningPercent = Number(draft.warningPercent)
        c.autoDisconnect = draft.autoDisconnect
        if (native) { c.monthlyFeeCents = fee ?? null; c.contact = draft.contact || null }
      })
      toast.success(t("card.saved"))
      onSaved()
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields)
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }


  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("common.editName", { name: card.displayName })}</DialogTitle>
        {!native && <DialogDescription>{t("card.nameSync")}</DialogDescription>}
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={!!err("limitGb")}>
          <FieldLabel htmlFor="lim">{t("card.limit")}</FieldLabel>
          <Input id="lim" type="text" inputMode="decimal" value={draft.limitGb} onChange={(e) => setDraft({ ...draft, limitGb: e.target.value })} />
          <FieldError>{err("limitGb")}</FieldError>
        </Field>
        {native && <Field data-invalid={!!errors.monthlyFee}><FieldLabel htmlFor="monthly-fee">{t("pricing.monthlyFee")}</FieldLabel><Input id="monthly-fee" inputMode="decimal" value={draft.monthlyFee} onChange={(e) => setDraft({ ...draft, monthlyFee: e.target.value })} /><FieldError>{errors.monthlyFee}</FieldError></Field>}
        <Field data-invalid={!!err("warningPercent")}>
          <FieldLabel htmlFor="w">{t("card.warn")}</FieldLabel>
          <Input id="w" type="text" inputMode="decimal" value={draft.warningPercent} onChange={(e) => setDraft({ ...draft, warningPercent: e.target.value })} />
        </Field>
        {err("warningPercent") && <FieldError>{err("warningPercent")}</FieldError>}
        {native && <Field><FieldLabel>{t("card.contact")}</FieldLabel><Select value={draft.contact} items={[...state.contacts.map((c) => ({ value: c.key, label: c.name })), ...(card.role === "main" ? [] : [{ value: "", label: t("card.noContact") }])]} onValueChange={(value) => setDraft({ ...draft, contact: value ?? "" })}><SelectTrigger aria-label={t("card.contact")}><SelectValue /></SelectTrigger><SelectContent>{state.contacts.map((c) => <SelectItem key={c.key} value={c.key} disabled={card.role === "main" && !c.connected && c.key !== card.contact}>{c.name}</SelectItem>)}{card.role !== "main" && <SelectItem value="">{t("card.noContact")}</SelectItem>}</SelectContent></Select></Field>}
        {!native && <Field orientation="horizontal">
          <Switch id="ad" checked={draft.autoDisconnect} onCheckedChange={(v) => setDraft({ ...draft, autoDisconnect: v })} />
          <FieldLabel htmlFor="ad">{t("card.autoDisconnect")}</FieldLabel>
        </Field>}
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button disabled={saving} onClick={save}>
          {t("common.save")}
        </Button>

      </DialogFooter>
    </>
  )
}
