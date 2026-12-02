"use client"

import { Languages } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { IconButton } from "@/components/icon-tip"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { chooseLanguage, useLanguagePreference, useSavedLocale, useSavedTimeZone, type Locale, type LocalePreference } from "@/lib/i18n"

const CHOICES = ["auto", "zh", "en"] as const

/** Global header control next to Appearance: the menu switches the interface and Telegram language at once. */
export function LanguageMenu({ preference, onChange }: { preference: LocalePreference; onChange: (preference: LocalePreference) => void }) {
  const { t } = useTranslation()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<IconButton tip={`lang_${preference}`} label={t("language.label")} size="icon" icon={<Languages />} />} />
      <DropdownMenuContent align="end" className="w-auto min-w-36">
        <DropdownMenuRadioGroup value={preference} onValueChange={(next) => onChange(next as LocalePreference)}>
          {CHOICES.map((id) => (
            <DropdownMenuRadioItem key={id} value={id} closeOnClick>{t(`language.${id}`)}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The menu wired to this page and the saved choice; `saved` and `savedTimeZone` come from /api/state once it has loaded. */
export function LanguageControl({ saved, savedTimeZone }: { saved?: Locale; savedTimeZone?: string }) {
  useSavedLocale(saved)
  useSavedTimeZone(savedTimeZone)
  const preference = useLanguagePreference()
  return <LanguageMenu preference={preference} onChange={(next) => { chooseLanguage(next).catch((error: unknown) => toast.error(error instanceof Error ? error.message : String(error))) }} />
}
