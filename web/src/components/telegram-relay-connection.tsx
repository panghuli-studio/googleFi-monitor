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

export function TelegramRelayPairing() {
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const generate = async () => {
    setBusy(true)
    try { setPairing(await api("/api/telegram/relay/pairing", { method: "POST" })) }
    catch (e) { toast.error(e instanceof Error ? e.message : "无法生成配对码") }
    finally { setBusy(false) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(pairing!.code); toast.success("配对码已复制") }
    catch { toast.error("无法复制，请手动选择配对码") }
  }
  return <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <h2 className="text-lg font-semibold">连接 Chrome 插件</h2>
    <p className="text-muted-foreground">让插件和网页版使用同一个机器人。配对码仅可使用一次，10 分钟内有效。</p>
    <Button type="button" variant="outline" className="w-fit" disabled={busy} onClick={() => void generate()}>{pairing ? "重新生成配对码" : "生成配对码"}</Button>
    {pairing && <div className="flex flex-col gap-3">
      <Label htmlFor="pairing-address">网页版地址</Label><Input id="pairing-address" readOnly value={typeof window === "undefined" ? "" : window.location.origin} />
      <Label htmlFor="pairing-code">配对码</Label><Input id="pairing-code" readOnly value={pairing.code} />
      <Button type="button" variant="outline" className="w-fit" onClick={() => void copy()}>复制配对码</Button>
    </div>}
  </section>
}
