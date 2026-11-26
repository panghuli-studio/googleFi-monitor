"use client"

import { useState, type ReactElement } from "react"
import { toast } from "sonner"
import { Check, CardSim, Copy, Hourglass, Link2, Pencil, Plus, Trash2, User, Wrench, X } from "lucide-react"

import { CardName } from "@/components/card-name"
import { ContactEditDialog } from "@/components/contact-edit-dialog"
import { IconButton } from "@/components/contact-icon-button"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "cn"
import { api, type AppState, type ContactView, type Invite } from "@/lib/api"
import { accountName, connectedHandle, type GoTo } from "@/lib/usage-view"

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

function Tip({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}

/** Every data-only card the contact is responsible for, with the account's colour index when there are several accounts. */
function cardRefs(state: AppState, contact: ContactView) {
  return contact.cardIds.flatMap((id) => {
    const card = state.cards.find((c) => c.id === id)
    if (!card) return []
    const account = state.accounts.find((a) => a.id === card.accountId)
    const accountIndex = account ? state.accounts.indexOf(account) : -1
    return [{ id, name: card.displayName, label: `${account ? accountName(state, account) : ""} · ${card.displayName}`, accountIndex, accountTitle: account ? accountName(state, account) : "" }]
  })
}

const UNVERIFIED_TIP: Record<string, string> = { manual: "手动填写，未验证", name: "来自卡名，未验证" }

export function ContactsTab({ state, refresh, goTo }: { state: AppState; refresh: () => void; goTo: GoTo }) {
  const [adding, setAdding] = useState(false)
  const [inviting, setInviting] = useState<string | null>(null)
  const [editing, setEditing] = useState<ContactView | null>(null)
  const [invite, setInvite] = useState<{ name: string; link: string } | null>(null)
  const listed = state.contacts
  const meOk = state.contacts.some((c) => c.isMain && c.connected)
  const manyAccounts = state.accounts.length > 1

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
    <TooltipProvider delay={300}>
      <div className="flex flex-col gap-6">
        {!meOk && (
          <div role="note" className="flex items-center gap-2 rounded-[10px] bg-(--warn-bg) px-3 py-2 text-[0.8125rem]">
            <span aria-hidden className="text-(--warn)">i</span>
            <span className="grow">先连接你的 Telegram</span>
            <IconButton label="去连接" icon={<Link2 className="size-[18px]" />} className="size-8 text-(--brand-text)" onClick={() => goTo("settings")} />
          </div>
        )}
        <section className="flex flex-col rounded-[20px] bg-card p-6 max-md:p-3" aria-label="联系人">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-auto px-3 py-2 text-[0.8125rem] text-muted-foreground max-md:px-2">昵称</TableHead>
                <TableHead className="h-auto px-3 py-2 text-[0.8125rem] text-muted-foreground max-md:px-2">Telegram</TableHead>
                <TableHead className="hidden h-auto px-3 py-2 text-center text-[0.8125rem] text-muted-foreground md:table-cell"><Tip text="负责的卡"><span role="img" aria-label="负责的卡" tabIndex={0} className="inline-flex"><CardSim className="size-4" /></span></Tip></TableHead>
                <TableHead className="h-auto w-px px-3 py-2 text-center text-[0.8125rem] text-muted-foreground max-md:px-2"><Tip text="操作"><span role="img" aria-label="操作" tabIndex={0} className="inline-flex"><Wrench className="size-4" /></span></Tip></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listed.map((c) => {
                const handle = connectedHandle(state, c)
                const source = c.telegramSource === "verified" ? null : (c.telegramSource ?? (handle ? "name" : null))
                const note = source ? UNVERIFIED_TIP[source] : undefined
                return (
                  <TableRow key={c.key} className="text-[0.9375rem] hover:bg-transparent">
                    <TableCell className="p-3 max-md:px-2"><span className="block max-w-36 truncate font-semibold">{c.name}</span></TableCell>
                    <TableCell className="p-3 max-md:px-2">
                      {c.connected ? (
                        <Tip text={note ? `已接通，点击发送测试消息（${note}）` : "已接通，点击发送测试消息"}>
                          <Button type="button" variant="ghost" size="sm" className={cn("-ml-1 h-auto cursor-pointer rounded-md px-1 py-0.5 text-sm font-medium hover:bg-transparent hover:underline", !note && "text-(--ok) hover:text-(--ok)")} aria-label={`${handle ? `@${handle}，` : ""}发测试消息给 ${c.name}`} onClick={() => void test(c)}>{handle ? `@${handle}` : "—"}</Button>
                        </Tip>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Tip text={`${c.isMain ? "去基本设置确认本人身份" : c.invitePending ? "等待对方点开始，点击重新邀请" : "点击发送邀请"}${c.telegramUsername && c.telegramSource && c.telegramSource !== "verified" ? `（${UNVERIFIED_TIP[c.telegramSource]}）` : ""}`}>
                            <Button type="button" variant="ghost" size="sm" className="-ml-1 h-auto cursor-pointer rounded-md px-1 py-0.5 text-sm font-normal hover:bg-transparent hover:underline" aria-label={`${c.telegramUsername ? `@${c.telegramUsername}，` : ""}${c.isMain ? "确认本人身份" : `邀请 ${c.name}`}`} disabled={inviting === c.key} aria-busy={inviting === c.key} onClick={() => (c.isMain || !state.telegram.configured ? goTo("settings") : void reinvite(c))}>{c.telegramUsername ? `@${c.telegramUsername}` : "—"}</Button>
                          </Tip>
                          {c.invitePending && (
                            <Tip text="等待对方点开始"><span role="img" aria-label="等待对方点开始" tabIndex={0} className="inline-flex text-(--warn)"><Hourglass className="size-4" /></span></Tip>
                          )}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden p-3 md:table-cell">
                      <div className="flex flex-col items-center gap-0.5">
                        {cardRefs(state, c).map((r) => (
                          <Button key={r.id} type="button" variant="ghost" size="sm" className="h-auto max-w-56 min-w-0 gap-1.5 rounded-md px-1 py-0.5 font-normal text-muted-foreground hover:bg-transparent hover:text-(--brand-text) hover:underline" aria-label={`查看 ${r.label}`} title={r.label} onClick={() => goTo("overview", { cardId: r.id })}>
                            {manyAccounts && <span title={r.accountTitle} aria-hidden className="text-[0.625rem] leading-none" style={{ color: `var(--acct-${(r.accountIndex % 5) + 1})` }}>●</span>}
                            <span className="truncate">{r.name}</span>
                          </Button>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="w-px p-3 max-md:px-2">
                      <div className="flex items-center justify-end">
                        <IconButton label={`编辑 ${c.name}`} tip="编辑" icon={<Pencil className="size-[18px]" />} onClick={() => setEditing(c)} />
                        {c.isMain
                          ? <IconButton label={`删除 ${c.name}（主卡联系人，先给主卡换联系人）`} tip="主卡联系人，先给主卡换联系人" icon={<Trash2 className="size-[18px]" />} disabled />
                          : <IconButton label={`删除 ${c.name}`} tip="删除" icon={<Trash2 className="size-[18px]" />} danger onClick={() => void remove(c)} />}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {listed.length === 0 && <div role="img" aria-label="还没有联系人" className="flex flex-col items-center gap-3 px-4 py-12 text-muted-foreground"><User className="size-10" /></div>}
          <div data-testid="add-row" className="flex justify-end border-t px-3 pt-2 max-md:px-2">
            <IconButton outline label="添加联系人" tip={meOk ? "添加联系人" : "先连接 Telegram"} icon={<Plus className="size-[18px]" />} disabled={!meOk} onClick={() => setAdding(true)} />
          </div>
        </section>
        <AddContactDialog open={adding} onOpenChange={setAdding} state={state} onSaved={(inv) => { refresh(); setInvite(inv) }} />
        <ContactEditDialog contact={editing} onClose={() => setEditing(null)} onSaved={refresh} />
        <InviteDialog invite={invite} onClose={() => setInvite(null)} />
      </div>
    </TooltipProvider>
  )
}

/** Name plus the cards the contact looks after; saving returns an invite link. */
function AddContactDialog({ open, onOpenChange, state, onSaved }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  state: AppState
  onSaved: (invite: { name: string; link: string }) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>{open && <AddForm state={state} onClose={() => onOpenChange(false)} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  )
}

function AddForm({ state, onClose, onSaved }: { state: AppState; onClose: () => void; onSaved: (invite: { name: string; link: string }) => void }) {
  const [name, setName] = useState("")
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const dataCards = state.cards.filter((c) => c.role === "data_only")
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const body = { name: name.trim(), cardIds: [...picked] }
    const inv = await run(() => api<Invite>("/api/contacts", { method: "POST", body }))
    if (inv) { onSaved({ name: body.name, link: inv.link }); onClose() }
    setBusy(false)
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
      <DialogHeader><DialogTitle>添加联系人</DialogTitle></DialogHeader>
      <Field>
        <FieldLabel htmlFor="contact-name">昵称</FieldLabel>
        <Input id="contact-name" required autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="p-0 text-[0.8125rem] text-muted-foreground">负责的卡</legend>
        <div className="flex flex-col rounded-[14px] border">
          {dataCards.map((c) => (
            <Label key={c.id} className="flex items-center gap-3 border-t px-4 py-3 first:border-t-0">
              <Checkbox checked={picked.has(c.id)} onCheckedChange={() => toggle(c.id)} />
              <span className="inline-flex min-w-0 items-center gap-1">
                {state.accounts.length > 1 && <span className="text-muted-foreground">{accountName(state, state.accounts.find((a) => a.id === c.accountId)!)} ·</span>}
                <CardName card={c} index={state.cards.indexOf(c)} keySlot={false} />
              </span>
            </Label>
          ))}
          {dataCards.length === 0 && <p className="px-4 py-3 text-[0.8125rem] text-muted-foreground">没有副卡</p>}
        </div>
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>取消</Button>
        <Button type="submit" disabled={busy || !name.trim()}>添加并生成邀请链接</Button>
      </DialogFooter>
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
      <DialogContent showCloseButton={false}>
        {invite && (
          <div className="flex flex-col gap-4">
            <DialogHeader><DialogTitle>邀请 {invite.name}</DialogTitle></DialogHeader>
            <p className="text-muted-foreground">把链接发给对方，对方点「开始」后自动接通。24 小时内有效，仅限一次。</p>
            <div className="flex items-center gap-3">
              <Input readOnly value={invite.link} aria-label="邀请链接" className="grow" onFocus={(e) => e.currentTarget.select()} />
              <IconButton outline label="复制" tip={copied ? "已复制" : "复制"} icon={copied ? <Check className="size-[18px]" /> : <Copy className="size-[18px]" />} onClick={() => void copy()} />
            </div>
            <div className="flex items-center gap-3" role="status"><span className="size-4 animate-spin rounded-full border-2 border-border border-t-(--brand-text)" /><p className="text-[0.8125rem] text-muted-foreground">等待对方点「开始」…</p></div>
            <div className="flex justify-end"><IconButton outline label="关闭" icon={<X className="size-[18px]" />} onClick={onClose} /></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
