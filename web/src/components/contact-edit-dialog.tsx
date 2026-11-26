"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Lock } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { api, type ContactView } from "@/lib/api"

export const TG_HINT = "5–32 位字母、数字或下划线"
const TG_VALID = /^[a-z0-9_]{5,32}$/

const clean = (v: string) => v.replace(/[@\s]/g, "").toLowerCase()
export const tgValid = (v: string) => v === "" || (TG_VALID.test(v) && !/^\d+$/.test(v))

/** Edit a contact's nickname and Telegram username; a username Telegram verified is shown read-only. */
export function ContactEditDialog({ contact, onClose, onSaved }: { contact: ContactView | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={!!contact} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{contact && <EditForm key={contact.key} contact={contact} onClose={onClose} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  )
}

function EditForm({ contact, onClose, onSaved }: { contact: ContactView; onClose: () => void; onSaved: () => void }) {
  const verified = contact.telegramSource === "verified"
  const initialTg = contact.telegramUsername ?? ""
  const [name, setName] = useState(contact.name)
  const [tg, setTg] = useState(initialTg)
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const bad = !verified && !tgValid(tg)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (bad || !name.trim()) return
    setBusy(true)
    try {
      const body: { name: string; telegramUsername?: string } = { name: name.trim() }
      if (!verified && tg !== initialTg) body.telegramUsername = tg
      await api(`/api/contacts/${contact.key}`, { method: "PUT", body })
      toast.success("已保存")
      onSaved()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={(e) => void submit(e)}>
      <DialogHeader><DialogTitle>编辑 {contact.name}</DialogTitle></DialogHeader>
      <Field>
        <FieldLabel htmlFor="contact-name">昵称</FieldLabel>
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
            <Tooltip>
              <TooltipTrigger render={<span role="img" aria-label="已由 Telegram 验证" tabIndex={0} className="inline-flex text-muted-foreground" />}><Lock className="size-4" /></TooltipTrigger>
              <TooltipContent>已由 Telegram 验证</TooltipContent>
            </Tooltip>
          )}
        </div>
        {touched && bad && <FieldError id="contact-tg-error">{TG_HINT}</FieldError>}
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>取消</Button>
        <Button type="submit" disabled={busy || !name.trim()}>保存</Button>
      </DialogFooter>
    </form>
  )
}
