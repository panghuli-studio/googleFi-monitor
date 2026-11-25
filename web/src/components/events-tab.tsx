"use client"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { fmtTime, useEvents, type AppState } from "@/lib/api"

const KIND: Record<string, { label: string; destructive?: boolean }> = {
  card_warning: { label: "提醒" },
  card_action: { label: "已达限额", destructive: true },
  incident_open: { label: "故障", destructive: true },
  incident_recover: { label: "恢复" },
}

function delivery(d: string | null) {
  if (!d) return "无需通知"
  const parts = d.split(",")
  const count = (s: string) => parts.filter((p) => p === s).length
  const out: string[] = []
  if (count("sent")) out.push(`已发送 ${count("sent")}`)
  if (count("pending")) out.push(`待发送 ${count("pending")}`)
  if (count("failed")) out.push(`失败 ${count("failed")}`)
  if (count("cancelled")) out.push(`已取消 ${count("cancelled")}`)
  return out.join("，")
}

export function EventsTab({ state }: { state: AppState }) {
  const { data } = useEvents()
  const cardName = (id: string | null) => (id ? (state.cards.find((c) => c.id === id)?.displayName ?? id) : "—")
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">事件</CardTitle>
        <CardDescription>告警、管理事件（登录失效、采集失败、未配置卡等）及其恢复。每条记录保存触发时的用量与配置版本。</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>时间</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>卡</TableHead>
              <TableHead className="hidden md:table-cell">详情</TableHead>
              <TableHead>通知</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  还没有事件
                </TableCell>
              </TableRow>
            )}
            {data?.map((e) => {
              const k = KIND[e.kind] ?? { label: e.kind }
              return (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{fmtTime(e.createdAt)}</TableCell>
                  <TableCell>
                    <Badge variant={k.destructive ? "destructive" : "secondary"}>{k.label}</Badge>
                  </TableCell>
                  <TableCell>{cardName(e.cardId)}</TableCell>
                  <TableCell className="hidden max-w-md whitespace-normal md:table-cell">
                    <div className="font-medium">{e.title}</div>
                    <div className="text-muted-foreground">{e.detail}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{delivery(e.deliveries)}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
