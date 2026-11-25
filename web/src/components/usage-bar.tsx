import { cn } from "cn"

/** Usage as a share of the limit: a green → yellow → red gradient revealed up to the value, with a tick at the warning threshold. */
export function UsageBar({ percent, warningPercent, label, className }: { percent: number | null; warningPercent: number; label: string; className?: string }) {
  const value = Math.min(Math.max(percent ?? 0, 0), 100)
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      {value > 0 && (
        <div
          className="h-full rounded-full bg-linear-to-r from-emerald-500 via-amber-400 to-red-500"
          style={{ width: `${value}%`, backgroundSize: `${(100 / value) * 100}% 100%` }}
        />
      )}
      <span className="absolute inset-y-0 w-px bg-foreground/40" style={{ left: `${Math.min(warningPercent, 100)}%` }} aria-hidden />
    </div>
  )
}
