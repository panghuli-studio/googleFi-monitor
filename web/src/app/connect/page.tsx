"use client"

import { useState, useSyncExternalStore } from "react"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { LoginCard } from "@/components/login-card"
import { useTranslation } from "@/lib/i18n"

const ADDRESS_KEY = "googlefi-mobile-server"

const subscribe = (listener: () => void) => {
  window.addEventListener("storage", listener)
  return () => window.removeEventListener("storage", listener)
}

export default function ConnectPage() {
  const { t } = useTranslation()
  const address = useSyncExternalStore(subscribe, () => localStorage.getItem(ADDRESS_KEY) ?? "", () => "")
  const [invalid, setInvalid] = useState(false)

  const connect = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    let url: URL
    try {
      url = new URL(String(new FormData(event.currentTarget).get("server-address")).trim())
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error()
    } catch {
      setInvalid(true)
      return
    }
    localStorage.setItem(ADDRESS_KEY, url.origin)
    window.location.assign(url.origin)
  }

  return <main className="flex min-h-dvh items-center justify-center p-4">
    <LoginCard>
      <h2 className="font-semibold">{t("mobileConnect.title")}</h2>
      <form className="grid gap-3" onSubmit={connect} noValidate>
        <Field data-invalid={invalid || undefined}>
          <FieldLabel htmlFor="server-address">{t("mobileConnect.address")}</FieldLabel>
          <Input id="server-address" name="server-address" type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="url" placeholder="https://…" required defaultValue={address} onChange={() => setInvalid(false)} aria-invalid={invalid || undefined} aria-describedby={invalid ? "address-error" : "address-hint"} className="h-11" />
          {invalid && <FieldError id="address-error">{t("mobileConnect.invalid")}</FieldError>}
        </Field>
        <p id="address-hint" className="text-sm text-muted-foreground">{t("mobileConnect.hint")}</p>
        <Button type="submit" className="h-11 w-full">{t("mobileConnect.connect")}</Button>
      </form>
    </LoginCard>
  </main>
}
