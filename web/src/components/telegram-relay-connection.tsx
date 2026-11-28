"use client"

import { useState } from "react"
import { toast } from "sonner"
import { LoaderCircle, Plug, TriangleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, useAppState } from "@/lib/api"

export function TelegramRelayConnection({ refresh, initialUrl = "" }: { refresh: () => void; initialUrl?: string }) {
  const { data: state } = useAppState()
  const environment = state?.environment
  const [url, setUrl] = useState(initialUrl)
  const targetUrl = environment?.origin ?? url
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const connect = async () => {
    setBusy(true)
    setError("")
    try {
      const result = await api<{ cleanupWarning: string | null }>("/api/browser/relay", { method: "PUT", body: { url: targetUrl.trim(), code: code.trim() } })
      setCode("")
      if (result.cleanupWarning) toast.warning("新后台已连接，旧连接尚未撤销，请查看连接提示")
      else toast.success("已连接后台，请继续接通你的 Telegram")
      refresh()
    } catch (e) { setError(e instanceof Error ? e.message : "无法连接后台") }
    finally { setBusy(false) }
  }
  return <form className="flex max-w-lg flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void connect() }}>
    {environment && <p className="text-sm text-muted-foreground">{environment.label} · 请登录对应网站，在基本设置中生成配对码。</p>}
    <div className="flex flex-col gap-2"><Label htmlFor="relay-url">网页版地址</Label><Input id="relay-url" type="url" autoComplete="url" placeholder="https://" required readOnly={Boolean(environment)} value={targetUrl} onChange={(e) => setUrl(e.target.value)} /></div>
    <div className="flex flex-col gap-2"><Label htmlFor="relay-code">配对码</Label><Input id="relay-code" type="password" autoComplete="off" required value={code} onChange={(e) => setCode(e.target.value)} /></div>
    {error && <p role="alert" className="flex items-center gap-1 text-sm text-destructive"><TriangleAlert className="size-4 shrink-0" />{error}</p>}
    <Button type="submit" className="w-fit" disabled={busy || !code.trim() || !targetUrl.trim()} aria-busy={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Plug />}连接</Button>
  </form>
}
