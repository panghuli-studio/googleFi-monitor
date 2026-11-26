"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { ArrowLeftRight, Check, ClipboardPaste, Send } from "lucide-react"

import { TelegramRelayConnection } from "@/components/telegram-relay-connection"
import { Button } from "@/components/ui/button"
import { api, ApiError, isExtensionRuntime, type AppState, type Invite } from "@/lib/api"
import { ICON_BTN } from "@/components/account-controls"

const BTN = "inline-flex min-h-10 items-center justify-center gap-2 rounded-[14px] border px-4 font-medium hover:bg-secondary"
const BTN_PRIMARY = "inline-flex min-h-10 items-center justify-center gap-2 rounded-[14px] border border-primary bg-primary px-4 font-medium text-primary-foreground hover:brightness-110 disabled:opacity-50"

export function TelegramStep({ state, refresh }: { state: AppState; refresh: () => void }) {
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const bot = state.telegram.botUsername
  const main = state.contacts.find((c) => c.isMain)
  const needsConfirm = state.telegram.configured && !main?.connected
  const waiting = needsConfirm && Boolean(main?.invitePending)
  const [link, setLink] = useState<string | null>(null)
  const [linkError, setLinkError] = useState("")
  const [retrying, setRetrying] = useState(false)
  const preparing = needsConfirm && isExtensionRuntime() && !link && !linkError

  // The extension prepares the confirmation link as soon as the dialog opens, so the user gets a real anchor and no popup has to be opened after an await.
  const prepare = useCallback(async () => {
    try { setLink((await api<Invite>("/api/contacts/main/invite", { method: "POST" })).link) }
    catch (e) { setLinkError(e instanceof Error ? e.message : "无法生成确认链接") }
    finally { setRetrying(false) }
  }, [])
  const prepared = useRef(false)
  useEffect(() => {
    if (!needsConfirm || !isExtensionRuntime() || prepared.current) return
    prepared.current = true
    void prepare()
  }, [needsConfirm, prepare])

  // While the user presses Start, synchronize the backend connection state without waiting for the maintenance alarm.
  useEffect(() => {
    if (!waiting || !isExtensionRuntime()) return
    const timer = setInterval(() => { void api("/api/browser/poll", { method: "POST" }).then(refresh).catch(() => {}) }, 3000)
    return () => clearInterval(timer)
  }, [waiting, refresh])

  const save = async (value: string) => {
    setBusy(true)
    setBad(false)
    try {
      await api("/api/telegram/token", { method: "PUT", body: { token: value } })
      setToken("")
      setReplacing(false)
      refresh()
    } catch (e) {
      setBad(true)
      toast.error(e instanceof ApiError ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      await save(text)
    } catch {
      toast.error("无法读取剪贴板，请在下面手动输入")
    }
  }
  const connect = async () => {
    try {
      const invite = await api<Invite>("/api/contacts/main/invite", { method: "POST" })
      window.open(invite.link, "_blank", "noopener")
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  const test = async () => {
    try {
      await api("/api/telegram/test", { method: "POST", body: { contactKey: main?.key } })
      toast.success(isExtensionRuntime() ? "测试消息已提交发送" : "测试消息已发送")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  if (isExtensionRuntime() && (!state.telegram.configured || replacing)) return <TelegramRelayConnection refresh={refresh} initialUrl={state.telegram.relayUrl ?? ""} />

  if (!state.telegram.configured || replacing) {
    return (
      <>
        <p className="text-muted-foreground">在 BotFather 创建机器人，复制 token 后点「粘贴 token」</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void paste()}><ClipboardPaste className="size-[18px]" />粘贴 token</button>
          <a className={BTN} href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">打开 BotFather ↗</a>
        </div>
        <details open={bad}>
          <summary className="cursor-pointer text-[0.8125rem] text-muted-foreground">或手动输入</summary>
          <form className="mt-3 flex items-start gap-3" onSubmit={(e) => { e.preventDefault(); void save(token) }}>
            <div className="flex flex-col gap-1">
              <label htmlFor="tok" className="sr-only">机器人 token</label>
              <input id="tok" type="password" autoComplete="off" placeholder="粘贴 BotFather 给你的 token" className="min-h-10 w-72 rounded-[14px] border bg-card px-3" value={token} aria-invalid={bad} aria-describedby={bad ? "tok-e" : undefined} onChange={(e) => setToken(e.target.value)} />
              {bad && <span id="tok-e" className="text-[0.8125rem] text-(--bad)">这个 token 不对，请重新复制。</span>}
            </div>
            <button type="submit" className="inline-flex size-10 items-center justify-center rounded-full border border-primary bg-primary text-primary-foreground disabled:opacity-50" aria-label="保存并验证" title="保存并验证" disabled={busy || !token.trim()}><Check className="size-[18px]" /></button>
          </form>
        </details>
      </>
    )
  }
  if (!main?.connected) {
    return (
      <>
        <p className="text-muted-foreground">{isExtensionRuntime() ? "后台已连接，" : ""}机器人 @{bot} 已就绪，请在 Telegram 中确认身份。</p>
        {state.telegram.error && <p role="alert" className="text-sm text-destructive">{state.telegram.error}</p>}
        {state.telegram.cleanupWarning && <p role="status" className="text-sm text-muted-foreground">{state.telegram.cleanupWarning}</p>}
        {isExtensionRuntime() ? (
          <div className="flex flex-col gap-3">
            {link ? (
              <div className="flex flex-wrap items-center gap-3">
                <a className={BTN_PRIMARY} href={link} target="_blank" rel="noopener noreferrer">前往 Telegram 确认连接</a>
                <button type="button" className={BTN} onClick={() => { void navigator.clipboard.writeText(link).then(() => toast.success("链接已复制"), () => toast.error("无法复制，请使用左侧按钮打开")) }}>复制链接</button>
              </div>
            ) : preparing ? <p role="status" className="text-muted-foreground">正在准备确认链接…</p> : null}
            {linkError && <div className="flex flex-col gap-2"><p role="alert" className="text-sm text-destructive">{linkError}</p><Button type="button" variant="outline" className="w-fit" disabled={retrying} onClick={() => { setRetrying(true); setLinkError(""); void prepare() }}>重新生成链接</Button></div>}
            {link && <p role="status" className="text-muted-foreground">待 Telegram 确认，请在打开的聊天中点“开始”。</p>}
          </div>
        ) : (
          <>
            {main?.invitePending && <p role="status" className="text-muted-foreground">待 Telegram 确认，请在打开的聊天中点“开始”。</p>}
            <Button type="button" className="w-fit" onClick={() => void connect()}>前往 Telegram 确认连接</Button>
          </>
        )}
      </>
    )
  }
  return (
    <>
    <p className="flex items-center gap-1 text-muted-foreground">
      已连接到 @{bot}。
      <button type="button" className={ICON_BTN} aria-label="发送测试消息" title="发送测试消息" onClick={() => void test()}><Send className="size-[18px]" /></button>
      <button type="button" className={ICON_BTN} aria-label="更换机器人" title="更换机器人" onClick={() => setReplacing(true)}><ArrowLeftRight className="size-[18px]" /></button>
    </p>
    {state.telegram.cleanupWarning && <p role="status" className="text-sm text-muted-foreground">{state.telegram.cleanupWarning}</p>}
    </>
  )
}
