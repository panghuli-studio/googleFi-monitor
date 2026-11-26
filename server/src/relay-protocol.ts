export interface RelayContactSnapshot {
  key: string;
  name: string;
  isMain: boolean;
  scopeKey: string;
  usageText: string;
}

export interface RelaySnapshot { contacts: RelayContactSnapshot[] }
export interface RelayPairRequest { code: string; name: string }
export interface RelayPairResponse { clientId: string; token: string; botUsername: string }
export interface RelayPairing { code: string; expiresAt: number }
export interface RelayContactState {
  key: string;
  chatId: string | null;
  connectedAt: number | null;
  telegramUsername?: string | null;
  invitePending: boolean;
  inviteExpiresAt: number | null;
}
export interface RelayState {
  botUsername: string;
  contacts: RelayContactState[];
  lastSyncedAt: number | null;
}
export interface RelayMessage { contactKey: string; text: string; dedupKey: string }
export interface RelayMessageResult { ok: boolean; status: "queued" | "sent" | "failed" | "cancelled" }
export interface RelayMessageState { status: "queued" | "sent" | "failed" | "cancelled" }
