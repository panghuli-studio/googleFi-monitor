import { CardSim, KeyRound, Smartphone, Tablet, Watch } from "lucide-react"

import { IconTip } from "@/components/icon-tip"
import type { CardView } from "@/lib/api"

/** Fi pages carry no device type, so the icon is a guess from the name; unknown data-only lines get a SIM. */
function DeviceIcon({ card, className }: { card: CardView; className?: string }) {
  if (/ipad|tablet|\btab\b|pad\b/i.test(card.displayName)) return <Tablet className={className} />
  if (/watch/i.test(card.displayName)) return <Watch className={className} />
  if (card.role === "data_only" && !/phone|pixel|iphone|galaxy|moto|oneplus|xiaomi/i.test(card.displayName)) return <CardSim className={className} />
  return <Smartphone className={className} />
}

/** The card's name with its own colored device icon; a key marks the main line (the slot is kept so names line up). */
export function CardName({ card, index, keySlot = true }: { card: CardView; index: number; keySlot?: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5" style={{ ["--sim" as string]: `var(--sim-${(index % 6) + 1})` }}>
      {card.role === "main" ? (
        <IconTip id="main" className="text-muted-foreground">
          <KeyRound className="size-4" />
        </IconTip>
      ) : (
        keySlot && <span aria-hidden className="invisible inline-flex"><KeyRound className="size-4" /></span>
      )}
      <DeviceIcon card={card} className="size-[18px] shrink-0 text-(--sim)" />
      <span className="truncate">{card.displayName}</span>
    </span>
  )
}
