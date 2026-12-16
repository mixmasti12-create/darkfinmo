export interface EntityCoreSpecialistResearchSource {
  title: string;
  url: string;
  snippet: string;
  publishedAt: string | null;
  retrievedAt: string;
  pageTitle: string | null;
  pageRetrievedAt: string | null;
  pageExcerpt: string | null;
  pageStatus: "retrieved-unverified" | "search-snippet-only";
}
export function normalizeEntityCoreSpecialistResearchSources(value: unknown): {
  sources: EntityCoreSpecialistResearchSource[];
  invalidCount: number;
};
export function reviewEntityCoreSpecialistResearchMetadata(input: {
  sources: unknown;
  invalidSourceCount?: number;
  toolResults: Array<{ invocationReceiptId?: unknown; output?: unknown }>;
  toolInvocationReceiptIds: string[];
}): {
  status: "passed" | "failed";
  passed: boolean;
  checks: Array<{ checkId: string; status: "passed" | "failed" }>;
  summary: string;
};
