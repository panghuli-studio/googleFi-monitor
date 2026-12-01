"use client"

import { useState } from "react"
import useSWR from "swr"
import { Copy, Plus, Unplug } from "lucide-react"
import { toast } from "sonner"

import { IconButton, IconTip } from "@/components/icon-tip"
import { NotifySwitch } from "@/components/notify-switch"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { api, type AppState } from "@/lib/api"

interface RelayClient { id: string; name: string; lastSyncedAt: number | null }

/** Same controls as the extension's overview toolbar; here "hosting" means this server serves connected extensions. */
export function WebToolbar({ state, refresh, addAccount }: { state: AppState; refresh: () => void; addAccount: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <HostSwitch />
        <NotifySwitch
          state={state}
          refresh={refresh}
          telegramError={state.telegram.error}
          on={state.telegram.notify && state.telegram.configured}
          canManage
          setEnabled={(enabled) => api("/api/notify", { method: "PUT", body: { enabled } })}
        />
      </div>
      <Button variant="outline" className="h-10 rounded-[14px] px-4 text-[0.9375rem]" disabled={state.accounts.length >= 5} onClick={addAccount}>
        <Plus />
        添加 Fi 账号
      </Button>
    </div>
  )
}

function HostSwitch() {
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
        <IconTip id={on ? "host_sw_on" : "host_sw_off"} label="托管" render={<Switch checked={on} onCheckedChange={() => setOpen(true)} />} />
        托管
      </Label>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="rounded-[20px] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{on ? "关闭托管？" : "开启托管"}</DialogTitle>
            <DialogDescription>{on ? "已连接的插件会停在最后一次的数据。" : "在插件里打开「托管」，填这台服务器的地址，再回到这里确认。"}</DialogDescription>
          </DialogHeader>
          {on ? (
            <ul className="m-0 list-none p-0">
              {(clients.data ?? []).map((client) => (
                <li key={client.id} className="flex items-center justify-between gap-3 py-1">
                  <span>{client.name}</span>
                  <IconButton tip="hd_ext_unpair" label={`断开连接 ${client.name}`} icon={<Unplug />} disabled={busy} onClick={() => void unpair(client.id)} />
                </li>
              ))}
            </ul>
          ) : (
            <Field>
              <FieldLabel htmlFor="server-address">服务器地址</FieldLabel>
              <div className="flex gap-2">
                <Input id="server-address" readOnly value={address} onFocus={(e) => e.target.select()} />
                <IconButton tip="copy" label="复制地址" variant="outline" icon={<Copy />} onClick={() => void run(async () => { await navigator.clipboard.writeText(address); toast.success("已复制") })} />
              </div>
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{on ? "取消" : "关闭"}</Button>
            {on && <Button disabled={busy} onClick={() => void turnOff()}>关闭托管</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
