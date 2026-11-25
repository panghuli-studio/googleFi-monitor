import { cn } from "cn"

/**
 * Usage as a share of the limit: green up to 40%, yellow at the warning threshold, red at the limit, revealed up to the
 * value, with a tick at the warning threshold.
 */
export function UsageBar({ percent, warningPercent, label, className }: { percent: number | null; warningPercent: number; label: string; className?: string }) {
  const value = Math.min(Math.max(percent ?? 0, 0), 100)
  const warn = Math.min(Math.max(warningPercent, 0), 100)
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      className={cn("relative h-2.5 w-full overflow-hidden rounded-full bg-secondary", className)}
    >
      {value > 0 && (
        <i
          className="block h-full rounded-full bg-no-repeat"
          style={{
            width: `${value}%`,
            backgroundImage: `linear-gradient(90deg, var(--bar-g) 0%, var(--bar-g) 40%, var(--bar-y) ${warn}%, var(--bar-r) 100%)`,
            backgroundSize: `${10000 / value}% 100%`,
          }}
        />
      )}
      <b className="absolute inset-y-0 w-0.5 bg-foreground shadow-[0_0_0_1.5px_var(--card)]" style={{ left: `${warn}%` }} aria-hidden />
    </div>
  )
}
