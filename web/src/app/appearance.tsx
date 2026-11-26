"use client"

import { useTheme } from "next-themes"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const LABELS = { system: "跟随系统", light: "浅色", dark: "深色" } as const

export function Appearance() {
  const { theme = "system", setTheme } = useTheme()
  const value = theme in LABELS ? (theme as keyof typeof LABELS) : "system"
  return (
    <Select value={value} onValueChange={(next) => setTheme(String(next))}>
      <SelectTrigger aria-label="颜色模式" className="min-h-10 w-[180px] rounded-[14px]"><SelectValue>{LABELS[value]}</SelectValue></SelectTrigger>
      <SelectContent>
        {Object.entries(LABELS).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}
