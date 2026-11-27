"use client"

import { useMemo, useRef, useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { AlertCircle, Check, Copy, Key, Lock, Pencil, Plus, Send, Tag, Trash2, X } from "lucide-react"
import { api } from "@/lib/api"
import { usePlatform } from "@/lib/platform"
import { IconButton, IconTip } from "@/components/icon-tip"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

const CAP = 500
const MAX_TAGS = 5
const TAG_LEN = 10

interface Member { email: string; admin: boolean; source: "environment" | "database"; createdAt: number | null; nickname: string; tgId: string; tags: string[] }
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

const norm = (raw: string) => raw.trim().replace(/^#/, "")

function tagProblem(name: string, current: string[]) {
  if ([...name].length > TAG_LEN) return `标签最长 ${TAG_LEN} 个字`
  if (current.includes(name)) return "已经有这个标签"
  if (current.length >= MAX_TAGS) return `每位成员最多 ${MAX_TAGS} 个标签`
  return ""
}

function TagChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  return <Badge variant="outline" className="h-7 gap-1 pr-1 text-sm font-normal text-muted-foreground"><Tag aria-hidden className="size-3" />{name}<IconButton tip="tag_rm" label={`移除标签 ${name}`} size="icon-xs" className="size-5" icon={<X />} onClick={onRemove} /></Badge>
}

/** 行内标签：每个标签自带 ×，末尾「+」原地变成输入框，回车或逗号添加。 */
function RowTags({ member, names, onChange }: { member: Member; names: string[]; onChange: (tags: string[]) => void }) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState("")
  const skipBlur = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const close = () => { skipBlur.current = true; setAdding(false); setText(""); setTimeout(() => { skipBlur.current = false }, 0) }
  const commit = (keepOpen: boolean) => {
    const name = norm(text)
    if (!name) { close(); return }
    const problem = tagProblem(name, member.tags)
    if (problem) toast.error(problem)
    else onChange([...member.tags, name])
    setText("")
    if (!keepOpen || problem || member.tags.length + 1 >= MAX_TAGS) close()
    else { skipBlur.current = true; setTimeout(() => { skipBlur.current = false; input.current?.focus() }, 0) }
  }
  return <>
    {member.admin && <Badge className="h-6 gap-1.5 bg-primary/10 px-2.5 text-sm font-normal text-primary"><Key aria-hidden />管理员</Badge>}
    {member.tags.map((tag) => <TagChip key={tag} name={tag} onRemove={() => onChange(member.tags.filter((t) => t !== tag))} />)}
    {adding
      ? <Badge variant="outline" className="h-7 border-primary px-2"><Input ref={input} autoFocus list="member-tag-names" maxLength={TAG_LEN} autoComplete="off" aria-label="添加标签" placeholder="新标签" className="h-6 w-24 border-0 bg-transparent dark:bg-transparent px-0 text-sm shadow-none focus-visible:ring-0" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => { if (!skipBlur.current) commit(false) }} onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "," || e.key === "，") { e.preventDefault(); commit(true) }
          else if (e.key === "Escape") { e.preventDefault(); close() }
        }} /><datalist id="member-tag-names">{names.filter((n) => !member.tags.includes(n)).map((n) => <option key={n} value={n} />)}</datalist></Badge>
      : member.tags.length < MAX_TAGS && <IconTip id="tag_add" label="添加标签" render={<Button type="button" variant="outline" className="h-7 min-w-8 rounded-full px-2 text-muted-foreground" onClick={() => setAdding(true)} />}><Plus aria-hidden className="size-3.5" /></IconTip>}
  </>
}

export function AdminAllowlist() {
  const status = usePlatform()
  const { data, error, mutate } = useSWR("/platform/allowlist", (path) => api<{ entries: Member[] }>(path))
  const [editing, setEditing] = useState<string | "new" | null>(null)
  const [removing, setRemoving] = useState<Member | null>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const [managing, setManaging] = useState(false)
  const [busy, setBusy] = useState(false)
  const entries = data?.entries ?? []
  const tags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of entries) for (const t of m.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"))
  }, [entries])
  const names = tags.map((t) => t.name)
  const shown = filter === null ? entries : entries.filter((m) => m.tags.includes(filter))
  const setTags = async (member: Member, next: string[], undoable: boolean) => {
    const before = member.tags
    try {
      await mutate(async () => {
        await api(`/platform/allowlist/${encodeURIComponent(member.email)}`, { method: "PATCH", body: { tags: next } })
        return { entries: entries.map((m) => (m.email === member.email ? { ...m, tags: next } : m)) }
      }, { optimisticData: { entries: entries.map((m) => (m.email === member.email ? { ...m, tags: next } : m)) }, rollbackOnError: true, revalidate: true })
      if (undoable) {
        const removed = before.find((t) => !next.includes(t))
        if (removed) toast(`已移除标签「${removed}」`, { action: { label: "撤销", onClick: () => void setTags({ ...member, tags: next }, before, false) } })
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : "标签保存失败") }
  }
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
  const rowGrid = "grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b py-2.5 last:border-b-0 md:grid-cols-[28px_minmax(0,1fr)_308px_156px_72px]"
  return <section aria-label="白名单" className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">白名单</h2><Badge variant="secondary" aria-label={`白名单 ${entries.length} 人，上限 ${CAP} 人`}>{entries.length} / {CAP}</Badge></div>
    {tags.length > 0 && <div role="group" aria-label="按标签筛选" className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant={filter === null ? "default" : "outline"} className="rounded-full font-normal" aria-pressed={filter === null} onClick={() => setFilter(null)}>全部 <span className="tabular-nums">{entries.length}</span></Button>
      {tags.map((t) => <Button key={t.name} type="button" size="sm" variant={filter === t.name ? "default" : "outline"} className="rounded-full font-normal" aria-pressed={filter === t.name} onClick={() => setFilter(filter === t.name ? null : t.name)}><Tag data-icon="inline-start" />{t.name} <span className="tabular-nums">{t.count}</span></Button>)}
      <IconButton tip="tag_manage" label="管理标签" size="icon" icon={<Pencil />} onClick={() => setManaging(true)} />
    </div>}
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    <ul className="flex flex-col">
      {shown.map((m) => {
        if (editing === m.email) return <li key={m.email} className="border-b py-2.5 last:border-b-0"><MemberRow member={m} names={names} onCancel={() => setEditing(null)} onSaved={() => saved()} /></li>
        const self = m.email === status?.user?.email
        return <li key={m.email} className={rowGrid}>
          <span aria-hidden className="grid size-7 place-items-center rounded-full bg-secondary text-sm font-semibold text-primary">{(m.nickname || m.email)[0].toUpperCase()}</span>
          <span className="col-start-2 min-w-0 truncate">{m.nickname ? <><b>{m.nickname}</b><span className="text-sm text-muted-foreground"> · {m.email}</span></> : m.email}</span>
          <span className="col-start-2 row-start-2 flex flex-wrap items-center gap-2 md:col-start-3 md:row-start-1"><RowTags member={m} names={names} onChange={(next) => void setTags(m, next, true)} /></span>
          <span className="col-start-2 row-start-3 flex items-center empty:hidden md:col-start-4 md:row-start-1">
            {m.tgId && <IconTip id="hd_m_tgcopy" label={`复制 Telegram ID ${m.tgId}`} render={<Button type="button" variant="secondary" size="sm" className="h-7 gap-1.5 rounded-full px-2.5 font-normal hover:bg-(--ok-bg) hover:text-(--ok)" onClick={() => void copy(m.tgId)} />}><Send aria-hidden className="size-3.5" /><span className="tabular-nums">{m.tgId}</span></IconTip>}
          </span>
          <span className="col-start-3 row-start-1 flex items-center justify-end md:col-start-5">
            <IconButton tip="edit" label={`编辑 ${m.email}`} size="icon" icon={<Pencil />} onClick={() => setEditing(m.email)} />
            {m.source === "environment"
              ? <IconTip id="hd_m_env" label={null} render={<span tabIndex={0} role="img" aria-label="部署时设置，不能在这里移除" className="inline-flex size-8 items-center justify-center text-muted-foreground" />}><Lock className="size-4" /></IconTip>
              : self ? <IconButton tip="hd_m_self" label="当前账号，不能移除" size="icon" disabled icon={<Trash2 />} />
              : <IconButton tip="hd_m_del" label={`移除 ${m.email}`} size="icon" danger icon={<Trash2 />} onClick={() => setRemoving(m)} />}
          </span>
        </li>
      })}
      {editing === "new" && <li className="border-b py-2.5 last:border-b-0"><MemberRow member={null} names={names} onCancel={() => setEditing(null)} onSaved={(email) => saved(`已添加 ${email}`)} /></li>}
      {!editing && entries.length < CAP && <li className="flex justify-end pt-2"><IconButton tip="member_add" label="添加成员" size="icon" icon={<Plus />} onClick={() => setEditing("new")} /></li>}
    </ul>
    <AlertDialog open={Boolean(removing)} onOpenChange={(open) => { if (!open && !busy) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>移除 {removing?.email}？</AlertDialogTitle><AlertDialogDescription>对方立即退出登录，这台后台停止替他采集和发提醒。</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>取消</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={() => void remove()}>移除</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {managing && <TagManager tags={tags} onClose={() => setManaging(false)} onChanged={(change) => { if (change.type === "rename" && filter === change.from) setFilter(change.to); if (change.type === "delete" && filter === change.name) setFilter(null); void mutate() }} />}
  </section>
}

function TagManager({ tags, onClose, onChanged }: { tags: { name: string; count: number }[]; onClose: () => void; onChanged: (change: { type: "rename"; from: string; to: string } | { type: "delete"; name: string }) => void }) {
  const [deleting, setDeleting] = useState<string | null>(null)
  const [error, setError] = useState("")
  const rename = async (from: string, raw: string, reset: () => void) => {
    const to = norm(raw)
    if (!to || to === from) { reset(); return }
    try {
      await api(`/platform/tags/${encodeURIComponent(from)}`, { method: "PATCH", body: { name: to } })
      setError("")
      onChanged({ type: "rename", from, to })
    } catch (e) { setError(e instanceof Error ? e.message : "重命名失败"); reset() }
  }
  const del = async () => {
    if (!deleting) return
    try {
      await api(`/platform/tags/${encodeURIComponent(deleting)}`, { method: "DELETE" })
      onChanged({ type: "delete", name: deleting })
      setDeleting(null)
    } catch (e) { toast.error(e instanceof Error ? e.message : "删除失败"); setDeleting(null) }
  }
  const count = tags.find((t) => t.name === deleting)?.count ?? 0
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>管理标签</DialogTitle></DialogHeader>
      {tags.length === 0 ? <p className="text-muted-foreground">还没有标签。在成员那一行里添加。</p> : <ul className="flex flex-col">
        {tags.map((t) => <li key={t.name} className="flex items-center gap-3 border-b py-2 last:border-b-0">
          <TagNameInput name={t.name} onCommit={(value, reset) => void rename(t.name, value, reset)} />
          <span className="whitespace-nowrap text-sm text-muted-foreground">{t.count} 位成员</span>
          <IconButton tip="hd_m_del" label={`删除标签 ${t.name}`} size="icon" danger icon={<Trash2 />} onClick={() => setDeleting(t.name)} />
        </li>)}
      </ul>}
      {error && <p role="alert" className="flex items-center gap-1 text-sm text-destructive"><AlertCircle aria-hidden className="size-4" />{error}</p>}
      <DialogFooter><Button onClick={onClose}>关闭</Button></DialogFooter>
      <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open) setDeleting(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>删除标签「{deleting}」？</AlertDialogTitle><AlertDialogDescription>{count} 位成员会失去这个标签，成员本身不受影响。</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => void del()}>删除</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DialogContent>
  </Dialog>
}

function TagNameInput({ name, onCommit }: { name: string; onCommit: (value: string, reset: () => void) => void }) {
  const [value, setValue] = useState(name)
  return <Input aria-label={`重命名标签 ${name}`} maxLength={TAG_LEN} autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => onCommit(value, () => setValue(name))} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }} />
}

/** 行内编辑：邮箱、昵称、Telegram ID 排一行，标签在下一行；窄屏堆叠。 */
function MemberRow({ member, names, onCancel, onSaved }: { member: Member | null; names: string[]; onCancel: () => void; onSaved: (email: string) => void }) {
  const [email, setEmail] = useState(member?.email ?? "")
  const [nickname, setNickname] = useState(member?.nickname ?? "")
  const [tgId, setTgId] = useState(member?.tgId ?? "")
  const [tags, setTags] = useState<string[]>(member?.tags ?? [])
  const [text, setText] = useState("")
  const [errors, setErrors] = useState<{ email?: string; tg?: string; tags?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)
  const addTag = (raw: string) => {
    const name = norm(raw)
    if (!name) return true
    const problem = tagProblem(name, tags)
    if (problem) { setErrors((e) => ({ ...e, tags: problem })); return false }
    setTags([...tags, name]); setText(""); setErrors((e) => ({ ...e, tags: undefined })); return true
  }
  const submit = async () => {
    const next: typeof errors = {}
    const finalTags = [...tags]
    const pending = norm(text)
    if (pending) { const problem = tagProblem(pending, finalTags); if (problem) next.tags = problem; else finalTags.push(pending) }
    if (!member && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "邮箱格式不对"
    if (tgId.trim() && !/^\d{5,15}$/.test(tgId.trim())) next.tg = "Telegram ID 是 5 到 15 位的数字"
    setErrors(next)
    if (Object.keys(next).length) return
    setBusy(true)
    try {
      const body = { nickname: nickname.trim(), tgId: tgId.trim(), tags: finalTags }
      if (member) await api(`/platform/allowlist/${encodeURIComponent(member.email)}`, { method: "PATCH", body })
      else await api("/platform/allowlist", { method: "POST", body: { email: email.trim(), ...body } })
      onSaved(member?.email ?? email.trim().toLowerCase())
    } catch (e) { setErrors({ form: e instanceof Error ? e.message : "保存失败" }) }
    finally { setBusy(false) }
  }
  return <form noValidate className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 md:grid-cols-[28px_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={(e) => { e.preventDefault(); void submit() }}>
    <span aria-hidden className="mt-1 hidden size-7 place-items-center rounded-full bg-secondary text-sm font-semibold text-primary md:grid">{(nickname || email || "+")[0].toUpperCase()}</span>
    <div className="col-start-1 md:col-start-2"><Input id="member-email" type="email" autoComplete="off" aria-label="邮箱" placeholder="邮箱" readOnly={Boolean(member)} aria-invalid={Boolean(errors.email)} value={email} onChange={(e) => setEmail(e.target.value)} />{errors.email && <p role="alert" className="mt-1 flex items-center gap-1 text-sm text-destructive"><AlertCircle aria-hidden className="size-4" />{errors.email}</p>}</div>
    <div className="col-start-1 md:col-start-3"><Input id="member-nick" maxLength={20} autoComplete="off" aria-label="昵称" placeholder="昵称" value={nickname} onChange={(e) => setNickname(e.target.value)} /></div>
    <div className="col-start-1 row-start-4 md:col-start-4 md:row-start-1"><Input id="member-tg" inputMode="numeric" autoComplete="off" aria-label="Telegram ID" placeholder="Telegram ID" aria-invalid={Boolean(errors.tg)} value={tgId} onChange={(e) => setTgId(e.target.value)} />{errors.tg && <p role="alert" className="mt-1 flex items-center gap-1 text-sm text-destructive"><AlertCircle aria-hidden className="size-4" />{errors.tg}</p>}</div>
    <div className="col-start-1 row-start-3 md:col-span-3 md:col-start-2 md:row-start-2">
      <div className={`flex min-h-9 flex-wrap items-center gap-1 rounded-[18px] border px-2 py-0.5 focus-within:ring-3 focus-within:ring-ring/50 ${errors.tags ? "border-destructive" : ""}`}>
        {tags.map((t) => <TagChip key={t} name={t} onRemove={() => setTags(tags.filter((x) => x !== t))} />)}
        <Input list="member-row-tag-names" maxLength={TAG_LEN} autoComplete="off" aria-label="添加标签" aria-invalid={Boolean(errors.tags)} placeholder={tags.length ? "" : "标签，回车添加"} className="h-7 min-w-16 flex-1 border-0 bg-transparent dark:bg-transparent px-1 text-sm shadow-none focus-visible:ring-0" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "," || e.key === "，") { e.preventDefault(); addTag(text) }
          else if (e.key === "Backspace" && !text && tags.length) setTags(tags.slice(0, -1))
        }} />
        <datalist id="member-row-tag-names">{names.filter((n) => !tags.includes(n)).map((n) => <option key={n} value={n} />)}</datalist>
      </div>
      {errors.tags && <p role="alert" className="mt-1 flex items-center gap-1 text-sm text-destructive"><AlertCircle aria-hidden className="size-4" />{errors.tags}</p>}
    </div>
    <span className="col-start-2 row-start-1 flex md:col-start-5">
      <IconButton tip="member_save" label="保存" type="submit" size="icon" disabled={busy} icon={<Check />} />
      <IconButton tip="close" label="取消" size="icon" disabled={busy} icon={<X />} onClick={onCancel} />
    </span>
    {errors.form && <p role="alert" className="col-span-full text-sm text-destructive">{errors.form}</p>}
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
  const field = (key: keyof SessionSettings, label: string) => <Field orientation="horizontal" data-invalid={Boolean(error)} className="w-auto items-center gap-3">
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
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">{field("idleDays", "空闲多久退出")}{field("maxDays", "最长保持登录")}</div>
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
