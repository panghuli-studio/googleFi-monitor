"use client"

import { TooltipProvider } from "@/components/ui/tooltip"
import { ThemeProvider } from "next-themes"
import { useEffect } from "react"

import { applyCachedLanguage, useTranslation } from "@/lib/i18n"

export function Providers({ children }: { children: React.ReactNode }) {
  // After hydration, so the client render matches the Chinese HTML produced by the static export.
  useEffect(() => { applyCachedLanguage() }, [])
  // The exported HTML carries the Chinese title from layout.tsx metadata; the tab title follows the chosen language.
  const { t } = useTranslation()
  useEffect(() => { document.title = t("meta.title") }, [t])

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="googlefi-theme" disableTransitionOnChange>
      <TooltipProvider delay={300} closeDelay={150} timeout={0}>{children}</TooltipProvider>
    </ThemeProvider>
  )
}
