export interface DataScoutSynthesisSource {
  title: string;
  url: string;
  snippet?: string | null;
  pageExcerpt?: string | null;
  publishedAt?: string | null;
  retrievedAt: string;
  pageStatus?: "retrieved-unverified" | "search-snippet-only" | null;
}
export interface DataScoutSynthesisFinding {
  claim: string;
  sourceRefs: readonly string[];
}
export interface DataScoutSynthesis {
  summary: string;
  summarySourceRefs: readonly string[];
  findings: readonly DataScoutSynthesisFinding[];
  gaps: readonly string[];
  reportText: string;
}
export function createDataScoutSynthesisRequest(input: {
  query: string;
  sources: DataScoutSynthesisSource[];
}): {
  messages: Array<{ role: "system" | "user"; content: string }>;
  responseSchema: Record<string, unknown>;
  sourceRefs: string[];
  queryTruncated: boolean;
};
export function normalizeDataScoutSynthesis(
  value: unknown,
  allowedSourceRefs: string[],
): DataScoutSynthesis;
