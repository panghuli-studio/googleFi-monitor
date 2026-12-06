export interface HostingStatus {
  version: 1;
  cardSettings?: boolean;
  telegramConfigured?: boolean;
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
    monthlyFeeCents?: number | null;
    nextCyclePayment?: { cycleStart: number; received: boolean } | null;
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
  clientId?: string | null;
  enabled: boolean;
  paired: boolean;
  backendUrl: string | null;
  syncedAt: number | null;
  /** Background pull of the server snapshot; on unless the user turned it off. */
  autoSync: boolean;
  error: string | null;
  snapshot: HostingStatus | null;
}

export interface TelegramHandoverContact {
  key: string;
  name: string;
  chatId: string | null;
  connectedAt: number | null;
  telegramUsername: string | null;
  telegramSource: "verified" | "manual" | "name" | null;
  paymentReminder: boolean;
}

export interface TelegramSettings {
  enabled: boolean;
  /** The next `getUpdates` offset of the side giving the bot up; the side taking it over starts there, so nothing is answered twice. */
  offset: number;
  contacts: TelegramHandoverContact[];
  /** Matched to the other side's cards by Fi device id: the two sides number their cards independently. */
  cards: { fiDeviceId: string; limitGb: number; monthlyFeeCents?: number | null; payments?: { cycleStart: number; received: boolean; updatedAt: number }[]; warningPercent: number; alertsEnabled: boolean; contact: string | null }[];
}

/** What the extension sends when hosting takes over its own bot: the token goes only to the server it paired with. */
export interface TelegramHandover extends TelegramSettings {
  token: string;
}

/** What the server returns when it gives the bot back; never the token, which the extension still has. */
export type TelegramRelease = TelegramSettings;

export interface HostedContact {
  wechat?: string | null;
  key: string;
  name: string;
  connected: boolean;
  connectedAt: number | null;
  telegramUsername: string | null;
  telegramSource: "verified" | "manual" | "name" | null;
  isMain: boolean;
  cardIds: string[];
  invitePending: boolean;
  inviteExpiresAt: number | null;
}

export interface HostedContactsData {
  snapshot: HostingStatus;
  configVersion: number;
  contacts: HostedContact[];
  telegram: { enabled: boolean; notify: boolean; configured: boolean; botUsername: string | null; error: string | null };
}

export interface HostedEvent {
  id: number;
  createdAt: number;
  kind: string;
  cardId: string | null;
  level: string | null;
  title: string;
  detail: string;
  configVersion: number | null;
  deliveries: string | null;
}

export interface HostedCache<T> {
  status?: number;
  data: T | null;
  syncedAt: number | null;
  error: string | null;
}
