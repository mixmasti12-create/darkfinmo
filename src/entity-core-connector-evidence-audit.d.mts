export type EntityConnectorProvider = "github" | "render";

export interface EntityConnectorEvidenceSource {
  title: string;
  url: string;
  snippet: string;
  publishedAt: string | null;
  retrievedAt: string;
}

export interface EntityConnectorEvidence {
  handled: true;
  provider: EntityConnectorProvider;
  context: string;
  sources: EntityConnectorEvidenceSource[];
}

export interface EntityConnectorEvidenceReviewCheck {
  checkId: string;
  status: "passed" | "failed";
}

export interface EntityConnectorEvidenceReview {
  verificationStatus: "passed" | "failed";
  summary: string;
  checks: ReadonlyArray<Readonly<EntityConnectorEvidenceReviewCheck>>;
}

export declare const CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS: readonly string[];

export declare function verifyEntityConnectorEvidence(
  connectorEvidence: unknown,
  expectedProvider: EntityConnectorProvider,
): EntityConnectorEvidenceReview;
