"use client"

import { useState } from "react"
import { toast } from "sonner"

import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, isExtensionRuntime, type AppState, type ScanResult } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"

/** Shows a scan result; new cards are added only after the user confirms. */
export function ScanDialog({ state, result, onClose, onApplied }: { state: AppState; result: ScanResult | null; onClose: () => void; onApplied: () => void }) {
  const [busy, setBusy] = useState(false)
  const [autoSaving, setAutoSaving] = useState(false)
  const [autoChoice, setAutoChoice] = useState<{ id: string; from: boolean; value: boolean } | null>(null)
  const autoScan = state.accounts.find((account) => account.id === result?.accountId)?.autoScan ?? false
  const checked = autoChoice && autoChoice.id === result?.accountId && autoChoice.from === autoScan ? autoChoice.value : autoScan
  const changeAutoScan = async (value: boolean) => {
    if (!result) return
    setAutoChoice({id:result.accountId,from:autoScan,value})
    setAutoSaving(true)
    try { await api(`/api/accounts/${result.accountId}`, {method:"PUT",body:{autoScan:value}}); onApplied() }
    catch (error) { setAutoChoice(null); toast.error(error instanceof Error ? error.message : String(error)) }
    finally { setAutoSaving(false) }
  }
  const fresh = result?.cards.filter((c) => !c.configuredAs) ?? []
  const conflicts = result?.cards.filter((c) => c.roleConflict) ?? []
  const missing = state.cards.filter((c) => result && c.accountId === result.accountId && !result.cards.some((x) => x.fiDeviceId === c.fiDeviceId))

  const apply = async () => {
    if (!result) return
    setBusy(true)
    try {
      await api("/api/scan/apply", { method: "POST", body: { baseVersion: state.configVersion, accountId: result.accountId, cards: fresh } })
      toast.success(`已添加 ${fresh.length} 张卡，限额默认 10 GB、阈值 90% / 100%`)
      onApplied()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!result} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>扫描结果</DialogTitle>
          <DialogDescription>
            {fresh.length ? `发现 ${fresh.length} 张新卡，确认后加入配置。` : "没有新卡。"}已有卡的人工设置不会改动，本次没出现的卡也不会删除。扫描不发通知。
          </DialogDescription>
        </DialogHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fi 上的名称</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>本账期用量</TableHead>
              <TableHead>状态</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result?.cards.map((c) => (
              <TableRow key={c.fiDeviceId}>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell>{c.role === "main" ? "主卡" : "Data-only SIM"}</TableCell>
                <TableCell className="tabular-nums">{formatGb(c.usageGb)} GB</TableCell>
                <TableCell>
                  {c.roleConflict ? (
                    <Badge variant="destructive">类型与配置冲突</Badge>
                  ) : c.configuredAs ? (
                    <Badge variant="secondary">已配置</Badge>
                  ) : (
                    <Badge>新卡</Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {missing.length > 0 && <p className="text-sm text-muted-foreground">本次未出现：{missing.map((c) => c.displayName).join("、")}（保留在配置中）。</p>}
        {conflicts.length > 0 && <p className="text-sm text-destructive">有卡的类型与配置不一致，请核对后再保存。</p>}
        {isExtensionRuntime() && result && <Label className="flex items-center gap-2"><Checkbox checked={checked} disabled={autoSaving} onCheckedChange={(value) => void changeAutoScan(Boolean(value))} />自动加入新卡</Label>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            关闭
          </Button>
          {fresh.length > 0 && (
            <Button disabled={busy} onClick={apply}>
              添加 {fresh.length} 张新卡
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
