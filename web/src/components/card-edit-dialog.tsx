"use client"

import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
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
    displayName: card.displayName,
    limitGb: String(card.limitGb),
    warningPercent: String(card.warningPercent),
    actionPercent: String(card.actionPercent),
    contact: card.contact,
    onAction: card.onAction,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const idx = state.cards.findIndex((c) => c.id === card.id)
  const err = (f: string) => errors[`cards.${idx}.${f}`]
  const contactItems = state.contacts.map((c) => ({ value: c.key, label: c.name }))

  const save = async () => {
    setSaving(true)
    try {
      await saveConfig(state, (cfg) => {
        const c = cfg.cards[idx]
        c.displayName = draft.displayName
        c.limitGb = draft.limitGb.trim() === "" ? Number.NaN : Number(draft.limitGb)
        c.warningPercent = Number(draft.warningPercent)
        c.actionPercent = Number(draft.actionPercent)
        c.contact = draft.contact
        c.onAction = c.role === "data_only" ? draft.onAction : null
      })
      toast.success("已保存，已用最近一次采样重新判断")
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
        <DialogTitle>编辑 {card.displayName}</DialogTitle>
        <DialogDescription>保存后立即用最近一次采样重新判断，不会访问 Google Fi。</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={!!err("displayName")}>
          <FieldLabel htmlFor="dn">显示名</FieldLabel>
          <Input id="dn" value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} />
          <FieldError>{err("displayName")}</FieldError>
        </Field>
        <Field data-invalid={!!err("limitGb")}>
          <FieldLabel htmlFor="lim">限额（GB）</FieldLabel>
          <Input id="lim" type="number" min={0} step="0.1" value={draft.limitGb} onChange={(e) => setDraft({ ...draft, limitGb: e.target.value })} />
          <FieldError>{err("limitGb")}</FieldError>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field data-invalid={!!err("warningPercent")}>
            <FieldLabel htmlFor="w">提醒阈值 %</FieldLabel>
            <Input id="w" type="number" value={draft.warningPercent} onChange={(e) => setDraft({ ...draft, warningPercent: e.target.value })} />
          </Field>
          <Field data-invalid={!!err("warningPercent")}>
            <FieldLabel htmlFor="a">处理阈值 %</FieldLabel>
            <Input id="a" type="number" value={draft.actionPercent} onChange={(e) => setDraft({ ...draft, actionPercent: e.target.value })} />
          </Field>
        </div>
        {err("warningPercent") && <FieldError>{err("warningPercent")}</FieldError>}
        <Field data-invalid={!!err("contact")}>
          <FieldLabel>联系人</FieldLabel>
          <Select items={contactItems} value={draft.contact} onValueChange={(v) => setDraft({ ...draft, contact: v as string })}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder={contactItems.length ? "选择联系人" : "先在“联系人”页添加"} />
            </SelectTrigger>
            <SelectContent>
              {contactItems.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {card.role === "main" && <FieldDescription>主卡的联系人就是管理员，同时接收登录失效、采集失败等管理通知。</FieldDescription>}
          <FieldError>{err("contact")}</FieldError>
        </Field>
        {card.role === "data_only" && (
          <Field orientation="horizontal">
            <Switch id="ad" checked={draft.onAction === "disconnect"} onCheckedChange={(v) => setDraft({ ...draft, onAction: v ? "disconnect" : "notify" })} />
            <div>
              <FieldLabel htmlFor="ad">这张卡到处理阈值时自动下线</FieldLabel>
              <FieldDescription>自动下线功能尚未上线，目前到处理阈值只通知该卡联系人和管理员。</FieldDescription>
            </div>
          </Field>
        )}
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button disabled={saving} onClick={save}>
          保存
        </Button>
      </DialogFooter>
    </>
  )
}
