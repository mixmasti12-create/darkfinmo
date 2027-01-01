export type EntityCorePublicResearchSynthesisMode = "local-model" | "retrieval-only";
export type EntityCorePublicResearchSourceStatus = "accepted" | "no_usable_sources" | "unavailable";
export type EntityCorePublicResearchEvidenceStatus =
  | "metadata_reviewed_claims_unverified"
  | "none"
  | "unavailable";
export type EntityCorePublicResearchDegradedMode =
  | "none"
  | "retrieval_only"
  | "no_usable_sources"
  | "provider_unavailable";

export interface EntityCoreChatResultSource {
  title: string;
  url: string;
  publishedAt: string | null;
  retrievedAt: string;
  pageRetrievedAt: string | null;
  pageStatus: "retrieved-unverified" | "search-snippet-only" | "unknown";
}

export interface EntityCoreChatResult {
  schemaVersion: 1;
  capabilityId: "general.public-web-research";
  answer: string;
  taskRef: { taskId: string };
  completedAt: string;
  synthesis: {
    mode: EntityCorePublicResearchSynthesisMode;
    modelId: string | null;
  };
  sourceStatus: EntityCorePublicResearchSourceStatus;
  sources: readonly EntityCoreChatResultSource[];
  timestamps: {
    searchRetrievedAt: string | null;
    sourceRetrievedAt: readonly string[];
    pageRetrievedAt: readonly string[];
  };
  evidence: {
    status: EntityCorePublicResearchEvidenceStatus;
    refs: readonly string[];
    verification: {
      status: "passed";
      scope: "source_metadata_and_report_integrity_only";
      reviewerAgentId: "risk-auditor";
      sourceClaimsIndependentlyVerified: false;
    };
  };
  degradedMode: EntityCorePublicResearchDegradedMode;
  limitations: readonly string[];
}

export interface CreateEntityCorePublicResearchChatResultInput {
  answer: string;
  taskId: string;
  sources?: readonly {
    title: string;
    url: string;
    publishedAt?: string | null;
    retrievedAt: string;
    pageRetrievedAt?: string | null;
    pageStatus?: "retrieved-unverified" | "search-snippet-only" | null;
  }[];
  evidenceRefs?: readonly string[];
  searchRetrievedAt?: string | null;
  completedAt?: string;
  synthesisMode: EntityCorePublicResearchSynthesisMode;
  modelId?: string | null;
  warning?: string | null;
  riskAuditPassed: true;
  reportIntegrityPassed: true;
}

export function createEntityCorePublicResearchChatResult(
  input: CreateEntityCorePublicResearchChatResultInput,
): EntityCoreChatResult;

export function isEntityCorePublicResearchChatResult(
  value: unknown,
  expectedTaskId: string | undefined,
): value is EntityCoreChatResult;
