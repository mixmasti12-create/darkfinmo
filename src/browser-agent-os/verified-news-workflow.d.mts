export interface VerifiedNewsTaskRecord {
  [key: string]: unknown;
  taskId: string;
  missionId: string;
  agentId: string;
  taskType: string;
  status: string;
  outputHash?: string | null;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
}
export interface VerifiedNewsArtifactRecord {
  [key: string]: unknown;
  artifactId: string;
  missionId: string;
  taskId: string;
  contentHash: string;
  content: Record<string, unknown>;
}
export interface VerifiedNewsInvocationRecord {
  [key: string]: unknown;
  invocationId: string;
  taskId: string;
  missionId: string;
  agentId: string;
  runId: string;
  toolId: string;
  status: string;
  inputHash?: string | null;
  outputHash?: string | null;
}
export interface VerifiedNewsSourceFact {
  [key: string]: unknown;
  factId: string;
  missionId: string;
  taskId: string;
  agentId: string;
  sourceName?: string | null;
  publicationDate?: string | null;
  eventDate?: string | null;
  claim: string;
  sourceLocation: string;
  retrievedAtUtc: string;
  freshness?: { status: string; [key: string]: unknown };
  content: string;
  contentSha256: string;
}
export interface VerifiedBrowserNewsBriefInput {
  parentTask: VerifiedNewsTaskRecord;
  dataScoutTask: VerifiedNewsTaskRecord;
  dataScoutArtifact: VerifiedNewsArtifactRecord;
  dataScoutInvocations: VerifiedNewsInvocationRecord[];
  sourceFacts: VerifiedNewsSourceFact[];
  verification: Record<string, unknown>;
  reviewerTask: VerifiedNewsTaskRecord;
  reviewerArtifact: VerifiedNewsArtifactRecord;
  reviewerInvocations: VerifiedNewsInvocationRecord[];
}
export interface VerifiedBrowserNewsBrief {
  status: "ready";
  parentTaskId: string;
  dataScoutTaskId: string;
  dataScoutOutputHash: string;
  riskVerificationId: string;
  riskReviewerTaskId: string;
  riskReviewerInvocationId: string;
  sourceCount: number;
  sourceFactIds: readonly string[];
  sources: readonly Record<string, unknown>[];
  claimTruthStatus: "not_assessed";
  publisherAuthenticityStatus: "not_authenticated";
  sourceIndependenceStatus: "not_assessed";
  eventDateSemanticsStatus: "not_classified";
  investmentMeritStatus: "not_assessed";
  interpretation: string;
  limitations: readonly string[];
}
export function buildVerifiedBrowserDataScoutNewsBrief(
  input: VerifiedBrowserNewsBriefInput,
): Promise<VerifiedBrowserNewsBrief>;
