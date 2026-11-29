/** Hosts where plain HTTP is tolerated: this machine, a LAN or a tailnet. Shared with the extension, so no Node APIs. */
export function privateHost(host: string): boolean {
  if (host === "localhost" || host === "[::1]" || host.endsWith(".local") || host.endsWith(".ts.net")) return true;
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return !host.includes(".") && !host.includes(":");
  const [a, b] = host.split(".").map(Number);
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}
