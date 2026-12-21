export interface VerifiedDataScoutBriefOptions {
  api: <T = Record<string, unknown>>(
    path: string,
    method?: "GET" | "POST",
    body?: unknown,
  ) => Promise<T>;
  agentId: string;
  missionId: string;
  parentTaskId: string;
  dataScoutTaskId: string;
  query: string;
}

export interface VerifiedDataScoutBriefOutput {
  toolId: "news-source-triage";
  summary: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  evidenceFactIds: string[];
  calculationIds: [];
}

export function consumeVerifiedDataScoutBrief(
  options: VerifiedDataScoutBriefOptions,
): Promise<VerifiedDataScoutBriefOutput>;

export interface VerifyDataScoutNewsIntegrityOptions {
  targetTask: Record<string, unknown>;
  targetRun: Record<string, unknown>;
  artifact: Record<string, unknown>;
  evidence: Array<Record<string, unknown>>;
  allTasks: Array<Record<string, unknown>>;
  allArtifacts: Array<Record<string, unknown>>;
  allRuns: Array<Record<string, unknown>>;
  allVerifications: Array<Record<string, unknown>>;
  allToolInvocations: Array<Record<string, unknown>>;
}

export interface DataScoutNewsIntegrityResult {
  applicable: boolean;
  dataScoutNewsIntegrityPass: boolean;
  uxVerifiedDataScoutLineagePass: boolean;
  newsEvidenceContentHashesMatch: boolean;
  newsEvidenceOwnershipPass: boolean;
  newsSearchCaptureBoundaryPass: boolean;
  newsEvidenceDiagnostics: Array<{
    factId: string | null;
    checks: Record<string, boolean>;
  }>;
  uxVerifiedDataScoutLineageDiagnostics?: Record<string, boolean | number>;
}

export function verifyDataScoutNewsIntegrity(
  options: VerifyDataScoutNewsIntegrityOptions,
): Promise<DataScoutNewsIntegrityResult>;
