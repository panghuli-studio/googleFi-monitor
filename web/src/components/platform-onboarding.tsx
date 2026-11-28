"use client"

import { usePlatform } from "@/lib/platform"
import { Button } from "@/components/ui/button"

export function PlatformOnboarding({ state, connectFi, openSettings }: { state: import("@/lib/api").AppState; connectFi: () => void; openSettings: () => void }) {
  const platform = usePlatform()
  if (!platform || state.readiness.ready) return null
  const hasFi = state.accounts.some((a) => a.loginOk === true)
  const hasTelegram = state.contacts.some((c) => c.isMain && c.connected)
  return <section className="mb-6 flex flex-col gap-4 rounded-[20px] bg-card p-6">
    <h2 className="text-lg font-semibold">开始托管</h2>
    <ol className="list-inside list-decimal space-y-2 text-sm text-muted-foreground"><li>{hasFi ? "Google Fi 已连接" : "在服务器内登录你的 Google Fi 账号"}</li><li>{hasTelegram ? "Telegram 已连接" : "选择官方或自己的机器人，并连接 Telegram"}</li><li>完成后，在基本设置生成配对码连接同环境插件</li></ol>
    <Button className="w-fit" onClick={hasFi ? openSettings : connectFi}>{hasFi ? "打开通知设置" : "连接 Google Fi"}</Button>
  </section>
}
