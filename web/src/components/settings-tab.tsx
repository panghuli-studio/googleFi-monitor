"use client"

import { useState } from "react"
import { toast } from "sonner"
import { ArrowLeftRight, Send } from "lucide-react"

import { SetupFlow } from "@/components/accounts-tab"
import { TelegramRelayPairing } from "@/components/telegram-relay-connection"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "cn"
import { api, isExtensionRuntime, saveConfig, type AppState } from "@/lib/api"

const ICON_BTN = "inline-flex size-9 items-center justify-center rounded-full border border-transparent hover:bg-secondary disabled:opacity-50"

export function SettingsTab({ state, refresh, addAccount, collect, appearance, telegramError }: {
  state: AppState
  refresh: () => void
  addAccount: () => void
  collect: () => void
  appearance?: React.ReactNode
  telegramError?: string | null
}) {
  const [setupOpen, setSetupOpen] = useState(false)
  const [testing, setTesting] = useState(false)
  const main = state.contacts.find((c) => c.isMain)
  const test = async () => {
    setTesting(true)
    try {
      await api("/api/telegram/test", { method: "POST", body: { contactKey: main?.key } })
      toast.success(isExtensionRuntime() ? "测试消息已提交发送" : "测试消息已发送")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally { setTesting(false) }
  }

  const connected = state.telegram.configured && Boolean(main?.connected)
  const connectionError = telegramError || state.telegram.error
  const connectionText = !state.telegram.configured ? "未连接" : connectionError ? "Telegram 连不上" : connected ? "已连接" : main?.invitePending ? "等待开始" : "未连接"
  const connectionTone = connectionError && state.telegram.configured ? "bg-(--bad-bg) text-(--bad)" : connected ? "bg-(--ok-bg) text-(--ok)" : state.telegram.configured && main?.invitePending ? "bg-(--warn-bg) text-(--warn)" : "bg-secondary text-foreground"

  return (
    <div className="flex flex-col gap-6">
      {state.telegram.enabled && (
      <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
        <h2 className="text-lg font-semibold">告警设置</h2>
        {state.telegram.cleanupWarning && <p role="status" className="text-sm text-muted-foreground">{state.telegram.cleanupWarning}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b py-3">
          <div className="flex items-center gap-3">
            <b className="min-w-[7em]">Telegram</b>
            <Button type="button" variant="ghost" size="sm" className={cn("gap-1.5 rounded-full px-2.5 text-[0.8125rem]", connectionTone)} aria-label={connected ? "发送测试消息" : "连接设置"} title={connected ? "发送测试消息" : "连接设置"} disabled={testing} aria-busy={testing} onClick={() => connected ? void test() : setSetupOpen(true)}><Send className="size-4" /><span>{testing ? "正在发送…" : connectionText}</span></Button>
            {state.telegram.botUsername && <span className="text-[0.8125rem] text-muted-foreground">@{state.telegram.botUsername}</span>}
          </div>
          <div className="flex items-center gap-3">
            {connected && <button type="button" className={ICON_BTN} aria-label="连接设置" title="连接设置" onClick={() => setSetupOpen(true)}><ArrowLeftRight className="size-[18px]" /></button>}
          </div>
        </div>
      </section>
      )}

      <UsageIntervalForm key={state.intervalHours} state={state} refresh={refresh} />

      {appearance && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-card p-6">
          <h2 className="text-lg font-semibold">外观</h2>
          {appearance}
        </section>
      )}

      <Dialog open={setupOpen} onOpenChange={setSetupOpen}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>连接设置</DialogTitle></DialogHeader><SetupFlow state={state} refresh={refresh} addAccount={() => { setSetupOpen(false); addAccount() }} collect={collect} /></DialogContent></Dialog>
      {!isExtensionRuntime() && <TelegramRelayPairing />}
    </div>
  )
}

function UsageIntervalForm({ state, refresh }: { state: AppState; refresh: () => void }) {
  const [minutes, setMinutes] = useState(String(Math.round(state.intervalHours * 60)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const save = async () => {
    const value = Number(minutes)
    if (!minutes.trim() || !Number.isInteger(value) || value < 1 || value > 1440) {
      setError("请输入 1–1440 分钟的整数间隔")
      return
    }
    setSaving(true)
    setError("")
    try {
      await saveConfig(state, (cfg) => { cfg.intervalHours = value / 60 })
      toast.success("流量更新间隔已保存")
      refresh()
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请重试") }
    finally { setSaving(false) }
  }
  return <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <h2 className="text-lg font-semibold">流量更新间隔</h2>
    <form noValidate className="flex max-w-[420px] flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Label htmlFor="usage-interval">更新间隔（分钟）</Label>
      <div className="flex items-center gap-3">
        <Input id="usage-interval" type="number" min={1} max={1440} step={1} required disabled={saving} value={minutes} aria-invalid={Boolean(error)} aria-describedby={error ? "usage-interval-error usage-interval-help" : "usage-interval-help"} onChange={(e) => { setMinutes(e.target.value); setError("") }} />
        <Button type="submit" disabled={saving}>{saving ? "保存中…" : "保存"}</Button>
      </div>
      <p id="usage-interval-help" className="text-sm text-muted-foreground">每隔 {Math.round(state.intervalHours * 60)} 分钟自动更新流量。可设置 1–1440 分钟。</p>
      {error && <p id="usage-interval-error" role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  </section>
}

