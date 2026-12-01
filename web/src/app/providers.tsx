"use client"

import { TooltipProvider } from "@/components/ui/tooltip"
import { ThemeProvider } from "next-themes"
import { useEffect } from "react"

import { applyCachedLanguage } from "@/lib/i18n"

export function Providers({ children }: { children: React.ReactNode }) {
  // After hydration, so the client render matches the Chinese HTML produced by the static export.
  useEffect(() => { applyCachedLanguage() }, [])
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="googlefi-theme" disableTransitionOnChange>
      <TooltipProvider delay={300} closeDelay={150} timeout={0}>{children}</TooltipProvider>
    </ThemeProvider>
  )
}
