export interface EntityCorePublicResearchSource {
  title: string;
  url: string;
  publishedAt?: string | null;
  retrievedAt: string;
}

export interface EntityCorePublicResearchReport {
  reportText: string;
  draftAnswer: string;
  evidenceRefs: string[];
  acceptedSourceUrls: string[];
}

export interface EntityCorePublicResearchReportCheck {
  checkId: string;
  status: "passed" | "failed";
  summary: string;
}

export interface EntityCorePublicResearchReportReview {
  verificationStatus: "passed" | "failed";
  checks: ReadonlyArray<Readonly<EntityCorePublicResearchReportCheck>>;
  summary: string;
  reportText: string;
  evidenceRefs: string[];
}

export function buildEntityCorePublicResearchReport(input?: {
  draftAnswer?: unknown;
  sources?: EntityCorePublicResearchSource[];
  evidenceRefs?: unknown;
}): EntityCorePublicResearchReport;

export function verifyEntityCorePublicResearchReport(input?: {
  commanderReport?: { reportText?: unknown; evidenceRefs?: unknown } | null;
  draftAnswer?: unknown;
  acceptedSources?: EntityCorePublicResearchSource[];
  expectedEvidenceRefs?: string[];
}): EntityCorePublicResearchReportReview;
