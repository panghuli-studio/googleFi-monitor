"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { LoaderCircle, Plug, TriangleAlert } from "lucide-react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { IconButton } from "@/components/icon-tip"
import { api, type AppState, type CardView } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"

export function CardConnectionStatus({ card, control, refresh }: { card: CardView; control: AppState["cardControl"]; refresh: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const disconnect = async () => {
    setOpen(false)
    setBusy(true)
    try {
      await api(`/api/cards/${card.id}/disconnect`, { method: "POST", body: { confirm: true } })
      toast.success(t("disconnect.done", { name: card.displayName }))
    } catch (error) { toast.error(error instanceof Error ? error.message : t("disconnect.unknown")) }
    finally { setBusy(false); refresh() }
  }
  if (card.role === "main") return <span aria-hidden className="inline-flex size-9" />
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<IconButton tip="conn_on" label={t("disconnect.label", { name: card.displayName })} content={card.action?.message ?? undefined} disabled={busy || card.action?.state === "disconnecting" || card.action?.state === "unknown"} aria-busy={busy || card.action?.state === "disconnecting"} icon={busy || card.action?.state === "disconnecting" ? <LoaderCircle className="size-[18px] animate-spin" /> : card.action ? <TriangleAlert role="img" aria-hidden={false} aria-label={card.action.state === "unknown" ? t("disconnect.resultUnknown") : t("disconnect.failed")}
 className="size-[18px] text-(--warn)" /> : <Plug className="size-[18px]" />} className="text-(--ok) hover:bg-(--bad-bg) hover:text-(--bad)" onClick={(event) => {
        if (!control?.available) { event.preventBaseUIHandler(); toast.info(t("disconnect.unavailable")) }
      }} />} />
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("disconnect.title", { name: card.displayName })}</AlertDialogTitle>
          <AlertDialogDescription>{t("disconnect.body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" onClick={() => void disconnect()}>{t("disconnect.confirm")}</AlertDialogAction>

        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
