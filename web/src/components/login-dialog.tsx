"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import type RFBType from "@novnc/novnc"

type Phase = "starting" | "ready" | "finishing" | "error"

export function LoginDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const change = (o: boolean) => {
    // Closing the dialog any way other than "登录完成" must stop the server-side browser.
    if (!o) void api("/api/login/cancel", { method: "POST" }).catch(() => {})
    onOpenChange(o)
  }
  return <Dialog open={open} onOpenChange={change}>{open && <LoginBody onClose={() => onOpenChange(false)} onDone={onDone} />}</Dialog>
}

function LoginBody({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const screen = useRef<HTMLDivElement>(null)
  const rfb = useRef<RFBType | null>(null)
  const [phase, setPhase] = useState<Phase>("starting")
  const [error, setError] = useState<string | null>(null)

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

  const cancel = async () => {
    rfb.current?.disconnect()
    await api("/api/login/cancel", { method: "POST" }).catch(() => {})
    onClose()
  }

  const finish = async () => {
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

  return (
    <DialogContent className="sm:max-w-4xl">
      <DialogHeader>
        <DialogTitle>登录 Google</DialogTitle>
        <DialogDescription>
          下面是服务器上临时打开的一个真实浏览器。像平时一样登录 Google（包括二次验证），看到 Google Fi 账户页后点“登录完成”。15 分钟无操作会自动关闭。
        </DialogDescription>
      </DialogHeader>
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-md border bg-muted">
        <div ref={screen} className="absolute inset-0" />
        {phase === "starting" && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">正在启动浏览器…</p>}
        {phase === "error" && (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-destructive">{error ?? "与登录浏览器的连接已断开，请关闭后重试"}</p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={cancel}>
          取消
        </Button>
        <Button disabled={phase !== "ready"} onClick={finish}>
          {phase === "finishing" ? "正在校验…" : "登录完成"}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
