"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Bell, BellOff } from "lucide-react"

import { IconButton } from "@/components/icon-tip"
import { saveConfig, type AppState, type CardView } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"

/** Per-card alert switch, applied at once: off silences the card completely. */
export function CardAlertToggle({ state, card, refresh }: { state: AppState; card: CardView; refresh: () => void }) {
  const { t } = useTranslation()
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
  return (
    <IconButton
      tip={on ? "alert_on" : "alert_off"}
      closeOnClick={false}
      label={t("card.alerts")}

      aria-pressed={on}
      data-testid={`alert-toggle-${card.id}`}
      className={on ? "text-(--ok)" : "text-muted-foreground opacity-60"}
      icon={on ? <Bell className="size-[18px]" /> : <BellOff className="size-[18px]" />}
      onClick={() => void toggle()}
    />
  )
}
