"use client"

import { useSyncExternalStore } from "react"
import { useTheme } from "next-themes"

import { AppearanceMenu, type ThemeMode } from "@/components/appearance-menu"

const subscribe = () => () => {}

export function Appearance() {
  const { theme, setTheme } = useTheme()
  // next-themes reads the stored choice on the client only, so the icon waits for hydration.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false)
  const mode: ThemeMode = mounted && (theme === "light" || theme === "dark") ? theme : "system"
  return <AppearanceMenu mode={mode} onChange={setTheme} />
}
