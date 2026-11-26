"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { Plug, Unplug } from "lucide-react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import type { CardView } from "@/lib/api"
import { cn } from "cn"

const ICON_BTN = "inline-flex size-9 items-center justify-center rounded-full border border-transparent text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"

export function CardConnectionStatus({ card }: { card: CardView }) {
  const [open, setOpen] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const disconnect = () => {
    setOpen(false)
    toast.info("断开连接功能待实现")
  }
  if (card.disconnected) return <span role="img" aria-label={`${card.displayName} 已断开`} title="已断开" className="inline-flex size-9 items-center justify-center text-muted-foreground"><Unplug className="size-[18px]" /></span>
  if (card.role === "main") return <span role="img" aria-label="主卡已连接（不可断开）" title="主卡已连接，不可在此断开" className="inline-flex size-9 items-center justify-center text-(--ok)"><Plug className="size-[18px]" /></span>
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<button type="button" className={cn(ICON_BTN, "text-(--ok) hover:bg-(--bad-bg) hover:text-(--bad)")} aria-label={`断开 ${card.displayName}`} title="已连接，点击断开" />}><Plug className="size-[18px]" /></AlertDialogTrigger>
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle>断开 {card.displayName}？</AlertDialogTitle>
          <AlertDialogDescription>断开后，这张副卡将无法使用 Google Fi 移动数据。请确认这是你要停用的卡。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>取消</AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" onClick={disconnect}>确认断开</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

