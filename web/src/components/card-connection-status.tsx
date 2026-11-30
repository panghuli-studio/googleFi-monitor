"use client"

import { Unplug } from "lucide-react"
import { IconTip } from "@/components/icon-tip"
import type { CardView } from "@/lib/api"

// Disconnect is not released yet, so connected cards show no clickable plug; the empty slot keeps the bell column aligned.
export function CardConnectionStatus({ card }: { card: CardView }) {
  if (card.role !== "main" && card.disconnected) return <IconTip id="conn_off" label={`${card.displayName} 已断开`} className="size-9 items-center justify-center text-muted-foreground"><Unplug className="size-[18px]" /></IconTip>
  return <span aria-hidden className="inline-flex size-9" />
}
