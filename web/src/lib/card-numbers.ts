export function parseCardNumber(field: "limitGb" | "monthlyFeeCents", raw: string): number | null | undefined {
  const value = raw.trim()
  if (field === "monthlyFeeCents") {
    if (!value) return null
    if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return undefined
    const [whole, fraction = ""] = value.split(".")
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
    return Number.isSafeInteger(cents) ? cents : undefined
  }
  const n = Number(value)
  return value && Number.isFinite(n) && n > 0 ? n : undefined
}
