export interface NewsEventGroup {
  eventId: string;
  eventDate: string | null;
  title: string;
  identityBasis: "same-canonical-source-url" | "exact-normalized-title-and-event-date" | "single-report-no-safe-match";
  identityStatus: "single-report" | "duplicate-source-candidate" | "same-event-candidate";
  sourceIndexes: number[];
  sourceCount: number;
  distinctPublisherCount: number;
  publishers: string[];
  canonicalSourceUrls: string[];
  duplicateSourceCopies: number;
  claimWordingVaries: boolean;
  claimVariantCount: number;
  titleVariantCount: number;
  requiresReview: true;
  verificationStatus: "unverified-grouping-candidate";
}
export interface NewsEventGrouping {
  groups: NewsEventGroup[];
  relatedCandidates: Array<{
    leftEventId: string;
    rightEventId: string;
    eventDate: string;
    headlineSimilarity: number;
    status: "related-candidate-not-merged";
    requiresHumanOrSourceReview: true;
  }>;
  sourceAssignments: Array<{
    sourceIndex: number;
    eventId: string | null;
    identityBasis: string;
    identityStatus: string;
  }>;
  note: string;
}
export function buildNewsEventGroups(input: unknown[]): NewsEventGrouping;
