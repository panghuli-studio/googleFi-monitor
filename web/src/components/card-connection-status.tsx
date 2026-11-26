"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { LoaderCircle, Plug, TriangleAlert, Unplug } from "lucide-react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { api, type AppState, type CardView } from "@/lib/api"
import { cn } from "cn"

export function CardConnectionStatus({ card, control, refresh }: { card: CardView; control: AppState["cardControl"]; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  if (card.role === "main") return null
  if (card.disconnected) return <span role="img" aria-label={`${card.displayName} 已断开`} title="已断开" className="inline-flex size-9 items-center justify-center text-muted-foreground"><Unplug className="size-[18px]" /></span>

  const running = busy || card.action?.state === "disconnecting"
  const warning = !running && card.action && card.action.state !== "disconnecting" ? card.action : null
  const click = () => {
    if (!control.available) toast.info("功能未接入")
    else if (!control.enabled) toast.info("断开功能未开启")
    else setOpen(true)
  }
  const disconnect = async () => {
    setOpen(false)
    setBusy(true)
    try {
      await api(`/api/cards/${card.id}/disconnect`, { method: "POST", body: { confirm: true } })
      toast.success(`已断开 ${card.displayName}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      refresh()
    }
  }
  return (
    <>
      <span className="inline-flex items-center">
        {warning && <span role="img" aria-label={warning.state === "unknown" ? "结果未知" : "断开失败"} title={warning.message ?? undefined} className="inline-flex size-9 items-center justify-center text-(--warn)"><TriangleAlert className="size-[18px]" /></span>}
        <Button type="button" variant="ghost" size="icon-lg" className={cn("rounded-full text-(--ok) hover:bg-(--bad-bg) hover:text-(--bad)", running && "text-muted-foreground")} aria-label={`断开 ${card.displayName}`} title={running ? "断开中" : "已连接，点击断开"} disabled={running} aria-busy={running} onClick={click}>
          {running ? <LoaderCircle className="size-[18px] animate-spin" /> : <Plug className="size-[18px]" />}
        </Button>
      </span>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent initialFocus={cancel}>
          <AlertDialogHeader>
            <AlertDialogTitle>断开 {card.displayName}？</AlertDialogTitle>
            <AlertDialogDescription>断开后无法在这里恢复。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel ref={cancel}>取消</AlertDialogCancel>
            <AlertDialogAction type="button" variant="destructive" onClick={() => void disconnect()}>确认断开</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
