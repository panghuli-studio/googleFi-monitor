import i18next from "i18next"
import { toast } from "sonner"

import { api, saveConfig, type AppState, type BusinessConfig, type CardConfig, type CardView } from "@/lib/api"

/** Removes the card (it becomes ignored: scans do not add it back) and offers an undo for five seconds. */
export async function removeCard(state: AppState, card: CardView, onChanged: () => void) {
  const removed: CardConfig = {
    id: card.id, accountId: card.accountId, fiDeviceId: card.fiDeviceId, displayName: card.displayName, role: card.role,
    limitGb: card.limitGb, monthlyFeeCents: card.monthlyFeeCents ?? null, warningPercent: card.warningPercent, autoDisconnect: card.autoDisconnect, alertsEnabled: card.alertsEnabled, contact: card.contact,
  }
  try {
    await saveConfig(state, (cfg) => { cfg.cards = cfg.cards.filter((c) => c.id !== card.id) })
    onChanged()
    toast(i18next.t("card.removed", { name: card.displayName }), {
      duration: 5000,
      action: {
        label: i18next.t("common.undo"),

        onClick: async () => {
          try {
            const current = await api<{ version: number; config: BusinessConfig }>("/api/config/export")
            await api("/api/config", { method: "PUT", body: { baseVersion: current.version, config: { ...current.config, cards: [...current.config.cards, removed] } } })
            onChanged()
          } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
          }
        },
      },
    })
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e))
  }
}
