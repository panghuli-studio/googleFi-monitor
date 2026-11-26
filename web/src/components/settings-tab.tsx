"use client"

import { useState } from "react"
import { toast } from "sonner"
import { ArrowLeftRight, ClipboardPaste, Send } from "lucide-react"

import { TelegramRelayConnection, TelegramRelayPairing } from "@/components/telegram-relay-connection"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "cn"
import { api, ApiError, isExtensionRuntime, saveConfig, type AppState } from "@/lib/api"

const ICON_BTN = "inline-flex size-9 items-center justify-center rounded-full border border-transparent hover:bg-secondary disabled:opacity-50"
const SELECT = "min-h-10 rounded-[14px] border bg-card px-3"
const INTERVALS = [2, 6, 12, 24]

export function SettingsTab({ state, refresh, goTo, appearance, telegramError }: {
  state: AppState
  refresh: () => void
  goTo: (tab: string) => void
  appearance?: React.ReactNode
  telegramError?: string | null
}) {
  const [replacing, setReplacing] = useState(false)
  const main = state.contacts.find((c) => c.isMain)
  const intervals = INTERVALS.includes(state.intervalHours) ? INTERVALS : [...INTERVALS, state.intervalHours].sort((a, b) => a - b)

  const setInterval = async (hours: number) => {
    try {
      await saveConfig(state, (cfg) => { cfg.intervalHours = hours })
      toast.success("已保存")
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  const test = async () => {
    try {
      await api("/api/telegram/test", { method: "POST", body: { contactKey: main?.key } })
      toast.success(isExtensionRuntime() ? "测试消息已提交发送" : "测试消息已发送")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const telegramBadge = !state.telegram.configured
    ? <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[0.8125rem] text-muted-foreground">未连接</span>
    : telegramError
      ? <span className="rounded-full bg-(--bad-bg) px-2.5 py-0.5 text-[0.8125rem] text-(--bad)">Telegram 连不上</span>
      : <span className="rounded-full bg-(--ok-bg) px-2.5 py-0.5 text-[0.8125rem] text-(--ok)">已连接</span>

  return (
    <div className="flex flex-col gap-6">
      {state.telegram.enabled && (
      <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
        <h2 className="text-lg font-semibold">告警设置</h2>
        {state.telegram.cleanupWarning && <p role="status" className="text-sm text-muted-foreground">{state.telegram.cleanupWarning}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b py-3">
          <div className="flex items-center gap-3">
            <b className="min-w-[7em]">Telegram</b>
            {telegramBadge}
            {state.telegram.botUsername && <span className="text-[0.8125rem] text-muted-foreground">@{state.telegram.botUsername}</span>}
          </div>
          <div className="flex items-center gap-3">
            {state.telegram.configured ? (
              <>
                <button type="button" className={ICON_BTN} aria-label="发送测试消息" title="发送测试消息" disabled={!main?.connected} onClick={() => void test()}><Send className="size-[18px]" /></button>
                <button type="button" className={ICON_BTN} aria-label="更换机器人" title="更换机器人" onClick={() => setReplacing(true)}><ArrowLeftRight className="size-[18px]" /></button>
              </>
            ) : (
              <button type="button" className={ICON_BTN} aria-label="去连接" title="去连接" onClick={() => goTo("accounts")}><ArrowLeftRight className="size-[18px]" /></button>
            )}
          </div>
        </div>
      </section>
      )}

      <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
        <h2 className="text-lg font-semibold">检查频率</h2>
        <div>
          <label htmlFor="iv" className="sr-only">检查频率</label>
          <select id="iv" className={cn(SELECT, "w-full max-w-[420px]")} value={state.intervalHours} title="Google Fi 的数据约延迟一天，检查更勤不会更及时，只会增加被风控的可能。" onChange={(e) => void setInterval(Number(e.target.value))}>
            {intervals.map((n) => <option key={n} value={n}>每 {n} 小时</option>)}
          </select>
        </div>
      </section>

      {appearance && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-card p-6">
          <h2 className="text-lg font-semibold">外观</h2>
          {appearance}
        </section>
      )}

      {!isExtensionRuntime() && <TelegramRelayPairing />}
      {isExtensionRuntime() ? <Dialog open={replacing} onOpenChange={setReplacing}><DialogContent><DialogHeader><DialogTitle>连接网页版后台</DialogTitle></DialogHeader><TelegramRelayConnection initialUrl={state.telegram.relayUrl ?? ""} refresh={() => { refresh(); setReplacing(false) }} /></DialogContent></Dialog> : <ReplaceBotDialog open={replacing} onOpenChange={setReplacing} refresh={refresh} />}
    </div>
  )
}

function ReplaceBotDialog({ open, onOpenChange, refresh }: { open: boolean; onOpenChange: (o: boolean) => void; refresh: () => void }) {
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)
  const save = async (value: string) => {
    setBusy(true)
    setBad(false)
    try {
      await api("/api/telegram/token", { method: "PUT", body: { token: value } })
      setToken("")
      onOpenChange(false)
      refresh()
    } catch (e) {
      setBad(true)
      toast.error(e instanceof ApiError ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const paste = async () => {
    try {
      await save(await navigator.clipboard.readText())
    } catch {
      toast.error("无法读取剪贴板，请手动输入")
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>更换机器人</DialogTitle></DialogHeader>
        <p className="text-muted-foreground">在 BotFather 创建机器人，复制 token 后点「粘贴 token」。</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-[14px] border border-primary bg-primary px-4 font-medium text-primary-foreground disabled:opacity-50" disabled={busy} onClick={() => void paste()}><ClipboardPaste className="size-[18px]" />粘贴 token</button>
          <a className="inline-flex min-h-10 items-center rounded-[14px] border px-4 font-medium hover:bg-secondary" href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">打开 BotFather ↗</a>
        </div>
        <form className="flex flex-col gap-1" onSubmit={(e) => { e.preventDefault(); void save(token) }}>
          <label htmlFor="new-token" className="text-[0.8125rem] text-muted-foreground">或手动输入</label>
          <div className="flex gap-3">
            <input id="new-token" type="password" autoComplete="off" className="min-h-10 grow rounded-[14px] border bg-card px-3" placeholder="粘贴 BotFather 给你的 token" value={token} aria-invalid={bad} onChange={(e) => setToken(e.target.value)} />
            <button type="submit" className="inline-flex min-h-10 items-center rounded-[14px] border border-primary bg-primary px-4 font-medium text-primary-foreground disabled:opacity-50" disabled={busy || !token.trim()}>保存并验证</button>
          </div>
          {bad && <span className="text-[0.8125rem] text-(--bad)">这个 token 不对，请重新复制。</span>}
        </form>
      </DialogContent>
    </Dialog>
  )
}
