export type EntityCoreSourceDiversityIdentity = {
  canonicalName: string;
  category: "publisher" | "official";
};

export type EntityCoreSourceDiversity = {
  version: 1;
  sourceCount: number;
  /** Retrieved page content; retrieval does not establish truth or authenticity. */
  retrievedPageCount: number;
  /** Accepted URLs that remained at search-snippet-only status. */
  snippetOnlyCount: number;
  /** Accepted URLs whose capture status was absent or not recognized. */
  unclassifiedCount: number;
  captureCoverageStatus:
    | "no_sources"
    | "all_pages_retrieved_unverified"
    | "all_search_snippet_only"
    | "mixed_retrieved_and_search_snippets"
    | "unclassified_capture_status";
  uniqueHostCount: number;
  registeredIdentityCount: number;
  registeredPublisherCount: number;
  registeredOfficialCount: number;
  unregisteredHostCount: number;
  registeredIdentities: EntityCoreSourceDiversityIdentity[];
  status: "no_sources" | "single_hostname" | "multiple_hostnames" | "multiple_registered_domain_labels";
  interpretation: "domain_registry_diversity_only_not_publisher_independence";
  publisherAuthenticityStatus: "not_assessed";
  documentAuthorshipStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  claimTruthStatus: "not_assessed";
  contentReuseRightsStatus: "not_assessed";
};

export function assessEntityCoreSourceDiversity(
  sources: readonly { url?: unknown }[],
): EntityCoreSourceDiversity;


/** Owner-facing summary of metadata-only hostname registry coverage. */
export function formatEntityCoreSourceDiversitySummary(
  value: EntityCoreSourceDiversity | null | undefined,
): string;
