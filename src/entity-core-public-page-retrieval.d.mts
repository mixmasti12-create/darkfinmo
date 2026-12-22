import type { EntityChatSource } from "./entity-chat-store";

export declare const MAX_ENTITY_CORE_RESEARCH_PAGE_FETCHES: 2;

export interface EntityCorePublicResearchPageResult {
  sources: EntityChatSource[];
  warning: string | null;
  analysis: null;
}

export interface EntityCorePublicResearchPageOptions {
  fetchImpl?: typeof fetch;
  safePublicUrl: (value: unknown) => string | null;
  timeoutMs?: number;
}

export declare function retrieveEntityCorePublicResearchPages(
  sources: EntityChatSource[],
  parentSignal?: AbortSignal,
  options?: EntityCorePublicResearchPageOptions,
): Promise<EntityCorePublicResearchPageResult>;
