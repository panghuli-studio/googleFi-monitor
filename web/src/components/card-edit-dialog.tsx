"use client"

import { useState } from "react"
import { toast } from "sonner"

import { Trash2 } from "lucide-react"

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api, ApiError, saveConfig, type AppState, type BusinessConfig, type CardConfig, type CardView } from "@/lib/api"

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
    autoDisconnect: card.autoDisconnect,
    contact: card.contact,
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
        c.autoDisconnect = draft.autoDisconnect
        c.contact = draft.contact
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

  /** Removes the card; it becomes ignored (scans do not add it back) and the toast offers to undo it for a few seconds. */
  const remove = async () => {
    const removed: CardConfig = { id: card.id, accountId: card.accountId, fiDeviceId: card.fiDeviceId, displayName: card.displayName, role: card.role, limitGb: card.limitGb, warningPercent: card.warningPercent, autoDisconnect: card.autoDisconnect, contact: card.contact }
    try {
      await saveConfig(state, (cfg) => { cfg.cards = cfg.cards.filter((c) => c.id !== card.id) })
      onSaved()
      onClose()
      toast(`已删除 ${card.displayName}`, {
        duration: 5000,
        action: {
          label: "撤销",
          onClick: async () => {
            try {
              const current = await api<{ version: number; config: BusinessConfig }>("/api/config/export")
              await api("/api/config", { method: "PUT", body: { baseVersion: current.version, config: { ...current.config, cards: [...current.config.cards, removed] } } })
              onSaved()
            } catch (e) {
              toast.error(e instanceof Error ? e.message : String(e))
            }
          },
        },
      })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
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
        <Field data-invalid={!!err("warningPercent")}>
          <FieldLabel htmlFor="w">提醒 %</FieldLabel>
          <Input id="w" type="number" value={draft.warningPercent} onChange={(e) => setDraft({ ...draft, warningPercent: e.target.value })} />
        </Field>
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
        <Field orientation="horizontal">
          <Switch id="ad" checked={draft.autoDisconnect} onCheckedChange={(v) => setDraft({ ...draft, autoDisconnect: v })} />
          <FieldLabel htmlFor="ad">达到限额后自动断开</FieldLabel>
        </Field>
      </FieldGroup>
      <DialogFooter>
        {card.role === "data_only" && (
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="ghost" size="icon" className="mr-auto hover:text-destructive" aria-label={`删除 ${card.displayName}`} />}>
              <Trash2 />
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>删除 {card.displayName}？</AlertDialogTitle>
                <AlertDialogDescription>不再监控这张卡，之后的扫描也不会加回，可以在账号页恢复。</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>取消</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void remove()}>删除</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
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
