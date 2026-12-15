"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Bell, CircleDot, LayoutDashboard, Plus, Server, Settings, Users } from "lucide-react"
import { useNativeClient } from "@/lib/native-platform"
import { MobileSettings } from "@/components/mobile-settings"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "cn"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toaster } from "@/components/ui/sonner"
import { ContactsTab } from "@/components/contacts-tab"
import { FaqTab } from "@/components/faq-page"
import { EventsTab } from "@/components/events-tab"
import { PairPage } from "@/components/pair-page"
import { WebToolbar } from "@/components/web-toolbar"
import { APP_VERSION } from "@/lib/links"
import { ServerGate, ServerSignOut } from "@/components/server-gate"
import { LoginDialog } from "@/components/login-dialog"
import { Overview } from "@/components/overview"
import { ScanDialog } from "@/components/scan-dialog"
import { api, useAppState, type AppState, type ScanResult } from "@/lib/api"
import type { CardFocus, GoTo } from "@/lib/usage-view"
import { LanguageControl } from "@/components/language-menu"
import { useSavedLocale, useSavedTimeZone, useTranslation } from "@/lib/i18n"

import { Appearance } from "./appearance"
import { useHashTab } from "./hash-tab"

const LOAD_TIMEOUT_MS = 15_000

const sections = [{ id: "overview" }, { id: "contacts" }, { id: "events" }, { id: "faq" }] as const

/** The dot on a nav item: Google login expired or a card unavailable (overview). */
const needsAttention = (id: string, state: AppState) =>
  id === "overview" && (state.accounts.some((a) => a.loginOk === false) || state.cards.some((c) => c.status === "unavailable"))

const OFFERED = "googlefi-login-offered"
const alreadyOffered = () => { try { return sessionStorage.getItem(OFFERED) === "1" } catch { return false } }
const rememberOffered = () => { try { sessionStorage.setItem(OFFERED, "1") } catch { /* private mode: the dialog may reappear after a reload */ } }

export default function Page() {
  return <ServerGate><Dashboard /></ServerGate>
}

function Dashboard() {
  // Subscribing here re-renders the whole page when the language changes.
  const { t } = useTranslation()
  const native = useNativeClient()
  useEffect(() => {
    if (native) document.documentElement.dataset.nativeClient = "true"
    return () => { delete document.documentElement.dataset.nativeClient }
  }, [native])
  const { data: state, error, mutate } = useAppState()
  useSavedLocale(state?.locale)
  useSavedTimeZone(state?.timeZone)
  const [tab, selectTab] = useHashTab()
  const [focus, setFocus] = useState<CardFocus | null>(null)
  // ContactsTab is shared with the extension, whose "settings" page the web no longer has; like the extension's overview,
  // "settings" opens the bot dialog of the overview toolbar, where the main SIM's contact confirms it is them.
  const [botRequest, setBotRequest] = useState(0)
  // The overview panel remounts when its tab comes back; a request left over would reopen the dialog then.
  const [shownTab, setShownTab] = useState(tab)
  if (tab !== shownTab) {
    setShownTab(tab)
    if (shownTab === "overview") setBotRequest(0)
  }
  const goTo: GoTo = (id, opts) => {
    selectTab(id === "settings" && !native ? "overview" : id)
    if (id === "settings" && !native) setBotRequest((value) => value + 1)
    if (opts?.cardId) setFocus({ cardId: opts.cardId, nonce: Date.now() })
  }
  const [loginOpen, setLoginOpen] = useState(false)
  const [loginAccountId, setLoginAccountId] = useState<string | undefined>()
  const openLogin = (accountId?: string) => { setLoginAccountId(accountId); setLoginOpen(true) }
  // First use opens the sign-in by itself, once per tab; closing it must not bring it back.
  const [offered, setOffered] = useState(false)
  if (state && state.accounts.length === 0 && !offered && !/^\/pair/.test(tab)) {
    setOffered(true)
    if (!alreadyOffered()) setLoginOpen(true)
  }
  useEffect(() => { if (offered) rememberOffered() }, [offered])
  const [scanResult, setScanResult] = useState<ScanResult | null>(null)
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
    try {
      setScanResult(await api<ScanResult>("/api/scan", { method: "POST", body: accountId ? { accountId } : undefined }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      refresh()
    }
  }

  const collect = async () => {
    try {
      const r = await api<{ ok: boolean; error?: string; cards?: number }>("/api/collect", { method: "POST" })
      if (r.ok) toast.success(t("toast.collected", { count: r.cards ?? 0 }))
      else toast.error(t("toast.collectFailed", { error: r.error }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      refresh()
    }
  }

  const visible = (native ? [{ id: "overview" }, { id: "contacts" }, { id: "events" }, { id: "settings" }, ...(tab === "faq" ? [{ id: "faq" }] : [])] : sections).filter((s) => s.id !== "contacts" || !state || state.telegram.enabled)
  const pairId = /^\/pair\?id=([a-f0-9]{48})$/.exec(tab)?.[1]
  const current = visible.find((s) => s.id === tab) ?? visible[0]
  const navIcons = { overview: LayoutDashboard, contacts: Users, events: Bell, settings: Settings, faq: Settings }
  const navLabel = (id: string) => id === "settings" ? t("mobileUi.settings") : id === "events" && native ? t("mobileUi.alerts") : t(`nav.${id}` as "nav.overview")
  const failure = error ? error.message : stalled ? t("page.loadTimeout") : null

  return (
    <>
      <Toaster />
      <header className="page-head flex items-center justify-between gap-3 border-b px-4 py-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="brand-icon">{native ? <CircleDot /> : "◉"}</span>
          <strong className="brandname text-lg">{native ? "Fi Monitor" : "Usage Monitor for Google Fi™"}</strong>
          {!native && <span className="shrink-0 text-[0.8125rem] text-muted-foreground">{APP_VERSION}</span>}
        </div>
        {native ? <span className="mobile-hosting" role="status"><Server aria-hidden />{t("hosting.mobileStatus")}</span> : <div className="flex shrink-0 items-center gap-1">
          <LanguageControl saved={state?.locale} savedTimeZone={state?.timeZone} />
          <Appearance />
          <ServerSignOut />
        </div>}
      </header>
      <Tabs orientation={native ? "horizontal" : "vertical"} value={pairId ? "" : current.id} onValueChange={(value) => selectTab(String(value))} className="options-layout">
        <aside className="options-aside">
          <TabsList aria-label={t("nav.label")} className="options-nav">
            {visible.filter(({ id }) => !native || id !== "faq").map(({ id }) => <TabsTrigger key={id} value={id}>{native && (() => { const Icon = navIcons[id as keyof typeof navIcons]; return <Icon aria-hidden /> })()}{navLabel(id)}{state && needsAttention(id, state) && <span role="img" aria-label={t("nav.attention")} className="ml-auto size-2 rounded-full bg-(--bad)" />}</TabsTrigger>)}
          </TabsList>
        </aside>
        <main className="options-content">
          {native && !pairId && <div className="mobile-page-heading"><h1>{navLabel(current.id)}</h1>{current.id === "overview" && <Button variant="secondary" size="icon" aria-label={t("toolbar.addAccount")} disabled={!state || state.accounts.length >= 5} onClick={() => openLogin()}><Plus /></Button>}</div>}
          {state && state.telegram.enabled && !state.telegram.configured && state.pendingNotifications > 0 && (
            <Alert className="mb-6">
              <AlertTitle>{t("page.pending.title", { count: state.pendingNotifications })}</AlertTitle>
              <AlertDescription>{t("page.pending.body")}</AlertDescription>
            </Alert>
          )}
          {!native && !pairId && <h1 className="sr-only">{navLabel(current.id)}</h1>}
          {pairId ? (
            <PairPage key={pairId} id={pairId} />
          ) : !state ? (
            <div role="status">
              {failure ? (
                <Alert variant="destructive">
                  <AlertTitle>{t("page.unreachable")}</AlertTitle>
                  <AlertDescription>{failure}<Button variant="outline" onClick={retry}>{t("common.retry")}</Button></AlertDescription>
                </Alert>
              ) : (
                <><Skeleton className="mb-4 h-28 w-full" /><Skeleton className="h-64 w-full" /><span className="sr-only">{t("common.loading")}</span></>
              )}
            </div>
          ) : (
            <>
              <TabsContent value="overview">
                <Overview
                  state={state}
                  refresh={refresh}
                  goTo={goTo}
                  focus={focus}
                  collect={() => void collect()}
                  addAccount={openLogin}
                  toolbar={native ? null : <WebToolbar state={state} refresh={refresh} botRequest={botRequest} addAccount={() => openLogin()} />}
                  scanAccount={(accountId) => void scan(accountId)}
                  signIn={openLogin}
                />
              </TabsContent>
              {state.telegram.enabled && (
                <TabsContent value="contacts"><ContactsTab state={state} refresh={refresh} goTo={goTo} /></TabsContent>
              )}
              <TabsContent value="events"><EventsTab state={state} /></TabsContent>
              <TabsContent value="faq"><FaqTab /></TabsContent>
              {native && <TabsContent value="settings"><MobileSettings state={state} refresh={refresh} faq={() => selectTab("faq")} /></TabsContent>}
            </>
          )}
        </main>
      </Tabs>
      <LoginDialog open={loginOpen} onOpenChange={setLoginOpen} accountId={loginAccountId} onDone={() => { refresh(); void collect() }} />
      {state && <ScanDialog state={state} result={scanResult} onClose={() => setScanResult(null)} onApplied={refresh} />}
    </>
  )
}
