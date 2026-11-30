import { Card, CardContent } from "@/components/ui/card"

export function LoginCard({ children }: { children: React.ReactNode }) {
  return <Card className="w-full max-w-[420px] gap-0 py-8">
    <CardContent className="flex flex-col gap-5 px-6">
      <div className="flex flex-wrap items-center gap-4">
        <span aria-hidden className="brand-icon size-12 rounded-[14px] text-2xl">◉</span>
        <div className="grid min-w-0 flex-1 gap-0.5"><h1 className="text-lg font-semibold">Usage Monitor for Google Fi™</h1><p className="text-sm text-muted-foreground">Google Fi 用量提醒</p></div>
      </div>
      <div className="grid gap-3">{children}</div>
    </CardContent>
  </Card>
}
