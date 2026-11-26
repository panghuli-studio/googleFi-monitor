"use client"

import { useState } from "react"
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "cn"
import type { AccountView, AppState } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { accountCards, accountName } from "@/lib/usage-view"

const TOTAL = "total"

/** Same color as the card's icon in the table (CardName), so the legend matches it. */
const simColor = (index: number) => `var(--sim-${(index % 6) + 1})`

type Row = Record<string, number | string | undefined>

/** One line per card plus a bold total line; legend buttons hide and show lines. */
export function DailyChart({ state, account, accounts, onPick }: { state: AppState; account: AccountView; accounts: AccountView[]; onPick: (id: string) => void }) {
  const [hidden, setHidden] = useState<{ accountId: string; keys: string[] }>({ accountId: account.id, keys: [] })
  const hiddenKeys = hidden.accountId === account.id ? hidden.keys : []
  const toggle = (key: string) => setHidden({ accountId: account.id, keys: hiddenKeys.includes(key) ? hiddenKeys.filter((k) => k !== key) : [...hiddenKeys, key] })

  const cards = accountCards(state, account)
  const series = [
    { key: TOTAL, label: "全部卡合计", color: "var(--foreground)" },
    ...cards.map((c) => ({ key: c.id, label: c.displayName, color: simColor(state.cards.indexOf(c)) })),
  ]
  const config: ChartConfig = Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: s.color }]))
  const rows: Row[] = account.daily.map((row) => {
    const out: Row = { day: String(row.day) }
    let sum = 0
    let any = false
    for (const c of cards) {
      const v = row[c.id]
      if (typeof v === "number") {
        out[c.id] = v
        sum += v
        any = true
      }
    }
    if (any) out[TOTAL] = Number(formatGb(sum))
    return out
  })
  const points = rows.filter((r) => typeof r[TOTAL] === "number")
  const peak = points.reduce<Row | null>((best, r) => (best === null || (r[TOTAL] as number) > (best[TOTAL] as number) ? r : best), null)
  const summary = peak ? `${accountName(state, account)}，最高 ${peak.day} ${formatGb(peak[TOTAL] as number)} GB，共 ${points.length} 天` : ""
  const accountItems = accounts.map((a) => ({ value: a.id, label: accountName(state, a) }))
  const visible = series.filter((s) => !hiddenKeys.includes(s.key))

  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" title="Google Fi 的数据约延迟一天，最近两天还会变">每日用量（GB）</h2>
          <p className="text-[0.8125rem] text-muted-foreground" data-testid="daily-scope">{accountName(state, account)}</p>
        </div>
        {accounts.length > 1 && (
          <Select items={accountItems} value={account.id} onValueChange={(v) => v && onPick(v)}>
            <SelectTrigger size="sm" aria-label="账号" className="min-w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {accountItems.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>
      {points.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">还没有本账期的读数</p>
      ) : (
        <>
          <ChartContainer config={config} className="aspect-auto h-56 w-full" role="img" aria-label={`每日用量折线图：${summary}`} data-testid="daily-chart">
            <LineChart data={rows} accessibilityLayer={false} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} interval="equidistantPreserveStart" />
              <YAxis width={36} tickLine={false} axisLine={false} domain={[0, (max: number) => Math.max(0.1, Math.ceil(max * 10) / 10)]} />
              <ChartTooltip cursor={{ strokeDasharray: "3 3" }} content={<DailyTooltip series={visible} />} />
              {series.map((s) => {
                const count = rows.filter((r) => typeof r[s.key] === "number").length
                return (
                  <Line
                    key={s.key}
                    hide={hiddenKeys.includes(s.key)}
                    dataKey={s.key}
                    name={s.label}
                    type="monotone"
                    stroke={`var(--color-${s.key})`}
                    strokeWidth={s.key === TOTAL ? 3 : 1.5}
                    dot={count <= 1 ? { r: 3, fill: `var(--color-${s.key})`, stroke: "none" } : false}
                    activeDot={{ r: 4 }}
                    isAnimationActive={false}
                  />
                )
              })}
            </LineChart>
          </ChartContainer>
          <div className="flex flex-wrap gap-2" role="group" aria-label="显示的线">
            {series.map((s) => {
              const on = !hiddenKeys.includes(s.key)
              return (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={on}
                  data-testid="daily-legend"
                  className={cn("inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-[0.8125rem] hover:bg-secondary", !on && "text-muted-foreground line-through")}
                  onClick={() => toggle(s.key)}
                >
                  <span aria-hidden className={cn("w-4 rounded-full", s.key === TOTAL ? "h-[3px]" : "h-0.5", !on && "opacity-40")} style={{ background: s.color }} />
                  {s.label}
                </button>
              )
            })}
          </div>
          <ul className="sr-only" aria-label="每日用量数据">
            {points.map((r) => (
              <li key={String(r.day)}>
                {r.day}：{series.filter((s) => typeof r[s.key] === "number").map((s) => `${s.label} ${formatGb(r[s.key] as number)} GB`).join("，")}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function DailyTooltip({ active, payload, label, series }: { active?: boolean; payload?: readonly { dataKey?: unknown; value?: unknown }[]; label?: string | number; series: { key: string; label: string; color: string }[] }) {
  if (!active || !payload?.length) return null
  const values = new Map(payload.map((p) => [String(p.dataKey), p.value]))
  return (
    <div className="grid min-w-36 gap-1.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-xl" data-testid="daily-tooltip">
      <div className="font-medium">{label}</div>
      {series.map((s) => {
        const v = values.get(s.key)
        if (typeof v !== "number") return null
        return (
          <div key={s.key} className={cn("flex items-center justify-between gap-4", s.key === TOTAL && "font-semibold")}>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="tabular-nums">{formatGb(v)}</span>
          </div>
        )
      })}
    </div>
  )
}
