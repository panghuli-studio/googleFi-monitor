"use client"

import { useRef, useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile"
import { AlertTriangle, LogOut, RefreshCw, ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { IconButton, IconTip } from "@/components/icon-tip"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { PlatformContext, type PlatformStatus } from "@/lib/platform"
import { Appearance } from "@/app/appearance"

async function loadStatus(): Promise<PlatformStatus | null> {
  const response = await fetch("/platform/status", { credentials: "same-origin", signal: AbortSignal.timeout(15_000) })
  if (response.status === 404) return null
  if (!response.ok) throw new Error("无法检查登录状态，请重试")
  return response.json()
}

function EnvTag({ status }: { status: PlatformStatus }) {
  return status.environment.environment === "test" ? <IconTip id="hd_env" label={null} render={<span tabIndex={0} className="envtag" />}>{status.environment.label}</IconTip> : null
}

export function PlatformGate({ children }: { children: React.ReactNode }) {
  const { data, error, mutate } = useSWR("/platform/status", loadStatus, { revalidateOnFocus: true, refreshInterval: 30_000 })
  if (data === null) return children
  if (data?.authenticated) return <PlatformContext.Provider value={data}>{children}</PlatformContext.Provider>
  return <main className="flex min-h-dvh flex-col items-center justify-center gap-5 p-4">
    <div className="absolute top-4 right-4"><Appearance /></div>
    {error ? <LoginCard><p role="alert" className="lmsg">{error.message}</p><Button variant="outline" onClick={() => void mutate()}>重试</Button></LoginCard>
      : !data ? <LoginCard><div role="status"><Skeleton className="h-24 w-full" /><span className="sr-only">正在检查登录状态</span></div></LoginCard>
      : !data.configured ? <LoginCard status={data}><p role="status" className="lmsg warn"><ShieldAlert aria-hidden className="size-4" />托管平台尚未配置</p></LoginCard>
      : <PlatformSignIn status={data} />}
    <a className="inline-flex min-h-9 items-center text-sm text-muted-foreground hover:text-foreground [main:has([data-gate])_&]:hidden" href="/privacy">隐私政策</a>
  </main>
}

function LoginCard({ status, children }: { status?: PlatformStatus; children: React.ReactNode }) {
  return <Card className="w-full max-w-[420px] gap-0 py-8">
    <CardContent className="flex flex-col gap-5 px-6">
      <div className="flex flex-wrap items-center gap-4">
        <span aria-hidden className="brand-icon size-12 rounded-[14px] text-2xl">◉</span>
        <div className="grid min-w-0 flex-1 gap-0.5"><h1 className="text-lg font-semibold">Google Fi Monitor</h1><p className="text-sm text-muted-foreground">Google Fi 用量提醒</p></div>
        {status && <EnvTag status={status} />}
      </div>
      <div className="grid gap-3">{children}</div>
    </CardContent>
  </Card>
}

type LoginNotice = "denied" | "failed" | ""

function noticeFromUrl(): LoginNotice {
  if (typeof window === "undefined") return ""
  const params = new URLSearchParams(location.search)
  if (!params.has("auth")) return ""
  return params.get("error") === "access_denied" ? "denied" : "failed"
}

/** 从插件打开的确认页登录后要回到同一个请求，Google 往返会丢掉 # 部分。 */
const pairHash = () => (/^#\/pair\?id=[a-f0-9]{48}$/.test(location.hash) ? location.hash : "")

const NOTICE_TEXT: Record<Exclude<LoginNotice, "">, string> = {
  denied: "这个 Google 账号不在白名单里，请联系管理员添加",
  failed: "登录没有完成",
}

function PlatformSignIn({ status }: { status: PlatformStatus }) {
  const widget = useRef<TurnstileInstance>(null)
  const [verifying, setVerifying] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<LoginNotice>(noticeFromUrl)
  const [error, setError] = useState("")
  const fail = (message: string) => {
    setError(message)
    widget.current?.reset()
    setBusy(false)
  }
  const signIn = async (token: string) => {
    setBusy(true)
    try {
      const response = await fetch("/api/auth/sign-in/social", { method: "POST", headers: { "content-type": "application/json", "x-captcha-response": token }, body: JSON.stringify({ provider: "google", callbackURL: `/${pairHash()}`, errorCallbackURL: `/?auth=error${pairHash()}` }) })
      const data = await response.json()
      if (!response.ok || typeof data.url !== "string") throw new Error("无法登录，请重试")
      const target = new URL(data.url)
      if (target.origin !== "https://accounts.google.com") throw new Error("登录地址无效，请联系管理员")
      location.assign(target.href)
    } catch (e) { fail(e instanceof Error ? e.message : "登录失败") }
  }
  if (verifying) return <Card data-gate className="w-full max-w-[440px] gap-0 py-8">
    <CardContent className="flex flex-col items-center gap-4 px-6 text-center">
      <span aria-hidden className="brand-icon">◉</span>
      <h1 className="text-2xl font-semibold">安全验证</h1>
      {error && <p role="alert" className="lmsg w-full"><AlertTriangle aria-hidden className="size-4" /><span className="grow">{error}</span><IconButton tip="generic_refresh" label="重试" size="icon" icon={<RefreshCw />} onClick={() => { setError(""); widget.current?.reset() }} /></p>}
      {status.turnstileSiteKey && <Turnstile ref={widget} siteKey={status.turnstileSiteKey} options={{ action: "platform-login", size: "flexible", theme: "auto" }} onSuccess={(token) => void signIn(token)} onError={() => fail("验证没有通过")} />}
      {busy && <p role="status" className="text-sm text-muted-foreground">正在跳转到 Google…</p>}
      <EnvTag status={status} />
    </CardContent>
  </Card>
  const message = notice && NOTICE_TEXT[notice]
  const start = () => { setNotice(""); setError(""); setVerifying(true) }
  return <LoginCard status={status}>
    {message && <p role="alert" className="lmsg"><AlertTriangle aria-hidden className="size-4" />{message}</p>}
    {notice === "denied" ? <Button variant="outline" size="lg" className="h-10 w-full rounded-full" onClick={start}>换个账号</Button>
      : notice === "failed" ? <Button variant="outline" size="lg" className="h-10 w-full rounded-full" onClick={start}><RefreshCw data-icon="inline-start" />重试</Button>
      : <Button type="button" variant="outline" className="h-10 w-full gap-2.5 rounded-full border-[light-dark(#747775,#8e918f)] bg-[light-dark(#fff,#131314)] px-4 font-medium text-[light-dark(#1f1f1f,#e3e3e3)] hover:bg-[light-dark(#f2f2f2,#1e1f20)] hover:text-[light-dark(#1f1f1f,#e3e3e3)]" onClick={start}><img src="/google-g.svg" alt="" width={18} height={18} /><span>使用 Google 登录</span></Button>}
  </LoginCard>
}

export function PlatformAccount({ inAdmin, onNavigate }: { inAdmin: boolean; onNavigate: (id: string) => void }) {
  const { data: status } = useSWR<PlatformStatus>("/platform/status")
  const [busy, setBusy] = useState(false)
  if (!status?.user) return null
  const signOut = async () => {
    setBusy(true)
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
      if (!response.ok) throw new Error("退出失败，请重试")
      location.reload()
    } catch (e) { toast.error(e instanceof Error ? e.message : "退出失败") }
    finally { setBusy(false) }
  }
  const { email, admin } = status.user
  return <DropdownMenu>
    <DropdownMenuTrigger render={<IconButton tip="hd_account" label={`我的账号：${email}`} size="icon-lg" variant="outline" icon={<span aria-hidden className="font-semibold">{email[0].toUpperCase()}</span>} />} />
    <DropdownMenuContent align="end" className="w-auto min-w-48">
      <DropdownMenuLabel className="max-w-64 truncate">{email}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {admin && <DropdownMenuItem onClick={() => onNavigate(inAdmin ? "overview" : "admin")}>{inAdmin ? "返回用户空间" : "平台管理"}</DropdownMenuItem>}
      <DropdownMenuItem disabled={busy} onClick={() => void signOut()}><LogOut />退出登录</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}
