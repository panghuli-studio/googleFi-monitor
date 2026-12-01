"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { ArrowLeftRight, Check, ClipboardPaste, Copy, ExternalLink, Hourglass, LoaderCircle, RefreshCw, Send, TriangleAlert } from "lucide-react"

import { IconButton } from "@/components/icon-tip"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api, ApiError, isExtensionRuntime, type AppState, type Invite } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"

export function TelegramStep({ state, refresh, onReplace }: { state: AppState; refresh: () => void; onReplace?: () => void }) {
  const { t } = useTranslation()
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [manual, setManual] = useState(false)
  const [bad, setBad] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const bot = state.telegram.botUsername
  const main = state.contacts.find((c) => c.isMain)
  const needsConfirm = state.telegram.configured && !main?.connected
  const waiting = needsConfirm && Boolean(main?.invitePending)
  const [link, setLink] = useState<string | null>(null)
  const [linkError, setLinkError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const preparing = needsConfirm && isExtensionRuntime() && !link && !linkError

  // The extension prepares the confirmation link as soon as the dialog opens, so the user gets a real anchor and no popup has to be opened after an await.
  const prepare = useCallback(async () => {
    try { setLink((await api<Invite>("/api/contacts/main/invite", { method: "POST" })).link) }
    catch { setLinkError(true) }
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
      setManual(false)
      setReplacing(false)
      refresh()
    } catch (e) {
      setBad(true)
      setManual(true)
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
      setManual(true)
      toast.error(t("telegram.pasteFailed"))
    }
  }
  const generate = async (openChat: boolean) => {
    try {
      const invite = await api<Invite>("/api/contacts/main/invite", { method: "POST" })
      setLink(invite.link)
      if (openChat) window.open(invite.link, "_blank", "noopener")
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  const test = async () => {
    try {
      await api("/api/telegram/test", { method: "POST", body: { contactKey: main?.key } })
      toast.success(isExtensionRuntime() ? t("contacts.testQueued") : t("contacts.testSent"))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  const copy = () => {
    if (link) void navigator.clipboard.writeText(link).then(() => toast.success(t("telegram.linkCopied")), () => toast.error(t("telegram.copyFailed")))
  }

  if (!state.telegram.configured || replacing) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy} onClick={() => void paste()}><ClipboardPaste />{t("telegram.paste")}</Button>
          <a className={buttonVariants({ variant: "outline" })} href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">BotFather<ExternalLink /></a>
        </div>
        <p className="text-sm text-muted-foreground">{t("telegram.howto")}</p>
        {manual && (
          <form className="flex items-start gap-3" onSubmit={(e) => { e.preventDefault(); void save(token) }}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Input id="tok" type="password" autoComplete="off" aria-label={t("telegram.token")} value={token} aria-invalid={bad} aria-describedby={bad ? "tok-e" : undefined} onChange={(e) => setToken(e.target.value)} />
              {bad && <span id="tok-e" role="alert" className="text-[0.8125rem] text-(--bad)">{t("telegram.tokenBad")}</span>}
            </div>
            <IconButton type="submit" tip="verify" variant="default" disabled={busy || !token.trim()} icon={<Check />} />
          </form>
        )}
      </div>
    )
  }
  if (!main?.connected) {
    return (
      <div className="flex flex-col gap-3">
        {state.telegram.error && <p role="alert" className="text-sm text-destructive">{state.telegram.error}</p>}
        {state.telegram.cleanupWarning && <p role="status" className="text-sm text-muted-foreground">{state.telegram.cleanupWarning}</p>}
        {isExtensionRuntime() && linkError ? (
          <div role="alert" className="flex items-center gap-2">
            <TriangleAlert className="size-[18px] text-(--bad)" />
            <span>{t("telegram.linkFailed")}</span>
            <IconButton tip="regen_link" variant="outline" disabled={retrying} icon={<RefreshCw />} onClick={() => { setRetrying(true); setLinkError(false); void prepare() }} />
          </div>
        ) : preparing ? (
          <p role="status" className="flex items-center gap-2 text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /><span className="sr-only">{t("telegram.preparing")}</span></p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              {isExtensionRuntime() && link
                ? <a className={buttonVariants()} href={link} target="_blank" rel="noopener noreferrer"><Send />{t("telegram.confirm")}</a>
                : <Button type="button" onClick={() => void generate(true)}><Send />{t("telegram.confirm")}</Button>}
              {link && <IconButton tip="copy" label={t("telegram.copyLink")} variant="outline" icon={<Copy />} onClick={copy} />}
              {link && <IconButton tip="regen_link" variant="outline" icon={<RefreshCw />} onClick={() => isExtensionRuntime() ? void prepare() : void generate(false)} />}
            </div>
            {(link || waiting) && <p role="status" className="flex items-center gap-1 text-sm text-muted-foreground"><Hourglass className="size-4" />{t("telegram.tapStart")}</p>}
          </>
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2">
        <Check className="size-[18px] text-(--ok)" />
        <b>@{bot}</b>
        <IconButton tip="test" label={t("telegram.test")}
 icon={<Send />} onClick={() => void test()} />
        <IconButton tip="swap_bot" icon={<ArrowLeftRight />} onClick={() => onReplace ? onReplace() : setReplacing(true)} />
      </p>
      {state.telegram.cleanupWarning && <p role="status" className="text-sm text-muted-foreground">{state.telegram.cleanupWarning}</p>}
    </div>
  )
}
