"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { PlatformOnboarding } from "@/components/platform-settings"
import { AdminAllowlist, AdminSettings } from "@/components/platform-admin"
import { PlatformGate, PlatformAccount } from "@/components/platform-gate"
import { usePlatform } from "@/lib/platform"
import { ScanSearch } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "cn"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toaster } from "@/components/ui/sonner"
import { ContactsTab } from "@/components/contacts-tab"
import { FaqNavTrigger, FaqTab } from "@/components/faq-page"
import { IconButton } from "@/components/icon-tip"
import { EventsTab } from "@/components/events-tab"
import { LoginDialog } from "@/components/login-dialog"
import { Overview } from "@/components/overview"
import { ScanDialog } from "@/components/scan-dialog"
import { SettingsTab } from "@/components/settings-tab"
import { api, useAppState, type AppState, type ScanResult } from "@/lib/api"
import type { CardFocus, GoTo } from "@/lib/usage-view"
import { Appearance } from "./appearance"
import { useHashTab } from "./hash-tab"

const LOAD_TIMEOUT_MS = 15_000

const sections = [
  { id: "overview", title: "概览" },
  { id: "contacts", title: "联系人" },
  { id: "events", title: "提醒记录" },
  { id: "settings", title: "基本设置" },
  { id: "faq", title: "常见问题" },
]

const adminSections = [
  { id: "admin", title: "白名单" },
  { id: "admin-settings", title: "平台设置" },
]

/** The dot on a nav item: Google login expired or a card unavailable (overview), Telegram not set up or unreachable (settings). */
const needsAttention = (id: string, state: AppState) =>
  id === "overview"
    ? state.accounts.some((a) => a.loginOk === false) || state.cards.some((c) => c.status === "unavailable")
    : id === "settings"
      ? state.telegram.enabled && (!state.telegram.configured || !state.contacts.some((c) => c.isMain && c.connected) || Boolean(state.telegram.error))
      : false

export default function Page() {
  return <PlatformGate><Dashboard /></PlatformGate>
}

function Dashboard() {
  const platform = usePlatform()
  const { data: state, error, mutate } = useAppState()
  const [tab, selectTab] = useHashTab()
  const [focus, setFocus] = useState<CardFocus | null>(null)
  const goTo: GoTo = (id, opts) => {
    selectTab(id)
    if (opts?.cardId) setFocus({ cardId: opts.cardId, nonce: Date.now() })
  }
  const [loginOpen, setLoginOpen] = useState(false)
  const [scanResult, setScanResult] = useState<ScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [stalled, setStalled] = useState(false)
  const refresh = () => void mutate()

  // A request that never settles leaves SWR with neither data nor error, so the skeleton would stay forever.
  useEffect(() => {
    if (state) return
    const timer = setTimeout(() => setStalled(true), LOAD_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [state, attempt])

  const retry = () => {
    setStalled(false)
    setAttempt((n) => n + 1)
    refresh()
  }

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

  const inAdmin = Boolean(platform?.user?.admin) && tab.startsWith("admin")
  const visible = inAdmin ? adminSections : sections.filter((s) => s.id !== "contacts" || !state || state.telegram.enabled)
  const current = visible.find((s) => s.id === tab) ?? visible[0]
  const navItems = visible.filter((s) => s.id !== "faq")
  const failure = error ? error.message : stalled ? "加载超时" : null

  return (
    <>
      <Toaster />
      <header className="flex items-center justify-between gap-3 border-b px-4 py-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3"><span aria-hidden className="brand-icon">◉</span><div className="min-w-0"><strong className={cn("block truncate text-lg", inAdmin && "hidden sm:block")}>Google Fi Monitor</strong>{platform && !inAdmin && <span className="block text-xs text-muted-foreground sm:hidden">{platform.environment.label}</span>}</div>{platform && <span className="hidden whitespace-nowrap text-sm text-muted-foreground sm:inline">{platform.environment.label}</span>}{inAdmin && <Badge variant="secondary">平台管理</Badge>}</div>
        <div className="flex items-center gap-1">
          {platform?.user?.admin && (inAdmin
            ? <Button variant="ghost" size="sm" onClick={() => selectTab("overview")}><span className="sm:hidden">我的空间</span><span className="hidden sm:inline">返回我的空间</span></Button>
            : <Button variant="ghost" size="sm" onClick={() => selectTab("admin")}>平台管理</Button>)}
          {state && !inAdmin && (
            <IconButton tip="scan_cards" label="扫描卡片" size="icon" icon={<ScanSearch />} disabled={scanning || !state.account.loginStored} aria-busy={scanning} onClick={scan} />
          )}
          <PlatformAccount />
          <Appearance />
        </div>
      </header>
      <Tabs orientation="vertical" value={current.id} onValueChange={(value) => selectTab(String(value))} className="options-layout">
        <aside className="options-aside">
          <TabsList aria-label="监控设置导航" className="options-nav">
            {navItems.map(({ id, title }) => <TabsTrigger key={id} value={id}>{title}{state && needsAttention(id, state) && <span role="img" aria-label="需要处理" className="ml-auto size-2 rounded-full bg-(--bad)" />}</TabsTrigger>)}
            {!inAdmin && <FaqNavTrigger />}
          </TabsList>
        </aside>
        <main className="options-content">
          {state && state.telegram.enabled && !state.telegram.configured && state.pendingNotifications > 0 && (
            <Alert className="mb-6">
              <AlertTitle>有 {state.pendingNotifications} 条通知待发送</AlertTitle>
              <AlertDescription>还没有填写 Telegram bot token，通知会一直保留到填写后再发送。</AlertDescription>
            </Alert>
          )}
          <h1 className="sr-only">{current.title}</h1>
          {inAdmin ? (
            <>
              <TabsContent value="admin"><AdminAllowlist /></TabsContent>
              <TabsContent value="admin-settings"><AdminSettings /></TabsContent>
            </>
          ) : !state ? (
            <div role="status">
              {failure ? (
                <Alert variant="destructive">
                  <AlertTitle>无法连接服务</AlertTitle>
                  <AlertDescription>{failure}<Button variant="outline" onClick={retry}>重试</Button></AlertDescription>
                </Alert>
              ) : (
                <><Skeleton className="mb-4 h-28 w-full" /><Skeleton className="h-64 w-full" /><span className="sr-only">正在加载</span></>
              )}
            </div>
          ) : (
            <>
              <TabsContent value="overview">
                <PlatformOnboarding state={state} connectFi={() => setLoginOpen(true)} openSettings={() => selectTab("settings")} />
                <Overview state={state} refresh={refresh} goTo={goTo} focus={focus} collect={() => void collect()} collecting={collecting} addAccount={() => setLoginOpen(true)} />
              </TabsContent>
              {state.telegram.enabled && (
                <TabsContent value="contacts"><ContactsTab state={state} refresh={refresh} goTo={goTo} /></TabsContent>
              )}
              <TabsContent value="events"><EventsTab state={state} /></TabsContent>
              <TabsContent value="settings"><SettingsTab state={state} refresh={refresh} relogin={() => setLoginOpen(true)} /></TabsContent>
              <TabsContent value="faq"><FaqTab /></TabsContent>
            </>
          )}
        </main>
      </Tabs>
      <LoginDialog open={loginOpen} onOpenChange={setLoginOpen} onDone={() => { refresh(); void collect() }} />
      {state && <ScanDialog state={state} result={scanResult} onClose={() => setScanResult(null)} onApplied={refresh} />}
    </>
  )
}
