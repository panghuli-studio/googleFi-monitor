"use client"

import { TooltipProvider } from "@/components/ui/tooltip"
import { ThemeProvider } from "next-themes"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="googlefi-theme" disableTransitionOnChange>
      <TooltipProvider delay={300} closeDelay={150} timeout={0}>{children}</TooltipProvider>
    </ThemeProvider>
  )
}
