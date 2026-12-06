"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Lock } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { IconTip } from "@/components/icon-tip"
import { api, type ContactView } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"

const TG_VALID = /^[a-z0-9_]{5,32}$/

const clean = (v: string) => v.replace(/[@\s]/g, "").toLowerCase()
export const tgValid = (v: string) => v === "" || (TG_VALID.test(v) && !/^\d+$/.test(v))

/** Edit a contact's nickname and Telegram username; a username Telegram verified is shown read-only. */
export function ContactEditDialog({ contact, onClose, onSaved, baseVersion, readOnly = false }: { baseVersion?: number; readOnly?: boolean; contact: ContactView | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={!!contact} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{contact && <EditForm baseVersion={baseVersion} readOnly={readOnly} key={contact.key} contact={contact} onClose={onClose} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  )
}

function EditForm({ contact, onClose, onSaved, baseVersion, readOnly }: { baseVersion?: number; readOnly: boolean; contact: ContactView; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const verified = contact.telegramSource === "verified"
  const initialTg = contact.telegramUsername ?? ""
  const [name, setName] = useState(contact.name)
  const initialWechat = contact.wechat ?? ""
  const [wechat, setWechat] = useState(initialWechat)
  const [tg, setTg] = useState(initialTg)
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const bad = !verified && !tgValid(tg)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (readOnly || busy || bad || !name.trim()) return
    setBusy(true)
    setError(null)
    try {
      const body: { name: string; telegramUsername?: string; wechat?: string; baseVersion?: number } = { name: name.trim(), ...(baseVersion === undefined ? {} : { baseVersion }) }
      if (wechat.trim() !== initialWechat) body.wechat = wechat.trim()
      if (!verified && tg !== initialTg) body.telegramUsername = tg
      await api(`/api/contacts/${contact.key}`, { method: "PUT", body })
      toast.success(t("common.saved"))
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={(e) => void submit(e)}>
      <DialogHeader><DialogTitle>{t("common.editName", { name: contact.name })}</DialogTitle></DialogHeader>
      <Field>
        <FieldLabel htmlFor="contact-name">{t("contacts.name")}</FieldLabel>
        <Input id="contact-name" required autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field data-invalid={touched && bad}>
        <FieldLabel htmlFor="contact-tg">Telegram</FieldLabel>
        <div className="flex items-center gap-2">
          <span aria-hidden className="text-muted-foreground">@</span>
          <Input
            id="contact-tg"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            readOnly={verified}
            aria-invalid={touched && bad}
            aria-describedby={touched && bad ? "contact-tg-error" : undefined}
            value={tg}
            onChange={(e) => setTg(clean(e.target.value))}
            onBlur={() => setTouched(true)}
          />
          {verified && (
            <IconTip id="tg_verified" className="text-muted-foreground"><Lock className="size-4" /></IconTip>
          )}
        </div>
        {touched && bad && <FieldError id="contact-tg-error">{t("contacts.tgHint")}</FieldError>
}
      </Field>
      <Field>
        <FieldLabel htmlFor="contact-wechat">{t("contacts.wechat")}</FieldLabel>
        <Input id="contact-wechat" maxLength={100} autoComplete="off" value={wechat} onChange={(e) => setWechat(e.target.value)} />
      </Field>
      {error && <FieldError>{error}</FieldError>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
        <Button type="submit" disabled={readOnly || busy || !name.trim()}>{t("common.save")}</Button>
      </DialogFooter>
    </form>
  )
}
