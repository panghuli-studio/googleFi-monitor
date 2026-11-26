"use client"

import type { ComponentProps, ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "cn"

/** Round icon button with a tooltip. `disabled` is aria-disabled so the tooltip still opens on hover and focus. */
export function IconButton({ label, tip = label, icon, disabled, outline, danger, className, onClick, ...props }: Omit<ComponentProps<typeof Button>, "children" | "disabled"> & {
  label: string
  tip?: ReactNode
  icon: ReactNode
  disabled?: boolean
  outline?: boolean
  danger?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label={label}
            aria-disabled={disabled || undefined}
            className={cn(
              "rounded-full text-foreground hover:bg-secondary",
              outline && "border-border",
              danger && !disabled && "hover:bg-(--bad-bg) hover:text-(--bad)",
              disabled && "cursor-not-allowed opacity-50 hover:bg-transparent",
              className,
            )}
            onClick={disabled ? undefined : onClick}
            {...props}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}
