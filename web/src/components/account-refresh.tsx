"use client"

import { useState } from "react"
import { ChevronDown, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { IconTip } from "@/components/icon-tip"
import { api, fmtAgo, type AccountView } from "@/lib/api"

const intervals = [{ value: "off", label: "关闭" }, { value: "15", label: "15min" }, { value: "30", label: "30min" }, { value: "60", label: "1h" }, { value: "360", label: "6h" }]

export function AccountRefresh({ account, now, refresh }: { account: AccountView; now: number; refresh: () => void }) {
  const [busy, setBusy] = useState(false)
  const value = (account as AccountView & { collectIntervalMinutes?: number | null }).collectIntervalMinutes
  const available = value !== undefined
  const variant = value == null ? "outline" : "outline-success"
  const text = value == null ? "" : value % 60 === 0 ? `${value / 60}h` : `${value}min`
  const run = async (path: string, method: "POST" | "PUT", body: object) => {
    setBusy(true)
    try { const result = await api<{ ok?: boolean; error?: string }>(path, { method, body }); if (result.ok === false) throw new Error(result.error ?? "采集失败"); refresh() }
    catch (error) { toast.error(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  return <div className="inline-flex items-center">
    <IconTip id="update" label="立即更新这个账号" content={<>立即更新 · 上次更新 {fmtAgo(account.lastSuccessAt, now)}</>} render={<Button variant={variant} size="icon" className="rounded-r-none" disabled={busy || !available} onClick={() => void run(`/api/accounts/${account.id}/collect`, "POST", {})} />}><RefreshCw className={busy ? "animate-spin" : ""} /></IconTip>
    <DropdownMenu><DropdownMenuTrigger render={<Button variant={variant} className="-ml-px gap-1 rounded-l-none px-2" aria-label={`自动更新间隔 ${text || "关闭"}`} disabled={busy || !available} />}>{text}<ChevronDown className="size-3" /></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuRadioGroup value={value == null ? "off" : String(value)} onValueChange={(next) => void run(`/api/accounts/${account.id}`, "PUT", { collectIntervalMinutes: next === "off" ? null : Number(next) })}>{intervals.map((item) => <DropdownMenuRadioItem key={item.value} value={item.value} closeOnClick>{item.label}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup></DropdownMenuContent></DropdownMenu>
  </div>
}
