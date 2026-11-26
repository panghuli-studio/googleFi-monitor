"use client"

import { useState } from "react"
import { toast } from "sonner"
import { ArrowLeftRight, Check, LogIn, Pencil, RefreshCw, ScanFace, ShieldAlert, ShieldCheck, UserCheck, UserPlus, X } from "lucide-react"

import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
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

export function AccountName({ state, account, refresh }: { state: AppState; account: AccountView; refresh: () => void }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState("")
  const save = async () => {
    try {
      await api(`/api/accounts/${account.id}`, { method: "PUT", body: { name: value } })
      setEditing(false)
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  if (!editing) {
    return (
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 truncate font-semibold" title={accountName(state, account)}>{accountName(state, account)}</h2>
        <button type="button" className={cn(ICON_BTN, "text-muted-foreground opacity-60 hover:opacity-100 focus-visible:opacity-100")} aria-label={`重命名 ${accountName(state, account)}`} title="重命名" onClick={() => { setValue(accountName(state, account)); setEditing(true) }}><Pencil className="size-[18px]" /></button>
      </div>
    )
  }
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <label className="sr-only" htmlFor={`an-${account.id}`}>账号名称</label>
      <input id={`an-${account.id}`} autoFocus maxLength={30} className="min-h-9 w-40 rounded-[14px] border bg-card px-3" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setEditing(false) }} />
      <button type="submit" className={ICON_BTN} aria-label="保存名称" title="保存"><Check className="size-[18px]" /></button>
      <button type="button" className={ICON_BTN} aria-label="取消" title="取消" onClick={() => setEditing(false)}><X className="size-[18px]" /></button>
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
