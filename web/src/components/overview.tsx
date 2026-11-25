"use client"

import { useState } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { MoreHorizontal } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { UsageBar } from "@/components/usage-bar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { CardEditDialog } from "@/components/card-edit-dialog"
import { StatusBadge } from "@/components/status-badge"
import { fmtAgo, fmtDay, type AccountView, type AppState, type CardView } from "@/lib/api"

const CHART_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]

function usageLine(c: CardView) {
  if (c.usageGb === null) return { value: "—", rest: `/ ${c.limitGb} GB` }
  const pct = Math.round(c.percent ?? 0)
  return { value: c.usageGb.toFixed(2), rest: `/ ${c.limitGb} GB · ${pct}%` }
}

function remaining(c: CardView) {
  if (c.usageGb === null) return null
  const left = c.limitGb - c.usageGb
  return left >= 0 ? `剩余 ${left.toFixed(2)} GB` : `剩余 0，超出 ${(-left).toFixed(2)} GB`
}

function modeText(c: CardView) {
  const kind = c.role === "main" ? "主卡" : "副卡"
  return c.autoDisconnect ? `${kind} · 到限额断开（未上线，暂只通知）` : `${kind} · 只通知`
}

export function Overview({ state, contactName, refresh }: { state: AppState; contactName: (k: string | null) => string; refresh: () => void }) {
  const [edit, setEdit] = useState<CardView | null>(null)
  const sections: { account: AccountView | null; cards: CardView[]; daily: AppState["daily"] }[] = state.accounts.length
    ? state.accounts.map((a) => ({ account: a, cards: state.cards.filter((c) => c.accountId === a.id), daily: a.daily }))
    : [{ account: null, cards: state.cards, daily: state.daily }]

  return (
    <div className="flex flex-col gap-10">
      {sections.map((sec) => (
        <AccountSection
          key={sec.account?.id ?? "none"}
          state={state}
          account={state.accounts.length > 1 ? sec.account : null}
          cards={sec.cards}
          daily={sec.daily}
          contactName={contactName}
          onEdit={setEdit}
        />
      ))}
      <CardEditDialog state={state} card={edit} onClose={() => setEdit(null)} onSaved={refresh} />
    </div>
  )
}

/** One Fi account: its cards, their table and the daily chart for that account's own billing cycle. */
function AccountSection({ state, account, cards, daily, contactName, onEdit }: {
  state: AppState
  account: AccountView | null
  cards: CardView[]
  daily: AppState["daily"]
  contactName: (k: string | null) => string
  onEdit: (c: CardView) => void
}) {
  const chartConfig = Object.fromEntries(
    cards.map((c, i) => [c.id, { label: c.displayName, color: CHART_COLORS[i % CHART_COLORS.length] }]),
  ) satisfies ChartConfig
  const chartCards = cards.filter((c) => daily.some((d) => c.id in d))

  return (
    <section className="flex flex-col gap-6" aria-label={account ? `账号 ${cards.find((c) => c.role === "main")?.displayName ?? account.id.slice(-4)}` : undefined}>
      {account && (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">{cards.find((c) => c.role === "main")?.displayName ?? `账号 ${account.id.slice(-4)}`}</h2>
          <p className="text-sm text-muted-foreground">
            {account.loginOk === false ? "登录已失效 · " : ""}
            {account.cycle ? `账期 ${fmtDay(account.cycle.start)} – ${fmtDay(account.cycle.end - 1)}` : "还没有本账期的读数"}
          </p>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const u = usageLine(c)
          return (
            <Card key={c.id} className={c.status === "disconnected" ? "opacity-80" : ""}>
              <CardHeader>
                <CardDescription>{modeText(c)}</CardDescription>
                <CardTitle className="text-base">{c.displayName}</CardTitle>
                <CardAction>
                  <StatusBadge status={c.status} />
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex items-baseline gap-1 tabular-nums">
                  <span className="text-3xl font-semibold">{u.value}</span>
                  <span className="text-sm text-muted-foreground">{u.rest}</span>
                </div>
                <UsageBar percent={c.percent} warningPercent={c.warningPercent} label={`${c.displayName} 用量`} />
                <p className="text-xs text-muted-foreground">
                  提醒 {c.warningPercent}% · 联系人 {contactName(c.contact)}
                  {remaining(c) ? ` · ${remaining(c)}` : ""}
                </p>
                {c.status === "unavailable" && (
                  <p className="text-xs text-muted-foreground">
                    显示的是 {fmtAgo(c.lastSuccessAt, state.now)} 的读数{c.lastError ? `；最近一次失败：${c.lastError}` : ""}
                  </p>
                )}
                {c.status === "no_data" && <p className="text-xs text-muted-foreground">还没有成功采集过</p>}
              </CardContent>
            </Card>
          )
        })}
      </div>


      <Card>
        <CardHeader>
          <CardTitle className="text-base">卡片</CardTitle>
          <CardDescription>限额、提醒、联系人都在这里改，保存后立即用最近一次采样重新判断。</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>卡</TableHead>
                <TableHead>用量</TableHead>
                <TableHead className="hidden md:table-cell">提醒</TableHead>
                <TableHead className="hidden md:table-cell">联系人</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">操作</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cards.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    还没有卡。先登录 Google，再点右上角“扫描卡片”。
                  </TableCell>
                </TableRow>
              )}
              {cards.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <div className="font-medium">{c.displayName}</div>
                    <div className="text-xs text-muted-foreground">{c.role === "main" ? "主卡" : "Data-only SIM"}</div>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {c.usageGb === null ? "—" : c.usageGb.toFixed(2)} / {c.limitGb} GB
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {c.warningPercent}%
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{contactName(c.contact)}</TableCell>
                  <TableCell>
                    <StatusBadge status={c.status} />
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`${c.displayName} 操作`} />}>
                        <MoreHorizontal />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => onEdit(c)}>编辑限额与提醒</DropdownMenuItem>
                        {c.role === "data_only" && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem disabled>手动下线（尚未上线）</DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">每日用量（GB）</CardTitle>
          <CardDescription>本账期，按卡堆叠。Google Fi 上报约延迟一天，最近一两天的数字还会变。</CardDescription>
        </CardHeader>
        <CardContent>
          {daily.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">还没有本账期的读数</p>
          ) : (
            <ChartContainer config={chartConfig} className="h-64 w-full">
              <BarChart data={daily} accessibilityLayer>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tickLine={false} axisLine={false} width={40} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                {chartCards.map((c, i) => (
                  <Bar
                    key={c.id}
                    dataKey={c.id}
                    stackId="a"
                    fill={`var(--color-${c.id})`}
                    radius={i === chartCards.length - 1 ? [4, 4, 0, 0] : undefined}
                  />
                ))}
              </BarChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
