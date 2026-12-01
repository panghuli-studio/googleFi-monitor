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

/** What the extension sends when hosting takes over its own bot: the token goes only to the server it paired with. */
export interface TelegramHandoverContact {
  key: string;
  name: string;
  chatId: string | null;
  connectedAt: number | null;
  telegramUsername: string | null;
  telegramSource: "verified" | "manual" | "name" | null;
  paymentReminder: boolean;
}

export interface TelegramHandover {
  token: string;
  enabled: boolean;
  /** The extension's next `getUpdates` offset; the server acknowledges it so already answered messages are not answered again. */
  offset: number;
  contacts: TelegramHandoverContact[];
  /** Matched to the server's cards by Fi device id: the two sides number their cards independently. */
  cards: { fiDeviceId: string; limitGb: number; warningPercent: number; alertsEnabled: boolean; contact: string | null }[];
}
