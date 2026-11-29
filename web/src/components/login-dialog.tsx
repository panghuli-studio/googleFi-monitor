"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { toast } from "sonner"
import { Check, Keyboard, LoaderCircle, SendHorizontal, TriangleAlert, X } from "lucide-react"

import { IconButton } from "@/components/icon-tip"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import type RFBType from "@novnc/novnc"

type Phase = "starting" | "ready" | "finishing" | "error"

export function LoginDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  // Closing (×, Esc, outside click) only detaches this viewer: other tabs may share the same
  // server-side browser mid-login. Only the 取消 button stops it; idle sessions stop after 15 minutes.
  return <Dialog open={open} onOpenChange={onOpenChange}>{open && <LoginBody onClose={() => onOpenChange(false)} onDone={onDone} />}</Dialog>
}

function LoginBody({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const screen = useRef<HTMLDivElement>(null)
  const rfb = useRef<RFBType | null>(null)
  const [phase, setPhase] = useState<Phase>("starting")
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState("")
  const [typing, setTyping] = useState(false)
  const [remoteCopy, setRemoteCopy] = useState("")
  const completing = useRef(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { wsPath } = await api<{ wsPath: string }>("/api/login/start", { method: "POST" })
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
  }, [])

  // The page cannot read the local clipboard into the VNC canvas, and x11vnc's clipboard
  // sync is unreliable for Firefox's CLIPBOARD selection, so text is typed as keystrokes.
  const sendText = () => {
    const r = rfb.current
    if (!r || !text) return
    r.clipboardPasteFrom(text)
    for (const ch of text) {
      const cp = ch.codePointAt(0)!
      r.sendKey(cp < 0x100 ? cp : 0x01000000 + cp, null)
    }
    setText("")
    r.focus()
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
      toast.success("登录成功，登录态已保存并校验通过")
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
      <DialogHeader>
        <DialogTitle>登录 Google</DialogTitle>
      </DialogHeader>
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-md border bg-muted">
        <div ref={screen} className="absolute inset-0" />
        {phase === "starting" && <p role="status" className="absolute inset-0 flex items-center justify-center text-muted-foreground"><LoaderCircle className="size-6 animate-spin" /><span className="sr-only">正在启动浏览器</span></p>}
        {phase === "error" && (
          <p role="alert" className="absolute inset-0 flex items-center justify-center gap-2 p-6 text-center text-sm text-(--bad)"><TriangleAlert className="size-4 shrink-0" />{error ?? "连接已断开"}</p>
        )}
      </div>
      {(phase === "ready" || phase === "finishing") && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          {phase === "finishing" ? <><LoaderCircle aria-hidden className="size-4 animate-spin" />已登录，正在读取卡片…</> : "登录成功后自动完成"}
        </p>
      )}
      {typing && (
        <div className="flex gap-2">
          <Input
            aria-label="要输入到远程浏览器的文字"
            value={text}
            disabled={phase !== "ready"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendText()}
          />
          <IconButton tip="send_text" label="发送" variant="secondary" disabled={phase !== "ready" || !text} icon={<SendHorizontal />} onClick={sendText} />
        </div>
      )}
      {remoteCopy && (
        <Input aria-label="远程浏览器里复制的文字" readOnly value={remoteCopy} onFocus={(e) => e.target.select()} />
      )}
      <div className="flex items-center justify-between gap-2">
        <IconButton tip="type_text" label="输入文字" aria-pressed={typing} icon={<Keyboard />} onClick={() => setTyping((v) => !v)} />
        <div className="flex gap-2">
          <IconButton tip="close" label="取消" variant="outline" icon={<X />} onClick={cancel} />
          <IconButton tip="login_done" label="登录完成" variant="default" disabled={phase !== "ready"} aria-busy={phase === "finishing"} icon={phase === "finishing" ? <LoaderCircle className="animate-spin" /> : <Check />} onClick={finish} />
        </div>
      </div>
    </DialogContent>
  )
}
