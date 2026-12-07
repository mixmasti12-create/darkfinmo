export interface EntityCoreLocalDocumentManifestEntry {
  fileName: string;
  kind: "text" | "markdown" | "csv" | "jsonl" | "source-code" | "word" | "spreadsheet" | "pdf";
  fileSize: number;
  extractedCharacters: number;
  chunkCount: number;
  parserWarningCount: number;
  extractedTextSha256: string;
}

export interface EntityCoreLocalDocumentCommanderReport {
  reportText: string;
  draftAnswer: string;
  evidenceRefs: string[];
  localDocumentManifest: EntityCoreLocalDocumentManifestEntry[];
}

export interface EntityCoreLocalDocumentReviewCheck {
  checkId: string;
  status: "passed" | "failed";
}

export interface EntityCoreLocalDocumentReportReview {
  verificationStatus: "passed" | "failed";
  checks: readonly EntityCoreLocalDocumentReviewCheck[];
  summary: string;
}

export declare const LOCAL_DOCUMENT_REPORT_LIMITATIONS: string;

export declare function createEntityCoreLocalDocumentManifest(
  files: readonly {
    fileName: string;
    kind: EntityCoreLocalDocumentManifestEntry["kind"];
    fileSize: number;
    chunks: readonly { title: string; content: string }[];
    warnings?: readonly string[];
  }[],
): Promise<readonly EntityCoreLocalDocumentManifestEntry[]>;

export declare function buildEntityCoreLocalDocumentReportText(
  answer: string,
  manifest: readonly EntityCoreLocalDocumentManifestEntry[],
): string;

export declare function verifyEntityCoreLocalDocumentReport(input?: {
  commanderReport?: unknown;
  expectedManifest?: readonly EntityCoreLocalDocumentManifestEntry[];
}): EntityCoreLocalDocumentReportReview;
