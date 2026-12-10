import type { FreeResearchResponse } from "./free-research-search.mjs";
import type { PublicResearchPageCaptureResult } from "./public-page-capture.mjs";
import type { NewsEventGrouping } from "./news-event-identity.mjs";

export interface PublicNewsEvidenceInput {
  taskId: string;
  runId: string;
  idempotencyKey: string;
  sourceName: string;
  publicationDate: string | null;
  eventDate: null;
  claim: string;
  sourceLocation: string;
  content: string;
  retrievedAtUtc: string;
  ttlSeconds: number;
}

export interface PublicNewsEvidenceItem {
  factId: string;
  contentExcerpt: string;
  excerptSource: "captured_public_page_text_unverified" | "search_result_snippet_unverified";
  [key: string]: unknown;
}

export interface PublicNewsResearchResult {
  retrievalMode: "free_public_search_and_page_capture";
  query: string;
  provider: string;
  searchNode: string;
  searchRetrievedAt: string | null;
  newsOnlyFallback: boolean;
  warning: string;
  searchResultCount: number;
  excludedSourceCount: number;
  excludedSourceLeads: Array<Record<string, unknown>>;
  pageCaptureCount: number;
  snippetOnlyCount: number;
  articleCount: number;
  evidence: PublicNewsEvidenceItem[];
  eventGroups: NewsEventGrouping["groups"];
  relatedEventCandidates: NewsEventGrouping["relatedCandidates"];
  eventIdentityNote: string;
  eventDateInferencePerformed: false;
  independentCorroborationPerformed: false;
}

export interface CollectPublicNewsEvidenceOptions {
  taskId: string;
  runId: string;
  recordEvidence: (record: PublicNewsEvidenceInput) => Promise<Record<string, unknown>>;
  search?: (query: string) => Promise<FreeResearchResponse>;
  capture?: (url: string) => Promise<PublicResearchPageCaptureResult>;
  isApprovedSourceUrl?: (url: string) => boolean;
}

export function collectPublicNewsEvidence(
  rawQuery: string,
  options: CollectPublicNewsEvidenceOptions,
): Promise<PublicNewsResearchResult>;
