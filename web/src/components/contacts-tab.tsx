"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Search, Send, Trash2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, saveConfig, type AppState } from "@/lib/api"

interface ChatCandidate {
  chatId: string
  name: string
  type: string
}

export function ContactsTab({ state, refresh }: { state: AppState; refresh: () => void }) {
  const [draft, setDraft] = useState({ name: "", chatId: "" })
  const [chats, setChats] = useState<ChatCandidate[] | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(ok)
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const add = () =>
    run(async () => {
      await saveConfig(state, (cfg) => {
        cfg.contacts.push({ key: `c${Date.now().toString(36)}`, name: draft.name.trim(), chatId: draft.chatId.trim() })
      })
      setDraft({ name: "", chatId: "" })
    }, "已添加联系人")

  const remove = (key: string) =>
    run(
      () =>
        saveConfig(state, (cfg) => {
          cfg.contacts = cfg.contacts.filter((c) => c.key !== key)
        }),
      "已删除联系人",
    )

  const setAdmin = (key: string) => run(() => saveConfig(state, (cfg) => void (cfg.adminContact = key)), "管理员已更新")

  const findChats = async () => {
    try {
      setChats(await api<ChatCandidate[]>("/api/telegram/chats"))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const contactItems = state.contacts.map((c) => ({ value: c.key, label: c.name }))

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">联系人</CardTitle>
          <CardDescription>对方先给机器人发 /start（或把机器人拉进群），再点“查找 Telegram 会话”选中填入。</CardDescription>
          <CardAction>
            <Button size="sm" variant="outline" disabled={!state.telegram.configured} onClick={findChats}>
              <Search /> 查找 Telegram 会话
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>Telegram chat_id</TableHead>
                <TableHead className="hidden md:table-cell">负责的卡</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.contacts.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    还没有联系人
                  </TableCell>
                </TableRow>
              )}
              {state.contacts.map((p) => {
                const used = state.cards.filter((c) => c.contact === p.key)
                const isAdmin = state.adminContact === p.key
                return (
                  <TableRow key={p.key}>
                    <TableCell className="font-medium">
                      {p.name}{" "}
                      {isAdmin && (
                        <Badge variant="outline" className="ml-1">
                          管理员
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums">{p.chatId}</TableCell>
                    <TableCell className="hidden md:table-cell">{used.map((c) => c.displayName).join("、") || "—"}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || !state.telegram.configured}
                        onClick={() => run(() => api("/api/telegram/test", { method: "POST", body: { contactKey: p.key } }), `测试消息已发送给 ${p.name}`)}
                      >
                        <Send /> 测试
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`删除 ${p.name}`}
                        disabled={busy || isAdmin || used.length > 0}
                        title={isAdmin || used.length > 0 ? "管理员或仍负责卡的联系人不能删除" : undefined}
                        onClick={() => remove(p.key)}
                      >
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          <FieldGroup className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <Field>
              <FieldLabel htmlFor="cn">名称</FieldLabel>
              <Input id="cn" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="cid">chat_id</FieldLabel>
              <Input id="cid" inputMode="numeric" value={draft.chatId} onChange={(e) => setDraft({ ...draft, chatId: e.target.value })} />
            </Field>
            <Button disabled={busy || !draft.name.trim() || !/^-?\d+$/.test(draft.chatId.trim())} onClick={add}>
              添加
            </Button>
          </FieldGroup>
          {!state.telegram.configured && <FieldDescription>先在“设置”页填写 Telegram bot token，才能查找会话和发送测试消息。</FieldDescription>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">管理员</CardTitle>
          <CardDescription>登录失效、采集失败、未配置卡等管理事件只发给管理员；副卡到处理阈值也会抄送管理员。</CardDescription>
        </CardHeader>
        <CardContent>
          <Field className="max-w-sm">
            <FieldLabel>管理员联系人</FieldLabel>
            <Select items={contactItems} value={state.adminContact} onValueChange={(v) => setAdmin(v as string)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="选择管理员" />
              </SelectTrigger>
              <SelectContent>
                {contactItems.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </CardContent>
      </Card>

      <Dialog open={chats !== null} onOpenChange={(o) => !o && setChats(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>机器人最近收到消息的会话</DialogTitle>
            <DialogDescription>选中一个填入下方表单。列表为空时，请对方先给机器人发 /start，再重新查找。</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {chats?.length === 0 && <p className="text-sm text-muted-foreground">没有找到会话</p>}
            {chats?.map((c) => (
              <Button
                key={c.chatId}
                variant="outline"
                className="justify-between"
                onClick={() => {
                  setDraft({ name: c.name, chatId: c.chatId })
                  setChats(null)
                }}
              >
                <span>{c.name}</span>
                <span className="text-muted-foreground tabular-nums">
                  {c.chatId} · {c.type}
                </span>
              </Button>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setChats(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
