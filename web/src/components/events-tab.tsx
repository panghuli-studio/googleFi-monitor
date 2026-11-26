"use client"

import { useEvents, type AppState, type EventRow } from "@/lib/api"
import { cn } from "cn"

const LEVEL: Record<string, "ok" | "warn" | "bad"> = { card_warning: "warn", card_action: "bad", card_disconnect: "warn", incident_open: "bad", incident_recover: "ok" }
const BADGE = { ok: "bg-(--ok-bg) text-(--ok)", warn: "bg-(--warn-bg) text-(--warn)", bad: "bg-(--bad-bg) text-(--bad)" }

/** "今天 08:00", "昨天 14:00", "11月23日 02:00" in Beijing time. */
function when(sec: number, nowSec: number) {
  const zone = "Asia/Shanghai"
  const day = (s: number) => new Date(s * 1000).toLocaleDateString("zh-CN", { timeZone: zone })
  const time = new Date(sec * 1000).toLocaleTimeString("zh-CN", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false })
  if (day(sec) === day(nowSec)) return `今天 ${time}`
  if (day(sec) === day(nowSec - 86400)) return `昨天 ${time}`
  return `${new Date(sec * 1000).toLocaleDateString("zh-CN", { timeZone: zone, month: "long", day: "numeric" })} ${time}`
}

function deliveryNote(d: string | null) {
  if (!d) return ""
  const parts = d.split(",")
  const count = (s: string) => parts.filter((p) => p === s).length
  const out: string[] = []
  if (count("pending")) out.push(`待发送 ${count("pending")}`)
  if (count("failed")) out.push(`发送失败 ${count("failed")}`)
  return out.length ? ` · ${out.join("，")}` : ""
}

export function EventsTab({ state }: { state: AppState }) {
  const { data } = useEvents()
  const rows: EventRow[] = data ?? []
  return (
    <section className="rounded-[20px] bg-card p-6" aria-label="提醒记录">
      {data && rows.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">还没有提醒。</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {rows.map((e) => {
            const level = LEVEL[e.kind] ?? "ok"
            return (
              <li key={e.id} className="flex items-center gap-3 border-b py-3">
                <span aria-hidden className={cn("inline-flex min-w-7 justify-center rounded-full px-2.5 py-0.5 text-[0.8125rem]", BADGE[level])}>{level === "ok" ? "✓" : "!"}</span>
                <div className="grow">
                  <b>{e.title}</b>
                  <div className="text-[0.8125rem] text-muted-foreground">{e.detail}{deliveryNote(e.deliveries)}</div>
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
