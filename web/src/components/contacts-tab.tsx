"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { useNativeClient } from "@/lib/native-platform"
import { Check, CardSim, Copy, Hourglass, Plus, Send, Trash2, User, Wrench } from "lucide-react"

import { CardName } from "@/components/card-name"
import { ContactEditDialog } from "@/components/contact-edit-dialog"
import { IconButton, IconTip } from "@/components/icon-tip"
import { Button } from "@/components/ui/button"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "cn"
import { api, type AppState, type ContactView, type Invite } from "@/lib/api"
import { accountName, connectedHandle, telegramIdOf, type GoTo } from "@/lib/usage-view"
import { useTranslation } from "@/lib/i18n"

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

/** Every data-only card the contact is responsible for, with the account's colour index when there are several accounts. */
function cardRefs(state: AppState, contact: ContactView) {
  return contact.cardIds.flatMap((id) => {
    const card = state.cards.find((c) => c.id === id)
    if (!card || card.disconnected) return []
    const account = state.accounts.find((a) => a.id === card.accountId)
    const accountIndex = account ? state.accounts.indexOf(account) : -1
    return [{ id, name: card.displayName, label: `${account ? accountName(state, account) : ""} · ${card.displayName}`, accountIndex, accountTitle: account ? accountName(state, account) : "" }]
  })
}

const UNVERIFIED_TIP: Record<string, "tg_manual" | "tg_name"> = { manual: "tg_manual", name: "tg_name" }

export function ContactsTab({ state, refresh, goTo, readOnly = false, hosted = false }: { state: AppState; refresh: () => void; goTo: GoTo; readOnly?: boolean; hosted?: boolean }) {
  const { t } = useTranslation()
  const native = useNativeClient()
  const [adding, setAdding] = useState(false)
  const [inviting, setInviting] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ contact: ContactView; version: number } | null>(null)
  const [removing, setRemoving] = useState<{ contact: ContactView; version: number } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const cancelDelete = useRef<HTMLButtonElement>(null)
  const [invite, setInvite] = useState<PendingInvite | null>(null)
  const listed = state.contacts
  const manyAccounts = state.accounts.length > 1

  const reinvite = async (c: ContactView) => {
    if (readOnly) return
    setInviting(c.key)
    try {
      const r = await run(() => api<Invite>(`/api/contacts/${c.key}/invite`, { method: "POST" }))
      if (r) { setInvite({ name: c.name, link: r.link, username: connectedHandle(state, c) }); refresh() }
    } finally { setInviting(null) }
  }
  const copyWechat = async (value: string) => {
    try { await navigator.clipboard.writeText(value); toast.success(t("contacts.wechatCopied")) }
    catch { toast.error(t("contacts.copyFailed")) }
  }
  const remove = async (c: ContactView, baseVersion = state.configVersion) => {
    if (readOnly || deleting) return
    setDeleting(true)
    try {
      if (await run(() => api(`/api/contacts/${c.key}`, { method: "DELETE", body: { baseVersion } }))) { refresh(); setRemoving(null) }
    } finally { setDeleting(false) }
  }

  return (
    <>
      <div className="flex flex-col gap-6">
        <section className="contacts-surface flex flex-col rounded-[20px] bg-card p-6 max-md:p-3" aria-label={t("nav.contacts")}>
          {native ? <div className="mobile-contact-list">{listed.map((c) => <div className="mobile-contact-row" key={c.key}>
            <Button variant="ghost" className="mobile-contact-edit" aria-label={t("pricing.editContact", { name: c.name })} data-testid={`contact-row-${c.key}`} onDoubleClick={() => { if (!readOnly) setEditing({ contact: c, version: state.configVersion }) }} onClick={(e) => { if (e.detail === 0 && !readOnly) setEditing({ contact: c, version: state.configVersion }) }}><span className="mobile-contact-avatar" aria-hidden>{c.name.slice(0, 1)}</span><span className="mobile-contact-details"><strong>{c.name}</strong><small>{connectedHandle(state, c) ? `@${connectedHandle(state, c)}` : t("card.noContact")}</small><small>{t("contacts.wechat")}: {c.wechat || "—"}</small><span className="mobile-contact-cards">{cardRefs(state, c).map((card) => <span key={card.id}>{card.name}</span>)}</span></span></Button>
            {!c.isMain && <IconButton tip="del" label={t("common.deleteName", { name: c.name })} icon={<Trash2 />} disabled={readOnly || deleting} onClick={() => setRemoving({ contact: c, version: state.configVersion })} />}
          </div>)}</div> : <Table className={hosted ? "table-fixed md:table-auto" : undefined}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={cn(hosted && "max-md:w-[28%]", "h-auto px-3 py-2 text-[0.8125rem] text-muted-foreground max-md:px-2")}>{t("contacts.name")}</TableHead>
                <TableHead className={cn(hosted && "max-md:w-[44%]", "h-auto px-3 py-2 text-[0.8125rem] text-muted-foreground max-md:px-2")}>Telegram</TableHead>
                <TableHead className="hidden h-auto px-3 py-2 text-[0.8125rem] text-muted-foreground md:table-cell">{t("contacts.wechat")}</TableHead>
                <TableHead className="hidden h-auto px-3 py-2 text-center text-[0.8125rem] text-muted-foreground md:table-cell"><IconTip id="th_sim"><CardSim className="size-4" /></IconTip></TableHead>
                <TableHead className={cn(hosted && "max-md:w-[28%]", "h-auto w-px px-3 py-2 text-center text-[0.8125rem] text-muted-foreground max-md:px-2")}><IconTip id="th_wrench"><Wrench className="size-4" /></IconTip></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listed.map((c) => {
                const handle = connectedHandle(state, c)
                const source = c.telegramSource === "verified" ? null : (c.telegramSource ?? (handle ? "name" : null))
                const note = source ? UNVERIFIED_TIP[source] : undefined
                const wechat = c.wechat
                const wechatButton = wechat ? <IconTip id="copy_wechat" label={t("contacts.copyWechat", { id: wechat })} render={<Button type="button" variant="ghost" size="sm" className="-ml-1 h-auto min-w-0 max-w-full rounded-md px-1 py-0.5 font-normal text-muted-foreground hover:bg-transparent hover:underline" onClick={() => void copyWechat(wechat)} />}><span className="truncate">{wechat}</span></IconTip> : null
                return (
                  <TableRow key={c.key} data-testid={`contact-row-${c.key}`} tabIndex={readOnly ? undefined : 0} aria-label={t("pricing.editContact", { name: c.name })} title={t("pricing.editContact", { name: c.name })} className="text-[0.9375rem] hover:bg-transparent focus-visible:outline focus-visible:outline-ring" onDoubleClick={(e) => { if (!readOnly && !(e.target as HTMLElement).closest("button, a, input, select")) setEditing({ contact: c, version: state.configVersion }) }} onKeyDown={(e) => { if (!readOnly && e.target === e.currentTarget && e.key === "Enter") { e.preventDefault(); setEditing({ contact: c, version: state.configVersion }) } }}>
                    <TableCell className="p-3 max-md:px-2"><span className="block max-w-36 truncate font-semibold">{c.name}</span></TableCell>
                    <TableCell className="p-3 max-md:px-2">
                      <span className="inline-flex max-w-full items-center gap-1">
                        {handle ? <IconTip id="open_telegram" label={t("contacts.openTelegram", { name: handle })} render={<a href={`https://t.me/${encodeURIComponent(handle)}`} target="_blank" rel="noreferrer" className={cn("inline-flex min-w-0 items-center rounded-md px-1 py-0.5 text-sm hover:underline focus-visible:outline focus-visible:outline-ring", hosted && "min-h-9", c.connected && !note ? "font-medium text-(--ok)" : "text-foreground")} />}><span className="truncate">@{handle}</span></IconTip> : c.connected ? <span>—</span> : null}
                        {!c.connected && <IconTip id={c.isMain ? "tg_confirm_me" : c.invitePending ? "tg_reinvite" : "tg_invite"} render={<Button type="button" variant="ghost" size="sm" className={cn(hosted && "min-h-9 min-w-9", "h-auto shrink-0 rounded-md px-1 py-0.5 hover:bg-transparent")} aria-label={c.isMain ? t("contacts.confirmMe") : t("contacts.inviteLabel", { name: c.name })} disabled={readOnly || inviting === c.key} aria-busy={inviting === c.key} onClick={() => (c.isMain || !state.telegram.configured ? goTo("settings") : void reinvite(c))} />}>{handle ? <Send aria-hidden className="size-4" /> : "—"}</IconTip>}
                        {c.invitePending && <IconTip id="pend" className="text-(--warn)"><Hourglass className="size-4" /></IconTip>}
                      </span>
                      {wechatButton && <span className="mt-1 flex min-w-0 items-center text-xs text-muted-foreground md:hidden"><span className="shrink-0">{t("contacts.wechat")}：</span>{wechatButton}</span>}
                    </TableCell>
                    <TableCell className="hidden max-w-48 p-3 md:table-cell">{wechatButton || "—"}</TableCell>
                    <TableCell className="hidden p-3 md:table-cell">
                      <div className="flex flex-col items-center gap-0.5">
                        {cardRefs(state, c).map((r) => (
                          <Button key={r.id} type="button" variant="ghost" size="sm" className={cn(hosted && "min-h-9 min-w-9 max-w-full", "h-auto max-w-56 min-w-0 gap-1.5 rounded-md px-1 py-0.5 font-normal text-muted-foreground hover:bg-transparent hover:text-(--brand-text) hover:underline")} aria-label={t("contacts.viewCard", { name: r.label })} title={r.label} onClick={() => goTo("overview", { cardId: r.id })}>
                            {manyAccounts && <span title={r.accountTitle} aria-hidden className="text-[0.625rem] leading-none" style={{ color: `var(--acct-${(r.accountIndex % 5) + 1})` }}>●</span>}
                            <span className="truncate">{r.name}</span>
                          </Button>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="w-px p-3 max-md:px-2">
                      <div className="flex items-center justify-end">
                        {c.isMain
                          ? <IconButton label={t("contacts.deleteMain", { name: c.name })} tip="del_main" icon={<Trash2 className="size-[18px]" />} disabled />
                          : <IconButton label={t("common.deleteName", { name: c.name })} tip="del" icon={<Trash2 className="size-[18px]" />} danger disabled={readOnly || deleting} onClick={() => hosted ? setRemoving({ contact: c, version: state.configVersion }) : void remove(c)} />}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>}
          {listed.length === 0 && (hosted ? <p className="py-12 text-center text-muted-foreground">{t("hostedData.emptyContacts")}</p> : <div className="flex justify-center px-4 py-12 text-muted-foreground"><IconTip id="empty_contacts"><User className="size-10" /></IconTip></div>)}
          <div data-testid="add-row" className="flex justify-end border-t px-3 pt-2 max-md:px-2">
            <IconButton outline label={t("contacts.add")}
 tip="add_contact" icon={<Plus className="size-[18px]" />} disabled={readOnly} onClick={() => setAdding(true)} />
          </div>
        </section>
        <AddContactDialog readOnly={readOnly} open={adding} onOpenChange={setAdding} state={state} onSaved={(inv) => { refresh(); setInvite(inv) }} />
        <ContactEditDialog contact={editing?.contact ?? null} baseVersion={editing?.version} readOnly={readOnly} onClose={() => setEditing(null)} onSaved={refresh} />
        <AlertDialog open={!!removing} onOpenChange={(open) => { if (!open && !deleting) setRemoving(null) }}>
          <AlertDialogContent initialFocus={cancelDelete}>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("hostedData.deleteTitle", { name: removing?.contact.name ?? "" })}</AlertDialogTitle>
              <AlertDialogDescription>{t("hostedData.deleteBody")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel ref={cancelDelete} disabled={deleting}>{t("common.cancel")}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" disabled={readOnly || deleting} onClick={() => { if (removing) void remove(removing.contact, removing.version) }}>{t("common.delete")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <InviteDialog invite={invite} onClose={() => setInvite(null)} />
      </div>
    </>
  )
}

/** Name plus the cards the contact looks after; saving returns an invite link once a bot is configured. */
function AddContactDialog({ open, onOpenChange, state, onSaved, readOnly }: {
  readOnly: boolean
  open: boolean
  onOpenChange: (o: boolean) => void
  state: AppState
  onSaved: (invite: PendingInvite | null) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>{open && <AddForm readOnly={readOnly} state={state} onClose={() => onOpenChange(false)} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  )
}

function AddForm({ state, onClose, onSaved, readOnly }: { readOnly: boolean; state: AppState; onClose: () => void; onSaved: (invite: PendingInvite | null) => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState("")
  const [wechat, setWechat] = useState("")
  const [baseVersion] = useState(state.configVersion)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const dataCards = state.cards.filter((c) => c.role === "data_only" && !c.disconnected)
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || readOnly) return
    setBusy(true)
    if (readOnly) { setBusy(false); return }
    setError(null)
    try {
      const body = { name: name.trim(), cardIds: [...picked], baseVersion, ...(wechat.trim() ? { wechat: wechat.trim() } : {}) }
      const inv = await api<Omit<Invite, "link"> & { link: string | null }>("/api/contacts", { method: "POST", body })
      const username = state.cards.filter((c) => picked.has(c.id)).map((c) => telegramIdOf(c.displayName)).find((id) => id && !/^\d+$/.test(id))
      onSaved(inv.link ? { name: body.name, link: inv.link, username: username ?? null } : null)
      onClose()
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
      <DialogHeader><DialogTitle>{t("contacts.add")}</DialogTitle></DialogHeader>
      <Field>
        <FieldLabel htmlFor="contact-name">{t("contacts.name")}</FieldLabel>
        <Input id="contact-name" required autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="contact-wechat">{t("contacts.wechat")}</FieldLabel>
        <Input id="contact-wechat" maxLength={100} autoComplete="off" value={wechat} onChange={(e) => setWechat(e.target.value)} />
      </Field>
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="p-0 text-[0.8125rem] text-muted-foreground">{t("contacts.cards")}</legend>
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
          {dataCards.length === 0 && <p className="px-4 py-3 text-[0.8125rem] text-muted-foreground">{t("contacts.noDataSims")}</p>}
        </div>
      </fieldset>
      {error && <FieldError>{error}</FieldError>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
        <Button type="submit" disabled={readOnly || busy || !name.trim()}>{t("contacts.addSubmit")}</Button>
      </DialogFooter>
    </form>
  )
}

type PendingInvite = { name: string; link: string; username: string | null }

// Bots cannot message someone who never started them, so the admin's own Telegram sends the link: t.me/<user>?text= opens that chat with a draft.
const chatDraftUrl = (username: string, text: string) => `https://t.me/${username}?text=${encodeURIComponent(text)}`

function InviteDialog({ invite, onClose }: { invite: PendingInvite | null; onClose: () => void }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    if (!invite) return
    try {
      await navigator.clipboard.writeText(invite.link)
      setCopied(true)
    } catch {
      toast.error(t("contacts.copyFailed"))
    }
  }
  return (
    <Dialog open={!!invite} onOpenChange={(o) => { if (!o) { setCopied(false); onClose() } }}>
      <DialogContent>
        {invite && (
          <div className="flex flex-col gap-4">
            <DialogHeader><DialogTitle>{t("contacts.inviteLabel", { name: invite.name })}</DialogTitle></DialogHeader>
            <p className="text-muted-foreground">{t("contacts.inviteBody")}</p>
            <div className="flex items-center gap-3">
              <Input readOnly value={invite.link} aria-label={t("contacts.inviteLink")} className="grow" onFocus={(e) => e.currentTarget.select()} />
              {invite.username
                ? <IconButton outline label={t("contacts.sendInTelegram", { username: invite.username })} tip="send_invite" icon={<Send className="size-[18px]" />} onClick={() => { window.open(chatDraftUrl(invite.username!, invite.link), "_blank", "noopener,noreferrer"); onClose() }} />
                : <IconButton outline label={t("common.copy")}
 tip={copied ? "copied" : "copy"} icon={copied ? <Check className="size-[18px]" /> : <Copy className="size-[18px]" />} onClick={() => void copy()} />}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
