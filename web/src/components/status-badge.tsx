import { Badge } from "@/components/ui/badge"
import type { CardStatus } from "@/lib/api"

const LABELS: Record<CardStatus, string> = {
  ok: "正常",
  warning: "提醒",
  action: "已达限额",
  disconnected: "已下线",
  unavailable: "无法更新",
  no_data: "无数据",
}

export function StatusBadge({ status }: { status: CardStatus }) {
  if (status === "action" || status === "disconnected") return <Badge variant="destructive">{LABELS[status]}</Badge>
  if (status === "warning") return <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">{LABELS[status]}</Badge>
  if (status === "unavailable" || status === "no_data") return <Badge variant="outline">{LABELS[status]}</Badge>
  return <Badge variant="secondary">{LABELS[status]}</Badge>
}
