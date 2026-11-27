"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { AlertCircle, Copy, ExternalLink, Lock, Pencil, Plus, Send, Trash2 } from "lucide-react"
import { api } from "@/lib/api"
import { usePlatform } from "@/lib/platform"
import { IconButton, IconTip } from "@/components/icon-tip"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

const CAP = 500

interface Member { email: string; admin: boolean; source: "environment" | "database"; createdAt: number | null; nickname: string; tgId: string }
interface SessionSettings { idleDays: number; maxDays: number }

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.success("已复制")
  } catch { toast.error("复制失败，请手动选择") }
}

function CopyButton({ value, label }: { value: string; label: string }) {
  return <IconButton tip="copy" label={label} size="icon" icon={<Copy />} onClick={() => void copy(value)} />
}

export function AdminAllowlist() {
  const status = usePlatform()
  const { data, error, mutate } = useSWR("/platform/allowlist", (path) => api<{ entries: Member[] }>(path))
  const [editing, setEditing] = useState<Member | "new" | null>(null)
  const [removing, setRemoving] = useState<Member | null>(null)
  const [busy, setBusy] = useState(false)
  const entries = data?.entries ?? []
  const remove = async () => {
    if (!removing) return
    setBusy(true)
    try {
      await api(`/platform/allowlist/${encodeURIComponent(removing.email)}`, { method: "DELETE" })
      setRemoving(null)
      await mutate()
    } catch (e) { toast.error(e instanceof Error ? e.message : "移除失败") }
    finally { setBusy(false) }
  }
  return <section className="flex flex-col gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">白名单</h2><Badge variant="secondary" aria-label={`已添加 ${entries.length}，上限 ${CAP}`}>{entries.length} / {CAP}</Badge></div>
      <Button onClick={() => setEditing("new")} disabled={entries.length >= CAP}><Plus data-icon="inline-start" />添加</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    <ul className="flex flex-col divide-y rounded-[20px] bg-card px-4">
      {entries.map((m) => <li key={m.email} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
        <div className="min-w-0 grow basis-48">
          <div className="flex min-w-0 items-center gap-2"><strong className="truncate">{m.nickname || m.email.split("@")[0]}</strong><Badge variant={m.admin ? "default" : "secondary"}>{m.admin ? "管理员" : "内测用户"}</Badge></div>
          <div className="truncate text-sm text-muted-foreground" title={m.email}>{m.email}</div>
        </div>
        {m.tgId && <div className="flex items-center gap-1 text-sm">
          <a className="inline-flex min-h-8 items-center underline-offset-4 hover:underline" href={`tg://user?id=${m.tgId}`} aria-label={`在 Telegram 中打开 ${m.tgId}`}>{m.tgId}<ExternalLink aria-hidden className="ml-1 inline size-3.5" /></a>
          <CopyButton value={m.tgId} label={`复制 Telegram ID ${m.tgId}`} />
        </div>}
        <div className="ml-auto flex items-center">
          <IconButton tip="edit" label={`编辑 ${m.email}`} size="icon" icon={<Pencil />} onClick={() => setEditing(m)} />
          {m.source === "environment" || m.email === status?.user?.email
            ? <IconTip id="admin_locked" label={null} render={<span tabIndex={0} role="img" aria-label="部署管理员，不可移除" className="inline-flex size-8 items-center justify-center text-muted-foreground" />}><Lock className="size-4" /></IconTip>
            : <IconButton tip="del" label={`移除 ${m.email}`} size="icon" danger icon={<Trash2 />} onClick={() => setRemoving(m)} />}
        </div>
      </li>)}
    </ul>
    {editing && <MemberDialog member={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void mutate() }} />}
    <AlertDialog open={Boolean(removing)} onOpenChange={(open) => { if (!open && !busy) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>移除这位内测用户？</AlertDialogTitle><AlertDialogDescription>移除 {removing?.email} 后，对方马上被退出登录，无法再访问托管平台。</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>取消</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={() => void remove()}>移除</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
}

function MemberDialog({ member, onClose, onSaved }: { member: Member | null; onClose: () => void; onSaved: () => void }) {
  const [email, setEmail] = useState(member?.email ?? "")
  const [nickname, setNickname] = useState(member?.nickname ?? "")
  const [tgId, setTgId] = useState(member?.tgId ?? "")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const tgBad = tgId.trim() !== "" && !/^\d{5,15}$/.test(tgId.trim())
  const submit = async () => {
    setBusy(true)
    setError("")
    try {
      if (member) await api(`/platform/allowlist/${encodeURIComponent(member.email)}`, { method: "PATCH", body: { nickname: nickname.trim(), tgId: tgId.trim() } })
      else await api("/platform/allowlist", { method: "POST", body: { email: email.trim(), nickname: nickname.trim(), tgId: tgId.trim() } })
      onSaved()
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败") }
    finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{member ? "编辑内测用户" : "添加内测用户"}</DialogTitle></DialogHeader>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (!tgBad) void submit() }}>
        <FieldGroup>
          <Field><FieldLabel htmlFor="member-email">Google 邮箱</FieldLabel><Input id="member-email" type="email" autoComplete="off" required disabled={Boolean(member)} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field><FieldLabel htmlFor="member-nick">昵称</FieldLabel><Input id="member-nick" maxLength={20} autoComplete="off" value={nickname} onChange={(e) => setNickname(e.target.value)} /></Field>
          <Field data-invalid={tgBad}><FieldLabel htmlFor="member-tg">Telegram ID</FieldLabel><Input id="member-tg" inputMode="numeric" autoComplete="off" aria-invalid={tgBad} value={tgId} onChange={(e) => setTgId(e.target.value)} />{tgBad ? <FieldError>Telegram ID 是 5 到 15 位的数字</FieldError> : <FieldDescription>可留空</FieldDescription>}</Field>
        </FieldGroup>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button><Button type="submit" disabled={busy || tgBad || (!member && !email.trim())}>{busy ? "保存中…" : "保存"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export function AdminSettings() {
  const status = usePlatform()
  const { data, mutate } = useSWR("/platform/settings", (path) => api<SessionSettings>(path))
  const bot = useSWR("/api/platform/bot", (path) => api<{ officialBotUsername: string | null }>(path))
  const [draft, setDraft] = useState<{ idleDays?: string; maxDays?: string }>({})
  const [error, setError] = useState("")
  if (!status) return null
  const value = (key: keyof SessionSettings) => draft[key] ?? String(data?.[key] ?? "")
  const commit = async () => {
    if (!data) return
    const idleDays = Number(value("idleDays")), maxDays = Number(value("maxDays"))
    if (idleDays === data.idleDays && maxDays === data.maxDays) { setError(""); return }
    if (!Number.isInteger(idleDays) || !Number.isInteger(maxDays) || idleDays < 1 || maxDays < 1) { setError("请填大于 0 的整数"); return }
    if (idleDays > maxDays) { setError("空闲天数不能超过最长天数"); return }
    try {
      await api("/platform/settings", { method: "PUT", body: { idleDays, maxDays } })
      await mutate()
      setDraft({})
      setError("")
      toast.success("已保存")
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败") }
  }
  const field = (key: keyof SessionSettings, label: string) => <Field data-invalid={Boolean(error)} className="w-auto">
    <FieldLabel htmlFor={`session-${key}`}>{label}</FieldLabel>
    <div className="flex items-center gap-2">
      <Input id={`session-${key}`} className="w-24" type="number" min={1} step={1} inputMode="numeric" aria-invalid={Boolean(error)} aria-describedby={error ? "session-error" : undefined} value={value(key)} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} onBlur={() => void commit()} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }} />
      <span className="text-muted-foreground">天</span>
    </div>
  </Field>
  const botName = bot.data?.officialBotUsername
  return <div className="flex flex-col gap-6">
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
      <h2 className="text-lg font-semibold">登录</h2>
      <div className="flex flex-wrap gap-6">{field("idleDays", "空闲多久退出")}{field("maxDays", "最长保持登录")}</div>
      {error && <p id="session-error" role="alert" className="flex items-center gap-1 text-sm text-destructive"><AlertCircle aria-hidden className="size-4" />{error}</p>}
    </section>
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
      <h2 className="text-lg font-semibold">部署</h2>
      <dl className="m-0">
        <ReadOnly label="平台地址" value={status.environment.origin} copyable />
        <ReadOnly label="运行环境" value={status.environment.label} />
        <ReadOnly label="Google 回跳地址" value={`${status.environment.origin}/api/auth/callback/google`} copyable />
        {botName && <ReadOnly label="官方机器人" value={`@${botName}`} copyable href={`tg://resolve?domain=${botName}`} />}
      </dl>
      <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock aria-hidden className="size-4" />由部署配置管理</p>
    </section>
  </div>
}

function ReadOnly({ label, value, copyable, href }: { label: string; value: string; copyable?: boolean; href?: string }) {
  return <div className="grid grid-cols-1 gap-1 border-b py-3 last:border-b-0 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-4">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="m-0 flex min-w-0 items-center justify-between gap-2 break-all">
      {href ? <a className="inline-flex min-h-8 items-center gap-2 hover:underline" href={href} aria-label={`在 Telegram 打开 ${value} 的聊天`}><Send aria-hidden className="size-4 text-muted-foreground" />{value}</a> : <span>{value}</span>}
      {copyable && <CopyButton value={value} label={`复制${label}`} />}
    </dd>
  </div>
}
