"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { toast } from "sonner"
import { Check, LoaderCircle, TriangleAlert, X } from "lucide-react"

import { IconButton } from "@/components/icon-tip"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"
import type RFBType from "@novnc/novnc"

type Phase = "starting" | "ready" | "finishing" | "error"

// Both sides of Control, Meta, Super and Alt: noVNC sends the Mac ⌘ key as Alt.
const MODIFIERS = [[0xffe3, "ControlLeft"], [0xffe4, "ControlRight"], [0xffe7, "MetaLeft"], [0xffe8, "MetaRight"], [0xffe9, "MetaLeft"], [0xffea, "MetaRight"], [0xffeb, "MetaLeft"], [0xffec, "MetaRight"]] as const

export function LoginDialog({ open, onOpenChange, onDone, accountId }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void; accountId?: string }) {
  // Closing (×, Esc, outside click) only detaches this viewer: other tabs may share the same
  // server-side browser mid-login. Only the Cancel button stops it; idle sessions stop after 15 minutes.
  return <Dialog open={open} onOpenChange={onOpenChange}>{open && <LoginBody accountId={accountId} onClose={() => onOpenChange(false)} onDone={onDone} />}</Dialog>
}

function LoginBody({ onClose, onDone, accountId }: { onClose: () => void; onDone: () => void; accountId?: string }) {
  const { t } = useTranslation()
  const screen = useRef<HTMLDivElement>(null)
  const rfb = useRef<RFBType | null>(null)
  const [phase, setPhase] = useState<Phase>("starting")
  const [error, setError] = useState<string | null>(null)
  const [remoteCopy, setRemoteCopy] = useState("")
  const completing = useRef(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { wsPath } = await api<{ wsPath: string }>("/api/login/start", { method: "POST", body: accountId ? { accountId } : {} })
        // noVNC touches `window` at import time, so it is loaded only in the browser.
        const { default: RFB } = await import("@novnc/novnc")
        if (cancelled || !screen.current) return
        const proto = location.protocol === "https:" ? "wss:" : "ws:"
        const r = new RFB(screen.current, `${proto}//${location.host}${wsPath}`)
        r.scaleViewport = true
        r.addEventListener("disconnect", () => {
          if (!cancelled) setPhase((p) => (p === "finishing" ? p : "error"))
        })
        r.addEventListener("clipboard", (e) => setRemoteCopy((e as CustomEvent<{ text: string }>).detail.text))
        rfb.current = r
        setPhase("ready")
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        setPhase("error")
      }
    })()
    return () => {
      cancelled = true
      rfb.current?.disconnect()
    }
  }, [accountId])

  // x11vnc's clipboard sync is unreliable for Firefox's CLIPBOARD selection, so pasted text is typed as keystrokes.
  const typeText = (value: string) => {
    const r = rfb.current
    if (!r || !value) return
    r.clipboardPasteFrom(value)
    for (const ch of value) {
      const cp = ch.codePointAt(0)!
      // Control characters are not their own keysyms.
      r.sendKey(ch === "\n" ? 0xff0d : ch === "\t" ? 0xff09 : cp < 0x100 ? cp : 0x01000000 + cp, null)
    }
    r.focus()
  }
  // noVNC cancels every key it forwards. Keeping ⌘V / Ctrl+V from it lets the browser raise `paste` with the local clipboard.
  const keepPasteShortcut = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") e.stopPropagation()
  }
  const paste = (e: React.ClipboardEvent) => {
    e.preventDefault()
    const r = rfb.current
    if (!r || phase !== "ready") return
    // The modifier already reached the remote browser; typing while it is held would trigger shortcuts.
    for (const [keysym, code] of MODIFIERS) r.sendKey(keysym, code, false)
    // A trailing newline from copying a whole line would submit the form.
    typeText(e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n").replace(/\n+$/, ""))
  }

  const cancel = async () => {
    rfb.current?.disconnect()
    await api("/api/login/cancel", { method: "POST" }).catch(() => {})
    onClose()
  }

  const finish = async () => {
    if (completing.current) return
    completing.current = true
    setPhase("finishing")
    try {
      await api("/api/login/finish", { method: "POST" })
      toast.success(t("remoteLogin.done"))
      onDone()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
      onDone()
      onClose()
    }
  }
  // Finishes by itself once the server sees the login cookie; the check button stays as a fallback.
  const autoFinish = useEffectEvent(() => void finish())
  useEffect(() => {
    if (phase !== "ready") return
    const timer = setInterval(() => {
      void api<{ signedIn: boolean }>("/api/login/status").then(({ signedIn }) => { if (signedIn) autoFinish() }, () => {})
    }, 2000)
    return () => clearInterval(timer)
  }, [phase])

  return (
    <DialogContent showCloseButton={false} className="sm:max-w-4xl">
      <DialogHeader className="flex-row items-center justify-between gap-3">
        <DialogTitle>{t("remoteLogin.title")}</DialogTitle>
        <div className="flex justify-end gap-2">
        <IconButton tip="close" label={t("common.cancel")} variant="outline" icon={<X />} onClick={cancel} />
        <IconButton tip="login_done" label={t("remoteLogin.finish")}
 variant="default" disabled={phase !== "ready"} aria-busy={phase === "finishing"} icon={phase === "finishing" ? <LoaderCircle className="animate-spin" /> : <Check />} onClick={finish} />
        </div>
      </DialogHeader>
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-md border bg-muted">
        <div ref={screen} className="absolute inset-0" onKeyDownCapture={keepPasteShortcut} onPaste={paste} />
        {phase === "starting" && <p role="status" className="absolute inset-0 flex items-center justify-center text-muted-foreground"><LoaderCircle className="size-6 animate-spin" /><span className="sr-only">{t("remoteLogin.starting")}</span></p>}
        {phase === "error" && (
          <p role="alert" className="absolute inset-0 flex items-center justify-center gap-2 p-6 text-center text-sm text-(--bad)"><TriangleAlert className="size-4 shrink-0" />{error ?? t("remoteLogin.lost")}</p>
        )}
      </div>
      {phase === "finishing" && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle aria-hidden className="size-4 animate-spin" />{t("remoteLogin.reading")}</p>
      )}
      {remoteCopy && (
        <Input aria-label={t("remoteLogin.copied")} readOnly value={remoteCopy} onFocus={(e) => e.target.select()} />
      )}

    </DialogContent>
  )
}
