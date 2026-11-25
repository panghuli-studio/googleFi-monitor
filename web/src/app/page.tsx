"use client"

import { useState } from "react"
import { toast } from "sonner"
import { RefreshCw } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toaster } from "@/components/ui/sonner"
import { AccountsTab } from "@/components/accounts-tab"
import { ContactsTab } from "@/components/contacts-tab"
import { EventsTab } from "@/components/events-tab"
import { LoginDialog } from "@/components/login-dialog"
import { Overview } from "@/components/overview"
import { ScanDialog } from "@/components/scan-dialog"
import { SettingsTab } from "@/components/settings-tab"
import { SetupWizard } from "@/components/setup-wizard"
import { api, fmtAgo, fmtDay, useAppState, type AppState, type ScanResult } from "@/lib/api"

function headerLine(s: AppState) {
  const parts: string[] = []
  if (s.cycle) {
    const daysLeft = Math.max(0, Math.floor((s.cycle.end - s.now) / 86400))
    parts.push(`账期 ${fmtDay(s.cycle.start)} – ${fmtDay(s.cycle.end - 1)}`, `剩 ${daysLeft} 天`)
  }
  parts.push(`最近采集 ${fmtAgo(s.lastSuccessAt, s.now)}`, "网页数据约延迟一天")
  return parts.join(" · ")
}

export default function Page() {
  const { data: state, error, mutate } = useAppState()
  const [tab, setTab] = useState("overview")
  const [wizard, setWizard] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [scanResult, setScanResult] = useState<ScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const refresh = () => void mutate()

  const scan = async () => {
    setScanning(true)
    try {
      setScanResult(await api<ScanResult>("/api/scan", { method: "POST" }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setScanning(false)
      refresh()
    }
  }

  const collect = async () => {
    setCollecting(true)
    try {
      const r = await api<{ ok: boolean; error?: string; cards?: number }>("/api/collect", { method: "POST" })
      if (r.ok) toast.success(`采集完成，读到 ${r.cards} 张卡`)
      else toast.error(`采集失败：${r.error}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setCollecting(false)
      refresh()
    }
  }

  if (!state) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6">
        {error ? <p className="text-sm text-destructive">无法连接服务：{error.message}</p> : <Skeleton className="h-32 w-full" />}
      </div>
    )
  }

  const contactName = (k: string | null) => state.contacts.find((x) => x.key === k)?.name ?? "未选择"

  return (
    <div className="min-h-svh bg-muted/40">
      <Toaster />
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <h1 className="text-lg font-semibold">Google Fi 流量监控</h1>
            <p className="text-sm text-muted-foreground">{headerLine(state)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setWizard(true)}>
              首次配置向导
            </Button>
            <Button variant="outline" size="sm" disabled={collecting || !state.account.loginStored} onClick={collect}>
              {collecting ? "采集中…" : "立即采集"}
            </Button>
            <Button variant="outline" size="sm" disabled={scanning || !state.account.loginStored} onClick={scan}>
              <RefreshCw /> {scanning ? "扫描中…" : "扫描卡片"}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6">
        {!state.readiness.ready && (
          <Alert>
            <AlertTitle>待配置，监控尚未启动</AlertTitle>
            <AlertDescription>
              还差：{state.readiness.missing.join("；")}。
              <Button variant="link" className="h-auto p-0" onClick={() => setWizard(true)}>
                打开首次配置向导
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {state.incidents.map((i) => (
          <Alert key={i.key} variant="destructive">
            <AlertTitle>{i.title}</AlertTitle>
            <AlertDescription>{i.detail}</AlertDescription>
          </Alert>
        ))}
        {!state.telegram.configured && state.pendingNotifications > 0 && (
          <Alert>
            <AlertTitle>有 {state.pendingNotifications} 条通知待发送</AlertTitle>
            <AlertDescription>还没有填写 Telegram bot token，通知会一直保留到填写后再发送。</AlertDescription>
          </Alert>
        )}

        <Tabs value={tab} onValueChange={(v) => setTab(v as string)} className="gap-6">
          <TabsList>
            <TabsTrigger value="overview">概览</TabsTrigger>
            <TabsTrigger value="accounts">账号管理</TabsTrigger>
            <TabsTrigger value="contacts">联系人</TabsTrigger>
            <TabsTrigger value="events">提醒记录</TabsTrigger>
            <TabsTrigger value="settings">设置</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
            <Overview state={state} contactName={contactName} refresh={refresh} goTo={setTab} collect={collect} collecting={collecting} />
          </TabsContent>
          <TabsContent value="accounts">
            <AccountsTab state={state} refresh={refresh} addAccount={() => setLoginOpen(true)} />
          </TabsContent>
          <TabsContent value="contacts">
            <ContactsTab state={state} refresh={refresh} />
          </TabsContent>
          <TabsContent value="events">
            <EventsTab state={state} />
          </TabsContent>
          <TabsContent value="settings">
            <SettingsTab state={state} refresh={refresh} openLogin={() => setLoginOpen(true)} />
          </TabsContent>
        </Tabs>
      </main>

      <SetupWizard open={wizard} onOpenChange={setWizard} state={state} refresh={refresh} openLogin={() => setLoginOpen(true)} scan={scan} />
      <LoginDialog open={loginOpen} onOpenChange={setLoginOpen} onDone={() => { refresh(); void collect() }} />
      <ScanDialog state={state} result={scanResult} onClose={() => setScanResult(null)} onApplied={refresh} />
    </div>
  )
}
