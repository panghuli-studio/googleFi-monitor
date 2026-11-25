"use client"

import { useState } from "react"
import { toast } from "sonner"
import { LogIn } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { TelegramTokenCard } from "@/components/telegram-token-card"
import { ApiError, fmtAgo, isExtensionRuntime, saveConfig, type AppState } from "@/lib/api"

function loginText(s: AppState) {
  if (!s.account.loginStored) return "尚未登录"
  if (s.incidents.some((i) => i.type === "login")) return "已失效，请重新登录"
  if (s.account.loginOk) return `有效${s.account.id ? "，账号已绑定" : "，尚未扫描卡片"}`
  return "已保存，尚未校验"
}

export function SettingsTab({ state, refresh, openLogin }: { state: AppState; refresh: () => void; openLogin: () => void }) {
  const [interval, setIntervalHours] = useState(String(state.intervalHours))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const saveSchedule = async () => {
    setBusy(true)
    try {
      await saveConfig(state, (cfg) => {
        cfg.intervalHours = Number(interval)
      })
      setErrors({})
      toast.success("已保存")
      refresh()
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields)
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{isExtensionRuntime() ? "Google Fi 账号" : "Google 登录"}</CardTitle>
          <CardDescription>
            当前状态：{loginText(state)}
            {state.lastSuccessAt ? `；最近成功采集 ${fmtAgo(state.lastSuccessAt, state.now)}` : ""}。失效时在这里重新登录。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={openLogin}>
            <LogIn /> {isExtensionRuntime() ? "连接 Google Fi" : "登录 Google"}
          </Button>
        </CardContent>
      </Card>

      <TelegramTokenCard state={state} refresh={refresh} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">采集</CardTitle>
          <CardDescription>Google Fi 网页数据本身约延迟一天，采集更频繁不会更及时，只会增加被风控的可能。超过 2 × 间隔仍没有成功采集，会判为过期并通知管理员。</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup className="max-w-md">
            <Field data-invalid={!!errors.intervalHours}>
              <FieldLabel htmlFor="iv">采集间隔（小时）</FieldLabel>
              <Input id="iv" type="number" min={1} value={interval} onChange={(e) => setIntervalHours(e.target.value)} />
              <FieldError>{errors.intervalHours}</FieldError>
            </Field>
            <Button className="w-fit" disabled={busy} onClick={saveSchedule}>
              保存
            </Button>
          </FieldGroup>
        </CardContent>
      </Card>
    </div>
  )
}
