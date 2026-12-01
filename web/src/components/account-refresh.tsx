"use client"

import { useState } from "react"
import { ChevronDown, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { IconTip } from "@/components/icon-tip"
import { api, fmtAgo, type AccountView } from "@/lib/api"
import { cn } from "@/lib/utils"
import { useTranslation } from "@/lib/i18n"

// Labels other than "off" are unit shorthands that read the same in every language.
const intervals = [{ value: "off", label: null }, { value: "15", label: "15min" }, { value: "30", label: "30min" }, { value: "60", label: "1h" }, { value: "360", label: "6h" }]

export function AccountRefresh({ account, now, refresh }: { account: AccountView; now: number; refresh: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const value = account.collectIntervalMinutes
  const available = value !== undefined
  const text = value == null ? "" : value % 60 === 0 ? `${value / 60}h` : `${value}min`
  const run = async (path: string, method: "POST" | "PUT", body: object) => {
    setBusy(true)
    try { await api(path, { method, body }); refresh() }
    catch (error) { toast.error(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const checking = busy || Boolean(account.collecting)
  const tone = value == null ? "" : "text-(--ok) hover:text-(--ok)"
  return <div className="inline-flex items-center">
    <IconTip id="update" label={t("refresh.label")} content={<>{t("refresh.tip", { ago: fmtAgo(account.lastSuccessAt, now) })}</>} render={<Button variant="outline" size="icon" className={cn("rounded-r-none", tone)} disabled={checking || !available} aria-busy={checking} onClick={() => void run(`/api/accounts/${account.id}/collect`, "POST", {})} />}><RefreshCw className={checking ? "animate-spin" : ""} /></IconTip>
    <DropdownMenu><DropdownMenuTrigger render={<Button variant="outline" className={cn("-ml-px gap-1 rounded-l-none px-2", tone)} aria-label={text ? t("refresh.intervalValue", { value: text }) : t("refresh.interval")} disabled={busy || !available} />}>{text}<ChevronDown className="size-3" /></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuRadioGroup value={value == null ? "off" : String(value)} onValueChange={(next) => void run(`/api/accounts/${account.id}`, "PUT", { collectIntervalMinutes: next === "off" ? null : Number(next) })}>{intervals.map((item) => <DropdownMenuRadioItem key={item.value} value={item.value}>{item.label ?? t("refresh.off")}</DropdownMenuRadioItem>
)}</DropdownMenuRadioGroup></DropdownMenuContent></DropdownMenu>
  </div>
}
