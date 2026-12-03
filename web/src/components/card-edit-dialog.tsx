"use client"

import { useState } from "react"
import { toast } from "sonner"


import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { useTranslation } from "@/lib/i18n"
import { ApiError, saveConfig, type AppState, type CardView } from "@/lib/api"

export function CardEditDialog({ state, card, onClose, onSaved }: { state: AppState; card: CardView | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={!!card} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{card && <EditForm key={card.id} state={state} card={card} onClose={onClose} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  )
}

function EditForm({ state, card, onClose, onSaved }: { state: AppState; card: CardView; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState({
    limitGb: String(card.limitGb),
    warningPercent: String(card.warningPercent),
    autoDisconnect: card.autoDisconnect,
  })
  const { t } = useTranslation()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const idx = state.cards.findIndex((c) => c.id === card.id)
  const err = (f: string) => errors[`cards.${idx}.${f}`]

  const save = async () => {
    setSaving(true)
    try {
      await saveConfig(state, (cfg) => {
        const c = cfg.cards[idx]
        c.limitGb = draft.limitGb.trim() === "" ? Number.NaN : Number(draft.limitGb)
        c.warningPercent = Number(draft.warningPercent)
        c.autoDisconnect = draft.autoDisconnect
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
        <DialogDescription>{t("card.nameSync")}</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={!!err("limitGb")}>
          <FieldLabel htmlFor="lim">{t("card.limit")}</FieldLabel>
          <Input id="lim" type="number" min={0} step="0.1" value={draft.limitGb} onChange={(e) => setDraft({ ...draft, limitGb: e.target.value })} />
          <FieldError>{err("limitGb")}</FieldError>
        </Field>
        <Field data-invalid={!!err("warningPercent")}>
          <FieldLabel htmlFor="w">{t("card.warn")}</FieldLabel>
          <Input id="w" type="number" value={draft.warningPercent} onChange={(e) => setDraft({ ...draft, warningPercent: e.target.value })} />
        </Field>
        {err("warningPercent") && <FieldError>{err("warningPercent")}</FieldError>}
        <Field orientation="horizontal">
          <Switch id="ad" checked={draft.autoDisconnect} onCheckedChange={(v) => setDraft({ ...draft, autoDisconnect: v })} />
          <FieldLabel htmlFor="ad">{t("card.autoDisconnect")}</FieldLabel>
        </Field>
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
