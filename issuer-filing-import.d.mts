export type IssuerFilingFormat = "csv" | "xml" | "xbrl";
export type IssuerFilingAuditStatus = "audited" | "unaudited" | "limited_review" | "unknown";
export type IssuerFilingStatementBasis = "standalone" | "consolidated" | "unknown";
export type IssuerFilingRevisionStatus = "original" | "revised";
export interface IssuerFilingInstrumentInput {
  symbol: string;
  name: string;
  exchangeId: "nse-equity" | "bse-equity";
  currency?: string | null;
}
export interface ParseIssuerFilingOptions {
  format: IssuerFilingFormat;
  fileName: string;
  fileBytes?: number;
  instrument: IssuerFilingInstrumentInput;
  currency: string;
  filing: {
    sourceUrl: string;
    filedAt: string;
    reportingPeriodEnd: string;
    revisionStatus: IssuerFilingRevisionStatus;
    revisedAt?: string;
    auditStatus: IssuerFilingAuditStatus;
    statementBasis: IssuerFilingStatementBasis;
  };
  reviewConfirmed: boolean;
}
export interface IssuerFilingFact {
  concept: string;
  localName: string;
  label: string | null;
  rawValue: string;
  value: number;
  unit: string;
  currency: string | null;
  contextId: string | null;
  period: { type: "instant" | "duration"; start: string | null; end: string };
  entityIdentifier: string | null;
  dimensions: Array<{ dimension: string; member: string; kind: string }>;
  decimals: string | null;
  sourceFactFormat: string;
  mappingStatus: string;
}
export interface IssuerFilingRecord {
  schemaVersion: number;
  product: "DarkFinMo";
  recordType: "user_supplied_issuer_filing_facts";
  instrument: {
    symbol: string;
    companyName: string;
    exchangeId: string;
    exchange: string;
    currency: string;
    identityStatus: string;
  };
  filing: {
    sourceUrl: string;
    filedAt: string;
    reportingPeriodEnd: string;
    revisionStatus: string;
    revisedAt: string | null;
    auditStatus: string;
    statementBasis: string;
    sourceFileName: string;
    sourceFileBytes: number;
    contentHashAlgorithm: "SHA-256";
    contentHash: string | null;
    sourceVerification: string;
    rightsStatus: string;
  };
  reviewConfirmedByUser: true;
  parser: { format: string; implementation: string };
  xbrl: { entityIdentifiers: string[]; taxonomyConceptsMapped: false; automaticFundamentalMapping: false };
  facts: IssuerFilingFact[];
  validation: {
    status: "review_required" | "ready_for_manual_review";
    checkedAt: string;
    factCount: number;
    warnings: string[];
    sourceVerified: false;
    rightsVerified: false;
    actionability: "not_eligible_for_forecasting";
  };
  limitations: string[];
}
export const ISSUER_FILING_IMPORT_SCHEMA_VERSION: number;
export const ISSUER_FILING_MAX_BYTES: number;
export const ISSUER_FILING_MAX_FACTS: number;
export function parseIssuerFilingFile(source: string, options: ParseIssuerFilingOptions): Promise<IssuerFilingRecord>;
