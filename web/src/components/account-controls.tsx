"use client"

import { useState } from "react"
import { toast } from "sonner"
import { ArrowLeftRight, Check, Pencil, RefreshCw, ScanFace, ShieldAlert, ShieldCheck, UserCheck, UserPlus, X } from "lucide-react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "cn"
import { api, isExtensionRuntime, type AccountView, type AppState, type CardView } from "@/lib/api"
import { accountName, telegramIdOf } from "@/lib/usage-view"

export const ICON_BTN = "inline-flex size-9 items-center justify-center rounded-full border border-transparent text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
const TONE = { ok: "bg-(--ok-bg) text-(--ok) hover:bg-(--ok-bg)", warn: "bg-(--warn-bg) text-(--warn) hover:bg-(--warn-bg)", off: "text-muted-foreground" }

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
        <h2 className="font-semibold">{accountName(state, account)}</h2>
        <button type="button" className={ICON_BTN} aria-label={`重命名 ${accountName(state, account)}`} title="重命名" onClick={() => { setValue(accountName(state, account)); setEditing(true) }}><Pencil className="size-[18px]" /></button>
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
  const label = bad ? "登录已失效，需要重新登录" : "已登录"
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className={cn(ICON_BTN, bad ? TONE.warn : TONE.ok)} aria-label={`${label}（登录失效时自动打开登录页：${account.openLogin ? "已开启" : "已关闭"}）`} title={label} />}>
        {bad ? <ShieldAlert className="size-[18px]" /> : <ShieldCheck className="size-[18px]" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onClick={relogin}><ShieldCheck /> 重新登录 Google Fi</DropdownMenuItem>
        {isExtensionRuntime() && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={account.openLogin ? "on" : "off"} onValueChange={(v) => void setFlag(account, "openLogin", v === "on")}>
              <DropdownMenuRadioItem value="off">登录失效时自动打开登录页：关闭</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="on">登录失效时自动打开登录页：开启</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ScanMenu({ account, refresh, rescan }: { account: AccountView; refresh: () => void; rescan: () => void }) {
  const setFlag = useFlag(refresh)
  const st = account.autoScan ? "自动扫描已开启" : "自动扫描已关闭"
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className={cn(ICON_BTN, account.autoScan ? TONE.ok : TONE.off)} aria-label={`自动扫描新卡：${st}`} title={`自动扫描新卡：${st}`} />}>
        <RefreshCw className="size-[18px]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={rescan}><RefreshCw /> 立即扫描卡片</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={account.autoScan ? "on" : "off"} onValueChange={(v) => void setFlag(account, "autoScan", v === "on")}>
          <DropdownMenuRadioItem value="off">自动扫描新卡：关闭</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="on">自动扫描新卡：开启（随流量更新间隔）</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Shows whether a card's `tg-<id 或用户名>` name is already a contact (check) or still waits to be added (plus button). */
export function RecMark({ state, card, account, refresh }: { state: AppState; card: CardView; account: AccountView; refresh: () => void }) {
  const tg = telegramIdOf(card.displayName)
  if (!account.detectContacts || !tg) return null
  const recognized = <span role="img" aria-label="已识别，在联系人列表里" title="已识别，在联系人列表里" className="ml-2 inline-flex text-(--ok)"><UserCheck className="size-[18px]" /></span>
  // 主卡联系人即管理员，不自动创建；只在联系人已验证的用户名与卡名一致时显示已识别
  if (card.role === "main") return state.contacts.find((c) => c.key === card.contact)?.telegramUsername === tg ? recognized : null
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
  const label = `从卡名识别联系人（名称 tg-{Telegram 用户名或 ID}）：${account.detectContacts ? "已开启" : "已关闭"}`
  return (
    <button type="button" className={cn(ICON_BTN, account.detectContacts ? TONE.ok : TONE.off)} aria-pressed={account.detectContacts} aria-label={label} title={label} onClick={() => void setFlag(account, "detectContacts", !account.detectContacts)}>
      <ScanFace className="size-[18px]" />
    </button>
  )
}
