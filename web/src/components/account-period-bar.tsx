"use client"

import { CalendarDays, Hourglass } from "lucide-react"
import { UsageBar } from "@/components/usage-bar"
import type { AccountView, CardView } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { cycleRange, daysLeft, periodUsage } from "@/lib/usage-view"
import { useTranslation } from "@/lib/i18n"

export function AccountPeriodBar({ account, cards, now }: { account: AccountView; cards: CardView[]; now: number }) {
  const { t } = useTranslation()
  const range = cycleRange(account)
  if (!range) return null
  const { used, limit, percent } = periodUsage(cards, account.planGb)
  const left = daysLeft(account, now)
  return <div data-testid="period-bar" className="flex max-w-full flex-col gap-1 text-[0.8125rem] tabular-nums" aria-label={t("period.aria", { used: formatGb(used), limit, percent: Math.round(percent), count: left })}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span>{formatGb(used)} / {limit} GB</span><span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-muted-foreground"><CalendarDays className="size-3" aria-hidden />{range}<span aria-hidden>·</span><Hourglass className="size-3" aria-hidden />{t("period.days", { count: left })}</span></div>
    <div className="flex items-center gap-2 leading-[14px]"><UsageBar className="w-36 shrink-0 md:w-40" percent={percent} warningPercent={90} label={t("tips.period_bar.tip")} /><span className="text-muted-foreground">{Math.round(percent)}%</span></div>
  </div>
}
