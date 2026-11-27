"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { AlertCircle, Copy, Key, Lock, Pencil, Plus, Send, Trash2 } from "lucide-react"
import { api } from "@/lib/api"
import { usePlatform } from "@/lib/platform"
import { IconButton, IconTip } from "@/components/icon-tip"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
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
  const [editing, setEditing] = useState<string | "new" | null>(null)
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
  const saved = (message?: string) => { setEditing(null); void mutate(); if (message) toast.success(message) }
  return <section aria-label="白名单" className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">白名单</h2><Badge variant="secondary" aria-label={`白名单 ${entries.length} 人，上限 ${CAP} 人`}>{entries.length} / {CAP}</Badge></div>
      {!editing && <Button variant="outline" onClick={() => setEditing("new")} disabled={entries.length >= CAP}><Plus data-icon="inline-start" />添加成员</Button>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {editing === "new" && <MemberForm member={null} onCancel={() => setEditing(null)} onSaved={(email) => saved(`已添加 ${email}`)} />}
    <ul className="flex flex-col">
      {entries.map((m) => {
        if (editing === m.email) return <li key={m.email} className="border-b py-3 last:border-b-0"><MemberForm member={m} onCancel={() => setEditing(null)} onSaved={() => saved()} /></li>
        const self = m.email === status?.user?.email
        return <li key={m.email} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-2.5 last:border-b-0">
          <span aria-hidden className="grid size-7 flex-none place-items-center rounded-full bg-secondary text-sm font-semibold text-primary">{(m.nickname || m.email)[0].toUpperCase()}</span>
          <span className="min-w-0 flex-1 basis-40 truncate">{m.nickname ? <><b>{m.nickname}</b><span className="text-sm text-muted-foreground"> · {m.email}</span></> : m.email}</span>
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            {m.admin ? <Badge className="h-6 gap-1.5 bg-primary/10 px-2.5 text-sm text-primary"><Key aria-hidden />管理员</Badge> : <Badge variant="secondary" className="h-6 px-2.5 text-sm">成员</Badge>}
            {m.tgId && <span className="flex items-center gap-1">
              <IconTip id="hd_m_tg" label={`在 Telegram 打开 ${m.tgId} 的聊天`} render={<a href={`tg://user?id=${m.tgId}`} className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-secondary px-2.5 text-secondary-foreground hover:bg-(--ok-bg) hover:text-(--ok)" />}><Send aria-hidden className="size-3.5" /><span className="tabular-nums">{m.tgId}</span></IconTip>
              <IconButton tip="hd_m_tgcopy" label={`复制 Telegram ID ${m.tgId}`} size="icon" icon={<Copy />} onClick={() => void copy(m.tgId)} />
            </span>}
          </span>
          <span className="flex items-center">
            <IconButton tip="edit" label={`编辑 ${m.email}`} size="icon" icon={<Pencil />} onClick={() => setEditing(m.email)} />
            {m.source === "environment"
              ? <IconTip id="hd_m_env" label={null} render={<span tabIndex={0} role="img" aria-label="部署时设置，不能在这里移除" className="inline-flex size-8 items-center justify-center text-muted-foreground" />}><Lock className="size-4" /></IconTip>
              : self ? <IconButton tip="hd_m_self" label="当前账号，不能移除" size="icon" disabled icon={<Trash2 />} />
              : <IconButton tip="hd_m_del" label={`移除 ${m.email}`} size="icon" danger icon={<Trash2 />} onClick={() => setRemoving(m)} />}
          </span>
        </li>
      })}
    </ul>
    <AlertDialog open={Boolean(removing)} onOpenChange={(open) => { if (!open && !busy) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>移除 {removing?.email}？</AlertDialogTitle><AlertDialogDescription>对方立即退出登录，这台后台停止替他采集和发提醒。</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>取消</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={() => void remove()}>移除</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
}

function MemberForm({ member, onCancel, onSaved }: { member: Member | null; onCancel: () => void; onSaved: (email: string) => void }) {
  const [email, setEmail] = useState(member?.email ?? "")
  const [nickname, setNickname] = useState(member?.nickname ?? "")
  const [tgId, setTgId] = useState(member?.tgId ?? "")
  const [errors, setErrors] = useState<{ email?: string; tg?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    const next: typeof errors = {}
    if (!member && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "邮箱格式不对"
    if (tgId.trim() && !/^\d{5,15}$/.test(tgId.trim())) next.tg = "Telegram ID 是 5 到 15 位的数字"
    setErrors(next)
    if (Object.keys(next).length) return
    setBusy(true)
    try {
      if (member) await api(`/platform/allowlist/${encodeURIComponent(member.email)}`, { method: "PATCH", body: { nickname: nickname.trim(), tgId: tgId.trim() } })
      else await api("/platform/allowlist", { method: "POST", body: { email: email.trim(), nickname: nickname.trim(), tgId: tgId.trim() } })
      onSaved(member?.email ?? email.trim().toLowerCase())
    } catch (e) { setErrors({ form: e instanceof Error ? e.message : "保存失败" }) }
    finally { setBusy(false) }
  }
  const invalid = (key: "email" | "tg") => Boolean(errors[key])
  return <form noValidate className="flex flex-col gap-4 rounded-xl border p-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
    <FieldGroup>
      <Field data-invalid={invalid("email")}><FieldLabel htmlFor="member-email">邮箱</FieldLabel><Input id="member-email" type="email" autoComplete="off" placeholder="name@example.com" readOnly={Boolean(member)} aria-invalid={invalid("email")} value={email} onChange={(e) => setEmail(e.target.value)} />{errors.email && <FieldError>{errors.email}</FieldError>}</Field>
      <Field><FieldLabel htmlFor="member-nick">昵称</FieldLabel><Input id="member-nick" maxLength={20} autoComplete="off" value={nickname} onChange={(e) => setNickname(e.target.value)} /></Field>
      <Field data-invalid={invalid("tg")}><FieldLabel htmlFor="member-tg">Telegram ID</FieldLabel><Input id="member-tg" inputMode="numeric" autoComplete="off" placeholder="123456789" aria-invalid={invalid("tg")} value={tgId} onChange={(e) => setTgId(e.target.value)} />{errors.tg && <FieldError>{errors.tg}</FieldError>}</Field>
    </FieldGroup>
    {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onCancel}>取消</Button><Button type="submit" disabled={busy}>{busy ? "保存中…" : "保存"}</Button></div>
  </form>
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
