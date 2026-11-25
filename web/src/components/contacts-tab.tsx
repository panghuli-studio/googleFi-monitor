"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Copy, Link2, Pencil, Send, Trash2, UserPlus } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, fmtTime, type AppState, type ContactView, type Invite } from "@/lib/api"

function useRunner(refresh: () => void) {
  const [busy, setBusy] = useState(false)
  const run = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(true)
    try {
      const r = await fn()
      if (ok) toast.success(ok)
      return r
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      refresh()
    }
  }
  return { busy, run }
}

export function ConnectionBadge({ contact }: { contact: ContactView | undefined }) {
  if (!contact) return <Badge variant="outline">未邀请</Badge>
  if (contact.connected) return <Badge variant="secondary">已接通</Badge>
  if (contact.invitePending) return <Badge variant="outline">等待接通</Badge>
  return <Badge variant="destructive">未接通</Badge>
}

function InviteLink({ invite }: { invite: Invite }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite.link)
      toast.success("已复制邀请链接")
    } catch {
      toast.error("复制失败，请手动选中链接复制")
    }
  }
  return (
    <Field>
      <FieldLabel htmlFor={`inv-${invite.contactKey}`}>邀请链接（一次性）</FieldLabel>
      <div className="flex gap-2">
        <Input id={`inv-${invite.contactKey}`} readOnly value={invite.link} onFocus={(e) => e.currentTarget.select()} />
        <Button variant="outline" size="icon" aria-label="复制邀请链接" onClick={copy}>
          <Copy />
        </Button>
      </div>
      <FieldDescription>
        在手机上打开链接并点 Start，机器人会回复确认消息，这里随即显示“已接通”。{fmtTime(invite.expiresAt)} 前有效，只能用一次。
      </FieldDescription>
    </Field>
  )
}

const noBot = (s: AppState) => (!s.telegram.botUsername ? "先设置 Telegram bot token，才能生成邀请链接。" : null)

export function MainContactCard({ state, refresh }: { state: AppState; refresh: () => void }) {
  const { busy, run } = useRunner(refresh)
  const [invite, setInvite] = useState<Invite | null>(null)
  const main = state.contacts.find((c) => c.isMain)
  const blocked = noBot(state) ?? (state.cards.some((c) => c.role === "main") ? null : "先扫描卡片。")

  // The main contact is the user themself, so the link opens Telegram directly instead of being shown.
  const generate = async () => {
    const r = await run(() => api<Invite>("/api/contacts/main/invite", { method: "POST" }))
    if (!r) return
    setInvite(r)
    window.open(r.link, "_blank", "noopener")
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          主卡联系人 <ConnectionBadge contact={main} />
        </CardTitle>
        <CardDescription>
          主卡联系人就是管理员：收到登录失效、采集失败等管理通知，可以用 /usage 查看所有卡。
          {main?.connected && main.connectedAt ? ` 已于 ${fmtTime(main.connectedAt)} 接通。` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Button variant={main?.connected ? "outline" : "default"} disabled={busy || !!blocked} onClick={generate}>
            <Link2 /> {main?.connected ? "重新连接" : invite ? "再次打开 Telegram" : "在 Telegram 里连接"}
          </Button>
          {main?.connected && (
            <Button variant="outline" disabled={busy} onClick={() => run(() => api("/api/telegram/test", { method: "POST", body: { contactKey: main.key } }), "测试消息已发送")}>
              <Send /> 发送测试消息
            </Button>
          )}
        </div>
        {blocked && <FieldDescription>{blocked}</FieldDescription>}
      </CardContent>
    </Card>
  )
}

function CardPicker({ state, value, onChange }: { state: AppState; value: string[]; onChange: (v: string[]) => void }) {
  const dataCards = state.cards.filter((c) => c.role === "data_only")
  return (
    <FieldSet>
      <FieldLegend variant="label">关联的副卡</FieldLegend>
      {dataCards.length === 0 && <FieldDescription>还没有副卡，先扫描卡片。</FieldDescription>}
      <FieldGroup data-slot="checkbox-group" className="gap-2">
        {dataCards.map((card) => {
          const owner = state.contacts.find((c) => c.key === card.contact && !value.includes(card.id))
          return (
            <Field key={card.id} orientation="horizontal">
              <Checkbox
                id={`pick-${card.id}`}
                checked={value.includes(card.id)}
                onCheckedChange={(on) => onChange(on ? [...value, card.id] : value.filter((x) => x !== card.id))}
              />
              <FieldLabel htmlFor={`pick-${card.id}`} className="font-normal">
                {card.displayName}
                {owner && <span className="text-muted-foreground">（当前：{owner.name}，勾选后改为此联系人）</span>}
              </FieldLabel>
            </Field>
          )
        })}
      </FieldGroup>
    </FieldSet>
  )
}

function EditContactDialog({ state, contact, onClose, refresh }: { state: AppState; contact: ContactView; onClose: () => void; refresh: () => void }) {
  const { busy, run } = useRunner(refresh)
  const [name, setName] = useState(contact.name)
  const [cardIds, setCardIds] = useState(contact.cardIds)
  const save = async () => {
    const ok = await run(() => api(`/api/contacts/${contact.key}`, { method: "PUT", body: { name, cardIds } }), "已保存")
    if (ok) onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>编辑联系人</DialogTitle>
          <DialogDescription>改名称和关联的副卡；Telegram 接通状态不变。</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="ec-name">名称</FieldLabel>
            <Input id="ec-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <CardPicker state={state} value={cardIds} onChange={setCardIds} />
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button disabled={busy || !name.trim()} onClick={save}>
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function SubContactsCard({ state, refresh }: { state: AppState; refresh: () => void }) {
  const { busy, run } = useRunner(refresh)
  const [name, setName] = useState("")
  const [cardIds, setCardIds] = useState<string[]>([])
  const [invites, setInvites] = useState<Record<string, Invite>>({})
  const [editing, setEditing] = useState<ContactView | null>(null)
  const subs = state.contacts.filter((c) => !c.isMain)
  const blocked = noBot(state)
  const remember = (r: Invite | undefined) => r && setInvites((m) => ({ ...m, [r.contactKey]: r }))

  const add = async () => {
    const r = await run(() => api<Invite>("/api/contacts", { method: "POST", body: { name, cardIds } }), "已添加，把邀请链接发给对方")
    if (r) {
      remember(r)
      setName("")
      setCardIds([])
    }
  }

  const pendingInvites = subs.filter((c) => !c.connected && invites[c.key])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">副卡联系人</CardTitle>
        <CardDescription>每个联系人一条专属邀请链接，对方点开按 Start 后接通。未接通的联系人收不到任何通知；接通后可用 /usage 查看自己关联的卡。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead>状态</TableHead>
              <TableHead className="hidden md:table-cell">关联的卡</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {subs.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="text-center text-muted-foreground">
                  还没有副卡联系人
                </TableCell>
              </TableRow>
            )}
            {subs.map((p) => (
              <TableRow key={p.key}>
                <TableCell className="font-medium">{p.name}</TableCell>
                <TableCell>
                  <ConnectionBadge contact={p} />
                  {!p.connected && <span className="ml-2 text-xs text-muted-foreground">不接收通知</span>}
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {p.cardIds.map((id) => state.cards.find((c) => c.id === id)?.displayName ?? id).join("、") || "—"}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy || !!blocked}
                    onClick={async () => remember(await run(() => api<Invite>(`/api/contacts/${p.key}/invite`, { method: "POST" }), "已生成新链接，旧链接作废"))}
                  >
                    <Link2 /> {p.connected ? "重新接通" : "邀请链接"}
                  </Button>
                  {p.connected && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api("/api/telegram/test", { method: "POST", body: { contactKey: p.key } }), `测试消息已发送给 ${p.name}`)}>
                      <Send /> 测试
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" aria-label={`编辑 ${p.name}`} disabled={busy} onClick={() => setEditing(p)}>
                    <Pencil />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`删除 ${p.name}`} disabled={busy} onClick={() => run(() => api(`/api/contacts/${p.key}`, { method: "DELETE" }), "已删除联系人")}>
                    <Trash2 />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {pendingInvites.map((c) => (
          <div key={c.key} className="flex flex-col gap-2">
            <p className="text-sm font-medium">{c.name}</p>
            <InviteLink invite={invites[c.key]} />
          </div>
        ))}

        <FieldGroup className="max-w-md">
          <Field>
            <FieldLabel htmlFor="nc-name">新联系人名称</FieldLabel>
            <Input id="nc-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <CardPicker state={state} value={cardIds} onChange={setCardIds} />
          <Button className="w-fit" disabled={busy || !!blocked || !name.trim()} onClick={add}>
            <UserPlus /> 添加并生成邀请链接
          </Button>
          {blocked && <FieldDescription>{blocked}</FieldDescription>}
        </FieldGroup>
      </CardContent>
      {editing && <EditContactDialog state={state} contact={editing} onClose={() => setEditing(null)} refresh={refresh} />}
    </Card>
  )
}

export function ContactsTab({ state, refresh }: { state: AppState; refresh: () => void }) {
  return (
    <div className="flex flex-col gap-6">
      <MainContactCard state={state} refresh={refresh} />
      <SubContactsCard state={state} refresh={refresh} />
    </div>
  )
}
