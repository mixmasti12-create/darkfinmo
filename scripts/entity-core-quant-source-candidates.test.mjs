import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createInitialEntityState,
  createEntityTaskRecord,
  getEntityTaskCapabilityCheckpoint,
  recordEntityTaskCapabilityCheckpoint,
} from "../src/autonomous-entity-core.ts";
import { summarizeFinanceSourceDomainGroups } from "../agent-os/finance-source-identity.mjs";
import {
  assessEntityCoreQuantSourceCandidates,
  createEntityCoreQuantSourceSensitivity,
  extractEntityCoreQuantSourceCandidates,
  normalizeEntityCoreQuantSourceCandidateReview,
  normalizeEntityCoreQuantSourceSensitivity,
  reviewEntityCoreQuantSourceSensitivity,
  sanitizeEntityCoreCapturedPageExcerpt,
  sha256EntityCoreSourceText,
} from "../src/entity-core-quant-source-candidates.mjs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

test("source-origin grouping is bounded and never represents domain labels as publisher independence", () => {
  const review = summarizeFinanceSourceDomainGroups([
    "https://www.reuters.com/markets/example",
    "https://reuters.com/world/example",
    "https://www.bbc.co.uk/news/example",
    "https://www.bbc.com/news/example",
    "https://research.example.org/report",
    "http://insecure.example.net/report",
  ]);

  assert.equal(review.version, 1);
  assert.equal(review.reviewedSourceCount, 6);
  assert.equal(review.validSourceCount, 5);
  assert.equal(review.invalidSourceCount, 1);
  assert.equal(review.registeredIdentityGroupCount, 2);
  assert.equal(review.unregisteredHostnameGroupCount, 1);
  assert.deepEqual(review.groups.map((group) => [group.canonicalName, group.sourceCount]), [
    ["BBC", 2],
    ["Reuters", 2],
    [null, 1],
  ]);
  assert.deepEqual(review.groups[0].domains, ["bbc.com", "bbc.co.uk"]);
  assert.deepEqual(review.groups[1].hostnames, ["reuters.com", "www.reuters.com"]);
  assert.equal(review.publisherAuthenticityStatus, "not_assessed");
  assert.equal(review.sourceIndependenceStatus, "not_assessed");
  assert.equal(review.claimTruthStatus, "not_assessed");

  const bounded = summarizeFinanceSourceDomainGroups(Array.from({ length: 8 }, (_, index) =>
    "https://host" + index + ".example/news"));
  assert.equal(bounded.reviewedSourceCount, 6, "the diagnostic must not inspect more than six sources");
  assert.equal(bounded.unregisteredHostnameGroupCount, 6);
});

async function capturedSource(pageExcerpt, overrides = {}) {
  const capturedAt = overrides.pageRetrievedAt ?? new Date().toISOString();
  return {
    title: "Issuer annual results",
    url: "https://investor.example.com/results/fy2025",
    snippet: "Search snippets remain unverified.",
    publishedAt: "2026-05-01",
    retrievedAt: capturedAt,
    pageTitle: "Annual results",
    pagePublishedAt: "2026-05-01",
    pageRetrievedAt: capturedAt,
    pageExcerpt,
    pageExcerptSha256: await sha256EntityCoreSourceText(pageExcerpt),
    pageStatus: "retrieved-unverified",
    ...overrides,
  };
}

const oneClaim = "Apple Inc. reported revenue of USD 95 billion for FY 2025.";

test("captured page normalization preserves printable issuer text and numeric claims", () => {
  assert.equal(
    sanitizeEntityCoreCapturedPageExcerpt(oneClaim + "\u0001\u001f"),
    oneClaim,
  );
  assert.equal(
    sanitizeEntityCoreCapturedPageExcerpt("  " + oneClaim + "  "),
    oneClaim,
  );
});


test("Risk compares matching captured claim values without asserting independent corroboration", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://investor.example.com/results/fy2025",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://filings.example.net/company/apple/fy2025",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  assert.equal(review.status, "ambiguous", "Matching values from multiple pages do not auto-select a Quant base.");
  assert.equal(review.candidate, null);
  assert.equal(review.crossSourceComparison.status, "values_agree");
  assert.equal(review.crossSourceComparison.candidateCount, 2);
  assert.equal(review.crossSourceComparison.groups.length, 1);
  const group = review.crossSourceComparison.groups[0];
  assert.equal(group.sourceCount, 2);
  assert.equal(group.distinctHostCount, 2);
  assert.deepEqual(group.values, [95_000_000_000]);
  assert.equal(review.crossSourceComparison.claimAssessmentVersion, 1);
  assert.equal(group.claimAssessment.status, "matching_values_unverified");
  assert.equal(group.claimAssessment.valueComparisonStatus, "values_agree");
  assert.equal(group.claimAssessment.corroborationStatus, "not_assessed");
  assert.equal(group.claimAssessment.publisherAuthenticityStatus, "not_assessed");
  assert.equal(group.claimAssessment.documentAuthorshipStatus, "not_assessed");
  assert.equal(group.claimAssessment.sourceIndependenceStatus, "not_assessed");
  assert.equal(group.claimAssessment.claimTruthStatus, "not_assessed");
  assert.equal(group.claimAssessment.contentReuseRightsStatus, "not_assessed");
  assert.equal(review.crossSourceComparison.claimTruthStatus, "not_assessed");
  assert.equal(review.crossSourceComparison.sourceIndependenceStatus, "not_assessed");
  assert.equal(review.crossSourceComparison.interpretation, "observed_value_comparison_not_claim_verification");
  assert.match(review.crossSourceComparisonHash ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview(review).crossSourceComparisonHash, review.crossSourceComparisonHash);

  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second],
    candidateReview: review,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "passed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "cross_source_value_comparison_matches_independent_reextraction" && item.status === "passed"));
});

test("Risk binds the claim-level assessment and preserves prior capture-lineage comparison receipts", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://investor.example.com/results/fy2025",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://filings.example.net/company/apple/fy2025",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  const comparison = review.crossSourceComparison;
  assert.equal(comparison.claimAssessmentVersion, 1);
  assert.equal(comparison.groups[0].claimAssessment.status, "matching_values_unverified");
  assert.equal(comparison.groups[0].claimAssessment.corroborationStatus, "not_assessed");

  const tamperedComparison = {
    ...comparison,
    groups: comparison.groups.map((group) => ({
      ...group,
      claimAssessment: {
        ...group.claimAssessment,
        corroborationStatus: "independent_sources",
      },
    })),
  };
  const tampered = {
    ...review,
    crossSourceComparison: tamperedComparison,
    crossSourceComparisonHash: await sha256EntityCoreSourceText(JSON.stringify(tamperedComparison)),
  };
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview(tampered), null,
    "the normalizer must reject a claim assessment that upgrades unassessed corroboration");
  const rejected = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second], candidateReview: tampered, sensitivity: null,
  });
  assert.equal(rejected.verificationStatus, "failed");
  assert.ok(rejected.checks.some((item) =>
    item.checkId === "cross_source_value_comparison_matches_independent_reextraction" && item.status === "failed"));

  const { claimAssessmentVersion, ...legacyBase } = comparison;
  const legacyComparison = {
    ...legacyBase,
    groups: legacyBase.groups.map(({ claimAssessment, ...group }) => group),
  };
  const legacyReceipt = {
    ...review,
    crossSourceComparison: legacyComparison,
    crossSourceComparisonHash: await sha256EntityCoreSourceText(JSON.stringify(legacyComparison)),
  };
  assert.ok(normalizeEntityCoreQuantSourceCandidateReview(legacyReceipt));
  const legacyRisk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second], candidateReview: legacyReceipt, sensitivity: null,
  });
  assert.equal(legacyRisk.verificationStatus, "passed",
    "PR #498 capture-lineage receipts without the new assessment remain compatible");
});

test("repeated identical capture URLs do not count twice as distinct comparison sources", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://investor.example.com/results/fy2025",
  });
  const duplicate = await capturedSource(oneClaim, {
    url: "https://investor.example.com/results/fy2025",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, duplicate]);
  assert.equal(review.status, "ambiguous");
  assert.equal(review.candidateCount, 2);
  assert.equal(review.crossSourceComparison.candidateCount, 1);
  assert.equal(review.crossSourceComparison.groups[0].sourceCount, 1);
  assert.equal(review.crossSourceComparison.groups[0].status, "single_source");
  assert.equal(review.crossSourceComparison.coverageLimited, false);
  assert.ok(normalizeEntityCoreQuantSourceCandidateReview(review));
});

test("Risk reports differing values as a conflict and does not create a source-derived sensitivity", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://investor.example.com/results/fy2025",
  });
  const second = await capturedSource("Apple Inc. reported revenue of USD 96 billion for FY 2025.", {
    url: "https://filings.example.net/company/apple/fy2025",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  assert.equal(review.status, "ambiguous");
  assert.equal(review.candidate, null);
  assert.equal(review.crossSourceComparison.status, "values_conflict");
  assert.equal(review.crossSourceComparison.groups[0].sourceCount, 2);
  assert.deepEqual(review.crossSourceComparison.groups[0].values, [95_000_000_000, 96_000_000_000]);
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second],
    candidateReview: review,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "passed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "source_candidate_sensitivity_not_fabricated_when_unavailable" && item.status === "passed"));
});

test("comparison keeps same-host URLs distinct but never infers publisher independence", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://example.com/investor/fy2025",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://example.com/filings/fy2025",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  const group = review.crossSourceComparison.groups[0];
  assert.equal(group.status, "values_agree");
  assert.equal(group.sourceCount, 2);
  assert.equal(group.distinctHostCount, 1);
  assert.equal(review.crossSourceComparison.sourceIndependenceStatus, "not_assessed");
});

test("registered hostname aliases collapse to one domain identity without implying independence", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://news.bbc.com/business/results/fy2025",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://www.bbc.co.uk/business/results/fy2025",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  const group = review.crossSourceComparison.groups[0];

  assert.equal(review.crossSourceComparison.identityRegistryVersion, 1);
  assert.equal(group.sourceCount, 2);
  assert.equal(group.distinctHostCount, 2);
  assert.equal(group.registeredIdentityCount, 1);
  assert.deepEqual(group.registeredIdentities.map((item) => item.canonicalName), ["BBC"]);
  assert.equal(group.unregisteredHostCount, 0);
  assert.ok(group.sources.every((source) => source.registeredDomainIdentity?.identityGroup === "bbc"));
  assert.equal(review.crossSourceComparison.sourceIndependenceStatus, "not_assessed");
  assert.equal(review.crossSourceComparison.claimTruthStatus, "not_assessed");
  assert.ok(normalizeEntityCoreQuantSourceCandidateReview(review));

  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second],
    candidateReview: review,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "passed");
});

test("comparison source indexes join each captured claim to Risk-verified publication and retrieval chronology", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://investor.example.com/results/fy2025",
    publishedAt: "2026-12-04",
    pagePublishedAt: "2026-12-03",
    retrievedAt: "2026-12-08T10:59:00.000Z",
    pageRetrievedAt: "2026-12-08T11:00:00.000Z",
    pageFinalUrl: "https://investor.example.com/results/fy2025",
    pageFinalUrlStatus: "reported_unverified",
    pageCanonicalUrl: "https://investor.example.com/results/fy2025",
    pageCanonicalUrlStatus: "declared_unverified",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://filings.example.net/company/apple/fy2025",
    publishedAt: "2026-12-05",
    pagePublishedAt: null,
    pageRetrievedAt: "2026-12-09T11:00:00.000Z",
    pageFinalUrl: "https://filings.example.net/company/apple/fy2025",
    pageFinalUrlStatus: "reported_unverified",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  assert.equal(review.status, "ambiguous", "Both recent captured claims must be retained for comparison.");
  assert.equal(review.candidateCount, 2);
  const comparison = review.crossSourceComparison;
  assert.equal(comparison.groups.length, 1);
  const group = comparison.groups[0];

  assert.equal(comparison.captureLineageVersion, 1);
  assert.equal(group.sources.length, 2);
  assert.deepEqual(
    group.sources.flatMap((source) => source.sourceIndices).sort((left, right) => left - right),
    [0, 1],
    "Each captured claim source must link to its original source index regardless of URL display ordering.",
  );
  for (const source of group.sources) {
    for (const sourceIndex of source.sourceIndices) {
      const lineage = review.sourceDateLineage.find((item) => item.sourceIndex === sourceIndex);
      assert.ok(lineage, "Every comparison source must resolve to a source-date lineage record.");
      const captured = sourceIndex === 0 ? first : second;
      assert.equal(lineage.sourceUrl, captured.url);
      assert.equal(lineage.sourcePageHash, captured.pageExcerptSha256);
      assert.equal(lineage.eventDate, null);
      assert.equal(lineage.eventDateStatus, "not_extracted");
      assert.equal(lineage.sourceRightsStatus, "not_assessed");
    }
  }
  assert.equal(review.sourceDateLineage.find((item) => item.sourceIndex === 0).searchProviderPublicationDate, "2026-12-04T00:00:00.000Z");
  assert.equal(review.sourceDateLineage.find((item) => item.sourceIndex === 0).publisherPagePublicationDate, "2026-12-03T00:00:00.000Z");
  assert.equal(review.sourceDateLineage.find((item) => item.sourceIndex === 1).publisherPagePublicationDateStatus, "not_reported");

  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second],
    candidateReview: review,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "passed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "cross_source_value_comparison_matches_independent_reextraction" && item.status === "passed"));
  assert.ok(normalizeEntityCoreQuantSourceCandidateReview(review));
});

test("Risk rejects a source-index link that no longer matches the captured claim", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://investor.example.com/results/fy2025",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://filings.example.net/company/apple/fy2025",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  const tampered = {
    ...review,
    crossSourceComparison: {
      ...review.crossSourceComparison,
      groups: review.crossSourceComparison.groups.map((group) => ({
        ...group,
        sources: group.sources.map((source) => source.sourceIndices?.includes(0)
          ? { ...source, sourceIndices: [5] }
          : source),
      })),
    },
  };
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second],
    candidateReview: tampered,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "failed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "cross_source_value_comparison_matches_independent_reextraction" && item.status === "failed"));
});

test("identity-registry comparison receipts from before capture-lineage links remain verifiable", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://news.bbc.com/business/results/fy2025",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://www.bbc.co.uk/business/results/fy2025",
  });
  const current = await assessEntityCoreQuantSourceCandidates([first, second]);
  const comparison = current.crossSourceComparison;
  const identityOnlyComparison = {
    version: comparison.version,
    identityRegistryVersion: 1,
    status: comparison.status,
    candidateCount: comparison.candidateCount,
    coverageLimited: comparison.coverageLimited,
    groups: comparison.groups.map((group) => ({
      entityKey: group.entityKey,
      entityLabel: group.entityLabel,
      metricKey: group.metricKey,
      reportingPeriodKey: group.reportingPeriodKey,
      unitKey: group.unitKey,
      candidateCount: group.candidateCount,
      sourceCount: group.sourceCount,
      distinctHostCount: group.distinctHostCount,
      registeredIdentityCount: group.registeredIdentityCount,
      registeredIdentities: group.registeredIdentities,
      unregisteredHostCount: group.unregisteredHostCount,
      values: group.values,
      sources: group.sources.map((source) => ({
        sourceUrl: source.sourceUrl,
        host: source.host,
        registeredDomainIdentity: source.registeredDomainIdentity,
        candidateIds: source.candidateIds,
        normalizedValues: source.normalizedValues,
      })),
      status: group.status,
    })),
    claimTruthStatus: comparison.claimTruthStatus,
    sourceIndependenceStatus: comparison.sourceIndependenceStatus,
    interpretation: comparison.interpretation,
    summary: comparison.summary,
  };
  const identityOnlyReceipt = {
    ...current,
    crossSourceComparison: identityOnlyComparison,
    crossSourceComparisonHash: await sha256EntityCoreSourceText(JSON.stringify(identityOnlyComparison)),
  };
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second],
    candidateReview: identityOnlyReceipt,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "passed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "cross_source_value_comparison_matches_independent_reextraction" && item.status === "passed"));
});

test("registered publisher labels remain descriptive and do not promote publisher independence", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://www.reuters.com/markets/company-results",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://www.bloomberg.com/news/company-results",
  });
  const unknown = await capturedSource(oneClaim, {
    url: "https://unlisted-finance.example/results",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second, unknown]);
  const group = review.crossSourceComparison.groups[0];

  assert.equal(group.registeredIdentityCount, 2);
  assert.deepEqual(
    group.registeredIdentities.map((item) => item.canonicalName).sort(),
    ["Bloomberg", "Reuters"],
  );
  assert.equal(group.unregisteredHostCount, 1);
  assert.equal(group.sources.find((source) => source.host === "unlisted-finance.example").registeredDomainIdentity, null);
  assert.equal(review.crossSourceComparison.claimTruthStatus, "not_assessed");
  assert.equal(review.crossSourceComparison.sourceIndependenceStatus, "not_assessed");

  const tampered = {
    ...review,
    crossSourceComparison: {
      ...review.crossSourceComparison,
      groups: review.crossSourceComparison.groups.map((item) => ({
        ...item,
        sources: item.sources.map((source) => source.host === "www.reuters.com"
          ? {
            ...source,
            registeredDomainIdentity: {
              category: "publisher",
              canonicalName: "Bloomberg",
              domain: "bloomberg.com",
              identityGroup: "bloomberg",
            },
          }
          : source),
      })),
    },
  };
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview(tampered), null);
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second, unknown],
    candidateReview: tampered,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "failed");
});

test("legacy source-comparison receipts remain verifiable after hostname registry enrichment", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://news.bbc.com/business/results/fy2025",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://www.bbc.co.uk/business/results/fy2025",
  });
  const current = await assessEntityCoreQuantSourceCandidates([first, second]);
  const comparison = current.crossSourceComparison;
  const legacyComparison = {
    version: comparison.version,
    status: comparison.status,
    candidateCount: comparison.candidateCount,
    coverageLimited: comparison.coverageLimited,
    groups: comparison.groups.map((group) => ({
      entityKey: group.entityKey,
      entityLabel: group.entityLabel,
      metricKey: group.metricKey,
      reportingPeriodKey: group.reportingPeriodKey,
      unitKey: group.unitKey,
      candidateCount: group.candidateCount,
      sourceCount: group.sourceCount,
      distinctHostCount: group.distinctHostCount,
      values: group.values,
      sources: group.sources.map((source) => ({
        sourceUrl: source.sourceUrl,
        host: source.host,
        candidateIds: source.candidateIds,
        normalizedValues: source.normalizedValues,
      })),
      status: group.status,
    })),
    claimTruthStatus: comparison.claimTruthStatus,
    sourceIndependenceStatus: comparison.sourceIndependenceStatus,
    interpretation: comparison.interpretation,
    summary: comparison.groups.length === 0
      ? "No hash-matched numeric claims were available for source-value comparison. Claim truth and source independence remain unassessed."
      : "Compared up to " + comparison.candidateCount + " bounded numeric claim candidate(s) across " + comparison.groups.length
        + " entity/metric/period/unit scope(s). Agreement or conflict describes captured values only; it does not establish claim truth or source independence."
        + (comparison.coverageLimited ? " The three-candidate extraction limit was reached, so additional claims may be unexamined." : ""),
  };
  const legacyReceipt = {
    ...current,
    crossSourceComparison: legacyComparison,
    crossSourceComparisonHash: await sha256EntityCoreSourceText(JSON.stringify(legacyComparison)),
  };

  assert.ok(normalizeEntityCoreQuantSourceCandidateReview(legacyReceipt));
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second],
    candidateReview: legacyReceipt,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "passed");
});

test("comparison identifies conflicting values within one captured source separately from cross-source disagreement", async () => {
  const source = await capturedSource(
    "Apple Inc. reported revenue of USD 95 billion for FY 2025. Apple Inc. reported revenue of USD 96 billion for FY 2025.",
  );
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "ambiguous");
  assert.equal(review.candidate, null);
  assert.equal(review.crossSourceComparison.status, "within_source_conflict");
  assert.equal(review.crossSourceComparison.groups[0].sourceCount, 1);
  assert.deepEqual(review.crossSourceComparison.groups[0].values, [95_000_000_000, 96_000_000_000]);
});

test("independent Risk review rejects a tampered cross-source comparison receipt", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://investor.example.com/results/fy2025",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://filings.example.net/company/apple/fy2025",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  const tampered = {
    ...review,
    crossSourceComparison: {
      ...review.crossSourceComparison,
      groups: review.crossSourceComparison.groups.map((group) => ({
        ...group,
        values: [96_000_000_000],
      })),
    },
  };
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [first, second],
    candidateReview: tampered,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "failed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "cross_source_value_comparison_matches_independent_reextraction" && item.status === "failed"));
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview(tampered), null);
});

test("extracts one numeric claim only from an integrity-matched retrieved page", async () => {
  const source = await capturedSource(oneClaim);
  const candidates = await extractEntityCoreQuantSourceCandidates([source]);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].entityKey, "apple_inc");
  assert.equal(candidates[0].metricKey, "revenue");
  assert.equal(candidates[0].reportingPeriodKey, "FY:2025");
  assert.equal(candidates[0].normalizedValue, 95_000_000_000);
  assert.equal(candidates[0].unitKey, "currency:USD");
  assert.equal(candidates[0].claimTruthStatus, "not_assessed");
  assert.equal(candidates[0].sourceIndependenceStatus, "not_assessed");
  assert.equal(candidates[0].interpretation, "illustrative_sensitivity_not_forecast");
});


test("extracts a single currency amount with adjacent same-paragraph issuer and fiscal-quarter context", async () => {
  const paragraph = "Apple® today announced financial results for its fiscal 2026 fourth quarter ended September 26, 2026. The Company posted quarterly revenue of $114.5 billion, up 12 percent year over year.";
  const source = await capturedSource(paragraph, { entityContextHint: "Apple Inc." });
  const candidates = await extractEntityCoreQuantSourceCandidates([source]);
  assert.equal(candidates.length, 1);
  const candidate = candidates[0];
  assert.equal(candidate.entityKey, "apple_inc");
  assert.equal(candidate.entityLabel, "Apple Inc");
  assert.equal(candidate.metricKey, "revenue");
  assert.equal(candidate.reportingPeriod, "fiscal 2026 fourth quarter");
  assert.equal(candidate.reportingPeriodKey, "Q4:2026");
  assert.equal(candidate.displayValue, 114.5);
  assert.equal(candidate.normalizedValue, 114_500_000_000);
  assert.equal(candidate.unitKey, "currency:USD");
  assert.equal(candidate.contextMode, "previous_sentence_same_paragraph");
  assert.equal(candidate.contextSentenceHash, await sha256EntityCoreSourceText(
    "Apple® today announced financial results for its fiscal 2026 fourth quarter ended September 26, 2026.",
  ));
  assert.match(candidate.entityHintHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(candidate.claimTruthStatus, "not_assessed");
  assert.equal(candidate.sourceIndependenceStatus, "not_assessed");

  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "passed");
  assert.equal(review.candidate.candidateId, candidate.candidateId);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  assert.equal(sensitivity.baseValue, 114_500_000_000);
  assert.equal(sensitivity.contextMode, "previous_sentence_same_paragraph");
  assert.equal(sensitivity.contextSentenceHash, candidate.contextSentenceHash);
  assert.equal(sensitivity.entityHintHash, candidate.entityHintHash);
  assert.deepEqual(sensitivity.scenarios, [
    { label: "Bull", changePercent: 10, value: 125_950_000_000 },
    { label: "Base", changePercent: 0, value: 114_500_000_000 },
    { label: "Stress", changePercent: -10, value: 103_050_000_000 },
  ]);
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: review,
    sensitivity,
  });
  assert.equal(risk.verificationStatus, "passed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "risk_candidate_review_matches_independent_reextraction" && item.status === "passed"));
  assert.ok(risk.checks.some((item) =>
    item.checkId === "quant_source_candidate_matches_risk_receipt" && item.status === "passed"));
  assert.ok(risk.checks.some((item) =>
    item.checkId === "source_candidate_sensitivity_formula_and_hash_match" && item.status === "passed"));
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview(review).candidate.contextMode,
    "previous_sentence_same_paragraph");
  assert.equal(normalizeEntityCoreQuantSourceSensitivity(sensitivity).contextSentenceHash,
    candidate.contextSentenceHash);
});

test("contextual extraction preserves legal issuer evidence without inventing an external entity hint", async () => {
  const paragraph = "Apple Inc. announced financial results for its fiscal 2026 fourth quarter. The Company posted quarterly revenue of USD 114.5 billion, up 12 percent year over year.";
  const source = await capturedSource(paragraph);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "passed");
  assert.equal(review.candidate.entityKey, "apple_inc");
  assert.equal(review.candidate.contextMode, "previous_sentence_same_paragraph");
  assert.equal(review.candidate.entityHintHash, null);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  assert.equal(sensitivity.entityHintHash, null);
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: review,
    sensitivity,
  });
  assert.equal(risk.verificationStatus, "passed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "source_candidate_sensitivity_formula_and_hash_match" && item.status === "passed"));
});

test("Risk rejects altered contextual sentence and issuer-hint hashes", async () => {
  const paragraph = "Apple® today announced financial results for its fiscal 2026 fourth quarter. The Company posted quarterly revenue of USD 114.5 billion.";
  const source = await capturedSource(paragraph, { entityContextHint: "Apple Inc." });
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  const tamperedReview = {
    ...review,
    candidate: { ...review.candidate, contextSentenceHash: "sha256:" + "0".repeat(64) },
  };
  const failedReview = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: tamperedReview,
    sensitivity,
  });
  assert.equal(failedReview.verificationStatus, "failed");

  const tamperedSensitivity = {
    ...sensitivity,
    entityHintHash: "sha256:" + "0".repeat(64),
  };
  const failedSensitivity = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: review,
    sensitivity: tamperedSensitivity,
  });
  assert.equal(failedSensitivity.verificationStatus, "failed");
  assert.ok(failedSensitivity.checks.some((item) =>
    item.checkId === "source_candidate_sensitivity_formula_and_hash_match" && item.status === "failed"));
});

test("contextual extraction requires the hinted issuer alias in the previous sentence of the same paragraph", async () => {
  const claim = "The Company posted quarterly revenue of $114.5 billion, up 12 percent year over year.";
  const issuerContext = "Apple® today announced financial results for its fiscal 2026 fourth quarter ended September 26, 2026.";
  const mismatched = await capturedSource(issuerContext + " " + claim, { entityContextHint: "Microsoft Corporation" });
  assert.equal((await extractEntityCoreQuantSourceCandidates([mismatched])).length, 0);

  const absentHint = await capturedSource(issuerContext + " " + claim);
  assert.equal((await extractEntityCoreQuantSourceCandidates([absentHint])).length, 0);

  const differentIssuer = await capturedSource(
    issuerContext + " Microsoft Corporation reported quarterly revenue of USD 112 billion.",
    { entityContextHint: "Apple Inc." },
  );
  assert.equal((await extractEntityCoreQuantSourceCandidates([differentIssuer])).length, 0,
    "A prior Apple reporting period must not attach to a following Microsoft revenue sentence.");

  const ambiguousPriorIssuer = await capturedSource(
    "Apple Inc. and Microsoft Corporation announced results for fiscal 2026 fourth quarter. The Company posted quarterly revenue of USD 114.5 billion.",
    { entityContextHint: "Apple Inc." },
  );
  assert.equal((await extractEntityCoreQuantSourceCandidates([ambiguousPriorIssuer])).length, 0,
    "A prior sentence naming multiple issuers cannot supply unique entity context.");

  const crossParagraph = await capturedSource(issuerContext + String.fromCharCode(10) + claim, { entityContextHint: "Apple Inc." });
  assert.equal((await extractEntityCoreQuantSourceCandidates([crossParagraph])).length, 0);
});

test("contextual extraction abstains when the target sentence contains multiple currency amounts", async () => {
  const paragraph = "Apple® today announced financial results for its fiscal 2026 fourth quarter. The Company posted quarterly revenue of $114.5 billion and USD 112 billion in the same statement, up 12 percent year over year.";
  const source = await capturedSource(paragraph, { entityContextHint: "Apple Inc." });
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "not_available");
  assert.equal(review.candidate, null);
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: review,
    sensitivity: null,
  });
  assert.equal(risk.verificationStatus, "passed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "source_candidate_sensitivity_not_fabricated_when_unavailable" && item.status === "passed"));
});

test("Risk source receipt preserves separate search/page publication dates, retrieval time, reporting period, and unassessed event/rights status", async () => {
  const source = await capturedSource(oneClaim, {
    publishedAt: "2026-04-30",
    pagePublishedAt: "2026-05-01",
  });
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "passed");
  assert.match(review.sourceDateLineageHash ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.equal(review.sourceDateLineage.length, 1);
  const lineage = review.sourceDateLineage[0];
  assert.equal(lineage.searchProviderPublicationDate, "2026-04-30T00:00:00.000Z");
  assert.equal(lineage.searchProviderPublicationDateStatus, "reported_unverified");
  assert.equal(lineage.publisherPagePublicationDate, "2026-05-01T00:00:00.000Z");
  assert.equal(lineage.publisherPagePublicationDateStatus, "reported_unverified");
  assert.equal(lineage.publicationDateBasis, "publisher_page_reported");
  assert.equal(lineage.retrievalTimestamp, new Date(source.pageRetrievedAt).toISOString());
  assert.deepEqual(lineage.reportingPeriodKeys, ["FY:2025"]);
  assert.equal(lineage.eventDate, null, "A fiscal reporting period must not be represented as an event date.");
  assert.equal(lineage.eventDateStatus, "not_extracted");
  assert.equal(lineage.sourceRightsStatus, "not_assessed");
  const normalized = normalizeEntityCoreQuantSourceCandidateReview(review);
  assert.equal(normalized?.sourceDateLineageHash, review.sourceDateLineageHash);
  assert.deepEqual(normalized?.sourceDateLineage, review.sourceDateLineage);
});

test("independent Risk review rejects changed chronology metadata while preserving legacy receipt compatibility", async () => {
  const source = await capturedSource(oneClaim, {
    publishedAt: "2026-04-30",
    pagePublishedAt: "2026-05-01",
  });
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  const tampered = {
    ...review,
    sourceDateLineage: review.sourceDateLineage.map((item) => ({
      ...item,
      publisherPagePublicationDate: "2026-05-02T00:00:00.000Z",
    })),
  };
  const rejected = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: tampered,
    sensitivity,
  });
  assert.equal(rejected.verificationStatus, "failed");
  assert.ok(rejected.checks.some((item) =>
    item.checkId === "source_date_lineage_matches_independent_reextraction" && item.status === "failed"));

  const legacy = { ...review };
  delete legacy.sourceDateLineage;
  delete legacy.sourceDateLineageHash;
  const legacyReview = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: legacy,
    sensitivity,
  });
  assert.ok(legacyReview.checks.some((item) =>
    item.checkId === "source_date_lineage_matches_independent_reextraction" && item.status === "not_applicable"));
});

test("Risk receipt and Quant sensitivity preserve resolved and declared page URL lineage", async () => {
  const source = await capturedSource(oneClaim, {
    url: "https://search.example.com/result-a",
    pageFinalUrl: "https://investor.example.com/results/fy2025",
    pageFinalUrlStatus: "reported_unverified",
    pageCanonicalUrl: "https://investor.example.com/annual-results/fy2025",
    pageCanonicalUrlStatus: "declared_unverified",
  });
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "passed");
  const lineage = review.sourceDateLineage[0];
  assert.equal(lineage.sourceUrl, source.url);
  assert.equal(lineage.pageFinalUrl, source.pageFinalUrl);
  assert.equal(lineage.pageFinalUrlStatus, "reported_unverified");
  assert.equal(lineage.pageCanonicalUrl, source.pageCanonicalUrl);
  assert.equal(lineage.pageCanonicalUrlStatus, "declared_unverified");

  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  assert.equal(sensitivity.sourceUrl, source.url);
  assert.equal(sensitivity.sourcePageFinalUrl, source.pageFinalUrl);
  assert.equal(sensitivity.sourcePageCanonicalUrl, source.pageCanonicalUrl);
  assert.equal(sensitivity.sourcePageCanonicalUrlStatus, "declared_unverified");
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: review,
    sensitivity,
  });
  assert.equal(risk.verificationStatus, "passed");
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview(review).candidate.sourcePageFinalUrl, source.pageFinalUrl);
  assert.equal(normalizeEntityCoreQuantSourceSensitivity(sensitivity).sourcePageCanonicalUrl, source.pageCanonicalUrl);
});

test("independent Risk review rejects changed redirect and canonical URL metadata", async () => {
  const source = await capturedSource(oneClaim, {
    entityContextHint: "Apple Inc.",
    pageFinalUrl: "https://investor.example.com/results/fy2025",
    pageFinalUrlStatus: "reported_unverified",
    pageCanonicalUrl: "https://investor.example.com/annual-results/fy2025",
    pageCanonicalUrlStatus: "declared_unverified",
  });
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  const changed = {
    ...source,
    pageFinalUrl: "https://cdn.example.net/replaced/fy2025",
    pageCanonicalUrl: "https://cdn.example.net/annual/fy2025",
  };
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [changed],
    candidateReview: review,
    sensitivity,
  });
  assert.equal(risk.verificationStatus, "failed");
  assert.ok(risk.checks.some((item) =>
    item.checkId === "source_date_lineage_matches_independent_reextraction" && item.status === "failed"));
  assert.ok(risk.checks.some((item) =>
    item.checkId === "risk_candidate_review_matches_independent_reextraction" && item.status === "failed"));
});

test("cross-source comparison deduplicates search-result aliases that resolve to the same final page URL", async () => {
  const first = await capturedSource(oneClaim, {
    url: "https://search.example.com/result-a",
    pageFinalUrl: "https://investor.example.com/results/fy2025",
    pageFinalUrlStatus: "reported_unverified",
  });
  const second = await capturedSource(oneClaim, {
    url: "https://search.example.com/result-b",
    pageFinalUrl: "https://investor.example.com/results/fy2025",
    pageFinalUrlStatus: "reported_unverified",
  });
  const review = await assessEntityCoreQuantSourceCandidates([first, second]);
  assert.equal(review.status, "ambiguous");
  assert.equal(review.crossSourceComparison.candidateCount, 2);
  assert.equal(review.crossSourceComparison.groups[0].sourceCount, 1);
  assert.equal(review.crossSourceComparison.groups[0].sources[0].sourceUrl, first.pageFinalUrl);
  assert.equal(review.crossSourceComparison.claimTruthStatus, "not_assessed");
  assert.equal(review.crossSourceComparison.sourceIndependenceStatus, "not_assessed");
});

test("Risk rejects malformed resolved and publisher-declared canonical URL metadata", async () => {
  const malformedFinal = await capturedSource(oneClaim, {
    pageFinalUrl: "http://investor.example.com/results/fy2025",
    pageFinalUrlStatus: "reported_unverified",
  });
  const malformedCanonical = await capturedSource(oneClaim, {
    pageCanonicalUrl: "http://investor.example.com/annual-results/fy2025",
    pageCanonicalUrlStatus: "declared_unverified",
  });
  for (const source of [malformedFinal, malformedCanonical]) {
    const review = await assessEntityCoreQuantSourceCandidates([source]);
    assert.equal(review.status, "invalid_capture");
    assert.equal(review.candidate, null);
    assert.ok(review.checks.some((item) =>
      item.checkId === "resolved_page_url_lineage_is_well_formed" && item.status === "failed"));
  }
});

test("publication metadata distinguishes missing and unparseable dates without inventing an event date", async () => {
  const source = await capturedSource(oneClaim, {
    publishedAt: "recently",
    pagePublishedAt: null,
  });
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const lineage = review.sourceDateLineage[0];
  assert.equal(lineage.searchProviderPublicationDate, null);
  assert.equal(lineage.searchProviderPublicationDateStatus, "unparseable");
  assert.equal(lineage.publisherPagePublicationDate, null);
  assert.equal(lineage.publisherPagePublicationDateStatus, "not_reported");
  assert.equal(lineage.publicationDateBasis, "not_reported");
  assert.equal(lineage.eventDate, null);
  assert.equal(lineage.eventDateStatus, "not_extracted");
});

test("ignores snippets and page excerpts without valid hashes or retrieval timestamps", async () => {
  const snippetOnly = await capturedSource(oneClaim, { pageStatus: "search-snippet-only" });
  const badHash = await capturedSource(oneClaim, { pageExcerptSha256: "sha256:" + "0".repeat(64) });
  const noTimestamp = await capturedSource(oneClaim, { pageRetrievedAt: null });
  assert.deepEqual(await extractEntityCoreQuantSourceCandidates([snippetOnly, badHash, noTimestamp]), []);
  assert.equal((await assessEntityCoreQuantSourceCandidates([badHash])).status, "invalid_capture");
});

test("rejects excerpt tampering after the page hash was recorded", async () => {
  const source = await capturedSource(oneClaim);
  source.pageExcerpt = "Apple Inc. reported revenue of USD 96 billion for FY 2025.";
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "invalid_capture");
  assert.equal(review.candidate, null);
  assert.ok(review.checks.some((item) => item.checkId === "captured_page_excerpt_hash_matches" && item.status === "failed"));
});

test("does not choose among multiple numeric claims or invent a source value", async () => {
  const twoClaims = await capturedSource(
    "Apple Inc. reported revenue of USD 95 billion for FY 2025. Apple Inc. reported net income of USD 25 billion for FY 2025.",
  );
  const multiple = await assessEntityCoreQuantSourceCandidates([twoClaims]);
  assert.equal(multiple.status, "ambiguous");
  assert.equal(multiple.candidate, null);

  const noClaim = await capturedSource("Apple Inc. published a shareholder letter describing product strategy for FY 2025.");
  const unavailable = await assessEntityCoreQuantSourceCandidates([noClaim]);
  assert.equal(unavailable.status, "not_available");
  assert.equal(unavailable.candidate, null);
});

test("preserves corporate suffix punctuation while extracting a fiscal-year claim", async () => {
  const source = await capturedSource("Microsoft Corp. reported net income of USD 22 billion for FY 2025.");
  const candidate = (await assessEntityCoreQuantSourceCandidates([source])).candidate;
  assert.equal(candidate?.entityKey, "microsoft_corp");
  assert.equal(candidate?.metricKey, "net_income");
  assert.equal(candidate?.normalizedValue, 22_000_000_000);
});

test("creates deterministic non-forecast bull/base/stress sensitivity from the exact source candidate", async () => {
  const source = await capturedSource(oneClaim);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  assert.equal(sensitivity.baseValue, 95_000_000_000);
  assert.equal(sensitivity.displayValue, 95);
  assert.equal(sensitivity.displayUnit, "USD billion");
  assert.deepEqual(sensitivity.scenarios, [
    { label: "Bull", changePercent: 10, value: 104_500_000_000 },
    { label: "Base", changePercent: 0, value: 95_000_000_000 },
    { label: "Stress", changePercent: -10, value: 85_500_000_000 },
  ]);
  assert.match(sensitivity.note, /not predictions/i);
  const verified = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: review,
    sensitivity,
  });
  assert.equal(verified.verificationStatus, "passed");
});

test("independent Risk review rejects altered arithmetic, result hashes and fabricated unavailable sensitivities", async () => {
  const source = await capturedSource(oneClaim);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  const wrongBase = { ...sensitivity, baseValue: sensitivity.baseValue + 1 };
  const failedCalculation = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity: wrongBase,
  });
  assert.equal(failedCalculation.verificationStatus, "failed");

  const wrongHash = { ...sensitivity, resultHash: "sha256:" + "0".repeat(64) };
  const failedHash = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity: wrongHash,
  });
  assert.equal(failedHash.verificationStatus, "failed");

  const malformedAssumptions = {
    ...sensitivity,
    assumptions: { bullChangePercent: "not-a-number", baseChangePercent: 0, stressChangePercent: -10 },
  };
  const failedMalformed = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity: malformedAssumptions,
  });
  assert.equal(failedMalformed.verificationStatus, "failed");
  assert.ok(failedMalformed.checks.some((item) =>
    item.checkId === "source_candidate_sensitivity_formula_and_hash_match" && item.status === "failed"));

  const noCandidate = await assessEntityCoreQuantSourceCandidates([]);
  const fabricated = await reviewEntityCoreQuantSourceSensitivity({
    sources: [], candidateReview: noCandidate, sensitivity,
  });
  assert.equal(fabricated.verificationStatus, "failed");
});

test("Risk refuses an invalid page capture even when the Quant step emits no sensitivity", async () => {
  const source = await capturedSource(oneClaim);
  source.pageExcerpt += " Tampered after capture.";
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const audit = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity: null,
  });
  assert.equal(review.status, "invalid_capture");
  assert.equal(audit.verificationStatus, "failed");
});

test("rejects unbounded or out-of-range scenario assumptions", async () => {
  const source = await capturedSource(oneClaim);
  const candidate = (await assessEntityCoreQuantSourceCandidates([source])).candidate;
  await assert.rejects(
    createEntityCoreQuantSourceSensitivity(candidate, { bullChangePercent: 1001, baseChangePercent: 0, stressChangePercent: -10 }),
    /between -100 and 1000/,
  );
});

test("page hashes, Risk candidate receipts and source-derived sensitivity survive Entity Core checkpoint sanitization", async () => {
  const source = await capturedSource(oneClaim, {
    entityContextHint: "Apple Inc.",
    pageFinalUrl: "https://investor.example.com/results/fy2025",
    pageFinalUrlStatus: "reported_unverified",
    pageCanonicalUrl: "https://investor.example.com/annual-results/fy2025",
    pageCanonicalUrlStatus: "declared_unverified",
  });
  const candidateReview = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(candidateReview.candidate);
  const createdAt = new Date().toISOString();
  const created = createEntityTaskRecord(createInitialEntityState(), {
    taskId: "quant-source-checkpoint-task",
    traceId: "quant-source-checkpoint-trace",
    conversationId: "quant-source-checkpoint-conversation",
    query: "Research a public topic with source evidence",
    domain: "general",
    capabilityId: "general.public-web-research",
    executionPlan: {
      version: 1,
      route: "public-web-research",
      capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      createdAt,
      steps: [{ stepId: "search", instruction: "Collect public source evidence.", expectedOutcome: "Persisted source evidence." }],
    },
  });
  const fingerprint = "a1b2c3d4";
  const next = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    stageId: "quantitative-sensitivity",
    stageIndex: 58,
    status: "completed",
    inputFingerprint: fingerprint,
    agentId: "quant-strategist",
    executorId: "entity-core-finance-news-quant",
    summary: "Hash-bound source sensitivity persisted.",
    evidenceMemoryIds: [],
    output: {
      sources: [source],
      quantSourceCandidateReview: candidateReview,
      quantSourceSensitivity: sensitivity,
    },
  }, new Date());
  const saved = getEntityTaskCapabilityCheckpoint(next, created.task.taskId, "quantitative-sensitivity", fingerprint);
  assert.equal(saved?.status, "completed");
  assert.equal(saved.output.sources[0].pageExcerptSha256, source.pageExcerptSha256);
  assert.equal(saved.output.sources[0].entityContextHint, "Apple Inc.");
  assert.equal(saved.output.sources[0].pageFinalUrl, source.pageFinalUrl);
  assert.equal(saved.output.sources[0].pageCanonicalUrl, source.pageCanonicalUrl);
  assert.equal(saved.output.quantSourceCandidateReview.candidate.candidateId, candidateReview.candidate.candidateId);
  assert.equal(saved.output.quantSourceSensitivity.resultHash, sensitivity.resultHash);
  assert.equal(saved.output.quantSourceSensitivity.baseValue, 95_000_000_000);
});

test("checkpoint normalizers preserve only bounded source and calculation fields", async () => {
  const source = await capturedSource(oneClaim);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview(review).candidate.candidateId, review.candidate.candidateId);
  assert.equal(normalizeEntityCoreQuantSourceSensitivity(sensitivity).resultHash, sensitivity.resultHash);

  const invalidReview = normalizeEntityCoreQuantSourceCandidateReview({
    ...review,
    candidate: { ...review.candidate, extraPrompt: "untrusted-field" },
  });
  assert.equal(invalidReview.candidate.extraPrompt, undefined);
  const invalidSensitivity = normalizeEntityCoreQuantSourceSensitivity({
    ...sensitivity,
    scenarios: [{ label: "Bull", changePercent: 1000, value: 999999 }],
  });
  assert.equal(invalidSensitivity, null);
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview({
    ...review,
    status: "passed",
    candidateCount: 2,
  }), null);
});

test("rejects stale or implausibly future-dated page captures even when their hash matches", async () => {
  const stale = await capturedSource(oneClaim, { pageRetrievedAt: "2026-10-01T00:00:00.000Z" });
  const future = await capturedSource(oneClaim, { pageRetrievedAt: "2027-01-01T00:00:00.000Z" });
  const oldReview = await assessEntityCoreQuantSourceCandidates([stale]);
  const futureReview = await assessEntityCoreQuantSourceCandidates([future]);
  assert.equal(oldReview.status, "invalid_capture");
  assert.equal(futureReview.status, "invalid_capture");
  assert.deepEqual(await extractEntityCoreQuantSourceCandidates([stale]), []);

  const fresh = await capturedSource(oneClaim);
  const approvedCandidate = (await assessEntityCoreQuantSourceCandidates([fresh])).candidate;
  await assert.rejects(
    createEntityCoreQuantSourceSensitivity({
      ...approvedCandidate,
      sourcePageRetrievedAt: "2026-10-01T00:00:00.000Z",
    }),
    /Risk-reviewed, unverified numeric source candidate is required/,
  );
});

test("extracts an explicit event date separately from publication, retrieval and reporting-period dates", async () => {
  const eventSentence = "The Board approved the dividend policy, which became effective from 1 April 2026.";
  const source = await capturedSource(eventSentence + " " + oneClaim, {
    publishedAt: "2026-05-02",
    pagePublishedAt: "2026-05-03",
  });
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "passed");
  const lineage = review.sourceDateLineage[0];
  assert.equal(lineage.searchProviderPublicationDate, "2026-05-02T00:00:00.000Z");
  assert.equal(lineage.publisherPagePublicationDate, "2026-05-03T00:00:00.000Z");
  assert.equal(lineage.eventDate, "2026-04-01");
  assert.equal(lineage.eventDateStatus, "reported_unverified");
  assert.equal(lineage.eventDateBasis, "explicit_event_phrase");
  assert.equal(lineage.eventDateEvidenceHash, await sha256EntityCoreSourceText(eventSentence));
  assert.equal(lineage.sourceRightsStatus, "not_assessed");
  assert.ok(normalizeEntityCoreQuantSourceCandidateReview(review));
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity,
  });
  assert.equal(risk.verificationStatus, "passed", JSON.stringify(risk.checks));
  assert.ok(risk.checks.some((item) => item.checkId === "source_date_lineage_matches_independent_reextraction" && item.status === "passed"));
});

test("does not infer event dates from publication language, fiscal periods or ambiguous event phrases", async () => {
  const publicationOnly = await capturedSource("The filing was published on March 1, 2026. " + oneClaim, {
    pagePublishedAt: "2026-03-01",
  });
  const publicationReview = await assessEntityCoreQuantSourceCandidates([publicationOnly]);
  assert.equal(publicationReview.sourceDateLineage[0].eventDate, null);
  assert.equal(publicationReview.sourceDateLineage[0].eventDateStatus, "not_extracted");

  const ambiguous = await capturedSource(
    "The annual meeting was held on 4 March 2026. The new dividend policy became effective from April 1, 2026. " + oneClaim,
  );
  const ambiguousReview = await assessEntityCoreQuantSourceCandidates([ambiguous]);
  assert.equal(ambiguousReview.sourceDateLineage[0].eventDate, null);
  assert.equal(ambiguousReview.sourceDateLineage[0].eventDateStatus, "ambiguous");
  const ambiguousSensitivity = await createEntityCoreQuantSourceSensitivity(ambiguousReview.candidate);
  const risk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [ambiguous], candidateReview: ambiguousReview, sensitivity: ambiguousSensitivity,
  });
  assert.equal(risk.verificationStatus, "passed", JSON.stringify(risk.checks));

  const invalidDate = await capturedSource("The new policy became effective from 31 February 2026. " + oneClaim);
  const invalidReview = await assessEntityCoreQuantSourceCandidates([invalidDate]);
  assert.equal(invalidReview.sourceDateLineage[0].eventDate, null);
  assert.equal(invalidReview.sourceDateLineage[0].eventDateStatus, "unparseable");
});

test("Risk rejects a tampered event-date value or its supporting sentence digest", async () => {
  const eventSentence = "The board meeting was held on December 3, 2026.";
  const source = await capturedSource(eventSentence + " " + oneClaim);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const changedDate = {
    ...review,
    sourceDateLineage: review.sourceDateLineage.map((item) => ({ ...item, eventDate: "2026-12-04" })),
  };
  const changedHash = {
    ...review,
    sourceDateLineage: review.sourceDateLineage.map((item) => ({ ...item, eventDateEvidenceHash: "sha256:" + "0".repeat(64) })),
  };
  for (const candidateReview of [changedDate, changedHash]) {
    const risk = await reviewEntityCoreQuantSourceSensitivity({
      sources: [source], candidateReview, sensitivity: null,
    });
    assert.equal(risk.verificationStatus, "failed");
    assert.ok(risk.checks.some((item) =>
      item.checkId === "source_date_lineage_matches_independent_reextraction" && item.status === "failed"));
  }
});

test("legacy event-date lineage receipts remain verifiable only when no explicit event date is now extractable", async () => {
  const source = await capturedSource(oneClaim);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const legacyLineage = review.sourceDateLineage.map(({ eventDateBasis, eventDateEvidenceHash, ...item }) => item);
  const legacyReview = {
    ...review,
    sourceDateLineage: legacyLineage,
    sourceDateLineageHash: await sha256EntityCoreSourceText(JSON.stringify(legacyLineage)),
  };
  assert.deepEqual(normalizeEntityCoreQuantSourceCandidateReview(legacyReview)?.sourceDateLineage, legacyLineage);
  const legacySensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  const legacyRisk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: legacyReview, sensitivity: legacySensitivity,
  });
  assert.equal(legacyRisk.verificationStatus, "passed");

  const datedSource = await capturedSource("The new policy became effective from 1 April 2026. " + oneClaim);
  const datedReview = await assessEntityCoreQuantSourceCandidates([datedSource]);
  const staleLegacyLineage = datedReview.sourceDateLineage.map(({ eventDateBasis, eventDateEvidenceHash, ...item }) => ({
    ...item, eventDate: null, eventDateStatus: "not_extracted",
  }));
  const staleLegacyReview = {
    ...datedReview,
    sourceDateLineage: staleLegacyLineage,
    sourceDateLineageHash: await sha256EntityCoreSourceText(JSON.stringify(staleLegacyLineage)),
  };
  const staleSensitivity = await createEntityCoreQuantSourceSensitivity(datedReview.candidate);
  const staleRisk = await reviewEntityCoreQuantSourceSensitivity({
    sources: [datedSource], candidateReview: staleLegacyReview, sensitivity: staleSensitivity,
  });
  assert.equal(staleRisk.verificationStatus, "failed",
    "a legacy receipt cannot suppress an event date that independent re-extraction now identifies");
});
