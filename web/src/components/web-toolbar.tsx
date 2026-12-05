"use client"

import { useState, useSyncExternalStore } from "react"
import { Capacitor } from "@capacitor/core"
import useSWR from "swr"
import { Copy, Plus, Server, Unplug } from "lucide-react"
import { toast } from "sonner"

import { IconButton, IconTip } from "@/components/icon-tip"
import { NotifySwitch } from "@/components/notify-switch"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { api, type AppState } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"

interface RelayClient { id: string; name: string; lastSyncedAt: number | null }

/** Same controls as the extension's overview toolbar; here "hosting" means this server serves connected extensions. */
export function WebToolbar({ state, refresh, botRequest, addAccount }: { state: AppState; refresh: () => void; botRequest: number; addAccount: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <HostingControl />
        <NotifySwitch
          state={state}
          refresh={refresh}
          telegramError={state.telegram.error}
          openRequest={botRequest}
          on={state.telegram.notify && state.telegram.configured}
          canManage
          setEnabled={(enabled) => api("/api/notify", { method: "PUT", body: { enabled } })}
        />
      </div>
      <Button variant="outline" className="h-10 rounded-[14px] px-4 text-[0.9375rem]" disabled={state.accounts.length >= 5} onClick={addAccount}>
        <Plus />
        {t("toolbar.addAccount")}
      </Button>
    </div>
  )
}

const subscribePlatform = () => () => {}

function HostingControl() {
  const { t } = useTranslation()
  const platform = useSyncExternalStore(subscribePlatform, () => Capacitor.getPlatform(), () => null)
  if (platform === "web") return <HostSwitch />
  return <Badge variant="secondary" role="status"><Server aria-hidden />{t("hosting.mobileStatus")}</Badge>
}

function HostSwitch() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // A plugin is approved on another page or tab, so keep checking while this one is waiting for it.
  const { data, mutate } = useSWR("/api/hosting", (path: string) => api<{ enabled: boolean }>(path), { refreshInterval: open ? 3000 : 0 })
  const on = Boolean(data?.enabled)
  const clients = useSWR(open && on ? "/api/telegram/relay/clients" : null, (path: string) => api<RelayClient[]>(path))
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try { await work() }
    catch (error) { toast.error(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const turnOff = () => run(async () => {
    await api("/api/hosting", { method: "PUT", body: { enabled: false } })
    await mutate()
    setOpen(false)
  })
  const unpair = (id: string) => run(async () => {
    await api(`/api/telegram/relay/clients/${encodeURIComponent(id)}`, { method: "DELETE" })
    await clients.mutate()
  })
  const address = typeof location === "undefined" ? "" : location.origin
  return (
    <>
      <Label className="flex items-center gap-2 text-[0.8125rem] font-normal">
        <IconTip id={on ? "host_sw_on" : "host_sw_off"} label={t("hosting.label")} render={<Switch checked={on} onCheckedChange={() => setOpen(true)} />} />
        {t("hosting.label")}
      </Label>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="rounded-[20px] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{on ? t("hosting.offTitle") : t("hosting.onTitle")}</DialogTitle>
            <DialogDescription>{on ? t("hosting.webOffBody") : t("hosting.webOnBody")}</DialogDescription>
          </DialogHeader>
          {on ? (
            <ul className="m-0 list-none p-0">
              {(clients.data ?? []).map((client) => (
                <li key={client.id} className="flex items-center justify-between gap-3 py-1">
                  <span>{client.name}</span>
                  <IconButton tip="hd_ext_unpair" label={t("hosting.unpair", { name: client.name })} icon={<Unplug />} disabled={busy} onClick={() => void unpair(client.id)} />
                </li>
              ))}
            </ul>
          ) : (
            <Field>
              <FieldLabel htmlFor="server-address">{t("hosting.address")}</FieldLabel>
              <div className="flex gap-2">
                <Input id="server-address" readOnly value={address} onFocus={(e) => e.target.select()} />
                <IconButton tip="copy" label={t("hosting.copyAddress")} variant="outline" icon={<Copy />} onClick={() => void run(async () => { await navigator.clipboard.writeText(address); toast.success(t("common.copied")) })} />
              </div>
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{on ? t("common.cancel") : t("common.close")}</Button>
            {on && <Button disabled={busy} onClick={() => void turnOff()}>{t("hosting.turnOff")}</Button>}

          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
