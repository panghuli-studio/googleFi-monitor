"use client"

import { useEffect, useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { AlertTriangle, LogOut } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { IconButton } from "@/components/icon-tip"
import { LoginCard } from "@/components/login-card"

interface ServerAuth { authenticated: boolean; setupRequired: boolean }

const RETRY_SECONDS = 60

/** `null` means this server has no sign-in of its own. */
async function loadAuth(): Promise<ServerAuth | null> {
  const response = await fetch("/auth/status", { credentials: "same-origin", signal: AbortSignal.timeout(15_000) })
  if (response.status === 404) return null
  if (!response.ok) throw new Error("无法检查登录状态")
  return response.json()
}

export const useServerAuth = () => useSWR("/auth/status", loadAuth, { revalidateOnFocus: true, refreshInterval: 30_000 })

async function post(path: string, body: unknown) {
  const response = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) })
  const data = await response.json().catch(() => null) as { error?: string } | null
  return { status: response.status, ok: response.ok, error: data?.error }
}

export function ServerGate({ children }: { children: React.ReactNode }) {
  const { data, error, mutate } = useServerAuth()
  if (data === null || data?.authenticated) return children
  return <main className="flex min-h-dvh flex-col items-center justify-center p-4">
    <LoginCard>
      {error ? <><Notice>无法检查登录状态</Notice><Button variant="outline" size="lg" className="w-full" onClick={() => void mutate()}>重试</Button></>
        : !data ? <div role="status"><Skeleton className="h-24 w-full" /><span className="sr-only">正在检查登录状态</span></div>
        : data.setupRequired ? <SetupForm onDone={() => void mutate()} />
        : <SignInForm onDone={() => void mutate()} />}
    </LoginCard>
  </main>
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="lmsg"><AlertTriangle aria-hidden className="size-4" />{children}</p>
}

function TextField({ id, label, error, ...props }: React.ComponentProps<typeof Input> & { id: string; label: string; error?: string }) {
  return <Field data-invalid={Boolean(error) || undefined}>
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <Input id={id} name={id} className="h-10" required aria-invalid={Boolean(error) || undefined} aria-describedby={error ? `${id}-error` : undefined} {...props} />
    {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
  </Field>
}

function SetupForm({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ code?: string; password?: string; again?: string; form?: string }>({})
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const code = String(form.get("code")).trim()
    const password = String(form.get("password"))
    if (password.length < 10) return setErrors({ password: "密码至少 10 个字符" })
    if (password !== String(form.get("again"))) return setErrors({ again: "两次输入不一致" })
    setErrors({})
    setBusy(true)
    try {
      const done = await post("/auth/setup", { code, password })
      if (done.status === 403 && done.error?.startsWith("设置码")) return setErrors({ code: "设置码不正确" })
      if (!done.ok && done.status !== 409) return setErrors({ form: done.error ?? "设置失败" })
      if (done.ok) await post("/auth/login", { password })
      onDone()
    } catch { setErrors({ form: "无法连接服务" }) }
    finally { setBusy(false) }
  }
  return <form className="grid gap-3" noValidate onSubmit={(e) => void submit(e)}>
    <h2 className="font-semibold">设置管理员密码</h2>
    {errors.form && <Notice>{errors.form}</Notice>}
    <TextField id="code" label="设置码（见服务端日志）" autoComplete="off" spellCheck={false} error={errors.code} />
    <TextField id="password" label="密码（至少 10 个字符）" type="password" autoComplete="new-password" maxLength={128} error={errors.password} />
    <TextField id="again" label="再输一次" type="password" autoComplete="new-password" maxLength={128} error={errors.again} />
    <Button type="submit" size="lg" className="h-10 w-full" disabled={busy}>设置并登录</Button>
  </form>
}

function SignInForm({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [limited, setLimited] = useState(false)
  const [wrong, setWrong] = useState(false)
  const [notice, setNotice] = useState("")
  useEffect(() => {
    if (!limited) return
    const timer = setTimeout(() => setLimited(false), RETRY_SECONDS * 1000)
    return () => clearTimeout(timer)
  }, [limited])
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get("password"))
    if (!password) return
    setBusy(true)
    setWrong(false)
    setNotice("")
    try {
      const result = await post("/auth/login", { password })
      if (result.ok) return onDone()
      if (result.status === 429) setLimited(true)
      else if (result.status === 401) setWrong(true)
      else setNotice(result.error ?? "登录失败")
    } catch { setNotice("无法连接服务") }
    finally { setBusy(false) }
  }
  return <form className="grid gap-3" noValidate onSubmit={(e) => void submit(e)}>
    {limited && <p role="alert" className="lmsg warn"><AlertTriangle aria-hidden className="size-4" />尝试次数过多，请 1 分钟后再试</p>}
    {notice && <Notice>{notice}</Notice>}
    <TextField id="password" label="管理员密码" type="password" autoComplete="current-password" error={wrong ? "密码错误" : undefined} />
    <Button type="submit" size="lg" className="h-10 w-full" disabled={busy || limited}>登录</Button>
  </form>
}

export function ServerSignOut() {
  const { data } = useServerAuth()
  const [busy, setBusy] = useState(false)
  if (!data?.authenticated) return null
  const signOut = async () => {
    setBusy(true)
    try {
      if (!(await post("/api/auth/sign-out", {})).ok) throw new Error()
      location.reload()
    } catch { toast.error("退出失败，请重试") }
    finally { setBusy(false) }
  }
  return <IconButton tip="server_signout" size="icon" icon={<LogOut />} disabled={busy} onClick={() => void signOut()} />
}
