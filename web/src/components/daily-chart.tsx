"use client"

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react"
import { CardSim } from "lucide-react"
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, useXAxisScale, useYAxisScale, XAxis, YAxis } from "recharts"

import { ChartContainer, type ChartConfig } from "@/components/ui/chart"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "cn"
import { isExtensionRuntime, type AccountView, type AppState } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { accountCards, accountName } from "@/lib/usage-view"
import { useTranslation } from "@/lib/i18n"

const TOTAL = "total"
const ALL = "all"
const HIT_PX = 10
const NARROW_PX = 480

/** Same color as the card's icon in the table (CardName), so a line can be told apart without a legend. */
const simColor = (index: number) => `var(--sim-${(index % 6) + 1})`
const acctColor = (index: number) => `var(--acct-${(index % 5) + 1})`
/** Dash patterns by card color index; solid, long dash, dot, dash-dot repeat like the design mockup. */
const DASHES = ["", "7 4", "2 4", "9 4 2 4", "", "7 4"]

type Row = Record<string, number | string | undefined>
interface Series {
  key: string
  label: string
  color: string
  dash: string
  width: number
}
interface Geometry {
  x: (v: string) => number | undefined
  y: (v: number) => number | undefined
}
interface Active {
  day: number
  key: string
  by: "pointer" | "key"
  /** Pixel x of the day inside the chart, for placing the tooltip. */
  x?: number
}

/** Small line sample in the tooltip, drawn with the same color, weight and dash as the chart line. */
function Sample({ s }: { s: Series }) {
  const parts = s.dash ? s.dash.split(" ").map(Number) : []
  const stops: string[] = []
  let at = 0
  parts.forEach((len, i) => {
    stops.push(`${i % 2 === 0 ? s.color : "transparent"} ${at}px ${at + len}px`)
    at += len
  })
  const background = parts.length ? `repeating-linear-gradient(90deg, ${stops.join(", ")})` : s.color
  return <span aria-hidden className="block w-5 shrink-0 rounded-full" style={{ height: s.width, background }} />
}

/** Stores the axis scales so pointer positions can be mapped to days and lines. */
function Probe({ geomRef }: { geomRef: RefObject<Geometry | null> }) {
  const x = useXAxisScale()
  const y = useYAxisScale()
  useEffect(() => {
    geomRef.current = x && y ? { x: (v) => x(v), y: (v) => y(v) } : null
  })
  return null
}

function niceMax(max: number, intervals: number) {
  const step = [0.5, 1, 2, 5, 10, 20, 50].find((s) => max / s <= intervals) ?? 100
  return Math.ceil(max / step) * step
}

/** Hover or keyboard focus on a line makes it bold and dims the rest; the tooltip lists the hovered line first. */
export function DailyChart({ state, account, accounts, onPick }: { state: AppState; account: AccountView; accounts: AccountView[]; onPick: (id: string) => void }) {
  const { t } = useTranslation()
  const [pickedCard, setPickedCard] = useState<{ accountId: string; cardId: string }>({ accountId: account.id, cardId: ALL })
  const [active, setActive] = useState<Active | null>(null)
  const [width, setWidth] = useState(0)
  const geomRef = useRef<Geometry | null>(null)

  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    setWidth(el.clientWidth)
    return () => observer.disconnect()
  }, [])

  const cards = accountCards(state, account)
  const cardId = pickedCard.accountId === account.id && cards.some((c) => c.id === pickedCard.cardId) ? pickedCard.cardId : ALL
  const cardSeries = (c: (typeof cards)[number], lineWidth: number): Series => {
    const i = state.cards.indexOf(c)
    return { key: c.id, label: c.displayName, color: simColor(i), dash: DASHES[i % 6], width: lineWidth }
  }
  const series: Series[] =
    cardId === ALL
      ? [{ key: TOTAL, label: t("chart.total"), color: "var(--foreground)", dash: "", width: 3 }, ...cards.map((c) => cardSeries(c, 1.75))]
      : cards.filter((c) => c.id === cardId).map((c) => cardSeries(c, 2.5))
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
  const valueAt = (key: string, day: number) => (typeof rows[day]?.[key] === "number" ? (rows[day][key] as number) : undefined)
  const dataDays = rows.flatMap((_, i) => (series.some((s) => valueAt(s.key, i) !== undefined) ? [i] : []))
  const lastDay = dataDays[dataDays.length - 1]
  const peakKey = series[0]?.key
  const peakDay = dataDays.reduce<number | null>((best, i) => (best === null || (valueAt(peakKey, i) ?? 0) > (valueAt(peakKey, best) ?? 0) ? i : best), null)
  const summary = peakDay === null ? "" : t("chart.summary", { account: accountName(state, account), day: rows[peakDay].day, gb: formatGb(valueAt(peakKey, peakDay) ?? 0), count: dataDays.length })

  const narrow = width > 0 && width < NARROW_PX
  const max = Math.max(0.1, ...series.flatMap((s) => rows.map((_, i) => valueAt(s.key, i) ?? 0)))
  const ymax = niceMax(max, narrow ? 2 : 4)
  const wideStep = ymax <= 2 ? 0.5 : ymax <= 5 ? 1 : 2
  const yTicks = narrow ? [0, ymax / 2, ymax] : Array.from({ length: Math.round(ymax / wideStep) + 1 }, (_, i) => i * wideStep)
  const last = rows.length - 1
  const xTickIndexes = narrow ? [0, 1, 2, 3].map((k) => Math.round((k * last) / 3)) : Array.from({ length: Math.floor(last / 5) + 1 }, (_, k) => k * 5)
  const xTicks = xTickIndexes.map((i) => String(rows[i]?.day))

  const accountItems = accounts.map((a) => ({
    value: a.id,
    label: (
      <>
        <span aria-hidden className="text-[0.625rem]" style={{ color: acctColor(accounts.indexOf(a)) }}>●</span>
        {accountName(state, a)}
      </>
    ),
  }))
  const cardItems = [
    { value: ALL, label: <><CardSim className="text-muted-foreground" aria-hidden />{t("chart.all")}</> },
    ...cards.map((c) => ({ value: c.id, label: <><CardSim aria-hidden style={{ color: simColor(state.cards.indexOf(c)) }} />{c.displayName}</> })),
  ]

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = geomRef.current
    if (!g || !dataDays.length) return
    const box = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - box.left
    const py = e.clientY - box.top
    const xs = rows.map((r) => g.x(String(r.day)))
    const firstX = xs[dataDays[0]]
    const lastX = xs[lastDay]
    if (firstX === undefined || lastX === undefined) return setActive(null)
    const half = dataDays.length > 1 ? (lastX - firstX) / (dataDays.length - 1) / 2 : 12
    if (px < firstX - half || px > lastX + half) return setActive(null)
    const day = dataDays.reduce((best, i) => (Math.abs((xs[i] ?? Infinity) - px) < Math.abs((xs[best] ?? Infinity) - px) ? i : best), dataDays[0])
    let j = dataDays[0]
    for (const i of dataDays) if ((xs[i] ?? Infinity) <= px) j = i
    let hit: string | null = null
    let nearest = HIT_PX
    for (const s of series) {
      const a = valueAt(s.key, j)
      if (a === undefined) continue
      const b = valueAt(s.key, j + 1)
      const x0 = xs[j]
      const x1 = xs[j + 1]
      const v = b === undefined || x0 === undefined || x1 === undefined ? a : a + (b - a) * Math.min(1, Math.max(0, (px - x0) / (x1 - x0)))
      const y = g.y(v)
      if (y !== undefined && Math.abs(py - y) < nearest) {
        nearest = Math.abs(py - y)
        hit = s.key
      }
    }
    setActive(hit === null ? null : { day, key: hit, by: "pointer", x: xs[day] })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Escape"].includes(e.key)) return
    e.preventDefault()
    if (e.key === "Escape") return setActive(null)
    const cur = active ?? { day: lastDay, key: series[0].key }
    let at = Math.max(0, dataDays.indexOf(cur.day))
    let si = Math.max(0, series.findIndex((s) => s.key === cur.key))
    if (e.key === "ArrowLeft") at = Math.max(0, at - 1)
    if (e.key === "ArrowRight") at = Math.min(dataDays.length - 1, at + 1)
    if (e.key === "ArrowUp") si = (si + 1) % series.length
    if (e.key === "ArrowDown") si = (si - 1 + series.length) % series.length
    setActive({ day: dataDays[at], key: series[si].key, by: "key", x: geomRef.current?.x(String(rows[dataDays[at]].day)) })
  }

  const hovered = active ? series.find((s) => s.key === active.key) : undefined
  const tipOrder = hovered && active ? [hovered, ...series.filter((s) => s !== hovered && valueAt(s.key, active.day) !== undefined)] : []
  const tipX = active?.x
  const flip = tipX !== undefined && tipX > width * 0.6

  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="text-lg font-semibold">{t("chart.title")}</h2>
        <div className="flex flex-wrap items-center gap-2 max-sm:basis-full">
          <Select items={accountItems} value={account.id} disabled={accounts.length < 2} onValueChange={(v) => v && onPick(v)}>
            <SelectTrigger size="sm" aria-label={t("chart.account")} data-testid="chart-account">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} align="start">
              {accountItems.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select items={cardItems} value={cardId} onValueChange={(v) => v && setPickedCard({ accountId: account.id, cardId: v })}>
            <SelectTrigger size="sm" aria-label={t("chart.card")} data-testid="chart-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} align="start">
              {cardItems.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      {dataDays.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">{t("chart.empty")}</p>
      ) : (
        <>
          <div className="relative">
            {/* Descendants ignore the pointer: recharts replaces line nodes on every highlight change, and a pointer over a replaced node never fires pointerleave on the container. */}
            <ChartContainer
              ref={measure}
              config={config}
              className="aspect-auto h-56 min-h-[200px] w-full rounded-lg outline-none [&_*]:pointer-events-none focus-visible:ring-3 focus-visible:ring-ring/50"
              role="img"
              tabIndex={0}
              aria-label={t("chart.aria", { summary })}
              data-testid="daily-chart"
              onPointerMove={onPointerMove}
              onPointerLeave={(e) => !e.currentTarget.matches(":focus-visible") && setActive(null)}
              onKeyDown={onKeyDown}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && setActive((a) => a ?? { day: lastDay, key: series[0].key, by: "key", x: geomRef.current?.x(String(rows[lastDay].day)) })}
              onBlur={() => setActive(null)}
            >
              <LineChart data={rows} accessibilityLayer={false} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="day" ticks={xTicks} interval={0} tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis width={isExtensionRuntime() ? "auto" : 60} ticks={yTicks} tickLine={false} axisLine={false} domain={[0, ymax]} tickFormatter={(v: number) => (v === ymax ? `${formatGb(v)} GB` : formatGb(v))} />
                <Probe geomRef={geomRef} />
                {active && <ReferenceLine x={String(rows[active.day].day)} stroke="var(--muted-foreground)" strokeDasharray="3 3" />}
                {[...series].reverse().map((s) => (
                  <Line
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    type="linear"
                    stroke={`var(--color-${s.key})`}
                    strokeWidth={active?.key === s.key ? s.width * 1.9 : s.width}
                    strokeOpacity={!active || active.key === s.key ? 1 : 0.22}
                    strokeDasharray={s.dash || undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                ))}
                {series.filter((s) => valueAt(s.key, lastDay) !== undefined).map((s) => (
                  <ReferenceDot
                    key={s.key}
                    x={String(rows[lastDay].day)}
                    y={valueAt(s.key, lastDay)}
                    r={s.key === TOTAL ? 3.5 : 2.5}
                    fill={s.color}
                    fillOpacity={!active || active.key === s.key ? 1 : 0.22}
                    stroke="none"
                    ifOverflow="visible"
                  />
                ))}
                {hovered && active && valueAt(hovered.key, active.day) !== undefined && (
                  <ReferenceDot x={String(rows[active.day].day)} y={valueAt(hovered.key, active.day)} r={4.5} fill={hovered.color} stroke="var(--card)" strokeWidth={2} ifOverflow="visible" />
                )}
              </LineChart>
            </ChartContainer>
            {hovered && active && (
              <div
                role="status"
                aria-live={active.by === "key" ? "polite" : "off"}
                data-testid="daily-tooltip"
                className="pointer-events-none absolute top-2 z-10 grid min-w-44 gap-1.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-xl"
                style={tipX === undefined ? { left: 0 } : flip ? { right: width - tipX + 12 } : { left: tipX + 12 }}
              >
                <b>{String(rows[active.day].day)}</b>
                {tipOrder.map((s, k) => (
                  <div key={s.key} data-testid={k === 0 ? "daily-tooltip-first" : "daily-tooltip-row"} className={cn("flex items-center gap-2", k === 0 && "font-semibold")}>
                    <Sample s={s} />
                    <span className="grow">{s.label}</span>
                    <span className="tabular-nums">{formatGb(valueAt(s.key, active.day) ?? 0)} GB</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <ul className="sr-only" aria-label={t("chart.data")}>

            {dataDays.map((i) => (
              <li key={String(rows[i].day)}>
                {String(rows[i].day)}：{series.filter((s) => valueAt(s.key, i) !== undefined).map((s) => `${s.label} ${formatGb(valueAt(s.key, i) ?? 0)} GB`).join("，")}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
