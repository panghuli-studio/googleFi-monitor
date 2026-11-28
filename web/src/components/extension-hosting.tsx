"use client"

import { useState } from "react"
import { Server } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { UsageBar } from "@/components/usage-bar"
import { DailyChart } from "@/components/daily-chart"
import { api, fmtAgo, fmtTime, type AppState } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"

/** Read-only projection: remote readings never enter the local sample or configuration tables. */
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
      return { id: c.id, accountId: `host-${c.accountIndex}`, fiDeviceId: "", displayName: c.name, role: c.role, limitGb: c.limitGb, warningPercent: c.warningPercent, alertsEnabled: c.alertsEnabled, autoDisconnect: false, contact: null, firstConfiguredAt: 0, disconnected: c.disconnected, usageBytes: usage, usageGb: usage === null ? null : usage / 1024 ** 3, percent, displayText: null, sampleFromPreviousCycle: !current, status: c.disconnected ? "disconnected" : c.collectionOk === false || stale || !current ? "unavailable" : percent !== null && c.alertsEnabled ? percent >= 100 ? "action" : percent >= c.warningPercent ? "warning" : "ok" : "ok", stale, lastSuccessAt: c.lastSuccessAt, lastError: null, statusReason: null }
    }),
  }
}

export function HostedOverview({ state, refresh, compact = false }: { state: AppState; refresh: () => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [accountIndex, setAccountIndex] = useState(0)
  const projected = hostedAppState(state)
  const hosting = state.hosting!
  const sync = async () => {
    setBusy(true)
    try { await api("/api/collect", { method: "POST" }) }
    catch (e) { toast.error(e instanceof Error ? e.message : "同步失败") }
    finally { setBusy(false); refresh() }
  }
  const account = projected.accounts[accountIndex] ?? projected.accounts[0]
  return <div className="flex flex-col gap-4">
    <section className="flex flex-col gap-3 rounded-[14px] bg-card p-4" aria-label="托管状态">
      <h2 className="flex items-center gap-2 font-semibold"><Server className="size-4" />服务器托管中</h2>
      <p className="text-sm text-muted-foreground">本机不再采集。最近同步：{fmtTime(hosting.syncedAt)}</p>
      {hosting.error && <p role="alert" className="text-sm text-destructive">{hosting.error}。以下为上次同步缓存。</p>}
      {hosting.snapshot && !hosting.snapshot.ready && <p role="status" className="text-sm text-muted-foreground">服务器尚未就绪：{hosting.snapshot.missing.join("；")}</p>}
      {hosting.snapshot?.accounts.some((a) => a.loginOk === false) && <p role="alert" className="text-sm text-destructive">服务器 Google 登录已失效，请在网页版重新登录。</p>}
      <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy} onClick={() => void sync()}>{busy ? "同步中…" : "同步用量"}</Button>{hosting.backendUrl && <Button size="sm" variant="outline" render={<a href={hosting.backendUrl} target="_blank" rel="noreferrer" />}>打开网页版</Button>}</div>
    </section>
    {!hosting.snapshot ? <p role="status">暂无托管缓存，请同步或关闭托管以查看本机数据。</p> : !projected.cards.length ? <p role="status">服务器还没有卡片，请在网页版完成设置。</p> : projected.accounts.map((a) => <section key={a.id} className="rounded-[14px] bg-card p-4">
      <h2 className="mb-3 font-semibold">{a.name ?? `账号 ${a.id.replace("host-", "")}`}</h2>
      <div className="flex flex-col gap-4">{projected.cards.filter((c) => c.accountId === a.id).map((c) => <div key={c.id} className="flex flex-col gap-1">
        <div className="flex flex-wrap justify-between gap-2 text-sm"><span>{c.displayName}</span><span>{c.usageGb === null ? "—" : formatGb(c.usageGb)} / {c.limitGb} GB</span></div>
        <UsageBar percent={c.percent} warningPercent={c.warningPercent} label={c.displayName} />
        <p className="text-xs text-muted-foreground">采集：{fmtAgo(c.lastSuccessAt, projected.now)}{c.disconnected ? " · 已断开" : c.status === "unavailable" && !c.stale && !c.sampleFromPreviousCycle ? " · 最近采集失败" : c.stale || c.sampleFromPreviousCycle ? " · 数据已过期" : ""}</p>
      </div>)}</div>
    </section>)}
    {!compact && account?.daily.length > 0 && <DailyChart state={projected} account={account} accounts={projected.accounts} onPick={(id) => setAccountIndex(projected.accounts.findIndex((a) => a.id === id))} />}
  </div>
}
