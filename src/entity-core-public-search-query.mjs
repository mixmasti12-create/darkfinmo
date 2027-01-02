import { assertEntityCoreExternalResearchQuerySafe } from "./entity-core-external-query-safety.mjs";

export const MAX_ENTITY_CORE_PUBLIC_SEARCH_QUERY_CHARS = 220;

/**
 * Normalize the bounded query accepted by the server-side free public-search
 * adapter. The full user request remains untouched for Commander synthesis.
 */
export function normalizeEntityCorePublicSearchQuery(value) {
  if (typeof value !== "string") {
    throw new TypeError("Public research query must be text.");
  }
  const normalized = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  assertEntityCoreExternalResearchQuerySafe(normalized);
  if (normalized.length < 2) {
    throw new Error("Public research query must contain at least two characters.");
  }
  if (normalized.length <= MAX_ENTITY_CORE_PUBLIC_SEARCH_QUERY_CHARS) {
    return Object.freeze({ query: normalized, truncated: false });
  }

  const prefix = normalized.slice(0, MAX_ENTITY_CORE_PUBLIC_SEARCH_QUERY_CHARS);
  const boundary = prefix.lastIndexOf(" ");
  const query = (boundary >= 120 ? prefix.slice(0, boundary) : prefix).trim();
  if (query.length < 2) {
    throw new Error("Public research query could not be reduced to a usable search phrase.");
  }
  return Object.freeze({ query, truncated: true });
}
