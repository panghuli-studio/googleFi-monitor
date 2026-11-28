"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { Clock, Icon, Unplug, type LucideIconNode } from "lucide-react"

import { IconButton, IconTip } from "@/components/icon-tip"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { api, fmtAgo, type AppState } from "@/lib/api"

interface RelayClient { id: string; name: string; lastSyncedAt: number | null }

/** lucide-react 已不带品牌图标，Chrome 沿用设计稿用的旧版图形。 */
export const CHROME: LucideIconNode[] = [
  ["path", { d: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0" }],
  ["path", { d: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0" }],
  ["path", { d: "M21.17 8H12" }],
  ["path", { d: "M3.95 6.06 8.54 14" }],
  ["path", { d: "M10.88 21.94 15.46 14" }],
]

/** 托管网站的「托管」页：已和这台服务器配对的插件，可断开。 */
export function HostingPage({ state }: { state: AppState }) {
  const clients = useSWR("/api/telegram/relay/clients", (path: string) => api<RelayClient[]>(path))
  const [target, setTarget] = useState<RelayClient | null>(null)
  const [busy, setBusy] = useState(false)
  const list = clients.data ?? []
  const unpair = async () => {
    if (!target) return
    setBusy(true)
    try {
      await api(`/api/telegram/relay/clients/${encodeURIComponent(target.id)}`, { method: "DELETE" })
      setTarget(null)
      await clients.mutate()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }
  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6" aria-labelledby="hosting-ext-title">
      <h2 id="hosting-ext-title" className="text-lg font-semibold">已连接的插件</h2>
      {clients.data && list.length === 0 ? (
        <p className="text-muted-foreground">还没有插件连接。在插件概览页开启「托管」，再到此处确认连接。</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {list.map((x) => {
            const ago = fmtAgo(x.lastSyncedAt, state.now)
            return (
              <li key={x.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 max-md:gap-x-2 gap-y-2 border-b py-2 last:border-b-0 md:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
                <Icon iconNode={CHROME} aria-hidden className="size-[18px] text-muted-foreground max-md:w-6" />
                <span className="min-w-0 truncate">{x.name}</span>
                <IconTip id="hd_ext_sync" v={ago} label={`最近连接 ${ago}`} className="col-start-2 row-start-2 items-center gap-1 text-[0.8125rem] text-muted-foreground md:col-start-3 md:row-start-1">
                  <Clock className="size-4" />{ago}
                </IconTip>
                <span className="col-start-3 row-start-1 md:col-start-4 md:ml-1">
                  <IconButton tip="hd_ext_unpair" label={`断开连接 ${x.name}`} icon={<Unplug />} onClick={() => setTarget(x)} />
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <AlertDialog open={Boolean(target)} onOpenChange={(open) => { if (!open && !busy) setTarget(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader className="gap-3">
            <AlertDialogTitle>断开 {target?.name}？</AlertDialogTitle>
            <AlertDialogDescription>这个插件将保留最后同步的数据，但不能继续修改平台数据。要用托管需在插件里重新开启。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mx-0 mb-0 flex-row justify-end border-t-0 bg-transparent p-0">
            <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={(e) => { e.preventDefault(); void unpair() }}>断开连接</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
