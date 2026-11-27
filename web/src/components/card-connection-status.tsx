"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { Plug, Unplug } from "lucide-react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { IconButton, IconTip } from "@/components/icon-tip"
import type { CardView } from "@/lib/api"

export function CardConnectionStatus({ card }: { card: CardView }) {
  const [open, setOpen] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const disconnect = () => {
    setOpen(false)
    toast.info("断开连接功能待实现")
  }
  if (card.role === "main") return <span aria-hidden className="inline-flex size-9" />
  if (card.disconnected) return <IconTip id="conn_off" label={`${card.displayName} 已断开`} className="size-9 items-center justify-center text-muted-foreground"><Unplug className="size-[18px]" /></IconTip>
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<IconButton tip="conn_on" label={`断开 ${card.displayName}`} icon={<Plug className="size-[18px]" />} className="text-(--ok) hover:bg-(--bad-bg) hover:text-(--bad)" />} />
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle>断开 {card.displayName}？</AlertDialogTitle>
          <AlertDialogDescription>断开连接功能待实现，当前确认操作不会改变此卡的连接状态。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>取消</AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" onClick={disconnect}>确认断开</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

