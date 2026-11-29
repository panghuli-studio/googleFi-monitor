"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { PlatformOnboarding } from "@/components/platform-onboarding"
import { AdminAllowlist, AdminSettings } from "@/components/platform-admin"
import { PlatformGate, PlatformAccount } from "@/components/platform-gate"
import { usePlatform } from "@/lib/platform"
import { ScanSearch, ShieldCheck } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "cn"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toaster } from "@/components/ui/sonner"
import { ContactsTab } from "@/components/contacts-tab"
import { FaqNavTrigger, FaqTab } from "@/components/faq-page"
import { IconButton, IconTip } from "@/components/icon-tip"
import { EventsTab } from "@/components/events-tab"
import { HostingPage } from "@/components/hosting-page"
import { PairPage } from "@/components/pair-page"
import { WebToolbar } from "@/components/web-toolbar"
import { APP_VERSION } from "@/lib/links"
import { ServerSignOut, useServerAuth } from "@/components/server-gate"
import { LoginDialog } from "@/components/login-dialog"
import { Overview } from "@/components/overview"
import { ScanDialog } from "@/components/scan-dialog"
import { api, useAppState, type AppState, type ScanResult } from "@/lib/api"
import type { CardFocus, GoTo } from "@/lib/usage-view"
import { Appearance } from "./appearance"
import { useHashTab } from "./hash-tab"

const LOAD_TIMEOUT_MS = 15_000

const sections = [
  { id: "overview", title: "概览" },
  { id: "contacts", title: "联系人" },
  { id: "events", title: "提醒记录" },
  { id: "hosting", title: "托管" },
  { id: "faq", title: "常见问题" },
]

const adminSections = [
  { id: "admin", title: "白名单" },
  { id: "admin-settings", title: "平台设置" },
]

/** The dot on a nav item: Google login expired or a card unavailable (overview). */
const needsAttention = (id: string, state: AppState) =>
  id === "overview" && (state.accounts.some((a) => a.loginOk === false) || state.cards.some((c) => c.status === "unavailable"))

const OFFERED = "googlefi-login-offered"
const alreadyOffered = () => { try { return sessionStorage.getItem(OFFERED) === "1" } catch { return false } }
const rememberOffered = () => { try { sessionStorage.setItem(OFFERED, "1") } catch { /* private mode: the dialog may reappear after a reload */ } }

export default function Page() {
  return <PlatformGate><Dashboard /></PlatformGate>
}

function Dashboard() {
  const platform = usePlatform()
  const { data: serverAuth } = useServerAuth()
  // The self-hosted page mirrors the extension; the old platform entry keeps its own layout.
  const selfHosted = Boolean(serverAuth && !platform)
  const { data: state, error, mutate } = useAppState()
  const [tab, selectTab] = useHashTab()
  const [focus, setFocus] = useState<CardFocus | null>(null)
  // ContactsTab is shared with the extension, whose "settings" page the web no longer has; the bot chip on the overview replaces it.
  const goTo: GoTo = (id, opts) => {
    selectTab(id === "settings" ? "overview" : id)
    if (opts?.cardId) setFocus({ cardId: opts.cardId, nonce: Date.now() })
  }
  const [loginOpen, setLoginOpen] = useState(false)
  // First use opens the sign-in by itself, once per tab; closing it must not bring it back.
  const [offered, setOffered] = useState(false)
  if (selfHosted && state && state.accounts.length === 0 && !offered && !/^\/pair/.test(tab)) {
    setOffered(true)
    if (!alreadyOffered()) setLoginOpen(true)
  }
  useEffect(() => { if (offered) rememberOffered() }, [offered])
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

  const scan = async (accountId?: string) => {
    setScanning(true)
    try {
      setScanResult(await api<ScanResult>("/api/scan", { method: "POST", body: accountId ? { accountId } : undefined }))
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
  const visible = inAdmin ? adminSections : sections.filter((s) => (s.id !== "contacts" || !state || state.telegram.enabled) && (s.id !== "hosting" || platform))
  const pairId = /^\/pair\?id=([a-f0-9]{48})$/.exec(tab)?.[1]
  const current = visible.find((s) => s.id === tab) ?? visible[0]
  const navItems = selfHosted ? visible : visible.filter((s) => s.id !== "faq")
  const failure = error ? error.message : stalled ? "加载超时" : null

  return (
    <>
      <Toaster />
      <header className="page-head flex items-center justify-between gap-3 border-b px-4 py-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="brand-icon">◉</span>
          <strong className="brandname whitespace-nowrap text-lg">Google Fi Monitor</strong>
          {selfHosted && <span className="text-[0.8125rem] text-muted-foreground">{APP_VERSION}</span>}
          {platform?.environment.environment === "test" && <IconTip id="hd_env" label={null} render={<span tabIndex={0} className="envtag" />}>{platform.environment.label}</IconTip>}
          {inAdmin && <span className="adminbadge"><ShieldCheck aria-hidden />平台管理</span>}
        </div>
        <div className="flex items-center gap-1">
          {state && !inAdmin && !selfHosted && (
            <IconButton tip="scan_cards" label="扫描卡片" size="icon" icon={<ScanSearch />} disabled={scanning || !state.account.loginStored} aria-busy={scanning} onClick={() => void scan()} />
          )}
          <Appearance />
          <PlatformAccount inAdmin={inAdmin} onNavigate={selectTab} />
          <ServerSignOut />
        </div>
      </header>
      <Tabs orientation="vertical" value={pairId ? "" : current.id} onValueChange={(value) => selectTab(String(value))} className="options-layout">
        <aside className="options-aside">
          <TabsList aria-label="监控设置导航" className="options-nav">
            {navItems.map(({ id, title }) => <TabsTrigger key={id} value={id}>{title}{state && needsAttention(id, state) && <span role="img" aria-label="需要处理" className="ml-auto size-2 rounded-full bg-(--bad)" />}</TabsTrigger>)}
            {!inAdmin && !selfHosted && <FaqNavTrigger />}
          </TabsList>
        </aside>
        <main className="options-content">
          {state && state.telegram.enabled && !state.telegram.configured && state.pendingNotifications > 0 && (
            <Alert className="mb-6">
              <AlertTitle>有 {state.pendingNotifications} 条通知待发送</AlertTitle>
              <AlertDescription>还没有填写 Telegram bot token，通知会一直保留到填写后再发送。</AlertDescription>
            </Alert>
          )}
          {!pairId && <h1 className="sr-only">{current.title}</h1>}
          {pairId ? (
            <PairPage key={pairId} id={pairId} doneHref={selfHosted ? "#overview" : "#hosting"} />
          ) : inAdmin ? (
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
                <PlatformOnboarding state={state} connectFi={() => setLoginOpen(true)} />
                <Overview
                  state={state}
                  refresh={refresh}
                  goTo={goTo}
                  focus={focus}
                  collect={() => void collect()}
                  collecting={collecting}
                  addAccount={() => setLoginOpen(true)}
                  toolbar={selfHosted ? <WebToolbar state={state} refresh={refresh} addAccount={() => setLoginOpen(true)} /> : undefined}
                  scanAccount={selfHosted ? (accountId) => void scan(accountId) : undefined}
                  signIn={selfHosted ? () => setLoginOpen(true) : undefined}
                />
              </TabsContent>
              {state.telegram.enabled && (
                <TabsContent value="contacts"><ContactsTab state={state} refresh={refresh} goTo={goTo} /></TabsContent>
              )}
              <TabsContent value="events"><EventsTab state={state} /></TabsContent>
              {platform && <TabsContent value="hosting"><HostingPage state={state} /></TabsContent>}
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
