export type EntityCoreConnectorProvider = "github" | "render";

export interface EntityCoreConnectorEvidenceSource {
  title: string;
  url: string;
  publishedAt: string | null;
}

export interface EntityCoreConnectorEvidenceManifest {
  provider: EntityCoreConnectorProvider;
  contextCharacters: number;
  contextSha256: string;
  sources: readonly EntityCoreConnectorEvidenceSource[];
}

export interface EntityCoreConnectorCommanderReport {
  reportText: string;
  draftAnswer: string;
  evidenceRefs: string[];
  connectorEvidenceManifest: EntityCoreConnectorEvidenceManifest;
}

export interface EntityCoreConnectorReportReviewCheck {
  checkId: string;
  status: "passed" | "failed";
}

export interface EntityCoreConnectorReportReview {
  verificationStatus: "passed" | "failed";
  checks: readonly EntityCoreConnectorReportReviewCheck[];
  summary: string;
}

export declare const CONNECTOR_REPORT_LIMITATIONS: string;

export declare function createEntityCoreConnectorEvidenceManifest(
  provider: EntityCoreConnectorProvider,
  connectorRead: unknown,
): Promise<EntityCoreConnectorEvidenceManifest>;

export declare function buildEntityCoreConnectorReportText(
  answer: string,
  manifest: EntityCoreConnectorEvidenceManifest,
): string;

export declare function verifyEntityCoreConnectorReport(input?: {
  expectedProvider?: EntityCoreConnectorProvider;
  expectedManifest?: EntityCoreConnectorEvidenceManifest;
  dataScoutManifest?: EntityCoreConnectorEvidenceManifest;
  commanderReport?: unknown;
}): EntityCoreConnectorReportReview;
