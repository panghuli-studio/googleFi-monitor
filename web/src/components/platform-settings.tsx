"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { usePlatform } from "@/lib/platform"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"

interface BotState { mode: "official" | "custom"; officialAvailable: boolean; botUsername: string | null; officialBotUsername: string | null; configured: boolean }
const botModes = [{ value: "official", label: "官方机器人" }, { value: "custom", label: "自己的机器人" }]

export function PlatformSettings({ refresh }: { refresh: () => void }) {
  const status = usePlatform()
  if (!status) return null
  return <PlatformBotSettings refresh={refresh} />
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
