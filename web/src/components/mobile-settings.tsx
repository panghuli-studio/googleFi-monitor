"use client"

import { useRouter } from "next/navigation"
import { CircleHelp, Languages, Monitor, Server } from "lucide-react"
import { Appearance } from "@/app/appearance"
import { LanguageControl } from "@/components/language-menu"
import { ServerSignOut } from "@/components/server-gate"
import { NotifySwitch } from "@/components/notify-switch"
import { Button } from "@/components/ui/button"
import { api, type AppState } from "@/lib/api"
import { useTranslation } from "@/lib/i18n"
import { APP_VERSION } from "@/lib/links"

export function MobileSettings({ state, refresh, faq }: { state: AppState; refresh: () => void; faq: () => void }) {
  const { t } = useTranslation()
  const router = useRouter()
  return <div className="mobile-settings">
    <section>
      <div className="mobile-setting-row"><Server aria-hidden /><span>{t("mobileConnect.address")}<small>{typeof location === "undefined" ? "" : location.host}</small></span><Button variant="ghost" onDoubleClick={() => router.push("/connect")} onClick={(e) => { if (e.detail === 0) router.push("/connect") }}>{t("mobileUi.changeServer")}</Button></div>
      <div className="mobile-setting-row"><NotifySwitch state={state} refresh={refresh} telegramError={state.telegram.error} on={state.telegram.notify && state.telegram.configured} canManage setEnabled={(enabled) => api("/api/notify", { method: "PUT", body: { enabled } })} /></div>
    </section>
    <section>
      <div className="mobile-setting-row"><Languages aria-hidden /><span>{t("language.label")}</span><LanguageControl saved={state.locale} savedTimeZone={state.timeZone} /></div>
      <div className="mobile-setting-row"><Monitor aria-hidden /><span>{t("mobileUi.appearance")}</span><Appearance /></div>
    </section>
    <section>
      <Button variant="ghost" className="mobile-setting-row" onClick={faq}><CircleHelp aria-hidden />{t("nav.faq")}</Button>
      <div className="mobile-setting-row"><span>{t("mobileUi.version")}</span><small>{APP_VERSION}</small></div>
    </section>
    <div className="mobile-setting-row"><span>{t("mobileUi.signOut")}</span><ServerSignOut /></div>
  </div>
}
