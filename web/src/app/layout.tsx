import type { Metadata } from "next"
import "./globals.css"
import "./shell.css"
import { Providers } from "./providers"

export const metadata: Metadata = {
  title: "Google Fi 流量监控",
  description: "Google Fi 主卡与 data-only SIM 逐卡流量监控与告警",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
