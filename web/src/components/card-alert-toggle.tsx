"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Bell, BellOff } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { saveConfig, type AppState, type CardView } from "@/lib/api"
import { cn } from "cn"

/** Per-card alert switch, applied at once: off silences the card completely. */
export function CardAlertToggle({ state, card, refresh }: { state: AppState; card: CardView; refresh: () => void }) {
  // Keep the chosen value until the refreshed card carries it, so the icon never flips back.
  const [chosen, setChosen] = useState<{ value: boolean; from: boolean } | null>(null)
  const on = chosen && chosen.from === card.alertsEnabled ? chosen.value : card.alertsEnabled
  const toggle = async () => {
    const next = !on
    setChosen({ value: next, from: card.alertsEnabled })
    try {
      await saveConfig(state, (cfg) => {
        cfg.cards[state.cards.findIndex((x) => x.id === card.id)].alertsEnabled = next
      })
      refresh()
    } catch (e) {
      setChosen(null)
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  const tip = on ? "告警已开启，点击关闭" : "告警已关闭，点击开启"
  return (
    <Tooltip>
      <TooltipTrigger
        delay={300}
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label="告警"
            aria-pressed={on}
            data-testid={`alert-toggle-${card.id}`}
            className={cn("rounded-full text-muted-foreground", !on && "opacity-60")}
            onClick={() => void toggle()}
          />
        }
      >
        {on ? <Bell className="size-[18px]" /> : <BellOff className="size-[18px]" />}
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}
