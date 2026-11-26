"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Bell, Check, ChevronDown, ClipboardPaste, Gauge, RefreshCw, ScanFace, Send, ShieldAlert, ShieldCheck, Pencil, Plug, Trash2, Unplug, X, User, UserCheck, UserPlus, Plus, ArrowLeftRight } from "lucide-react"

import { TelegramRelayConnection } from "@/components/telegram-relay-connection"
import { Button } from "@/components/ui/button"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { CardName } from "@/components/card-name"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "cn"
import { api, ApiError, isExtensionRuntime, saveConfig, type AccountView, type AppState, type CardView, type Invite } from "@/lib/api"
import { removeCard } from "@/lib/card-actions"
import { accountCards, accountName, setupDone, setupSteps, telegramIdOf } from "@/lib/usage-view"

const ICON_BTN = "inline-flex size-9 items-center justify-center rounded-full border border-transparent text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
const TONE = { ok: "bg-(--ok-bg) text-(--ok) hover:bg-(--ok-bg)", warn: "bg-(--warn-bg) text-(--warn) hover:bg-(--warn-bg)", off: "text-muted-foreground" }
const BTN = "inline-flex min-h-10 items-center justify-center gap-2 rounded-[14px] border px-4 font-medium hover:bg-secondary"
const BTN_PRIMARY = "inline-flex min-h-10 items-center justify-center gap-2 rounded-[14px] border border-primary bg-primary px-4 font-medium text-primary-foreground hover:brightness-110 disabled:opacity-50"
const FIELD = "min-h-8 rounded-lg border bg-card px-2 tabular-nums"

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

export function AccountsTab({ state, refresh, addAccount, collect, hideAdd }: { state: AppState; refresh: () => void; addAccount: () => void; collect: () => void; hideAdd?: boolean }) {
  const running = setupDone(state)
  return running ? <Running state={state} refresh={refresh} addAccount={addAccount} collect={collect} hideAdd={hideAdd} /> : <Checklist state={state} refresh={refresh} addAccount={addAccount} collect={collect} />
}

function AccountName({ state, account, refresh }: { state: AppState; account: AccountView; refresh: () => void }) {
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
      <span className="flex items-center gap-1">
        <b>{accountName(state, account)}</b>
        <button type="button" className={ICON_BTN} aria-label={`重命名 ${accountName(state, account)}`} title="重命名" onClick={() => { setValue(accountName(state, account)); setEditing(true) }}><Pencil className="size-[18px]" /></button>
      </span>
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

/* ---------- 账号块 ---------- */

function LoginMenu({ account, refresh, relogin }: { account: AccountView; refresh: () => void; relogin: () => void }) {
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

function ScanMenu({ account, refresh, rescan }: { account: AccountView; refresh: () => void; rescan: () => void }) {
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
function RecMark({ card, account, refresh }: { card: CardView; account: AccountView; refresh: () => void }) {
  const tg = telegramIdOf(card.displayName)
  if (!account.detectContacts || card.role === "main" || !tg) return null
  if (card.contact) return <span role="img" aria-label="已识别，在联系人列表里" title="已识别，在联系人列表里" className="ml-2 inline-flex text-(--ok)"><UserCheck className="size-[18px]" /></span>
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

function ConnectionStatus({ card, refresh }: { card: CardView; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const cancel = useRef<HTMLButtonElement>(null)
  const submitting = useRef(false)
  const disconnect = async () => {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError("")
    try {
      const result = await api<{ ok: boolean }>(`/api/cards/${card.id}/disconnect`, { method: "POST" })
      if (!result.ok) throw new Error("断开请求未获确认，请重新检查连接状态")
      setOpen(false)
      toast.success("已提交断开请求")
      refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  if (card.disconnected) return <span role="img" aria-label={`${card.displayName} 已断开`} title="已断开" className="inline-flex size-9 items-center justify-center text-muted-foreground"><Unplug className="size-[18px]" /></span>
  if (card.role === "main") return <span role="img" aria-label="主卡已连接（不可断开）" title="主卡已连接，不可在此断开" className="inline-flex size-9 items-center justify-center text-(--ok)"><Plug className="size-[18px]" /></span>
  return (
    <AlertDialog open={open} onOpenChange={(value) => { if (!busy) { setOpen(value); if (value) setError("") } }}>
      <AlertDialogTrigger render={<button type="button" className={cn(ICON_BTN, "text-(--ok) hover:bg-(--bad-bg) hover:text-(--bad)")} aria-label={`断开 ${card.displayName}`} title="已连接，点击断开" />}><Plug className="size-[18px]" /></AlertDialogTrigger>
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle>断开 {card.displayName}？</AlertDialogTitle>
          <AlertDialogDescription>断开后，这张副卡将无法使用 Google Fi 移动数据。请确认这是你要停用的卡。</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel} disabled={busy}>取消</AlertDialogCancel>
          <AlertDialogAction type="button" variant="destructive" disabled={busy} onClick={() => void disconnect()}>{busy ? "正在断开…" : "确认断开"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function CardTable({ state, account, refresh }: { state: AppState; account: AccountView; refresh: () => void }) {
  const cards = accountCards(state, account)
  const [draft, setDraft] = useState<Record<string, { limit: string; warn: string; auto: boolean; contact: string | null }>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const value = (c: CardView) => draft[c.id] ?? { limit: String(c.limitGb), warn: String(c.warningPercent), auto: c.autoDisconnect, contact: c.contact }
  const patch = (c: CardView, p: Partial<ReturnType<typeof value>>) => setDraft((d) => ({ ...d, [c.id]: { ...value(c), ...p } }))
  const dirty = Object.keys(draft).length > 0

  const save = async (input: HTMLInputElement | null) => {
    if (submitting.current || !dirty) return
    submitting.current = true
    setBusy(true)
    try {
      await saveConfig(state, (cfg) => {
        for (const card of cfg.cards) {
          const v = draft[card.id]
          if (!v) continue
          card.limitGb = v.limit.trim() === "" ? Number.NaN : Number(v.limit)
          card.warningPercent = Number(v.warn)
          card.autoDisconnect = v.auto
          card.contact = v.contact
        }
      })
      setDraft({})
      setErrors({})
      toast.success("已保存")
      refresh()
      input?.blur()
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields)
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const th = "px-3 py-2 text-left text-[0.8125rem] font-medium text-muted-foreground"
  return (
    <form noValidate className="overflow-x-auto" onSubmit={(e) => {
      e.preventDefault()
      const active = e.currentTarget.ownerDocument.activeElement
      void save(active instanceof HTMLInputElement ? active : null)
    }} onKeyDown={(e) => { if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault() }}>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b">
            <th className={cn(th, "min-w-[190px]")}><span className="sr-only">卡</span></th>
            <th className={th}><span className="inline-flex items-center gap-1" title="限额（GB）"><Gauge className="size-4" />GB<span className="sr-only">限额（GB）</span></span></th>
            <th className={th}><span className="inline-flex items-center gap-1" title="提醒（%）"><Bell className="size-4" />%<span className="sr-only">提醒（%）</span></span></th>
            <th className={cn(th, "text-center")}><span title="连接状态"><Plug className="mx-auto size-4" /><span className="sr-only">连接状态</span></span></th>
            {state.telegram.enabled && <th className={th}><span title="联系人"><User className="size-4" /><span className="sr-only">联系人</span></span></th>}
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => {
            const v = value(c)
            const idx = state.cards.findIndex((x) => x.id === c.id)
            const err = (f: string) => errors[`cards.${idx}.${f}`]
            return (
              <tr key={c.id} className="border-b last:border-b-0">
                <td className="whitespace-nowrap p-3 font-semibold"><CardName card={c} index={idx} /><RecMark card={c} account={account} refresh={refresh} /></td>
                <td className="p-3"><input className={cn(FIELD, "w-[72px]")} type="number" min={1} value={v.limit} readOnly={busy} aria-label={`${c.displayName} 限额（GB）`} aria-invalid={!!err("limitGb")} onChange={(e) => patch(c, { limit: e.target.value })} /></td>
                <td className="p-3"><input className={cn(FIELD, "w-16")} type="number" min={1} max={100} value={v.warn} readOnly={busy} aria-label={`${c.displayName} 提醒（%）`} aria-invalid={!!err("warningPercent")} onChange={(e) => patch(c, { warn: e.target.value })} /></td>
                <td className="p-3 text-center">
                  <ConnectionStatus card={c} refresh={refresh} />
                </td>
                {state.telegram.enabled && (
                  <td className="p-3">
                    {c.role === "main" ? (
                      <span>{state.contacts.find((x) => x.key === c.contact)?.name ?? "我"}</span>
                    ) : (
                      <select className={cn(FIELD, "max-w-[11rem]")} value={v.contact ?? ""} aria-label={`${c.displayName} 联系人`} aria-invalid={!!err("contact")} onChange={(e) => patch(c, { contact: e.target.value || null })}>
                        <option value="">未设置联系人</option>
                        {state.contacts.filter((x) => !x.isMain).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
                      </select>
                    )}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      <button type="submit" className="mt-3 inline-flex size-9 items-center justify-center rounded-full border border-primary bg-primary text-primary-foreground hover:brightness-110 disabled:opacity-50" aria-label="保存" title="保存" disabled={busy || !dirty}>
        <Check className="size-[18px]" />
      </button>
    </form>
  )
}

function Running({ state, refresh, addAccount, collect, hideAdd }: { state: AppState; refresh: () => void; addAccount: () => void; collect: () => void; hideAdd?: boolean }) {
  const setFlag = useFlag(refresh)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <div className="flex flex-col gap-6">
      {!hideAdd && <div className="flex items-center justify-end">
        <button type="button" className="inline-flex size-9 items-center justify-center rounded-full border hover:bg-secondary disabled:opacity-50" aria-label="添加另一个 Fi 账号" title="添加另一个 Fi 账号" disabled={state.accounts.length >= 5} onClick={addAccount}>
          <Plus className="size-[18px]" />
        </button>
      </div>}
      <section className="flex flex-col rounded-[20px] bg-card p-6" aria-label="账号管理">
        {state.accounts.map((account, i) => {
          const cards = accountCards(state, account)
          const isOpen = open.has(account.id)
          return (
            <div key={account.id} className={cn("flex flex-col gap-2 py-3", i > 0 && "border-t")}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span aria-hidden style={{ color: `var(--acct-${(i % 5) + 1})` }}>●</span>
                  <AccountName state={state} account={account} refresh={refresh} />
                </div>
                <div className="flex items-center gap-1">
                  <LoginMenu account={account} refresh={refresh} relogin={addAccount} />
                  <button
                    type="button"
                    className={cn(ICON_BTN, account.detectContacts ? TONE.ok : TONE.off)}
                    aria-pressed={account.detectContacts}
                    aria-label={`从卡名识别联系人（名称 tg-{Telegram 用户名或 ID}）：${account.detectContacts ? "已开启" : "已关闭"}`}
                    title={`从卡名识别联系人（名称 tg-{Telegram 用户名或 ID}）：${account.detectContacts ? "已开启" : "已关闭"}`}
                    onClick={() => void setFlag(account, "detectContacts", !account.detectContacts)}
                  >
                    <ScanFace className="size-[18px]" />
                  </button>
                  <ScanMenu account={account} refresh={refresh} rescan={collect} />
                </div>
              </div>
              <button type="button" className="flex min-h-10 items-center justify-between rounded-[14px] border px-3 font-medium hover:bg-secondary" aria-expanded={isOpen} onClick={() => toggle(account.id)}>
                <span>{cards.length} 张卡</span>
                <ChevronDown className={cn("size-[18px] text-muted-foreground transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && <CardTable state={state} account={account} refresh={refresh} />}
            </div>
          )
        })}
      </section>
      <IgnoredList state={state} refresh={refresh} />
    </div>
  )
}

function IgnoredList({ state, refresh }: { state: AppState; refresh: () => void }) {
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

/* ---------- 开始使用 ---------- */

function Step({ n, title, done, active, children }: { n: number; title: string; done: boolean; active: boolean; children: React.ReactNode }) {
  const locked = !done && !active
  return (
    <li className="grid grid-cols-[32px_minmax(0,1fr)] gap-4 border-t py-4 first:border-t-0" aria-current={active ? "step" : undefined}>
      <span aria-hidden className={cn("grid size-8 place-items-center rounded-full font-semibold", done ? "bg-(--ok-bg) text-(--ok)" : active ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground")}>{done ? "✓" : n}</span>
      <div className={cn("flex flex-col gap-3", locked && "opacity-60")}>
        <h3 className="font-semibold">{title}</h3>
        {!locked && children}
      </div>
    </li>
  )
}

function Checklist({ state, refresh, addAccount, collect }: { state: AppState; refresh: () => void; addAccount: () => void; collect: () => void }) {
  const steps = setupSteps(state)
  const firstOpen = steps.findIndex((s) => !s)
  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6" aria-labelledby="start">
      <div className="flex items-center justify-between">
        <h2 id="start" className="text-lg font-semibold">开始使用</h2>
        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[0.8125rem] text-muted-foreground">{steps.filter(Boolean).length} / {state.telegram.enabled ? 3 : 2}</span>
      </div>
      <ol className="m-0 flex list-none flex-col p-0">
        <Step n={1} title="连接 Google Fi" done={steps[0]} active={firstOpen === 0}>
          {steps[0] ? (
            state.accounts.map((a) => (
              <div key={a.id} className="flex items-center justify-between py-2">
                <AccountName state={state} account={a} refresh={refresh} />
                <LoginMenu account={a} refresh={refresh} relogin={addAccount} />
              </div>
            ))
          ) : (
            <button type="button" className={cn(BTN_PRIMARY, "w-fit")} onClick={addAccount}>前往 Google Fi 登录 ↗</button>
          )}
        </Step>
        <Step n={2} title="监控的卡" done={steps[1]} active={firstOpen === 1}>
          <p className="flex items-center gap-2 text-muted-foreground">
            已加入 {state.cards.length} 张卡
            <button type="button" className={ICON_BTN} aria-label="重新扫描" title="重新扫描" onClick={collect}><RefreshCw className="size-[18px]" /></button>
          </p>
          {state.accounts.map((a) => (
            <div key={a.id} className="flex flex-col rounded-[14px] border" role="group" aria-label={accountName(state, a)}>
              {state.accounts.length > 1 && <div className="px-4 py-2 text-[0.8125rem] text-muted-foreground">{accountName(state, a)}</div>}
              {accountCards(state, a).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 border-t px-4 py-3 first:border-t-0">
                  <b><CardName card={c} index={state.cards.indexOf(c)} /></b>
                  <button type="button" className={cn(ICON_BTN, "hover:bg-(--bad-bg) hover:text-(--bad)")} aria-label={`删除 ${c.displayName}`} title="删除" onClick={() => void removeCard(state, c, refresh)}><Trash2 className="size-[18px]" /></button>
                </div>
              ))}
            </div>
          ))}
          <IgnoredList state={state} refresh={refresh} />
        </Step>
        {state.telegram.enabled && (
          <Step n={3} title="连接我的 Telegram" done={steps[2]} active={firstOpen === 2}>
            <TelegramStep state={state} refresh={refresh} />
          </Step>
        )}
      </ol>
    </section>
  )
}

function TelegramStep({ state, refresh }: { state: AppState; refresh: () => void }) {
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const bot = state.telegram.botUsername
  const main = state.contacts.find((c) => c.isMain)
  const waiting = state.telegram.configured && !main?.connected && Boolean(main?.invitePending)

  // The extension polls Telegram on an alarm; while the user is pressing Start, poll right away instead of waiting for it.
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
        <p className="text-muted-foreground">机器人 @{bot} 已就绪</p>
        {state.telegram.error && <p role="alert" className="text-sm text-destructive">{state.telegram.error}</p>}
        {state.telegram.cleanupWarning && <p role="status" className="text-sm text-muted-foreground">{state.telegram.cleanupWarning}</p>}
        {main?.invitePending ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-muted-foreground">等待 Telegram 接通，收到确认后这里会自动更新。</p>
            <Button type="button" variant="outline" className="w-fit" onClick={() => void connect()}>重新打开连接</Button>
          </div>
        ) : (
          <button type="button" className={cn(BTN_PRIMARY, "w-fit")} onClick={() => void connect()}>在 Telegram 里连接 ↗</button>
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
