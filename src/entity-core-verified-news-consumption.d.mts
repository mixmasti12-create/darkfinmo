export interface EntityCoreVerifiedNewsConsumptionInput {
  task: {
    taskId: string;
    traceId: string;
    executionRunId: string | null;
    capabilityId: string;
  };
  accountId?: string | null;
  priorOutputs: ReadonlyArray<{
    stepId: string;
    agentId?: string;
    output: Record<string, unknown>;
  }>;
  verifications: readonly unknown[];
  toolInvocations: readonly unknown[];
  acceptedSources: ReadonlyArray<{
    title?: unknown;
    url?: unknown;
    publishedAt?: unknown;
    retrievedAt?: unknown;
    pageRetrievedAt?: unknown;
    pageStatus?: unknown;
  }>;
  evidenceRefs: readonly string[];
}

export interface EntityCoreVerifiedNewsConsumption {
  schemaVersion: 1;
  taskId: string;
  traceId: string;
  executionRunId: string;
  accountId: string | null;
  reviewerAgentId: "risk-auditor";
  reviewScope: "source-provenance";
  verificationId: string;
  dataScoutStepId: string;
  dataScoutInvocationId: string;
  dataScoutInvocationOutputHash: string;
  riskStepId: string;
  riskInvocationId: string;
  riskInvocationOutputHash: string;
  evidenceRefs: string[];
  sourceCount: number;
  sources: Array<{
    title: string;
    url: string;
    publicationDate: string | null;
    retrievedAtUtc: string;
    pageRetrievedAtUtc: string | null;
    pageStatus: "retrieved-unverified" | "search-snippet-only" | "not_classified";
  }>;
  claimTruthStatus: "not_assessed";
  publisherAuthenticityStatus: "not_authenticated";
  sourceIndependenceStatus: "not_assessed";
  eventDatePolicy: "not_inferred";
  interpretation: "risk_verified_source_capture_integrity_only";
}

export function createEntityCoreVerifiedNewsConsumption(
  input: EntityCoreVerifiedNewsConsumptionInput,
): Promise<EntityCoreVerifiedNewsConsumption>;
