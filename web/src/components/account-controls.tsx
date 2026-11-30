"use client"

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { useState, useRef } from "react"
import { toast } from "sonner"
import { Undo2, LogIn, Pencil, ScanFace, ShieldAlert, ShieldCheck, UserCheck, UserPlus, Trash2 } from "lucide-react"

import { IconButton, IconTip } from "@/components/icon-tip"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api, isExtensionRuntime, type AccountView, type AppState, type CardView } from "@/lib/api"
import { accountName, telegramIdOf } from "@/lib/usage-view"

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
      <IconButton tip="rename" label={`重命名 ${name}`} icon={<Pencil className="size-[18px]" />} className="text-muted-foreground opacity-60 hover:opacity-100 focus-visible:opacity-100" onClick={() => setOpen(true)} />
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
  if (bad) return <IconButton tip="login_bad" label={label} icon={<ShieldAlert className="size-[18px]" />} className={TONE.bad} onClick={relogin} />
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<IconButton tip={bad ? "login_bad" : "login_ok"} label={label} icon={bad ? <ShieldAlert className="size-[18px]" /> : <ShieldCheck className="size-[18px]" />} className={bad ? TONE.bad : TONE.ok} />} />
      <DropdownMenuContent align="start" className={MENU}>
        <DropdownMenuItem onClick={relogin}><LogIn /> 重新登录</DropdownMenuItem>
        {isExtensionRuntime() && (
          <DropdownMenuCheckboxItem checked={account.openLogin} onCheckedChange={(v) => void setFlag(account, "openLogin", v)}>失效时自动登录</DropdownMenuCheckboxItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Shows whether a card's `tg-<id or username>` name is already a contact (check) or still waits to be added (plus button). */
export function RecMark({ state, card, account, refresh }: { state: AppState; card: CardView; account: AccountView; refresh: () => void }) {
  const tg = telegramIdOf(card.displayName)
  if (!account.detectContacts || !tg) return null
  const recognized = <IconTip id="rec_ok" label="已识别，在联系人列表里" className="ml-2 text-(--ok)"><UserCheck className="size-[18px]" /></IconTip>
  // A main card's contact is the administrator. A typed username does not count: recognised only when verified or read from the card name.
  if (card.role === "main" && card.contact) {
    const owner = state.contacts.find((c) => c.key === card.contact)
    return owner?.telegramUsername === tg && owner.telegramSource !== "manual" ? recognized : null
  }
  if (card.contact) return recognized
  const label = `识别到 tg-${tg}，不在联系人列表，点击添加`
  const add = async () => {
    try {
      await api(`/api/accounts/${account.id}/link-contacts`, { method: "POST", body: { cardId: card.id } })
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  return <IconButton tip="rec_add" label={label} icon={<UserPlus className="size-[18px]" />} className="ml-1 align-middle" onClick={() => void add()} />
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
          <IconButton tip="restore" label={`恢复 ${c.name}`} icon={<Undo2 className="size-4" />} onClick={() => void restore(c.fiDeviceId)} />
        </span>
      ))}
    </p>
  )
}


export function AccountDelete({ account, name, refresh }: { account: AccountView; name: string; refresh: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null)
  const remove = async () => {
    try {
      await api(`/api/accounts/${account.id}`, { method: "DELETE" })
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<IconButton tip="acct_del" label={`删除账号 ${name}`} icon={<Trash2 className="size-[18px]" />} danger />} />
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle>删除 {name}？</AlertDialogTitle>
          <AlertDialogDescription>它的卡、用量历史和提醒记录会一起删除，不能恢复。联系人保留。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>取消</AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" onClick={() => void remove()}>删除账号</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function DetectContactsToggle({ account, refresh }: { account: AccountView; refresh: () => void }) {
  const setFlag = useFlag(refresh)
  const label = `识别联系人：${account.detectContacts ? "已开启" : "已关闭"}`
  return (
    <IconButton tip={account.detectContacts ? "rec_on" : "rec_off"} label={label} aria-pressed={account.detectContacts} icon={<ScanFace className="size-[18px]" />} className={account.detectContacts ? TONE.ok : TONE.off} onClick={() => void setFlag(account, "detectContacts", !account.detectContacts)} />
  )
}
