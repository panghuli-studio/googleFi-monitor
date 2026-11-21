"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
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
  const [remoteCopy, setRemoteCopy] = useState("")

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
          下面是服务器上临时打开的一个真实浏览器。像平时一样登录 Google（包括二次验证），看到 Google Fi 账户页后点“登录完成”。关掉这个窗口不会中断登录，重新打开会接着上次的画面；要放弃请点“取消”。15 分钟无操作会自动关闭。
        </DialogDescription>
      </DialogHeader>
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-md border bg-muted">
        <div ref={screen} className="absolute inset-0" />
        {phase === "starting" && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">正在启动浏览器…</p>}
        {phase === "error" && (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-destructive">{error ?? "与登录浏览器的连接已断开，请关闭后重试"}</p>
        )}
      </div>
      <div className="flex gap-2">
        <Input
          aria-label="要输入到远程浏览器的文字"
          placeholder="在这里粘贴（如账号、验证码），点“发送”后输入到远程浏览器当前的输入框"
          value={text}
          disabled={phase !== "ready"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && sendText()}
        />
        <Button variant="secondary" disabled={phase !== "ready" || !text} onClick={sendText}>
          发送
        </Button>
      </div>
      {remoteCopy && (
        <Input aria-label="远程浏览器里复制的文字" readOnly value={remoteCopy} onFocus={(e) => e.target.select()} />
      )}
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
