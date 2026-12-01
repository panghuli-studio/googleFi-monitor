"use client"

import { useState } from "react"
import useSWR, { useSWRConfig } from "swr"
import { toast } from "sonner"
import { Icon, TriangleAlert, type LucideIconNode } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError, api } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"

interface PairRequest { id: string; code: string; label: string; status: "pending" | "approved" | "denied" | "expired" }
type Outcome = "approved" | "denied" | "gone"

const CARD = "mx-auto mt-8 flex w-fit max-w-[440px] flex-col gap-4 rounded-[20px] bg-card p-6"
// Expired (410), handled (409), unknown (404) or owned by another session (403): the request can no longer be decided here.
const GONE_STATUS = [403, 404, 409, 410]

/** lucide-react no longer ships brand icons; this is the older Chrome glyph the mockup uses. */
const CHROME: LucideIconNode[] = [
  ["path", { d: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0" }],
  ["path", { d: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0" }],
  ["path", { d: "M21.17 8H12" }],
  ["path", { d: "M3.95 6.06 8.54 14" }],
  ["path", { d: "M10.88 21.94 15.46 14" }],
]

/** The extension opens `#/pair?id=…`; the code is compared and approved or denied here. Reading or signing in never approves. */
export function PairPage({ id }: { id: string }) {
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const { data, error } = useSWR(`/api/pair/${id}`, (path: string) => api<PairRequest>(path), { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false })
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [busy, setBusy] = useState(false)
  const decide = async (action: "approve" | "deny") => {
    if (!data) return
    setBusy(true)
    try {
      await api(`/api/pair/${id}/${action}`, { method: "POST", body: action === "approve" ? { code: data.code, confirmed: true } : { code: data.code } })
      setOutcome(action === "approve" ? "approved" : "denied")
      if (action === "approve") void mutate("/api/telegram/relay/clients")
    } catch (e) {
      if (e instanceof ApiError && e.status !== undefined && GONE_STATUS.includes(e.status)) setOutcome("gone")
      else toast.error(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }
  const result = outcome === "approved" || outcome === "denied" ? outcome : data?.status === "approved" || data?.status === "denied" ? data.status : null
  if (result) {
    return (
      <section className={CARD}>
        <h1 className="text-2xl font-semibold">{t(`pair.${result}`)}</h1>
        <Button variant="outline" className="w-fit rounded-full" nativeButton={false} render={<a href="#overview" />}>{t("pair.back")}</Button>
      </section>
    )
  }
  if (outcome === "gone" || error || data?.status === "expired") {
    return (
      <section className={CARD}>
        <h1 className="sr-only">{t("pair.title")}</h1>
        <p role="status" className="flex items-center gap-2 rounded-[10px] bg-(--warn-bg) px-3 py-2 text-sm"><TriangleAlert aria-hidden className="size-4 shrink-0 text-(--warn)" /><span className="grow">{t("pair.gone")}</span></p>
      </section>
    )
  }
  if (!data) {
    return <section className={CARD} role="status"><Skeleton className="h-6 w-48" /><Skeleton className="h-6 w-56" /><Skeleton className="h-12 w-full" /><span className="sr-only">{t("common.loading")}</span></section>
  }
  return (
    <section className={CARD} aria-labelledby="pair-title">
      <h1 id="pair-title" className="text-lg font-semibold">{t("pair.title")}</h1>
      <div className="flex items-center gap-3"><Icon iconNode={CHROME} aria-hidden className="size-[18px] text-muted-foreground" /><b>{data.label}</b></div>
      <div className="flex flex-col gap-1">
        <span className="text-[0.8125rem] text-muted-foreground">{t("pair.codeLabel")}</span>
        <span className="rounded-lg bg-secondary px-2 py-px font-mono text-[28px] leading-[1.2] font-semibold tracking-[.12em]" aria-label={t("pair.codeAria", { code: data.code.split("").join(" ") })}>{data.code}</span>
      </div>
      <p className="text-muted-foreground">{t("pair.check")}</p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" className="h-10 rounded-full px-4" disabled={busy} onClick={() => void decide("deny")}>{t("pair.deny")}</Button>
        <Button className="h-10 rounded-full px-4" disabled={busy} aria-busy={busy} onClick={() => void decide("approve")}>{t("pair.approve")}</Button>

      </div>
    </section>
  )
}
