"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Activity, Check, CardSim, Copy, Link2, Pencil, Plus, Send, Trash2, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { CardName } from "@/components/card-name"
import { cn } from "cn"
import { api, type AppState, type ContactView, type Invite } from "@/lib/api"
import { accountName } from "@/lib/usage-view"

const ICON_BTN = "inline-flex size-9 items-center justify-center rounded-full border border-transparent hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
const BTN = "inline-flex min-h-10 items-center justify-center gap-2 rounded-[14px] border px-4 font-medium hover:bg-secondary"
const BTN_PRIMARY = "inline-flex min-h-10 items-center justify-center gap-2 rounded-[14px] border border-primary bg-primary px-4 font-medium text-primary-foreground hover:brightness-110 disabled:opacity-50"

async function run<T>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> {
  try {
    const out = await fn()
    if (ok) toast.success(ok)
    return out
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e))
    return undefined
  }
}

/** "账号 · 卡名" for every data-only card the contact is responsible for. */
function cardLabels(state: AppState, contact: ContactView) {
  return contact.cardIds.map((id) => {
    const card = state.cards.find((c) => c.id === id)
    const account = state.accounts.find((a) => a.id === card?.accountId)
    return card ? `${account ? accountName(state, account) : ""} · ${card.displayName}` : id
  })
}

function Status({ contact, onInvite, busy, configured }: { contact: ContactView; onInvite: () => void; busy: boolean; configured: boolean }) {
  if (contact.connected) return <span className="rounded-full bg-(--ok-bg) px-2.5 py-0.5 text-[0.8125rem] text-(--ok)">已接通</span>
  if (contact.invitePending) return <span className="rounded-full bg-(--warn-bg) px-2.5 py-0.5 text-[0.8125rem] text-(--warn)" title="接通前收不到提醒；用量达到限额时仍会抄送给你">等待对方点开始</span>
  return <Button type="button" variant="ghost" size="icon-lg" className={ICON_BTN} aria-label={configured ? `邀请 ${contact.name}` : "先连接 Telegram"} title={configured ? `邀请 ${contact.name}` : "先连接 Telegram"} disabled={busy} aria-busy={busy} onClick={onInvite}><Send className="size-[18px]" /></Button>
}

export function ContactsTab({ state, refresh, goTo }: { state: AppState; refresh: () => void; goTo: (tab: string) => void }) {
  const [adding, setAdding] = useState(false)
  const [inviting, setInviting] = useState<string | null>(null)
  const [editing, setEditing] = useState<ContactView | null>(null)
  const [invite, setInvite] = useState<{ name: string; link: string } | null>(null)
  const listed = state.contacts
  const meOk = state.contacts.some((c) => c.isMain && c.connected)
  const th = "px-3 py-2 text-left text-[0.8125rem] font-medium text-muted-foreground"

  const reinvite = async (c: ContactView) => {
    setInviting(c.key)
    try {
      const r = await run(() => api<Invite>(`/api/contacts/${c.key}/invite`, { method: "POST" }))
      if (r) { setInvite({ name: c.name, link: r.link }); refresh() }
    } finally { setInviting(null) }
  }
  const test = async (c: ContactView) => {
    const result = await run(() => api<{ queued?: boolean }>("/api/telegram/test", { method: "POST", body: { contactKey: c.key } }))
    if (result) toast.success(result.queued ? "测试消息已提交发送" : "测试消息已发送")
  }
  const remove = async (c: ContactView) => { if (await run(() => api(`/api/contacts/${c.key}`, { method: "DELETE" }))) refresh() }

  return (
    <div className="flex flex-col gap-6">
      {!meOk && (
        <div role="note" className="flex items-center gap-2 rounded-[10px] bg-(--warn-bg) px-3 py-2 text-[0.8125rem]">
          <span aria-hidden className="text-(--warn)">i</span>
          <span className="grow">先连接你的 Telegram</span>
          <button type="button" className="inline-flex text-(--brand-text)" aria-label="去连接" title="去连接" onClick={() => goTo("settings")}><Link2 className="size-[18px]" /></button>
        </div>
      )}
      <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6" aria-label="联系人">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">联系人</h2>
          <button type="button" className="inline-flex size-9 items-center justify-center rounded-full border border-primary bg-primary text-primary-foreground hover:brightness-110 disabled:opacity-50" aria-label="添加联系人" title={meOk ? "添加联系人" : "先连接你的 Telegram"} disabled={!meOk} onClick={() => setAdding(true)}>
            <Plus className="size-[18px]" />
          </button>
        </div>
        {listed.length === 0 ? (
          <p className="text-muted-foreground">还没有联系人</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b">
                  <th className={th}>昵称</th>
                  <th className={th}>Telegram 用户名</th>
                  <th className={th}><span title="状态"><Activity className="size-4" /><span className="sr-only">状态</span></span></th>
                  <th className={cn(th, "hidden md:table-cell")}><span title="负责的卡"><CardSim className="size-4" /><span className="sr-only">负责的卡</span></span></th>
                  <th className={th}><span className="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody>
                {listed.map((c) => (
                  <tr key={c.key} className="border-b last:border-b-0">
                    <td className="p-3"><span className="inline-flex items-center gap-1"><b>{c.name}</b><button type="button" className={ICON_BTN} aria-label={`编辑昵称 ${c.name}`} title="编辑昵称" onClick={() => setEditing(c)}><Pencil className="size-[18px]" /></button></span></td>
                    <td className="p-3">{c.telegramUsername ? `@${c.telegramUsername}` : "—"}</td>
                    <td className="p-3">{c.isMain && !c.connected ? <button type="button" className={ICON_BTN} aria-label="确认本人身份" title="在基本设置确认本人身份" onClick={() => goTo("settings")}><Link2 className="size-[18px]" /></button> : <Status contact={c} onInvite={() => state.telegram.configured ? void reinvite(c) : goTo("settings")} busy={inviting === c.key} configured={state.telegram.configured} />}</td>
                    <td className="hidden p-3 md:table-cell"><span className="inline-flex flex-wrap gap-x-3 gap-y-1">{cardLabels(state, c).map((l) => <span key={l} className="whitespace-nowrap">{l}</span>)}</span></td>
                    <td className="whitespace-nowrap p-3 text-right">
                      {c.connected && <button type="button" className={ICON_BTN} aria-label={`发测试消息给 ${c.name}`} title="发测试消息" onClick={() => void test(c)}><Send className="size-[18px]" /></button>}
                      {!c.isMain && <button type="button" className={cn(ICON_BTN, "hover:bg-(--bad-bg) hover:text-(--bad)")} aria-label={`删除 ${c.name}`} title="删除" onClick={() => void remove(c)}><Trash2 className="size-[18px]" /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <ContactDialog open={adding} onOpenChange={setAdding} state={state} onSaved={(inv) => { refresh(); if (inv) setInvite(inv) }} />
      <ContactDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} state={state} contact={editing ?? undefined} onSaved={() => refresh()} />
      <InviteDialog invite={invite} onClose={() => setInvite(null)} />
    </div>
  )
}

/** Add (name + the cards the contact looks after, then an invite link) or edit (same fields, no new link). */
function ContactDialog({ open, onOpenChange, state, contact, onSaved }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  state: AppState
  contact?: ContactView
  onSaved: (invite?: { name: string; link: string }) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>{open && <ContactForm key={contact?.key ?? "new"} state={state} contact={contact} onClose={() => onOpenChange(false)} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  )
}

function ContactForm({ state, contact, onClose, onSaved }: { state: AppState; contact?: ContactView; onClose: () => void; onSaved: (invite?: { name: string; link: string }) => void }) {
  const [name, setName] = useState(contact?.name ?? "")
  const [picked, setPicked] = useState<Set<string>>(new Set(contact?.cardIds ?? []))
  const [busy, setBusy] = useState(false)
  const dataCards = state.cards.filter((c) => c.role === "data_only")
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const body = contact ? { name: name.trim() } : { name: name.trim(), cardIds: [...picked] }
    if (contact) {
      if (await run(() => api(`/api/contacts/${contact.key}`, { method: "PUT", body }), "已保存")) { onSaved(); onClose() }
    } else {
      const inv = await run(() => api<Invite>("/api/contacts", { method: "POST", body }))
      if (inv) { onSaved({ name: body.name, link: inv.link }); onClose() }
    }
    setBusy(false)
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
      <DialogHeader><DialogTitle>{contact ? "编辑昵称" : "添加联系人"}</DialogTitle></DialogHeader>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="contact-name">昵称</label>
        <input id="contact-name" required className="min-h-10 rounded-[14px] border bg-card px-3" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {!contact && <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="p-0 text-[0.8125rem] text-muted-foreground">负责的卡</legend>
        <div className="flex flex-col rounded-[14px] border">
          {dataCards.map((c) => (
            <label key={c.id} className="flex items-center gap-3 border-t px-4 py-3 first:border-t-0">
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
              <span className="inline-flex min-w-0 items-center gap-1">
                {state.accounts.length > 1 && <span className="text-muted-foreground">{accountName(state, state.accounts.find((a) => a.id === c.accountId)!)} ·</span>}
                <CardName card={c} index={state.cards.indexOf(c)} keySlot={false} />
              </span>
            </label>
          ))}
          {dataCards.length === 0 && <p className="px-4 py-3 text-[0.8125rem] text-muted-foreground">没有副卡</p>}
        </div>
      </fieldset>}
      <div className="flex justify-end gap-3">
        <button type="button" className={BTN} onClick={onClose}>取消</button>
        <button type="submit" className={BTN_PRIMARY} disabled={busy || !name.trim()}>{contact ? "保存" : "添加并生成邀请链接"}</button>
      </div>
    </form>
  )
}

function InviteDialog({ invite, onClose }: { invite: { name: string; link: string } | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    if (!invite) return
    try {
      await navigator.clipboard.writeText(invite.link)
      setCopied(true)
    } catch {
      toast.error("无法复制，请手动选中链接")
    }
  }
  return (
    <Dialog open={!!invite} onOpenChange={(o) => { if (!o) { setCopied(false); onClose() } }}>
      <DialogContent>
        {invite && (
          <div className="flex flex-col gap-4">
            <DialogHeader><DialogTitle>邀请 {invite.name}</DialogTitle></DialogHeader>
            <p className="text-muted-foreground">把链接发给对方，对方点「开始」后自动接通。24 小时内有效，仅限一次。</p>
            <div className="flex items-center gap-3">
              <input readOnly value={invite.link} aria-label="邀请链接" className="min-h-10 grow rounded-[14px] border bg-background px-3" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className={cn(ICON_BTN, "border-border")} aria-label="复制" title={copied ? "已复制" : "复制"} onClick={() => void copy()}>{copied ? <Check className="size-[18px]" /> : <Copy className="size-[18px]" />}</button>
            </div>
            <div className="flex items-center gap-3" role="status"><span className="size-4 animate-spin rounded-full border-2 border-border border-t-(--brand-text)" /><p className="text-[0.8125rem] text-muted-foreground">等待对方点「开始」…</p></div>
            <div className="flex justify-end"><button type="button" className={cn(ICON_BTN, "border-border")} aria-label="关闭" title="关闭" onClick={onClose}><X className="size-[18px]" /></button></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
