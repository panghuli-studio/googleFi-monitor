"use client"

import { Monitor, Moon, Sun } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

export type ThemeMode = "system" | "light" | "dark"

const MODES = [
  { id: "system", label: "跟随系统", Icon: Monitor },
  { id: "light", label: "浅色", Icon: Sun },
  { id: "dark", label: "深色", Icon: Moon },
] as const

/** Global header control: the icon shows the current mode, the menu switches it at once. */
export function AppearanceMenu({ mode, onChange }: { mode: ThemeMode; onChange: (mode: ThemeMode) => void }) {
  const Current = MODES.find((m) => m.id === mode)?.Icon ?? Monitor
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon" aria-label="外观" title="外观" />}>
        <Current />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-36">
        <DropdownMenuRadioGroup value={mode} onValueChange={(next) => onChange(next as ThemeMode)}>
          {MODES.map(({ id, label, Icon }) => (
            <DropdownMenuRadioItem key={id} value={id} closeOnClick><Icon />{label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
