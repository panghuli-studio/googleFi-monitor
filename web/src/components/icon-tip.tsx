"use client"

import { createContext, isValidElement, useContext, type ComponentProps, type ReactElement, type ReactNode, type Ref } from "react"
import i18next from "i18next"
import { Info } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { TIP_ITEMS, type FaqId, type TipId } from "@/lib/tips"
import { cn } from "cn"

/** The popup has no FAQ page, so the caller opens the options page for "learn more"; the default is a hash link. */
export const FaqLinkContext = createContext<((faq: FaqId) => void) | null>(null)

export const faqHref = (faq: FaqId) => `#/faq/${faq}`

export function tipText(id: TipId, v?: string | number) {
  const text = (i18next.getResource(i18next.language, "translation", `tips.${id}`) as string | undefined) ?? TIP_ITEMS[id].tip
  return text.replace("{n}", v === undefined ? "" : String(v))
}

function FaqMore({ faq }: { faq: FaqId }) {
  const open = useContext(FaqLinkContext)
  return (
    <a
      href={faqHref(faq)}
      aria-label="了解更多"
      data-faq-link={faq}
      className="-mr-1 inline-flex size-5 shrink-0 items-center justify-center rounded-full opacity-80 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-background/70"
      onClick={open ? (e) => { e.preventDefault(); open(faq) } : undefined}
    >
      <Info className="size-3.5" aria-hidden />
    </a>
  )
}

/** `label` defaults to the tip text; null means the trigger already has a text name and gets no aria-label. */
type Common = { id: TipId; v?: string | number; label?: string | null }

/**
 * The one icon tooltip: opens after about 300 ms of hover or on keyboard focus, closes on Esc, flips near the viewport edge.
 * Text comes only from `lib/tips.ts`; tips with `faq` end in a "learn more" link and stay open when the pointer moves onto them.
 * `render` is the trigger element (button, badge, ...); without it a read-only `role="img"` icon container is rendered.
 */
export function IconTip({ id, v, label, render, className, children, content, contentRef, side = "bottom", open, onOpenChange, closeOnClick }: Common & {
  render?: ReactElement
  className?: string
  children?: ReactNode
  /** Replaces the tip body (such as the multi-line period reading); the `faq` link from tips is still appended. */
  content?: ReactNode
  contentRef?: Ref<HTMLDivElement>
  side?: "top" | "bottom"
  open?: boolean
  onOpenChange?: ComponentProps<typeof Tooltip>["onOpenChange"]
  closeOnClick?: boolean
}) {
  const item = TIP_ITEMS[id]
  const text = tipText(id, v)
  const trigger = render ?? <span role="img" tabIndex={0} className={cn("inline-flex", className)} />
  const named = isValidElement<Record<string, unknown>>(trigger) && Boolean(trigger.props["aria-label"])
  const faq = "faq" in item ? item.faq : undefined
  return (
      <Tooltip open={open} onOpenChange={onOpenChange}>
        <TooltipTrigger render={trigger} closeOnClick={closeOnClick} {...(named || label === null ? {} : { "aria-label": label ?? text })}>{children}</TooltipTrigger>
        <TooltipContent ref={contentRef} side={side} sideOffset={8}>
          {content ?? <span>{text}</span>}
          {faq && <FaqMore faq={faq} />}
        </TooltipContent>
      </Tooltip>
  )
}

/** Round icon button with the shared tooltip. `disabled` uses aria-disabled so the tip still opens on hover and focus. */
export function IconButton({ tip, v, label, icon, disabled, outline, danger, closeOnClick, className, content, onClick, variant = "ghost", size = "icon-lg", type = "button", ...props }: Omit<ComponentProps<typeof Button>, "children" | "disabled" | "aria-label"> & {
  tip: TipId
  content?: ReactNode
  v?: string | number
  label?: string
  icon: ReactNode
  disabled?: boolean
  outline?: boolean
  danger?: boolean
  closeOnClick?: boolean
}) {
  return (
    <IconTip
      id={tip}
      content={content}
      closeOnClick={closeOnClick}
      v={v}
      label={label}
      render={
        <Button
          type={type}
          variant={variant}
          size={size}
          aria-disabled={disabled || undefined}
          className={cn(
            "rounded-full",
            variant === "ghost" && "text-foreground hover:bg-secondary",
            outline && "border-border",
            danger && !disabled && "hover:bg-(--bad-bg) hover:text-(--bad)",
            disabled && "cursor-not-allowed opacity-50 hover:bg-transparent",
            className,
          )}
          onClick={disabled ? (e) => e.preventDefault() : onClick}
          {...props}
        />
      }
    >
      {icon}
    </IconTip>
  )
}
