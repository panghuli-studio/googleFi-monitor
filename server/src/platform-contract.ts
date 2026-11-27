export interface PlatformUser { id: string; email: string; admin: boolean; sessionId: string }
export interface PlatformProfile { environment: "test" | "production"; label: string; origin: string }
export interface AllowedEntry { email: string; admin: boolean; source: "environment" | "database"; createdAt: number | null; nickname: string; tgId: string; tags: string[] }
export interface PlatformIdentityProvider {
  readonly configured: boolean;
  handler(request: Request): Promise<Response>;
  user(request: Request): Promise<PlatformUser | null>;
  status(request: Request): Promise<unknown>;
  responseHeaders(request: Request): Headers;
  isAllowed(email: string): boolean;
  sessionActive(sessionId: string, userId: string): boolean;
  listAllowlist(actor: PlatformUser): AllowedEntry[];
  addAllowed(actor: PlatformUser, email: string, profile?: { nickname?: unknown; tgId?: unknown; tags?: unknown }): AllowedEntry;
  updateMember(actor: PlatformUser, email: string, profile: { nickname?: unknown; tgId?: unknown; tags?: unknown }): AllowedEntry;
  removeAllowed(actor: PlatformUser, email: string): void;
  renameTag(actor: PlatformUser, from: string, to: unknown): void;
  deleteTag(actor: PlatformUser, tag: string): void;
  sessionSettings(actor: PlatformUser): { idleDays: number; maxDays: number };
  setSessionSettings(actor: PlatformUser, input: { idleDays?: unknown; maxDays?: unknown }): { idleDays: number; maxDays: number };
}
