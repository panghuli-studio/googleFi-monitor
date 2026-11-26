// toFixed(2) rounds from the binary value (1.005 -> "1.00"); shifting through a decimal string rounds half-up like server/src/rules.ts.
export function formatGb(gb: number): string {
  const cents = Math.round(Number(`${gb.toFixed(10)}e2`))
  return (cents / 100).toFixed(2)
}
