export type FinanceSourceIdentityCategory = "publisher" | "official";

export interface FinanceSourceIdentity {
  category: FinanceSourceIdentityCategory;
  canonicalName: string;
  domain: string;
  identityGroup: string;
}

export interface FinanceSourceDomainGroup {
  kind: "registered_identity" | "unregistered_hostname";
  canonicalName: string | null;
  category: FinanceSourceIdentityCategory | null;
  domains: string[];
  hostnames: string[];
  sourceCount: number;
}

export interface FinanceSourceDomainReview {
  version: 1;
  reviewedSourceCount: number;
  validSourceCount: number;
  invalidSourceCount: number;
  registeredIdentityGroupCount: number;
  unregisteredHostnameGroupCount: number;
  groups: FinanceSourceDomainGroup[];
  publisherAuthenticityStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  claimTruthStatus: "not_assessed";
}

export function getFinanceSourceIdentityForUrl(
  sourceUrl: string,
  expectedCategory?: FinanceSourceIdentityCategory | null,
): FinanceSourceIdentity | null;

export function matchFinanceSourceLabelToHostname(
  sourceUrl: string,
  sourceName: string,
  sourceCategory: FinanceSourceIdentityCategory,
): { matches: boolean; canonicalName: string | null; domain: string | null };

export function summarizeFinanceSourceDomainGroups(
  sources: readonly (string | { url?: string | null } | null | undefined)[],
): FinanceSourceDomainReview;
