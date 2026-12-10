import type { FreeResearchResponse } from "./free-research-search.mjs";
import type { PublicResearchPageCaptureResult } from "./public-page-capture.mjs";

export interface PublicNewsResearchOptions {
  api: <T = Record<string, unknown>>(
    path: string,
    method?: "GET" | "POST",
    body?: unknown,
  ) => Promise<T>;
  agentId: string;
  missionId: string;
  taskId: string;
  runId: string;
  query: unknown;
  limit?: number;
  searchImpl?: (query: string) => Promise<FreeResearchResponse>;
  captureImpl?: (url: string) => Promise<PublicResearchPageCaptureResult>;
}

export interface PublicNewsResearchEvidence {
  factId: string;
  publisher: string;
  title: string;
  publicationDate: string | null;
  eventDate: null;
  claim: string;
  sourceLocation: string;
  retrievedAtUtc: string;
  freshness: Record<string, unknown>;
  verificationStatus: string;
  captureStatus: "extracted_unverified_public_page" | "search_snippet_only";
  publisherAttributionStatus: string;
  eventId: string | null;
  eventIdentityBasis: string;
  eventIdentityStatus: string;
}

export interface PublicNewsResearchOutput {
  toolId: "news-source-triage";
  summary: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  evidenceFactIds: string[];
  calculationIds: [];
}

export function executePublicNewsResearch(
  options: PublicNewsResearchOptions,
): Promise<PublicNewsResearchOutput>;
