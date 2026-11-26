"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { CircleHelp, Clock, Plug, Server, ShieldAlert, ShieldCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { api, fmtAgo, type AppState } from "@/lib/api"

interface RelayClient { id: string; name: string; lastSyncedAt: number | null }

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger delay={300} render={<span role="img" aria-label={label} tabIndex={0} className="inline-flex items-center gap-1 text-[0.8125rem] text-muted-foreground" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Web form only: the switch is `PUT /api/hosting`; the extension's hosting mode is a later phase and has no switch yet. */
export function HostingCard({ state, relogin }: { state: AppState; relogin: () => void }) {
  const hosting = useSWR("/api/hosting", (path: string) => api<{ enabled: boolean }>(path))
  const enabled = hosting.data?.enabled ?? false
  const clients = useSWR(enabled ? "/api/telegram/relay/clients" : null, (path: string) => api<RelayClient[]>(path))
  const [saving, setSaving] = useState(false)
  const toggle = async (next: boolean) => {
    setSaving(true)
    try {
      await hosting.mutate(await api<{ enabled: boolean }>("/api/hosting", { method: "PUT", body: { enabled: next } }), { revalidate: false })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }
  const loginBad = state.accounts.length ? state.accounts.some((a) => a.loginOk === false) : state.account.loginOk === false
  const loginLabel = loginBad ? "Google 登录状态：登录已失效，点击重新登录" : "Google 登录状态：已登录"
  const paired = clients.data?.length ?? 0
  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6" aria-labelledby="hosting-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="hosting-title" className="flex items-center gap-2 text-lg font-semibold"><Server className="size-5" />托管</h2>
        <div className="flex items-center gap-3">
          <Tooltip>
            <TooltipTrigger delay={300} render={<span role="img" aria-label="托管说明：由服务器定时采集用量" tabIndex={0} className="inline-flex text-muted-foreground" />}><CircleHelp className="size-[18px]" /></TooltipTrigger>
            <TooltipContent>由服务器定时采集用量</TooltipContent>
          </Tooltip>
          <Switch aria-label="托管" checked={enabled} disabled={saving || hosting.isLoading} onCheckedChange={(next) => void toggle(next)} />
        </div>
      </div>
      {enabled && (
        <div className="flex flex-wrap items-center gap-4">
          <Tooltip>
            <TooltipTrigger delay={300} render={<Button type="button" variant="ghost" size="icon" aria-label={loginLabel} className={loginBad ? "text-(--bad)" : "text-(--ok)"} onClick={relogin} />}>
              {loginBad ? <ShieldAlert /> : <ShieldCheck />}
            </TooltipTrigger>
            <TooltipContent>{loginBad ? "登录已失效，点击重新登录" : "已登录"}</TooltipContent>
          </Tooltip>
          <Meta label={`最近采集成功 ${fmtAgo(state.lastSuccessAt, state.now)}`}><Clock className="size-4" />{fmtAgo(state.lastSuccessAt, state.now)}</Meta>
          <Meta label={`已配对插件 ${paired} 个`}><Plug className="size-4" />{paired}</Meta>
        </div>
      )}
    </section>
  )
}
