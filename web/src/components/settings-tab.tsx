"use client"

import { useState } from "react"
import { toast } from "sonner"
import { ArrowLeftRight, Send } from "lucide-react"

import { TelegramStep } from "@/components/telegram-step"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { IconButton, IconTip } from "@/components/icon-tip"
import { cn } from "cn"
import { api, isExtensionRuntime, saveConfig, type AppState } from "@/lib/api"

export function SettingsTab({ state, refresh, telegramError }: {
  state: AppState
  refresh: () => void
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

  const telegramLabel = state.telegram.botUsername ? `@${state.telegram.botUsername}` : "Telegram"
  const connected = state.telegram.configured && Boolean(main?.connected)
  const connectionError = telegramError || state.telegram.error
  const connectionText = !state.telegram.configured ? (isExtensionRuntime() ? "未连接后台" : "未设置机器人") : connectionError ? "Telegram 连不上" : connected ? "已连接" : "待 Telegram 确认"
  const connectionTone = connectionError && state.telegram.configured ? "bg-(--bad-bg) text-(--bad)" : connected ? "bg-(--ok-bg) text-(--ok)" : state.telegram.configured ? "bg-(--warn-bg) text-(--warn)" : "bg-secondary text-foreground"

  return (
    <div className="flex flex-col gap-6">
      {!state.hosting?.enabled && state.telegram.enabled && (
      <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
        <h2 className="text-lg font-semibold">告警设置</h2>
        {state.telegram.cleanupWarning && <p role="status" className="text-sm text-muted-foreground">{state.telegram.cleanupWarning}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-transparent py-3">
          <IconTip id={!state.telegram.configured ? "tg_none" : connectionError ? "tg_error" : connected ? "tg_ok" : "tg_pending"} render={<Button type="button" variant="ghost" size="sm" className={cn("gap-1.5 rounded-full px-2.5 text-[0.8125rem]", connectionTone)} aria-label={`${telegramLabel}，${connectionText}，${connected ? "发送测试消息" : "连接设置"}`} disabled={testing} aria-busy={testing} onClick={() => connected ? void test() : setSetupOpen(true)} />}>
            <Send className="size-4" /><span>{telegramLabel}</span>
          </IconTip>
          {connected && <IconButton tip="tg_settings" size="icon" icon={<ArrowLeftRight />} onClick={() => setSetupOpen(true)} />}
        </div>
      </section>
      )}

      {!state.hosting?.enabled && <UsageIntervalForm key={state.intervalHours} state={state} refresh={refresh} />}
      {!state.hosting?.enabled && state.cardControl?.available && <CardDisconnectSetting state={state} refresh={refresh} />}

      <Dialog open={setupOpen} onOpenChange={setSetupOpen}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>连接 Telegram</DialogTitle></DialogHeader><TelegramStep state={state} refresh={refresh} /></DialogContent></Dialog>
    </div>
  )
}

function CardDisconnectSetting({ state, refresh }: { state: AppState; refresh: () => void }) {
  const [busy, setBusy] = useState(false)
  const change = async (enabled: boolean) => {
    setBusy(true)
    try { await api("/api/card-control", { method: "PUT", body: { enabled } }); refresh() }
    catch (error) { toast.error(error instanceof Error ? error.message : "无法保存设置") }
    finally { setBusy(false) }
  }
  return <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <div className="flex items-center justify-between gap-4"><Label htmlFor="manual-disconnect">允许手动断开副卡</Label><Switch id="manual-disconnect" checked={state.cardControl.enabled} disabled={busy} onCheckedChange={(enabled) => void change(enabled)} /></div>
    <p className="text-sm text-muted-foreground">每次断开都需确认。自动断开尚未开放。</p>
  </section>
}

type IntervalUnit = "minute" | "hour"
const UNIT_ITEMS = [{ value: "minute", label: "分钟" }, { value: "hour", label: "小时" }]
const INTERVAL_ERROR = "间隔需为 1 分钟到 24 小时，且换算为整数分钟"

function describeInterval(intervalHours: number): { value: string; unit: IntervalUnit } {
  const minutes = Math.round(intervalHours * 60)
  return minutes % 60 === 0 ? { value: String(minutes / 60), unit: "hour" } : { value: String(minutes), unit: "minute" }
}

function toMinutes(raw: string, unit: IntervalUnit): number | null {
  if (!raw.trim()) return null
  const n = Number(raw)
  if (!Number.isFinite(n)) return null
  const minutes = unit === "hour" ? n * 60 : n
  const rounded = Math.round(minutes)
  if (Math.abs(minutes - rounded) > 1e-6 || rounded < 1 || rounded > 1440) return null
  return rounded
}

function UsageIntervalForm({ state, refresh }: { state: AppState; refresh: () => void }) {
  const initial = describeInterval(state.intervalHours)
  const [value, setValue] = useState(initial.value)
  const [unit, setUnit] = useState<IntervalUnit>(initial.unit)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const changeUnit = (next: IntervalUnit) => {
    if (next === unit) return
    const n = Number(value)
    if (value.trim() && Number.isFinite(n)) setValue(String(Number((next === "hour" ? n / 60 : n * 60).toFixed(4))))
    setUnit(next)
    setError("")
  }
  const save = async () => {
    const minutes = toMinutes(value, unit)
    if (minutes === null) {
      setError(INTERVAL_ERROR)
      return
    }
    setSaving(true)
    setError("")
    try {
      await saveConfig(state, (cfg) => { cfg.intervalHours = minutes / 60 })
      toast.success("流量更新间隔已保存")
      refresh()
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请重试") }
    finally { setSaving(false) }
  }
  return <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <h2 className="text-lg font-semibold">流量更新间隔</h2>
    <form noValidate className="flex max-w-[420px] flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Label htmlFor="usage-interval" className="sr-only">更新间隔</Label>
      <div className="grid grid-cols-2 items-center gap-3 sm:grid-cols-[1fr_7rem_auto]">
        <Input id="usage-interval" type="number" min={1} step="any" required disabled={saving} value={value} aria-invalid={Boolean(error)} aria-describedby={error ? "usage-interval-error" : undefined} onChange={(e) => { setValue(e.target.value); setError("") }} />
        <Select items={UNIT_ITEMS} value={unit} disabled={saving} onValueChange={(v) => changeUnit(v as IntervalUnit)}>
          <SelectTrigger className="w-full" aria-label="单位">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {UNIT_ITEMS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="submit" disabled={saving} className="col-span-2 sm:col-span-1">{saving ? "保存中…" : "保存"}</Button>
      </div>
      {error && <p id="usage-interval-error" role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  </section>
}

