"use client"

import { useState } from "react"
import { Send } from "lucide-react"
import { toast } from "sonner"

import { IconTip } from "@/components/icon-tip"
import { TelegramStep } from "@/components/telegram-step"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { api, type AppState } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"


/**
 * The notification switch, bot chip and dialogs shared by the extension and the self-hosted web page.
 * The two differ only in how "on" is stored, so that is what the caller supplies.
 */
export function NotifySwitch({ state, refresh, telegramError, openRequest = 0, on, canManage, setEnabled }: {
  state: AppState
  refresh: () => void
  telegramError?: string | null
  /** Bumped by the caller to open the dialog from elsewhere. */
  openRequest?: number
  on: boolean
  canManage: boolean
  setEnabled: (enabled: boolean) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [dialog, setDialog] = useState<"on" | "off" | "settings" | null>(null)

  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const main = state.contacts.find((contact) => contact.isMain)
  const mainConnected = Boolean(main?.connected)
  // Adjusted during render rather than in an effect, as React recommends for "reset on prop change".
  const [handledRequest, setHandledRequest] = useState(0)
  if (openRequest !== handledRequest) {
    setHandledRequest(openRequest)
    if (openRequest) setDialog(state.telegram.configured ? "settings" : "on")
  }
  const close = () => {
    setDialog(null)
    setToken("")
  }
  const save = async () => {
    setBusy(true)
    try {
      if (dialog === "off") await setEnabled(false)
      else {
        if (token.trim()) await api("/api/telegram/token", { method: "PUT", body: { token: token.trim() } })
        await setEnabled(true)
      }
      close()
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  const test = () =>
    void api("/api/telegram/test", { method: "POST", body: { contactKey: main?.key } }).then(
      () => toast.success(t("contacts.testQueued")),
      (error) => toast.error(error instanceof Error ? error.message : String(error)),
    )
  return (
    <div className="flex items-center gap-2">
      <Label className="flex items-center gap-2 text-[0.8125rem] font-normal">
        <IconTip id={on ? "notify_on" : "notify_off"} label={t("notify.label")} render={<Switch checked={on} onCheckedChange={() => setDialog(on ? "off" : "on")} />} />
        {t("notify.label")}
      </Label>
      {on && (
        <IconTip
          id={telegramError ? "tg_error" : mainConnected ? "tg_ok" : "tg_pending"}
          label={null}
          render={
            <Button
              variant="ghost"
              size="sm"
              className={telegramError ? "bg-(--bad-bg) text-(--bad)" : mainConnected ? "bg-(--ok-bg) text-(--ok)" : "bg-(--warn-bg) text-(--warn)"}
              onClick={() => (mainConnected && !telegramError ? test() : setDialog("settings"))}
            />
          }
        >
          <Send className="size-4" />
          {state.telegram.botUsername ? `@${state.telegram.botUsername}` : t("notify.connectBot")}
        </IconTip>
      )}
      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) close() }}>
        <DialogContent showCloseButton={dialog === "settings"} className="rounded-[20px] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t(`notify.title.${dialog ?? "on"}`)}</DialogTitle>
            <DialogDescription className="sr-only">{t("notify.description")}</DialogDescription>
          </DialogHeader>
          {dialog === "off" ? (
            <>
              <p className="text-sm text-muted-foreground">{t("notify.offBody")}</p>
              <DialogFooter>
                <Button variant="outline" onClick={close}>{t("common.cancel")}</Button>
                <Button disabled={!canManage || busy} onClick={() => void save()}>{t("notify.turnOff")}</Button>
              </DialogFooter>
            </>
          ) : dialog === "settings" ? (
            <TelegramStep state={state} refresh={refresh} onReplace={() => setDialog("on")} />
          ) : (
            <>
              <Field>
                <FieldLabel htmlFor="bot-token">{t("telegram.token")}</FieldLabel>
                <Input id="bot-token" type="password" placeholder="123456:ABC…" spellCheck={false} autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
                <a className="text-sm text-primary underline" href="https://t.me/BotFather" target="_blank" rel="noreferrer">{t("notify.createInBotFather")} ↗</a>
              </Field>
              <p className="text-sm text-muted-foreground">{t("notify.cost")}</p>
              <DialogFooter>
                <Button variant="outline" onClick={close}>{t("common.cancel")}</Button>
                <Button disabled={!canManage || busy || (!token.trim() && !state.telegram.configured)} onClick={() => void save()}>{t("notify.turnOn")}</Button>

              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
