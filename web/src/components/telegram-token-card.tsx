"use client"

import { useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api, type AppState } from "@/lib/api"

export function TelegramTokenCard({ state, refresh }: { state: AppState; refresh: () => void }) {
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)

  const saveToken = async () => {
    setBusy(true)
    try {
      const r = await api<{ botUsername: string }>("/api/telegram/token", { method: "PUT", body: { token } })
      toast.success(`已保存，机器人 @${r.botUsername}`)
      setToken("")
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          Telegram 机器人
          {state.telegram.configured ? <Badge variant="secondary">@{state.telegram.botUsername}</Badge> : <Badge variant="outline">未配置</Badge>}
        </CardTitle>
        <CardDescription>
          token 只写不回显。{state.telegram.configured ? `已保存，末 4 位 ${state.telegram.last4}，可以替换。` : "向 @BotFather 创建机器人取得。"}
          {!state.telegram.configured && state.pendingNotifications > 0 && ` 有 ${state.pendingNotifications} 条通知在等待发送。`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup className="max-w-md">
          <Field>
            <FieldLabel htmlFor="tk">Bot token</FieldLabel>
            <Input
              id="tk"
              type="password"
              autoComplete="off"
              placeholder={state.telegram.configured ? `已保存 ••••${state.telegram.last4}` : "123456:ABC…"}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <FieldDescription>保存时调用 getMe 校验，显示机器人用户名。</FieldDescription>
          </Field>
          <Button className="w-fit" disabled={busy || !token.trim()} onClick={saveToken}>
            保存 token
          </Button>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}
