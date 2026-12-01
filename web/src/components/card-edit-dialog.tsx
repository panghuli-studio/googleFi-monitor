"use client"

import { useState } from "react"
import { toast } from "sonner"

import { Trash2 } from "lucide-react"

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { IconButton } from "@/components/icon-tip"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { useTranslation } from "@/lib/i18n"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ApiError, saveConfig, type AppState, type CardView } from "@/lib/api"
import { removeCard } from "@/lib/card-actions"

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
    contact: card.contact,
  })
  const { t } = useTranslation()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const idx = state.cards.findIndex((c) => c.id === card.id)
  const err = (f: string) => errors[`cards.${idx}.${f}`]
  const contactItems = [...state.contacts]
    .sort((a, b) => Number(b.isMain) - Number(a.isMain))
    .map((c) => ({ value: c.key, label: c.name }))
  if (card.role !== "main") contactItems.push({ value: "", label: t("card.noContact") })

  const save = async () => {
    setSaving(true)
    try {
      await saveConfig(state, (cfg) => {
        const c = cfg.cards[idx]
        c.limitGb = draft.limitGb.trim() === "" ? Number.NaN : Number(draft.limitGb)
        c.warningPercent = Number(draft.warningPercent)
        c.autoDisconnect = draft.autoDisconnect
        c.contact = draft.contact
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

  const remove = async () => {
    await removeCard(state, card, onSaved)
    onClose()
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
        {state.telegram.enabled && (
        <Field data-invalid={!!err("contact")}>
          <FieldLabel htmlFor="ct">{t("card.contact")}</FieldLabel>
          <Select items={contactItems} value={draft.contact ?? ""} onValueChange={(v) => setDraft({ ...draft, contact: v || null })}>
            <SelectTrigger id="ct" className="w-full">
              <SelectValue placeholder={state.contacts.length ? t("card.pickContact") : t("card.addContactFirst")} />
            </SelectTrigger>
            <SelectContent>
              {contactItems.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {card.role === "main" && <FieldDescription>{t("card.mainContactNote")}</FieldDescription>}
          <FieldError>{err("contact")}</FieldError>
        </Field>
        )}
        <Field orientation="horizontal">
          <Switch id="ad" checked={draft.autoDisconnect} onCheckedChange={(v) => setDraft({ ...draft, autoDisconnect: v })} />
          <FieldLabel htmlFor="ad">{t("card.autoDisconnect")}</FieldLabel>
        </Field>
      </FieldGroup>
      <DialogFooter>
        {card.role === "data_only" && (
          <AlertDialog>
            <AlertDialogTrigger render={<IconButton tip="del" label={t("common.deleteName", { name: card.displayName })} size="icon" className="mr-auto" danger icon={<Trash2 />} />} />
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("common.deleteConfirm", { name: card.displayName })}</AlertDialogTitle>
                <AlertDialogDescription>{t("card.removeBody")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void remove()}>{t("common.delete")}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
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
