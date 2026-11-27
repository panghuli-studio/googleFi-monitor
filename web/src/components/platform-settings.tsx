"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { LockKeyhole, Trash2 } from "lucide-react"
import { api } from "@/lib/api"
import { usePlatform } from "@/lib/platform"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

interface AllowEntry { email: string; admin: boolean; source: "environment" | "database"; createdAt: number }
interface BotState { mode: "official" | "custom"; officialAvailable: boolean; botUsername: string | null; officialBotUsername: string | null; configured: boolean }
const botModes = [{ value: "official", label: "官方机器人" }, { value: "custom", label: "自己的机器人" }]

export function PlatformSettings({ refresh }: { refresh: () => void }) {
  const status = usePlatform()
  if (!status) return null
  return <><PlatformBotSettings refresh={refresh} />{status.user?.admin && <PlatformAllowlist currentEmail={status.user.email} />}</>
}

function PlatformBotSettings({ refresh }: { refresh: () => void }) {
  const { data, mutate, error } = useSWR("/api/platform/bot", (path) => api<BotState>(path))
  const [pendingMode, setPendingMode] = useState<BotState["mode"] | null>(null)
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!pendingMode) return
    setBusy(true)
    try {
      await api("/api/platform/bot", { method: "PUT", body: { mode: pendingMode, ...(pendingMode === "custom" ? { token: token.trim() } : {}) } })
      setPendingMode(null)
      setToken("")
      await mutate()
      refresh()
      toast.success("机器人已切换，请重新连接联系人")
    } catch (e) { toast.error(e instanceof Error ? e.message : "保存失败") }
    finally { setBusy(false) }
  }
  return <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <h2 className="text-lg font-semibold">通知机器人</h2>
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    <Label htmlFor="platform-bot-mode">机器人来源</Label>
    <Select items={botModes} value={data?.mode ?? "official"} disabled={!data || busy} onValueChange={(v) => { if (v && v !== data?.mode) setPendingMode(v as BotState["mode"]) }}>
      <SelectTrigger id="platform-bot-mode" className="w-full max-w-sm"><SelectValue /></SelectTrigger>
      <SelectContent>{botModes.map((m) => <SelectItem key={m.value} value={m.value} disabled={m.value === "official" && !data?.officialAvailable}>{m.label}</SelectItem>)}</SelectContent>
    </Select>
    <p className="text-sm text-muted-foreground">{data?.configured ? `当前：@${data.botUsername}` : data?.mode === "official" ? "官方机器人尚未配置，请联系平台管理员。" : "尚未配置自己的机器人。"}</p>
    <Dialog open={Boolean(pendingMode)} onOpenChange={(open) => { if (!open && !busy) { setPendingMode(null); setToken("") } }}><DialogContent><DialogHeader><DialogTitle>切换通知机器人</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">切换后，当前用户的联系人需要重新连接 Telegram，原邀请和待发通知会失效。</p>
      {pendingMode === "custom" && <div className="flex flex-col gap-2"><Label htmlFor="platform-bot-token">BotFather 提供的 token</Label><Input id="platform-bot-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></div>}
      <Button disabled={busy || pendingMode === "custom" && !token.trim()} onClick={() => void save()}>{busy ? "保存中…" : "确认切换"}</Button>
    </DialogContent></Dialog>
  </section>
}

function PlatformAllowlist({ currentEmail }: { currentEmail: string }) {
  const { data, error, mutate } = useSWR("/platform/allowlist", (path) => api<{ entries: AllowEntry[] }>(path))
  const [email, setEmail] = useState("")
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState<AllowEntry | null>(null)
  const add = async () => {
    setSaving(true)
    try {
      await api("/platform/allowlist", { method: "POST", body: { email: email.trim() } })
      setEmail("")
      await mutate()
    } catch (e) { toast.error(e instanceof Error ? e.message : "添加失败") }
    finally { setSaving(false) }
  }
  const remove = async () => {
    if (!removing) return
    setSaving(true)
    try {
      await api(`/platform/allowlist/${encodeURIComponent(removing.email)}`, { method: "DELETE" })
      setRemoving(null)
      await mutate()
    } catch (e) { toast.error(e instanceof Error ? e.message : "移除失败") }
    finally { setSaving(false) }
  }
  return <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <h2 className="text-lg font-semibold">内测白名单</h2>
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void add() }}>
      <div className="flex min-w-0 grow flex-col gap-2"><Label htmlFor="platform-allowed-email">Google 邮箱</Label><Input id="platform-allowed-email" type="email" autoComplete="email" required value={email} disabled={saving} onChange={(e) => setEmail(e.target.value)} /></div>
      <Button type="submit" disabled={saving || !email.trim()}>添加</Button>
    </form>
    <Table><TableHeader><TableRow><TableHead>邮箱</TableHead><TableHead>角色</TableHead><TableHead><span className="sr-only">操作</span></TableHead></TableRow></TableHeader><TableBody>
      {(data?.entries ?? []).map((entry) => <TableRow key={entry.email}><TableCell className="max-w-[12rem] truncate" title={entry.email}>{entry.email}</TableCell><TableCell>{entry.admin ? "管理员" : "内测用户"}</TableCell><TableCell>
        {entry.source === "environment" ? <span className="inline-flex items-center text-muted-foreground" title="部署配置的管理员不可移除"><LockKeyhole aria-label="部署管理员，已锁定" className="size-4" /></span> : <Button variant="ghost" size="icon" aria-label={`移除 ${entry.email}`} disabled={saving || entry.email === currentEmail} onClick={() => setRemoving(entry)}><Trash2 /></Button>}
      </TableCell></TableRow>)}
    </TableBody></Table>
    <Dialog open={Boolean(removing)} onOpenChange={(open) => { if (!open && !saving) setRemoving(null) }}><DialogContent><DialogHeader><DialogTitle>移除内测用户？</DialogTitle></DialogHeader><p className="text-sm text-muted-foreground">移除 {removing?.email} 后，该用户将无法访问托管平台。</p><Button variant="destructive" disabled={saving} onClick={() => void remove()}>确认移除</Button></DialogContent></Dialog>
  </section>
}

export function PlatformOnboarding({ state, connectFi, openSettings }: { state: import("@/lib/api").AppState; connectFi: () => void; openSettings: () => void }) {
  const platform = usePlatform()
  if (!platform || state.readiness.ready) return null
  const hasFi = state.accounts.some((a) => a.loginOk === true)
  const hasTelegram = state.contacts.some((c) => c.isMain && c.connected)
  return <section className="mb-6 flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <h2 className="text-lg font-semibold">开始托管</h2>
    <ol className="list-inside list-decimal space-y-2 text-sm text-muted-foreground"><li>{hasFi ? "Google Fi 已连接" : "在服务器内登录你的 Google Fi 账号"}</li><li>{hasTelegram ? "Telegram 已连接" : "选择官方或自己的机器人，并连接 Telegram"}</li><li>完成后，在基本设置生成配对码连接同环境插件</li></ol>
    <Button className="w-fit" onClick={hasFi ? openSettings : connectFi}>{hasFi ? "打开通知设置" : "连接 Google Fi"}</Button>
  </section>
}
