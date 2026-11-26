"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { Plug, Unplug } from "lucide-react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { api, type CardView } from "@/lib/api"
import { cn } from "cn"

const ICON_BTN = "inline-flex size-9 items-center justify-center rounded-full border border-transparent text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"

export function CardConnectionStatus({ card, refresh }: { card: CardView; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const cancel = useRef<HTMLButtonElement>(null)
  const submitting = useRef(false)
  const disconnect = async () => {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError("")
    try {
      const result = await api<{ ok: boolean }>(`/api/cards/${card.id}/disconnect`, { method: "POST" })
      if (!result.ok) throw new Error("断开请求未获确认，请重新检查连接状态")
      setOpen(false)
      toast.success("已提交断开请求")
      refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  if (card.disconnected) return <span role="img" aria-label={`${card.displayName} 已断开`} title="已断开" className="inline-flex size-9 items-center justify-center text-muted-foreground"><Unplug className="size-[18px]" /></span>
  if (card.role === "main") return <span role="img" aria-label="主卡已连接（不可断开）" title="主卡已连接，不可在此断开" className="inline-flex size-9 items-center justify-center text-(--ok)"><Plug className="size-[18px]" /></span>
  return (
    <AlertDialog open={open} onOpenChange={(value) => { if (!busy) { setOpen(value); if (value) setError("") } }}>
      <AlertDialogTrigger render={<button type="button" className={cn(ICON_BTN, "text-(--ok) hover:bg-(--bad-bg) hover:text-(--bad)")} aria-label={`断开 ${card.displayName}`} title="已连接，点击断开" />}><Plug className="size-[18px]" /></AlertDialogTrigger>
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle>断开 {card.displayName}？</AlertDialogTitle>
          <AlertDialogDescription>断开后，这张副卡将无法使用 Google Fi 移动数据。请确认这是你要停用的卡。</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel} disabled={busy}>取消</AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" disabled={busy} onClick={() => void disconnect()}>{busy ? "正在断开…" : "确认断开"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

