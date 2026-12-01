"use client"

import { useState } from "react"
import { toast } from "sonner"

import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, type AppState, type ScanResult } from "@/lib/api"
import { formatGb } from "@/lib/format-gb"
import { useTranslation } from "@/lib/i18n"

/** Shows a scan result; new cards are added only after the user confirms. */
export function ScanDialog({ state, result, onClose, onApplied }: { state: AppState; result: ScanResult | null; onClose: () => void; onApplied: () => void }) {
  const { t } = useTranslation()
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
      toast.success(t("scan.added", { count: fresh.length }))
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
          <DialogTitle>{t("scan.title")}</DialogTitle>
          <DialogDescription>
            {fresh.length ? t("scan.found", { count: fresh.length }) : t("scan.none")}{t("scan.keep")}
          </DialogDescription>
        </DialogHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("scan.col.name")}</TableHead>
              <TableHead>{t("scan.col.type")}</TableHead>
              <TableHead>{t("scan.col.used")}</TableHead>
              <TableHead>{t("scan.col.state")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result?.cards.map((c) => (
              <TableRow key={c.fiDeviceId}>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell>{c.role === "main" ? t("scan.main") : t("scan.dataOnly")}</TableCell>
                <TableCell className="tabular-nums">{formatGb(c.usageGb)} GB</TableCell>
                <TableCell>
                  {c.roleConflict ? (
                    <Badge variant="destructive">{t("scan.conflict")}</Badge>
                  ) : c.configuredAs ? (
                    <Badge variant="secondary">{t("scan.configured")}</Badge>
                  ) : (
                    <Badge>{t("scan.new")}</Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {missing.length > 0 && <p className="text-sm text-muted-foreground">{t("scan.missing", { names: missing.map((c) => c.displayName).join(t("common.enumSeparator")) })}</p>}
        {conflicts.length > 0 && <p className="text-sm text-destructive">{t("scan.conflictNote")}</p>}
        {result && <Label className="flex items-center gap-2"><Checkbox checked={checked} disabled={autoSaving} onCheckedChange={(value) => void changeAutoScan(Boolean(value))} />{t("scan.auto")}</Label>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
          {fresh.length > 0 && (
            <Button disabled={busy} onClick={apply}>
              {t("scan.add", { count: fresh.length })}

            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
