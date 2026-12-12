export interface EntityCoreSourceIdentityCoverage {
  version: 1;
  sourceUrlCount: number;
  distinctHostnameCount: number;
  retrievedPageCount: number;
  snippetOnlyCount: number;
  registeredIdentityCount: number;
  registeredIdentities: Array<{
    canonicalName: string;
    category: "publisher" | "official";
    domain: string;
    sourceUrlCount: number;
  }>;
  unregisteredHostCount: number;
  unregisteredHosts: string[];
  publisherAuthenticityStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  claimTruthStatus: "not_assessed";
  summary: string;
}

export function summarizeEntityCoreSourceIdentityCoverage(
  sources: readonly unknown[],
): EntityCoreSourceIdentityCoverage;
