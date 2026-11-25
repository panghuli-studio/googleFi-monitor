"use client"

import { useState } from "react"
import { toast } from "sonner"
import { RotateCcw, UserPlus } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { api, fmtAgo, isExtensionRuntime, type AccountView, type AppState } from "@/lib/api"

type Flag = "autoScan" | "detectContacts" | "openLogin"

const SWITCHES: { key: Flag; label: string; extensionOnly?: boolean }[] = [
  { key: "autoScan", label: "自动扫描新卡" },
  { key: "detectContacts", label: "按卡名里的 tg-ID 识别联系人" },
  { key: "openLogin", label: "登录失效时自动打开登录页", extensionOnly: true },
]

function accountTitle(state: AppState, account: AccountView) {
  return state.cards.find((c) => c.accountId === account.id && c.role === "main")?.displayName ?? `账号 ${account.id.slice(-4)}`
}

export function AccountsTab({ state, refresh, addAccount }: { state: AppState; refresh: () => void; addAccount: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const setFlag = async (account: AccountView, key: Flag, value: boolean) => {
    setBusy(`${account.id}:${key}`)
    try {
      await api(`/api/accounts/${account.id}`, { method: "PUT", body: { [key]: value } })
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  const restore = async (fiDeviceId: string) => {
    setBusy(fiDeviceId)
    try {
      await api(`/api/ignored/${encodeURIComponent(fiDeviceId)}/restore`, { method: "POST" })
      toast.success("已恢复，下次采集会重新加入")
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {state.accounts.map((account) => (
        <Card key={account.id}>
          <CardHeader>
            <CardTitle className="text-base">{accountTitle(state, account)}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {account.loginOk === false ? "登录已失效" : account.loginOk ? "登录有效" : "尚未校验"} · 最近采集 {fmtAgo(account.lastSuccessAt, state.now)}
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {SWITCHES.filter((s) => !s.extensionOnly || isExtensionRuntime()).map((s) => (
              <div key={s.key} className="flex items-center justify-between gap-4">
                <Label htmlFor={`${account.id}-${s.key}`}>{s.label}</Label>
                <Switch
                  id={`${account.id}-${s.key}`}
                  checked={account[s.key]}
                  disabled={busy === `${account.id}:${s.key}`}
                  onCheckedChange={(v) => void setFlag(account, s.key, v)}
                />
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
      {state.accounts.length === 0 && <p className="text-sm text-muted-foreground">还没有账号。登录 Google 后会自动扫描并加入。</p>}
      <div>
        <Button variant="outline" onClick={addAccount} disabled={state.accounts.length >= 5}>
          <UserPlus /> 添加账号
        </Button>
      </div>

      {state.ignored.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">已忽略</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {state.ignored.map((c) => (
              <div key={c.fiDeviceId} className="flex items-center justify-between gap-4">
                <span className="text-sm">{c.name}</span>
                <Button variant="ghost" size="icon" aria-label={`恢复 ${c.name}`} disabled={busy === c.fiDeviceId} onClick={() => void restore(c.fiDeviceId)}>
                  <RotateCcw />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
