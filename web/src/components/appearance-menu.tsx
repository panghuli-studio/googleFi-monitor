"use client"

import { Monitor, Moon, Sun } from "lucide-react"

import { IconButton } from "@/components/icon-tip"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useTranslation } from "@/lib/i18n"

export type ThemeMode = "system" | "light" | "dark"

const MODES = [
  { id: "system", Icon: Monitor },
  { id: "light", Icon: Sun },
  { id: "dark", Icon: Moon },
] as const

/** Global header control: the icon shows the current mode, the menu switches it at once. */
export function AppearanceMenu({ mode, onChange }: { mode: ThemeMode; onChange: (mode: ThemeMode) => void }) {
  const { t } = useTranslation()
  const Current = MODES.find((m) => m.id === mode)?.Icon ?? Monitor
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<IconButton tip={`theme_${mode}`} label={t("appearance.label")} size="icon" icon={<Current />} />} />
      <DropdownMenuContent align="end" className="w-auto min-w-36">
        <DropdownMenuRadioGroup value={mode} onValueChange={(next) => onChange(next as ThemeMode)}>
          {MODES.map(({ id, Icon }) => (
            <DropdownMenuRadioItem key={id} value={id} closeOnClick><Icon />{t(`appearance.${id}`)}</DropdownMenuRadioItem>

          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
