"use client"

import { useState } from "react"
import { Check, LogIn, RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { MainContactCard, SubContactsCard } from "@/components/contacts-tab"
import { TelegramTokenCard } from "@/components/telegram-token-card"
import { isExtensionRuntime, type AppState } from "@/lib/api"

const STEPS = ["登录 Google Fi", "扫描卡片", "设置 Telegram 机器人", "接通主卡联系人", "邀请副卡联系人"]

export function SetupWizard({
  open,
  onOpenChange,
  state,
  refresh,
  openLogin,
  scan,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  state: AppState
  refresh: () => void
  openLogin: () => void
  scan: () => void
}) {
  const [step, setStep] = useState(0)
  const done = [
    state.account.loginStored && state.account.loginOk !== false,
    state.cards.length > 0,
    state.telegram.configured,
    state.contacts.some((c) => c.isMain && c.connected),
    state.cards.filter((c) => c.role === "data_only").every((c) => state.contacts.some((p) => p.key === c.contact && p.connected)),
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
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
              <p>{isExtensionRuntime() ? "在当前 Chrome 中打开 Google Fi，正常登录后返回校验。连接后可关闭 Fi 页面。" : "在页面里打开一个服务器上的真实浏览器，正常登录 Google（含二次验证）。"}</p>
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
          {step === 2 && <TelegramTokenCard state={state} refresh={refresh} />}
          {step === 3 && <MainContactCard state={state} refresh={refresh} />}
          {step === 4 && (
            <>
              <p>给每张副卡指定联系人。联系人未接通时，这张卡的提醒不发给任何人；到处理阈值时仍会抄送主卡联系人。</p>
              <SubContactsCard state={state} refresh={refresh} />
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
