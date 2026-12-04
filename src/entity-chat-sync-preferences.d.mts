export interface EntityChatSyncStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function getEntityChatSyncPreference(
  storage: EntityChatSyncStorage | null | undefined,
  userId: string,
  conversationId: string,
): boolean;

export function setEntityChatSyncPreference(
  storage: EntityChatSyncStorage | null | undefined,
  userId: string,
  conversationId: string,
  enabled: boolean,
): boolean;

export function setEntityChatSyncRuntimeOwner(
  conversationId: string,
  userId: string | null,
  enabled: boolean,
): void;

export function getEntityChatSyncRuntimeOwner(conversationId: string): string | null;
export function clearEntityChatSyncRuntimeOwners(): void;
