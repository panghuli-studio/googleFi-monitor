"use client"

import { createContext, useContext } from "react"

export interface PlatformUser { id: string; email: string; admin: boolean }
export interface PlatformStatus {
  configured: boolean
  authenticated: boolean
  environment: { environment: "test" | "production"; label: string; origin: string }
  turnstileSiteKey: string | null
  user?: PlatformUser
}
export const PlatformContext = createContext<PlatformStatus | null>(null)
export const usePlatform = () => useContext(PlatformContext)
