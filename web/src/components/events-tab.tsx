"use client"

import { Check, TriangleAlert, Unplug } from "lucide-react"

import { IconTip } from "@/components/icon-tip"
import i18next from "i18next"
import { intlLocale, useEvents, type AppState, type EventRow } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"
import { cn } from "cn"

/** Same kinds as the server's EVENT_KINDS; each maps to the icon and the one-line meaning shown on hover. */
const KIND = {
  card_disconnect: { icon: Unplug, tone: "bg-secondary text-muted-foreground", tip: "conn_off" },
  card_warning: { icon: TriangleAlert, tone: "bg-(--warn-bg) text-(--warn)", tip: "ev_warn" },
  notify_blocked: { icon: TriangleAlert, tone: "bg-(--warn-bg) text-(--warn)", tip: "ev_warn" },
  card_action: { icon: TriangleAlert, tone: "bg-(--bad-bg) text-(--bad)", tip: "ev_bad" },
  incident_open: { icon: TriangleAlert, tone: "bg-(--bad-bg) text-(--bad)", tip: "ev_bad" },
  incident_recover: { icon: Check, tone: "bg-(--ok-bg) text-(--ok)", tip: "ev_ok" },
  cycle_start: { icon: Check, tone: "bg-secondary text-(--ok)", tip: "ev_cycle" },
  card_removed: { icon: Unplug, tone: "bg-secondary text-muted-foreground", tip: "conn_off" },
} as const

/** Today / yesterday / month-day label plus HH:mm, in Beijing time. */
function when(sec: number, nowSec: number) {
  const zone = "Asia/Shanghai"
  const day = (s: number) => new Date(s * 1000).toLocaleDateString("zh-CN", { timeZone: zone })
  const time = new Date(sec * 1000).toLocaleTimeString(intlLocale(), { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false })
  if (day(sec) === day(nowSec)) return i18next.t("events.today", { time })
  if (day(sec) === day(nowSec - 86400)) return i18next.t("events.yesterday", { time })
  return `${new Date(sec * 1000).toLocaleDateString(intlLocale(), { timeZone: zone, month: "long", day: "numeric" })} ${time}`
}

function deliveryNote(d: string | null) {
  if (!d) return ""
  const parts = d.split(",")
  const count = (s: string) => parts.filter((p) => p === s).length
  const out: string[] = []
  if (count("pending")) out.push(i18next.t("events.pending", { n: count("pending") }))
  if (count("failed")) out.push(i18next.t("events.failed", { n: count("failed") }))
  return out.length ? ` · ${out.join(i18next.t("common.comma"))}` : ""
}

export function EventsTab({ state, events }: { state: AppState; events?: EventRow[] }) {
  const { t } = useTranslation()
  const { data: local } = useEvents(events === undefined)
  const data = events ?? local
  const rows: EventRow[] = (data ?? []).filter((e) => e.kind in KIND)
  return (
    <section className="rounded-[20px] bg-card p-6" aria-label={t("nav.events")}>
      {data && rows.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">{t("events.empty")}</p>

      ) : (
        <ul className="m-0 list-none p-0">
          {rows.map((e) => {
            const { icon: Icon, tone, tip } = KIND[e.kind as keyof typeof KIND]
            return (
              <li key={e.id} data-testid="event-row" className="flex items-center gap-3 border-b py-3">
                <IconTip id={tip} render={<span role="img" tabIndex={0} data-testid="event-icon" className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-full", tone)} />}>
                  <Icon aria-hidden className="size-3.5" />
                </IconTip>
                <div className="min-w-0 grow">
                  <b className="block truncate">{e.title}</b>
                  {e.detail && <div className="text-[0.8125rem] text-muted-foreground">{e.detail}{deliveryNote(e.deliveries)}</div>}
                </div>
                <span className="whitespace-nowrap text-[0.8125rem] text-muted-foreground">{when(e.createdAt, state.now)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
