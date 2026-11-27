"use client"

import { useState } from "react"
import { toast } from "sonner"
import { ArrowLeftRight, LogIn, Pencil, RefreshCw, ScanFace, ShieldAlert, ShieldCheck, UserCheck, UserPlus } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { cn } from "cn"
import { api, isExtensionRuntime, type AccountView, type AppState, type CardView } from "@/lib/api"
import { accountName, telegramIdOf } from "@/lib/usage-view"

export const ICON_BTN = "inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-transparent text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
const MENU = "w-auto min-w-40 whitespace-nowrap"
const TONE ={ ok: "text-(--ok)", bad: "text-(--bad)", off: "text-muted-foreground" }

type Flag = "autoScan" | "detectContacts" | "openLogin"

function useFlag(refresh: () => void) {
  return async (account: AccountView, key: Flag, value: boolean) => {
    try {
      await api(`/api/accounts/${account.id}`, { method: "PUT", body: { [key]: value } })
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
}

const PLAN_ERROR = "套餐流量需为 1–10000 的整数"
const validPlan = (v: string) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 10000

export function AccountName({ state, account, refresh }: { state: AppState; account: AccountView; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const name = accountName(state, account)
  return (
    <div className="flex items-center gap-1">
      <h2 className="min-w-0 truncate font-semibold" title={name}>{name}</h2>
      <Button type="button" variant="ghost" size="icon-lg" className="rounded-full text-muted-foreground opacity-60 hover:opacity-100 focus-visible:opacity-100" aria-label={`重命名 ${name}`} title="重命名" onClick={() => setOpen(true)}>
        <Pencil className="size-[18px]" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <AccountForm account={account} name={name} onClose={() => setOpen(false)} refresh={refresh} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function AccountForm({ account, name, onClose, refresh }: { account: AccountView; name: string; onClose: () => void; refresh: () => void }) {
  const [value, setValue] = useState(name)
  const [plan, setPlan] = useState(account.planGb === null ? "" : String(account.planGb))
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const save = async () => {
    const trimmed = plan.trim()
    if (trimmed !== "" && !validPlan(trimmed)) {
      setError(PLAN_ERROR)
      return
    }
    setSaving(true)
    try {
      await api(`/api/accounts/${account.id}`, { method: "PUT", body: { ...(value !== name && { name: value }), planGb: trimmed === "" ? null : Number(trimmed) } })
      onClose()
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void save() }} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>编辑 {name}</DialogTitle>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`an-${account.id}`}>账号名称</FieldLabel>
          <Input id={`an-${account.id}`} maxLength={30} autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <Field data-invalid={!!error}>
          <FieldLabel htmlFor={`plan-${account.id}`}>套餐流量</FieldLabel>
          <div className="flex items-center gap-2">
            <Input id={`plan-${account.id}`} type="number" min={1} max={10000} step={1} inputMode="numeric" aria-invalid={!!error} aria-describedby={`plan-unit-${account.id}`} value={plan} onChange={(e) => { setPlan(e.target.value); setError("") }} />
            <span id={`plan-unit-${account.id}`} className="text-sm text-muted-foreground">GB</span>
          </div>
          <FieldError>{error}</FieldError>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>取消</Button>
        <Button type="submit" disabled={saving}>保存</Button>
      </DialogFooter>
    </form>
  )
}

export function LoginMenu({ account, refresh, relogin }: { account: AccountView; refresh: () => void; relogin: () => void }) {
  const setFlag = useFlag(refresh)
  const bad = account.loginOk === false
  const label = bad ? "登录已失效" : "已登录"
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger render={<button type="button" className={cn(ICON_BTN, bad ? TONE.bad : TONE.ok)} aria-label={label} title={open ? undefined : label} />}>
        {bad ? <ShieldAlert className="size-[18px]" /> : <ShieldCheck className="size-[18px]" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={MENU}>
        <DropdownMenuItem onClick={relogin}><LogIn /> 重新登录</DropdownMenuItem>
        {isExtensionRuntime() && (
          <DropdownMenuCheckboxItem checked={account.openLogin} onCheckedChange={(v) => void setFlag(account, "openLogin", v)}>失效时自动登录</DropdownMenuCheckboxItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ScanMenu({ account, refresh, rescan }: { account: AccountView; refresh: () => void; rescan: () => void }) {
  const setFlag = useFlag(refresh)
  const st = `自动扫描：${account.autoScan ? "已开启" : "已关闭"}`
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger render={<button type="button" className={cn(ICON_BTN, account.autoScan ? TONE.ok : TONE.off)} aria-label={st} title={open ? undefined : st} />}>
        <RefreshCw className="size-[18px]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={MENU}>
        <DropdownMenuItem onClick={rescan}><RefreshCw /> 立即扫描</DropdownMenuItem>
        <DropdownMenuCheckboxItem checked={account.autoScan} onCheckedChange={(v) => void setFlag(account, "autoScan", v)}>自动扫描</DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Shows whether a card's `tg-<id 或用户名>` name is already a contact (check) or still waits to be added (plus button). */
export function RecMark({ state, card, account, refresh }: { state: AppState; card: CardView; account: AccountView; refresh: () => void }) {
  const tg = telegramIdOf(card.displayName)
  if (!account.detectContacts || !tg) return null
  const recognized = <span role="img" aria-label="已识别，在联系人列表里" title="已识别，在联系人列表里" className="ml-2 inline-flex text-(--ok)"><UserCheck className="size-[18px]" /></span>
  // 主卡联系人即管理员，不自动创建；手填的用户名不算数，只在来源为 verified 或 name 且与卡名一致时显示已识别
  if (card.role === "main") {
    const owner = state.contacts.find((c) => c.key === card.contact)
    return owner?.telegramUsername === tg && owner.telegramSource !== "manual" ? recognized : null
  }
  if (card.contact) return recognized
  const label = `识别到 tg-${tg}，不在联系人列表，点击添加`
  const add = async () => {
    try {
      await api(`/api/accounts/${account.id}/link-contacts`, { method: "POST" })
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  return <button type="button" className={cn(ICON_BTN, "ml-1 align-middle")} aria-label={label} title={label} onClick={() => void add()}><UserPlus className="size-[18px]" /></button>
}


export function IgnoredList({ state, refresh }: { state: AppState; refresh: () => void }) {
  if (state.ignored.length === 0) return null
  const restore = async (fiDeviceId: string) => {
    try {
      await api(`/api/ignored/${encodeURIComponent(fiDeviceId)}/restore`, { method: "POST" })
      toast.success("已恢复，下次采集会重新加入")
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-[0.8125rem] text-muted-foreground">
      已删除 {state.ignored.length} 张：
      {state.ignored.map((c) => (
        <span key={c.fiDeviceId} className="inline-flex items-center gap-1">
          {c.name}
          <button type="button" className={ICON_BTN} aria-label={`恢复 ${c.name}`} title="恢复" onClick={() => void restore(c.fiDeviceId)}><ArrowLeftRight className="size-4" /></button>
        </span>
      ))}
    </p>
  )
}


export function DetectContactsToggle({ account, refresh }: { account: AccountView; refresh: () => void }) {
  const setFlag = useFlag(refresh)
  const label = `识别联系人：${account.detectContacts ? "已开启" : "已关闭"}`
  return (
    <button type="button" className={cn(ICON_BTN, account.detectContacts ? TONE.ok : TONE.off)} aria-pressed={account.detectContacts} aria-label={label} title={label} onClick={() => void setFlag(account, "detectContacts", !account.detectContacts)}>
      <ScanFace className="size-[18px]" />
    </button>
  )
}
