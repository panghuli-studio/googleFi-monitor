"use client"

import { useId, useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { Send, Server, TriangleAlert } from "lucide-react"

import { TelegramStep } from "@/components/telegram-step"
import { IconTip } from "@/components/icon-tip"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"
import { cn } from "cn"
import { api, type AppState } from "@/lib/api"

interface BotState { mode: "official" | "custom"; officialAvailable: boolean; officialBotUsername: string | null }
interface RelayClient { id: string }

const TOKEN_FORMAT = /^\d{5,}:[\w-]{20,}$/

/** 网站本身就是托管平台，没有开关；只显示状态并指向已连接的插件。 */
function HostingChip() {
  const clients = useSWR("/api/telegram/relay/clients", (path: string) => api<RelayClient[]>(path))
  const n = clients.data?.length ?? 0
  return (
    <IconTip id="hd_web_hosting" label={`托管中，已连接 ${n} 个插件`} render={<Button variant="ghost" size="sm" className="h-8 gap-2 rounded-[14px] bg-(--ok-bg) px-3 text-[0.8125rem] text-(--ok)" nativeButton={false} render={<a href="#/hosting" />} />}>
      <Server className="size-[18px]" />
      <span>托管中</span>
      <span className="font-normal text-muted-foreground">· 已连接 {n} 个插件</span>
    </IconTip>
  )
}

function BotChip({ state, refresh }: { state: AppState; refresh: () => void }) {
  const [setupOpen, setSetupOpen] = useState(false)
  const [testing, setTesting] = useState(false)
  const main = state.contacts.find((c) => c.isMain)
  const name = state.telegram.botUsername ? `@${state.telegram.botUsername}` : "Telegram"
  const connected = state.telegram.configured && Boolean(main?.connected)
  const failed = Boolean(state.telegram.error) && state.telegram.configured
  const status = !state.telegram.configured ? "未设置机器人" : failed ? "Telegram 连不上" : connected ? "已连接" : "待 Telegram 确认"
  const tone = failed ? "bg-(--bad-bg) text-(--bad)" : connected ? "bg-(--ok-bg) text-(--ok)" : state.telegram.configured ? "bg-(--warn-bg) text-(--warn)" : "bg-secondary text-foreground"
  const test = async () => {
    setTesting(true)
    try {
      await api("/api/telegram/test", { method: "POST", body: { contactKey: main?.key } })
      toast.success("测试消息已发送")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally { setTesting(false) }
  }
  return (
    <>
      <IconTip id={!state.telegram.configured ? "tg_none" : failed ? "tg_error" : connected ? "tg_ok" : "tg_pending"} render={<Button type="button" variant="ghost" size="sm" className={cn("h-8 gap-1.5 rounded-full px-2.5 text-[0.8125rem]", tone)} aria-label={`${name}，${status}，${connected ? "发送测试消息" : "连接设置"}`} disabled={testing} aria-busy={testing} onClick={() => connected ? void test() : setSetupOpen(true)} />}>
        <Send className="size-4" /><span>{name}</span>
      </IconTip>
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>连接 Telegram</DialogTitle></DialogHeader><TelegramStep state={state} refresh={refresh} /></DialogContent></Dialog>
    </>
  )
}

function NotifyOnDialog({ open, onClose, bot, refresh }: { open: boolean; onClose: () => void; bot?: BotState; refresh: () => void }) {
  const [mode, setMode] = useState<BotState["mode"]>(bot?.mode ?? "official")
  const [token, setToken] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const errorId = useId()
  const officialAvailable = bot?.officialAvailable ?? true
  const choose = (next: BotState["mode"]) => { setMode(next); setError("") }
  const submit = async () => {
    if (mode === "custom" && !TOKEN_FORMAT.test(token.trim())) { setError("token 格式不对"); return }
    setBusy(true)
    try {
      await api("/api/platform/bot", { method: "PUT", body: { mode, ...(mode === "custom" ? { token: token.trim() } : {}) } })
      await api("/api/notify", { method: "PUT", body: { enabled: true } })
      setToken("")
      onClose()
      refresh()
      toast.success("通知已开启，请在 Telegram 里确认本人")
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose() }}>
      <DialogContent showCloseButton={false}>
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <DialogHeader><DialogTitle>开启通知</DialogTitle></DialogHeader>
          <RadioGroup aria-label="通知" value={mode} onValueChange={(v) => choose(v as BotState["mode"])}>
            <Label className={cn("items-center gap-3 rounded-lg border p-3 font-normal leading-normal", mode === "official" && "border-ring", !officialAvailable && "cursor-not-allowed opacity-55")}>
              <RadioGroupItem value="official" disabled={!officialAvailable} />
              <span className="grid min-w-0 gap-0.5"><b className="font-semibold">官方机器人</b>{bot?.officialBotUsername && <small className="break-all text-muted-foreground">@{bot.officialBotUsername}</small>}</span>
            </Label>
            <Label className={cn("items-center gap-3 rounded-lg border p-3 font-normal leading-normal", mode === "custom" && "border-ring")}>
              <RadioGroupItem value="custom" />
              <span className="grid min-w-0 flex-1 gap-1">
                <b className="font-semibold">我的机器人</b>
                {mode === "custom" && (
                  <>
                    <Input type="password" autoComplete="off" spellCheck={false} placeholder="123456:ABC…" aria-label="机器人 token" autoFocus value={token} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} onChange={(e) => { setToken(e.target.value); setError("") }} />
                    <a className="w-fit text-[0.8125rem] text-(--brand-text) hover:underline" href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">在 BotFather 创建 ↗</a>
                  </>
                )}
              </span>
            </Label>
          </RadioGroup>
          {error && <p id={errorId} role="alert" className="flex items-center gap-1 text-[0.8125rem] text-(--bad)"><TriangleAlert className="size-4 shrink-0" />{error}</p>}
          <p className="text-[0.8125rem] text-muted-foreground">开启后，用量达到提醒阈值或限额时，通过这个机器人通知联系人。</p>
          <DialogFooter className="mx-0 mb-0 flex-row justify-end border-t-0 bg-transparent p-0">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
            <Button type="submit" disabled={busy} aria-busy={busy}>开启</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** 概览页头左侧：托管状态、通知开关、开启后的机器人。开关关闭弹确认框，开启弹机器人选择框。 */
export function NotifyControls({ state, refresh }: { state: AppState; refresh: () => void }) {
  const bot = useSWR("/api/platform/bot", (path: string) => api<BotState>(path))
  const [onOpen, setOnOpen] = useState(false)
  const [offOpen, setOffOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const on = state.telegram.notify && state.telegram.configured
  const labelId = useId()
  const turnOff = async () => {
    setBusy(true)
    try {
      await api("/api/notify", { method: "PUT", body: { enabled: false } })
      setOffOpen(false)
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <HostingChip />
      <span className="inline-flex items-center gap-2">
        <IconTip id={on ? "notify_on" : "notify_off"} label={null} render={<Switch size="default" aria-labelledby={labelId} checked={on} onCheckedChange={() => (on ? setOffOpen(true) : setOnOpen(true))} />} />
        <Label id={labelId} className="text-[0.8125rem] font-normal">通知</Label>
        {on && <BotChip state={state} refresh={refresh} />}
      </span>
      {onOpen && <NotifyOnDialog open onClose={() => setOnOpen(false)} bot={bot.data} refresh={refresh} />}
      <AlertDialog open={offOpen} onOpenChange={(next) => { if (!busy) setOffOpen(next) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>关闭通知？</AlertDialogTitle>
            <AlertDialogDescription>不再发送任何 Telegram 提醒，联系人和设置都保留。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mx-0 mb-0 flex-row justify-end border-t-0 bg-transparent p-0">
            <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void turnOff() }}>关闭通知</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
