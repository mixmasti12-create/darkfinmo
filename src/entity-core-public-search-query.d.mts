export const MAX_ENTITY_CORE_PUBLIC_SEARCH_QUERY_CHARS: number;

/** Normalize a public-search request while preserving the caller's original text. */
export function normalizeEntityCorePublicSearchQuery(
  value: string,
): Readonly<{
  query: string;
  truncated: boolean;
}>;
