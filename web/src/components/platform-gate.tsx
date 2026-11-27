"use client"

import { useRef, useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile"
import { ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { PlatformContext, type PlatformStatus } from "@/lib/platform"
import { Appearance } from "@/app/appearance"

async function loadStatus(): Promise<PlatformStatus | null> {
  const response = await fetch("/platform/status", { credentials: "same-origin", signal: AbortSignal.timeout(15_000) })
  if (response.status === 404) return null
  if (!response.ok) throw new Error("无法检查登录状态，请重试")
  return response.json()
}

export function PlatformGate({ children }: { children: React.ReactNode }) {
  const { data, error, mutate } = useSWR("/platform/status", loadStatus, { revalidateOnFocus: true, refreshInterval: 30_000 })
  if (data === null) return children
  if (data?.authenticated) return <PlatformContext.Provider value={data}>{children}</PlatformContext.Provider>
  return <main className="flex min-h-dvh flex-col items-center justify-center gap-6 p-4">
    <div className="absolute top-4 right-4"><Appearance /></div>
    <Card className="w-full max-w-sm">
      <CardHeader className="items-center justify-items-center gap-3 text-center"><span aria-hidden className="brand-icon">◉</span><h1 className="font-semibold">Google Fi Monitor</h1>{data && <p className="text-sm text-muted-foreground">{data.environment.label}</p>}</CardHeader>
      <CardContent>
        {error ? <div className="flex flex-col gap-3"><p role="alert" className="text-sm text-destructive">{error.message}</p><Button variant="outline" onClick={() => void mutate()}>重试</Button></div> : !data ? <div role="status"><Skeleton className="h-24 w-full" /><span className="sr-only">正在检查登录状态</span></div> : !data.configured ? <div className="flex flex-col items-center gap-3 text-center"><ShieldAlert aria-hidden className="size-6 text-muted-foreground" /><p role="status">托管平台尚未配置</p><p className="text-sm text-muted-foreground">管理员完成登录与人机验证配置后即可使用。</p></div> : <PlatformSignIn status={data} />}
      </CardContent>
    </Card>
  </main>
}

function PlatformSignIn({ status }: { status: PlatformStatus }) {
  const widget = useRef<TurnstileInstance>(null)
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(() => typeof window !== "undefined" && new URLSearchParams(location.search).has("auth") ? "登录未完成或没有访问权限，请重新验证后再试。" : "")
  const signIn = async () => {
    if (!token) return
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/api/auth/sign-in/social", { method: "POST", headers: { "content-type": "application/json", "x-captcha-response": token }, body: JSON.stringify({ provider: "google", callbackURL: "/", errorCallbackURL: "/?auth=error" }) })
      const data = await response.json()
      if (!response.ok || typeof data.url !== "string") throw new Error("无法登录，请重新验证后再试。")
      const target = new URL(data.url)
      if (target.origin !== "https://accounts.google.com") throw new Error("登录地址无效，请联系管理员。")
      location.assign(target.href)
    } catch (e) {
      setError(e instanceof Error ? e.message : "登录失败")
      setToken(null)
      widget.current?.reset()
      setBusy(false)
    }
  }
  return <div className="flex flex-col items-center gap-4">
    {status.turnstileSiteKey && <Turnstile ref={widget} siteKey={status.turnstileSiteKey} options={{ action: "platform-login", size: "flexible", theme: "auto" }} onSuccess={setToken} onExpire={() => setToken(null)} onError={() => { setToken(null); setError("人机验证失败，请重试。") }} />}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button className="w-full" disabled={!token || busy} aria-busy={busy} onClick={() => void signIn()}>{busy ? "正在登录…" : "使用 Google 登录"}</Button>
    <p className="text-center text-sm text-muted-foreground">仅向白名单内测用户开放</p>
  </div>
}

export function PlatformAccount() {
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
  return <div className="flex items-center gap-2 text-sm"><span className="hidden max-w-56 truncate text-muted-foreground sm:inline" title={status.user.email}>{status.user.email}</span><Button size="sm" variant="ghost" disabled={busy} onClick={() => void signOut()}>退出</Button></div>
}
