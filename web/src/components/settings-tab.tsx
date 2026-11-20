"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { Download, LogIn } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, ApiError, fmtAgo, fmtTime, saveConfig, type AppState } from "@/lib/api"

function loginText(s: AppState) {
  if (!s.account.loginStored) return "尚未登录"
  if (s.incidents.some((i) => i.type === "login")) return "已失效，请重新登录"
  if (s.account.loginOk) return `有效${s.account.id ? "，账号已绑定" : "，尚未扫描卡片"}`
  return "已保存，尚未校验"
}

export function SettingsTab({ state, refresh, openLogin }: { state: AppState; refresh: () => void; openLogin: () => void }) {
  const [token, setToken] = useState("")
  const [interval, setIntervalHours] = useState(String(state.intervalHours))
  const [timeout, setTimeoutMinutes] = useState(String(state.timeoutMinutes))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const { data: versions } = useSWR("/api/config/versions", (p: string) => api<{ id: number; createdAt: number; summary: string }[]>(p))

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

  const saveSchedule = async () => {
    setBusy(true)
    try {
      await saveConfig(state, (cfg) => {
        cfg.intervalHours = Number(interval)
        cfg.timeoutMinutes = Number(timeout)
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
          <CardTitle className="text-base">Google 登录</CardTitle>
          <CardDescription>
            当前状态：{loginText(state)}
            {state.lastSuccessAt ? `；最近成功采集 ${fmtAgo(state.lastSuccessAt, state.now)}` : ""}。失效时在这里重新登录。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={openLogin}>
            <LogIn /> 登录 Google
          </Button>
        </CardContent>
      </Card>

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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">采集</CardTitle>
          <CardDescription>Google Fi 网页数据本身约延迟一天，采集更频繁不会更及时，只会增加被风控的可能。</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup className="max-w-md">
            <Field data-invalid={!!errors.intervalHours}>
              <FieldLabel htmlFor="iv">采集间隔（小时）</FieldLabel>
              <Input id="iv" type="number" min={1} value={interval} onChange={(e) => setIntervalHours(e.target.value)} />
              <FieldError>{errors.intervalHours}</FieldError>
            </Field>
            <Field data-invalid={!!errors.timeoutMinutes}>
              <FieldLabel htmlFor="to">采集超时（分钟）</FieldLabel>
              <Input id="to" type="number" min={1} max={60} value={timeout} onChange={(e) => setTimeoutMinutes(e.target.value)} />
              <FieldDescription>超过 2 × 间隔 + 超时没有成功采集，判为过期并通知管理员。</FieldDescription>
              <FieldError>{errors.timeoutMinutes}</FieldError>
            </Field>
            <Button className="w-fit" disabled={busy} onClick={saveSchedule}>
              保存
            </Button>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">配置历史</CardTitle>
          <CardDescription>
            每次保存生成一个版本，事件记录引用触发时的版本。当前版本 {state.configVersion}。{" "}
            <a className="underline underline-offset-4" href="/api/config/export" download="googlefi-monitor-config.json">
              <Download className="inline size-3.5" /> 导出当前配置
            </a>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>版本</TableHead>
                <TableHead>时间</TableHead>
                <TableHead>修改内容</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions?.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="tabular-nums">{v.id}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{fmtTime(v.createdAt)}</TableCell>
                  <TableCell className="whitespace-normal">{v.summary}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
