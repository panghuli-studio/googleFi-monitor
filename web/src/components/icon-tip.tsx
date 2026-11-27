"use client"

import { createContext, isValidElement, useContext, type ComponentProps, type ReactElement, type ReactNode, type Ref } from "react"
import { Info } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { TIP_ITEMS, type FaqId, type TipId } from "@/lib/tips"
import { cn } from "cn"

/** 弹窗（popup）里没有 FAQ 页，「了解更多」要交给调用方去打开选项页；缺省时是普通的哈希链接。 */
export const FaqLinkContext = createContext<((faq: FaqId) => void) | null>(null)

export const faqHref = (faq: FaqId) => `#/faq/${faq}`

export function tipText(id: TipId, v?: string | number) {
  return TIP_ITEMS[id].tip.replace("{n}", v === undefined ? "" : String(v))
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

/** `label` 缺省取提示文案；传 null 表示触发元素自带文字名称，不再加 aria-label。 */
type Common = { id: TipId; v?: string | number; label?: string | null }

/**
 * 全站统一的图标悬浮提示：悬停约 300ms 或键盘聚焦出现，Esc 关闭，贴近视口边缘时自动换边。
 * 文案只来自 `lib/tips.ts`；有 `faq` 的提示末尾带「了解更多」链接，鼠标移进提示框也不会消失。
 * `render` 传触发元素（按钮、徽标等）；不传时渲染一个带 `role="img"` 的只读图标容器。
 */
export function IconTip({ id, v, label, render, className, children, content, contentRef, side = "bottom", open, onOpenChange, closeOnClick }: Common & {
  render?: ReactElement
  className?: string
  children?: ReactNode
  /** 替换提示正文（如周期用量的多行读数）；「了解更多」链接仍按 tips 里的 faq 追加。 */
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

/** 圆形图标按钮 + 统一提示。`disabled` 用 aria-disabled，置灰后提示仍能悬停和聚焦出现。 */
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
