"use client"

import { useEffect, useRef, useState } from "react"
import { CalendarDays, Hourglass } from "lucide-react"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { UsageBar } from "@/components/usage-bar"
import type { AccountView, CardView } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { cycleRange, daysLeft, periodUsage } from "@/lib/usage-view"

/** The cycle's used share of the account's plan size (or of its combined card limits when no plan is set); details in a tooltip (hover, focus, or a tap on touch screens). */
export function AccountPeriodBar({ account, cards, now }: { account: AccountView; cards: CardView[]; now: number }) {
  const [open, setOpen] = useState(false)
  const touch = useRef(false)
  const trigger = useRef<HTMLDivElement>(null)
  // A tap has no hover or keyboard focus to open the tooltip, so touch toggles it; another tap elsewhere closes it.
  useEffect(() => {
    if (!open || !touch.current) return
    const close = (e: PointerEvent) => { if (!trigger.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener("pointerdown", close)
    return () => document.removeEventListener("pointerdown", close)
  }, [open])
  const range = cycleRange(account)
  if (!range) return null
  const { used, limit, percent } = periodUsage(cards, account.planGb)
  const left = daysLeft(account, now)
  const reading = `${formatGb(used)} / ${limit} GB（${Math.round(percent)}%）`
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        delay={300}
        closeOnClick={false}
        render={
          <div
            ref={trigger}
            role="progressbar"
            tabIndex={0}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(Math.round(percent), 100)}
            aria-label={`周期用量 ${formatGb(used)} / ${limit} GB，${Math.round(percent)}%，剩余 ${left} 天`}
            data-testid="period-bar"
            className="w-full cursor-default rounded-md py-1.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:w-50"
            onPointerDown={(e) => { touch.current = e.pointerType === "touch" }}
            onClick={() => { if (touch.current) setOpen((o) => !o) }}
          />
        }
      >
        <UsageBar decorative percent={percent} warningPercent={90} />
      </TooltipTrigger>
      <TooltipContent className="flex-col items-start gap-0.5">
        <b className="font-semibold tabular-nums">{reading}</b>
        <span className="inline-flex items-center gap-1">
          <CalendarDays className="size-3.5" aria-hidden />
          {range}
          <span aria-hidden>·</span>
          <Hourglass className="size-3.5" aria-hidden />
          {left} 天
        </span>
      </TooltipContent>
    </Tooltip>
  )
}
