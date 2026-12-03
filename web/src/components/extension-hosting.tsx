"use client"

import { useState } from "react"
import useSWR from "swr"
import type { HostedCache, HostedContactsData } from "../../../server/src/hosting-protocol"
import { ExternalLink, RefreshCw, Server } from "lucide-react"
import { toast } from "sonner"
import { Button, buttonVariants } from "@/components/ui/button"
import { IconButton, IconTip } from "@/components/icon-tip"
import { cn } from "cn"
import { CardTable } from "@/components/card-table"
import { AccountPeriodBar } from "@/components/account-period-bar"
import { UsageBar } from "@/components/usage-bar"
import { DailyChart } from "@/components/daily-chart"
import { api, fmtAgo, fmtTime, type AppState } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { useTranslation } from "@/lib/i18n"

/** Remote readings must not enter the local sample or configuration tables. */
export function hostedAppState(local: AppState): AppState {
  const snapshot = local.hosting?.snapshot
  if (!snapshot) return { ...local, accounts: [], cards: [], contacts: [], incidents: [], daily: [] }
  const t = Date.now() / 1000
  return {
    ...local, now: t, contacts: [], incidents: [], ignored: [], daily: [],
    accounts: snapshot.accounts.map((a) => ({ id: `host-${a.index}`, authuser: null, name: a.name, loginOk: a.loginOk, autoScan: false, detectContacts: false, openLogin: false, collectIntervalMinutes: null, planGb: a.planGb, cardIds: snapshot.cards.filter((c) => c.accountIndex === a.index).map((c) => c.id), cycle: a.cycle && a.cycle.end > t ? a.cycle : null, daily: a.cycle && a.cycle.end > t ? a.daily : [], lastSuccessAt: a.lastSuccessAt })),
    cards: snapshot.cards.map((c) => {
      const current = c.cycleEnd !== null && c.cycleEnd > t
      const usage = current ? c.usageBytes : null
      const percent = usage === null ? null : usage / (c.limitGb * 1024 ** 3) * 100
      const stale = c.stale || c.lastSuccessAt === null || t - c.lastSuccessAt > snapshot.intervalHours * 7200 + snapshot.timeoutMinutes * 60
      return { id: c.id, accountId: `host-${c.accountIndex}`, fiDeviceId: "", displayName: c.name, role: c.role, limitGb: c.limitGb, monthlyFeeCents: c.monthlyFeeCents ?? null, nextCyclePayment: c.nextCyclePayment ?? null, warningPercent: c.warningPercent, alertsEnabled: c.alertsEnabled, autoDisconnect: false, contact: null, firstConfiguredAt: 0, disconnected: c.disconnected, usageBytes: usage, usageGb: usage === null ? null : usage / 1024 ** 3, percent, displayText: null, sampleFromPreviousCycle: !current, status: c.disconnected ? "disconnected" : c.collectionOk === false || stale || !current ? "unavailable" : percent !== null && c.alertsEnabled ? percent >= 100 ? "action" : percent >= c.warningPercent ? "warning" : "ok" : "ok", stale, lastSuccessAt: c.lastSuccessAt, lastError: null, statusReason: null }
    }),
  }
}

/** Popup header actions while hosted: the auto-sync switch (its tip carries the last sync time) and the server's website. */
export function HostedHeaderActions({ state, refresh }: { state: AppState; refresh: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const hosting = state.hosting!
  const toggle = async () => {
    setBusy(true)
    try { await api("/api/browser/hosting/auto-sync", { method: "PUT", body: { enabled: !hosting.autoSync } }) }
    catch (e) { toast.error(e instanceof Error ? e.message : t("hosted.syncFailed")) }
    finally { setBusy(false); refresh() }
  }
  const tip = !hosting.autoSync ? "hosted_sync_off" : hosting.error ? "hosted_sync_failed" : "hosted_sync_on"
  const tone = !hosting.autoSync ? "text-muted-foreground hover:text-foreground" : hosting.error ? "bg-(--bad-bg) text-(--bad) hover:bg-(--bad-bg) hover:text-(--bad)" : "bg-(--ok-bg) text-(--ok) hover:bg-(--ok-bg) hover:text-(--ok)"
  return <span className="inline-flex shrink-0 items-center gap-1">
    <IconButton tip={tip} v={hosting.syncedAt ? fmtTime(hosting.syncedAt) : "—"} label={t("hosted.autoSync")} aria-pressed={hosting.autoSync} size="icon-sm" className={tone} disabled={busy} icon={<RefreshCw className={busy ? "motion-safe:animate-spin" : ""} />} onClick={() => void toggle()} />
    {hosting.backendUrl && <IconTip id="hosted_open_web" render={<a className={cn(buttonVariants({ variant: "outline", size: "icon-sm" }), "rounded-full")} href={hosting.backendUrl} target="_blank" rel="noreferrer" />}><ExternalLink /></IconTip>}
  </span>
}

export function HostedOverview({ state, refresh, compact = false }: { state: AppState; refresh: () => void; compact?: boolean }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [accountIndex, setAccountIndex] = useState(0)
  const connection = JSON.stringify([state.hosting?.backendUrl, state.hosting?.paired, state.hosting?.clientId])
  const management = useSWR<HostedCache<HostedContactsData>>(!compact ? ["/api/browser/hosting/contacts", connection] : null, ([path]: [string, string]) => api(path), { refreshInterval: 30_000, shouldRetryOnError: false })
  const data = management.data?.data
  const projected = hostedAppState(data ? { ...state, hosting: { ...state.hosting!, snapshot: data.snapshot } } : state)
  if (data) {
    projected.configVersion = data.configVersion
    projected.contacts = data.contacts
    projected.telegram = { ...projected.telegram, ...data.telegram }
    projected.cards = projected.cards.map((card) => ({ ...card, contact: data.contacts.find((contact) => contact.cardIds.includes(card.id))?.key ?? null }))
  }
  const refreshCards = () => { void management.mutate(); refresh() }
  const hosting = state.hosting!
  const sync = async () => {
    setBusy(true)
    try { await api("/api/collect", { method: "POST" }) }
    catch (e) { toast.error(e instanceof Error ? e.message : t("hosted.syncFailed")) }
    finally { setBusy(false); refresh() }
  }
  const account = projected.accounts[accountIndex] ?? projected.accounts[0]
  const notReady = hosting.snapshot && !hosting.snapshot.ready ? t("hosted.notReady", { missing: hosting.snapshot.missing.join(t("common.listSeparator")) }) : null
  const loginExpired = hosting.snapshot?.accounts.some((a) => a.loginOk === false)
  return <div className="flex flex-col gap-4">
    {compact ? <>
      {hosting.error && <p role="alert" className="rounded-[10px] bg-(--bad-bg) px-3 py-2 text-[0.8125rem] text-(--bad)">{t("hosted.error", { error: hosting.error })}</p>}
      {loginExpired && <p role="alert" className="rounded-[10px] bg-(--bad-bg) px-3 py-2 text-[0.8125rem] text-(--bad)">{t("hosted.loginExpired")}</p>}
      {notReady && <p role="status" className="rounded-[10px] bg-(--warn-bg) px-3 py-2 text-[0.8125rem]">{notReady}</p>}
    </> : <section className="flex flex-col gap-3 rounded-[14px] bg-card p-4" aria-label={t("hosted.label")}>
      <h2 className="flex items-center gap-2 font-semibold"><Server className="size-4" />{t("hosted.title")}</h2>
      <p className="text-sm text-muted-foreground">{t("hosted.synced", { time: fmtTime(hosting.syncedAt) })}</p>
      {hosting.error && <p role="alert" className="text-sm text-destructive">{t("hosted.error", { error: hosting.error })}</p>}
      {notReady && <p role="status" className="text-sm text-muted-foreground">{notReady}</p>}
      {loginExpired && <p role="alert" className="text-sm text-destructive">{t("hosted.loginExpired")}</p>}
      <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy} onClick={() => void sync()}>{busy ? t("hosted.syncing") : t("hosted.sync")}</Button>{hosting.backendUrl && <a className={buttonVariants({ variant: "outline", size: "sm" })} href={hosting.backendUrl} target="_blank" rel="noreferrer">{t("hosted.openWeb")}</a>}</div>
    </section>}
    {!hosting.snapshot ? <p role="status">{t("hosted.noCache")}</p> : !projected.cards.length ? <p role="status">{t("hosted.noCards")}</p> : projected.accounts.map((a) => <section key={a.id} className="rounded-[14px] bg-card p-4">
      <h2 className="mb-3 font-semibold">{a.name ?? t("hosted.account", { n: a.id.replace("host-", "") })}</h2>
      {!compact && <AccountPeriodBar account={a} cards={projected.cards.filter((c) => c.accountId === a.id)} now={projected.now} />}
      {!compact ? <CardTable state={projected} account={a} cards={projected.cards.filter((c) => c.accountId === a.id && !c.disconnected)} refresh={refreshCards} readOnly={!data?.snapshot.cardSettings || Boolean(management.data?.error)} canRemove={false} /> : <div className="flex flex-col gap-4">{projected.cards.filter((c) => c.accountId === a.id && !c.disconnected).map((c) => <div key={c.id} className="flex flex-col gap-1">
        <div className="flex flex-wrap justify-between gap-2 text-sm"><span>{c.displayName}</span><span>{c.usageGb === null ? "—" : formatGb(c.usageGb)} / {c.limitGb} GB</span></div>
        <UsageBar percent={c.percent} warningPercent={c.warningPercent} label={c.displayName} />
        <p className="text-xs text-muted-foreground">{t("hosted.collected", { ago: fmtAgo(c.lastSuccessAt, projected.now) })}{c.status === "unavailable" && !c.stale && !c.sampleFromPreviousCycle ? ` · ${t("hosted.lastFailed")}` : c.stale || c.sampleFromPreviousCycle ? ` · ${t("hosted.stale")}` : ""}</p>

      </div>)}</div>}
    </section>)}
    {!compact && account?.daily.length > 0 && <DailyChart state={projected} account={account} accounts={projected.accounts} onPick={(id) => setAccountIndex(projected.accounts.findIndex((a) => a.id === id))} />}
  </div>
}
