"use client"

import { useState } from "react"
import { Check, LogIn, RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { AppState } from "@/lib/api"

const STEPS = ["登录 Google", "扫描卡片", "填写 Telegram 机器人", "添加联系人并分配到卡"]

export function SetupWizard({
  open,
  onOpenChange,
  state,
  openLogin,
  scan,
  goTo,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  state: AppState
  openLogin: () => void
  scan: () => void
  goTo: (tab: string) => void
}) {
  const [step, setStep] = useState(0)
  const done = [
    state.account.loginStored && state.account.loginOk !== false,
    state.cards.length > 0,
    state.telegram.configured,
    !!state.adminContact && state.cards.every((c) => c.contact),
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            首次配置 · 第 {step + 1} / {STEPS.length} 步
          </DialogTitle>
          <DialogDescription>
            {STEPS[step]}
            {done[step] && " · 已完成"}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm text-muted-foreground">
          {step === 0 && (
            <>
              <p>在页面里打开一个服务器上的真实浏览器，正常登录 Google（含二次验证）。</p>
              <Button variant="outline" className="w-fit" onClick={openLogin}>
                <LogIn /> 打开登录窗口
              </Button>
            </>
          )}
          {step === 1 && (
            <>
              <p>用登录态读取完整卡列表，绑定账号。新卡限额默认 10 GB，阈值默认 90% / 100%。</p>
              <Button variant="outline" className="w-fit" disabled={!state.account.loginStored} onClick={scan}>
                <RefreshCw /> 扫描卡片
              </Button>
            </>
          )}
          {step === 2 && (
            <>
              <p>向 @BotFather 创建机器人，把 token 填到“设置”页，保存时会校验。</p>
              <Button variant="outline" className="w-fit" onClick={() => (onOpenChange(false), goTo("settings"))}>
                去设置页
              </Button>
            </>
          )}
          {step === 3 && (
            <>
              <p>让每个联系人先给机器人发 /start，在“联系人”页查找会话、添加并发送测试消息；再在“概览”的卡片表里给每张卡选联系人。主卡的联系人就是管理员。</p>
              <Button variant="outline" className="w-fit" onClick={() => (onOpenChange(false), goTo("contacts"))}>
                去联系人页
              </Button>
            </>
          )}
          <ol className="mt-2 flex flex-col gap-1">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                {done[i] ? <Check className="size-4 text-foreground" /> : <span className="size-4 text-center">{i + 1}</span>}
                <span className={done[i] ? "text-foreground" : ""}>{s}</span>
              </li>
            ))}
          </ol>
          {state.readiness.ready ? <p className="text-foreground">配置已完整，监控已启动。</p> : <p>还差：{state.readiness.missing.join("；")}</p>}
        </div>
        <DialogFooter>
          {step > 0 && (
            <Button variant="outline" onClick={() => setStep(step - 1)}>
              上一步
            </Button>
          )}
          {step < STEPS.length - 1 ? <Button onClick={() => setStep(step + 1)}>下一步</Button> : <Button onClick={() => onOpenChange(false)}>完成</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
