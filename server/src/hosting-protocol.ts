export interface HostingStatus {
  version: 1;
  enabled: boolean;
  now: number;
  ready: boolean;
  missing: string[];
  intervalHours: number;
  timeoutMinutes: number;
  accounts: { index: number; name: string | null; planGb: number | null; cycle: { start: number; end: number } | null; daily: Record<string, number | string>[]; loginOk: boolean | null; lastSuccessAt: number | null }[];
  cards: {
    id: string;
    name: string;
    accountIndex: number;
    warningPercent: number;
    alertsEnabled: boolean;
    role: "main" | "data_only";
    limitGb: number;
    usageBytes: number | null;
    cycleStart: number | null;
    cycleEnd: number | null;
    lastSuccessAt: number | null;
    stale: boolean;
    collectionOk: boolean | null;
    disconnected: boolean;
  }[];
}


export interface BrowserHostingState {
  enabled: boolean;
  paired: boolean;
  backendUrl: string | null;
  syncedAt: number | null;
  error: string | null;
  snapshot: HostingStatus | null;
}
