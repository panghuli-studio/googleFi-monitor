"use client"

import { useEffect, useRef, useState } from "react"
import useSWR, { useSWRConfig } from "swr"
import { X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { IconButton } from "@/components/icon-tip"
import { ApiError, api } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"

interface PairRequest { id: string; status: "pending" | "approved" | "denied" | "expired" }
const CARD = "mx-auto mt-8 flex w-[304px] max-w-full flex-col gap-2 rounded-xl bg-card p-4"
const GONE_STATUS = [403, 404, 409, 410]

export function PairPage({ id }: { id: string }) {
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const { data, error } = useSWR(`/api/pair/${id}`, (path: string) => api<PairRequest>(path), { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false })
  const [code, setCode] = useState("")
  const [failure, setFailure] = useState<string | null>(null)
  const [gone, setGone] = useState(false)
  const [locked, setLocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  useEffect(() => {
    if (data?.status === "approved" || data?.status === "denied") window.location.hash = "overview"
  }, [data?.status])
  const decide = async (action: "approve" | "deny") => {
    if (!data || submitting.current) return
    if (action === "approve" && !/^\d{4}$/.test(code)) {
      setFailure(t("pair.invalidCode"))
      input.current?.focus()
      return
    }
    submitting.current = true
    setBusy(true)
    setFailure(null)
    try {
      await api(`/api/pair/${id}/${action}`, { method: "POST", body: action === "approve" ? { code, confirmed: true } : {} })
      void mutate("/api/telegram/relay/clients")
      void mutate("/api/state")
      window.location.hash = "overview"
    } catch (e) {
      if (e instanceof ApiError && e.status !== undefined && GONE_STATUS.includes(e.status)) setGone(true)
      else {
        setFailure(e instanceof Error ? e.message : String(e))
        if (e instanceof ApiError && e.status === 429) setLocked(true)
        input.current?.focus()
      }
    } finally { setBusy(false); submitting.current = false }
  }
  if (gone || error || data?.status === "expired") return <section className={CARD} aria-label={t("pair.title")}><p role="status" className="text-sm text-muted-foreground">{t("pair.gone")}</p></section>
  if (!data) return <section className={CARD} role="status"><Skeleton className="h-5 w-16" /><Skeleton className="h-12 w-full" /><span className="sr-only">{t("common.loading")}</span></section>
  return (
    <section className={CARD} aria-label={t("pair.title")}>
      <form noValidate className="grid gap-2" aria-label={t("pair.codeLabel")} onSubmit={(event) => { event.preventDefault(); void decide("approve") }}>
        <Field data-invalid={Boolean(failure) || undefined} className="gap-2">
          <div className="-mt-1.5 -mb-0.5 flex items-center justify-between">
            <FieldLabel htmlFor="pair-code" className="text-sm text-muted-foreground">{t("pair.codeLabel")}</FieldLabel>
            <IconButton tip="close" content={t("pair.deny")} label={t("pair.deny")} icon={<X />} className="-mr-1.5 size-9 rounded-md" disabled={busy} onClick={() => void decide("deny")} />
          </div>
          <InputGroup className="h-12 rounded-lg border-muted-foreground p-[5px]">
            <InputGroupInput ref={input} id="pair-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={4} value={code} disabled={busy || locked} aria-invalid={Boolean(failure) || undefined} aria-describedby={failure ? "pair-error" : undefined} className="min-w-0 px-1.5 text-[26px] leading-9 tracking-[.12em] tabular-nums md:text-[26px]" onChange={(event) => { setCode(event.target.value); setFailure(null) }} />
            <InputGroupAddon align="inline-end" className="p-0">
              <Button type="submit" disabled={busy || locked} aria-busy={busy} className="h-9 rounded-md px-3 text-sm">{busy ? t("pair.connecting") : t("pair.approve")}</Button>
            </InputGroupAddon>
          </InputGroup>
          {failure && <FieldError id="pair-error" role="alert">{failure}</FieldError>}
        </Field>
      </form>
    </section>
  )
}
