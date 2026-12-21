export interface FreeResearchHit {
  title: string;
  url: string;
  snippet: string;
  engine: string;
  publicationDate: string | null;
  publicationDateStatus: "available" | "not_provided_or_unverified";
  retrievedAt: string;
}
export interface FreeResearchResponse {
  query: string;
  provider: string;
  searchNode: string;
  retrievedAt: string;
  timeRange: string | null;
  newsOnlyFallback: boolean;
  warning: string;
  results: FreeResearchHit[];
}
export interface FreeResearchSearchOptions {
  timeoutMs?: number;
}
export function searchFreeResearch(
  rawQuery: string,
  fetchImpl?: typeof fetch,
  requestOptions?: FreeResearchSearchOptions,
): Promise<FreeResearchResponse>;
