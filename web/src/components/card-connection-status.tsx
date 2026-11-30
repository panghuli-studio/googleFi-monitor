"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { LoaderCircle, Plug, TriangleAlert, Unplug } from "lucide-react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { IconButton, IconTip } from "@/components/icon-tip"
import { api, type AppState, type CardView } from "@/lib/api"

export function CardConnectionStatus({ card, control, refresh }: { card: CardView; control: AppState["cardControl"]; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const disconnect = async () => {
    setOpen(false)
    setBusy(true)
    try {
      await api(`/api/cards/${card.id}/disconnect`, { method: "POST", body: { confirm: true } })
      toast.success(`已断开 ${card.displayName}`)
    } catch (error) { toast.error(error instanceof Error ? error.message : "未能确认断开结果") }
    finally { setBusy(false); refresh() }
  }
  if (card.role === "main") return <span aria-hidden className="inline-flex size-9" />
  if (card.disconnected) return <IconTip id="conn_off" label={`${card.displayName} 已断开`} className="size-9 items-center justify-center text-muted-foreground"><Unplug className="size-[18px]" /></IconTip>
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<IconButton tip="conn_on" label={`断开 ${card.displayName}`} content={card.action?.message ?? undefined} disabled={busy || card.action?.state === "disconnecting" || card.action?.state === "unknown"} aria-busy={busy || card.action?.state === "disconnecting"} icon={busy || card.action?.state === "disconnecting" ? <LoaderCircle className="size-[18px] animate-spin" /> : card.action ? <TriangleAlert role="img" aria-hidden={false} aria-label={card.action.state === "unknown" ? "结果未知" : "断开失败"} className="size-[18px] text-(--warn)" /> : <Plug className="size-[18px]" />} className="text-(--ok) hover:bg-(--bad-bg) hover:text-(--bad)" onClick={(event) => {
        if (!control?.available) { event.preventBaseUIHandler(); toast.info("功能未接入") }
      }} />} />
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle>断开 {card.displayName}？</AlertDialogTitle>
          <AlertDialogDescription>此卡将停止使用 Fi 服务。本平台不提供重新激活；需要恢复时请到 Google Fi 操作。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>取消</AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" onClick={() => void disconnect()}>确认断开</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
