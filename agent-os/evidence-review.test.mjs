import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEvidenceReview,
  extractCandidateFinancialClaims,
  extractPublicationDateMetadata,
} from "./evidence-review.mjs";

test("publication date extraction accepts explicit metadata and preserves its provenance", () => {
  const result = extractPublicationDateMetadata(
    '<html><head><meta content="2026-12-01T11:45:00Z" property="article:published_time"></head></html>',
  );
  assert.deepEqual(result, {
    publicationDate: "2026-12-01",
    publicationDateStatus: "metadata_extracted_not_independently_verified",
    publicationDateSource: "meta:article:published_time",
  });
});

test("publication date extraction supports time datetime and rejects invalid or modified-only metadata", () => {
  assert.equal(
    extractPublicationDateMetadata('<time datetime="2025-02-28T00:00:00Z">28 Feb</time>').publicationDate,
    "2025-02-28",
  );
  assert.equal(
    extractPublicationDateMetadata('<meta property="article:modified_time" content="2025-02-28">').publicationDate,
    null,
  );
  assert.equal(
    extractPublicationDateMetadata('<meta name="date" content="2025-02-30">').publicationDate,
    null,
  );
});

test("financial candidate extraction captures a bounded numeric statement and provenance without verifying it", () => {
  const source = {
    url: "https://rbi.org.in/press-release",
    title: "RBI monetary policy statement",
    retrievedAt: "2026-12-02T09:00:00.000Z",
    publicationDate: "2026-12-01",
  };
  const text = "The monetary policy committee decided to keep the repo rate unchanged at 6.5% in December 2026. " +
    "The committee noted that food prices remain volatile.";
  const candidates = extractCandidateFinancialClaims(text, source);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].topicTags.includes("policy_rate"), true);
  assert.equal(candidates[0].numericMentions[0].raw, "6.5%");
  assert.equal(candidates[0].numericMentions[0].numericValue, 6.5);
  assert.equal(candidates[0].periodMentions.includes("December 2026"), true);
  assert.equal(candidates[0].sourceUrl, source.url);
  assert.equal(candidates[0].sourcePublicationDate, "2026-12-01");
  assert.equal(candidates[0].status, "candidate_unverified");
  assert.match(candidates[0].candidateId, /^claim_[a-f0-9]{20}$/);
});

test("explicit full dates stay separate from numeric financial values and reporting periods", () => {
  const candidates = extractCandidateFinancialClaims(
    "The Reserve Bank of India set the repo rate at 6.5% on 8 December 2026 for Q4 FY2026.",
    { url: "https://rbi.org.in/policy" },
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].numericMentions.length, 1);
  assert.equal(candidates[0].numericMentions[0].raw, "6.5%");
  assert.deepEqual(candidates[0].periodMentions, ["Q4 FY2026"]);
  assert.deepEqual(candidates[0].contextNormalization.dateMentions, {
    status: "one_explicit_date_mention_candidate_unverified",
    candidates: [{
      text: "8 December 2026",
      date: "2026-12-08",
      status: "explicit_date_mention_candidate_unverified",
    }],
    eventDateStatus: "not_classified",
  });
  assert.equal(candidates[0].status, "candidate_unverified");
});

test("ISO and month-first date mentions normalize conservatively without assigning event meaning", () => {
  const candidates = extractCandidateFinancialClaims(
    "The Reserve Bank of India set the repo rate at 6.5% on 2026-12-08 and reviewed it on December 9, 2026.",
    { url: "https://rbi.org.in/policy" },
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].numericMentions.length, 1);
  assert.deepEqual(
    candidates[0].contextNormalization.dateMentions.candidates.map(item => item.date),
    ["2026-12-08", "2026-12-09"],
  );
  assert.equal(candidates[0].contextNormalization.dateMentions.status,
    "multiple_explicit_date_mention_candidates_unverified");
  assert.equal(candidates[0].contextNormalization.dateMentions.eventDateStatus, "not_classified");
});

test("candidate extraction ignores year-only mentions and deduplicates repeated sentences", () => {
  const sentence = "The central bank discussed the repo rate during its annual policy review in 2025.";
  const candidates = extractCandidateFinancialClaims(sentence + " " + sentence, {
    url: "https://rbi.org.in/review",
  });
  assert.deepEqual(candidates, []);
});

test("numeric extraction supports ungrouped values and retains currency/value units", () => {
  const candidates = extractCandidateFinancialClaims(
    "The company reported revenue of INR 123456 crore during the reporting period.",
    { url: "https://www.sec.gov/filing" },
  );
  assert.equal(candidates.length, 1);
  assert.deepEqual(candidates[0].numericMentions[0], {
    raw: "INR 123456 crore",
    numericValue: 123456,
    currency: "INR",
    unit: "crore",
  });
});

test("candidate extraction is capped at four claims per source and bounds source text", () => {
  const sentences = Array.from({ length: 12 }, (_, index) =>
    "The company reported revenue of " + (100 + index) + " million USD during the reporting period.");
  const candidates = extractCandidateFinancialClaims(sentences.join(" "), {
    url: "https://www.sec.gov/filing",
  });
  assert.equal(candidates.length, 4);
  assert.ok(candidates.every(item => item.text.length <= 240));
  assert.ok(candidates.every(item => item.numericMentions.length <= 4));
});

test("evidence review keeps agreement and contradiction checks explicitly unassessed", () => {
  const evidence = buildEvidenceReview([
    {
      url: "https://rbi.org.in/press-release",
      title: "RBI",
      text: "The repo rate was 6.5% as announced in December 2026.",
      retrievedAt: "2026-12-02T09:00:00.000Z",
      publicationDate: "2026-12-01",
    },
    {
      url: "https://www.sec.gov/filing",
      title: "SEC",
      text: "The company's revenue increased by 12% during the reporting period.",
      retrievedAt: "2026-12-02T09:01:00.000Z",
      publicationDate: null,
    },
  ]);
  assert.equal(evidence.status, "candidate_claims_extracted_unverified");
  assert.equal(evidence.sourceCount, 2);
  assert.equal(evidence.candidateCount, 2);
  assert.equal(evidence.crossSourceAgreement, "not_assessed");
  assert.equal(evidence.crossSourceConflicts, "not_assessed");
  assert.equal(evidence.humanReviewRequired, true);
  assert.ok(evidence.limitations.some(item => item.includes("not independently verified")));
});

test("normalizes RBI aliases and basis points before a cross-source numeric candidate comparison", () => {
  const review = buildEvidenceReview([
    {
      url: "https://rbi.org.in/policy",
      text: "The Reserve Bank of India kept the repo rate unchanged at 6.5% in December 2026.",
    },
    {
      url: "https://www.bis.org/review",
      text: "RBI kept the repo rate unchanged at 650 basis points in December 2026.",
    },
  ]);
  assert.equal(review.candidateComparisons.length, 1);
  assert.equal(review.candidateComparisons[0].result, "same_numeric_value_candidate_unverified");
  assert.deepEqual(
    review.candidates.map(item => item.contextNormalization.numericValue.normalizedValue),
    [6.5, 6.5],
  );
  assert.equal(Object.hasOwn(review.candidateComparisons[0], "normalizedValues"), false);
  assert.equal(review.candidates[0].contextNormalization.metric.key, "policy_rate");
  assert.equal(review.candidates[0].contextNormalization.metric.phrase, "repo rate");
  assert.equal(review.candidates[0].contextNormalization.entity.key, "reserve_bank_of_india");
  assert.equal(review.candidates[1].contextNormalization.numericValue.unitKey, "percent");
  assert.equal(review.candidates[0].sourceIndex, 0);
  assert.equal(review.candidates[1].sourceIndex, 1);
  assert.equal(review.crossSourceAgreement, "candidate_values_match_unverified");
  assert.equal(review.crossSourceConflicts, "not_assessed");
  assert.ok(review.candidates.every(item => item.status === "candidate_unverified"));
});

test("normalizes legal suffixes, fiscal periods and currency scales conservatively", () => {
  const review = buildEvidenceReview([
    {
      url: "https://www.sec.gov/filing-a",
      text: "Acme Industries Limited reported revenue of INR 123 million in FY2025-26.",
    },
    {
      url: "https://www.worldbank.org/filing-b",
      text: "Acme Industries Ltd reported revenue of INR 0.123 billion in FY2025-26.",
    },
  ]);
  assert.equal(review.candidates[0].numericMentions.length, 1);
  assert.equal(review.candidates[1].numericMentions.length, 1);
  assert.equal(review.candidateComparisons.length, 1);
  assert.equal(review.candidateComparisons[0].result, "same_numeric_value_candidate_unverified");
  assert.deepEqual(
    review.candidates.map(item => item.contextNormalization.numericValue.normalizedValue),
    [123000000, 123000000],
  );
  assert.equal(Object.hasOwn(review.candidateComparisons[0], "normalizedValues"), false);
  assert.equal(review.candidates[0].contextNormalization.entity.key, review.candidates[1].contextNormalization.entity.key);
  assert.equal(review.candidates[0].contextNormalization.reportingPeriod.key, "FY_RANGE:2025-2026");
  assert.equal(review.crossSourceConflicts, "not_assessed");
});

test("canonical source identity groups prevent same-organization domains from being compared", () => {
  const sameOrganization = buildEvidenceReview([
    {
      url: "https://www.rbi.org.in/policy",
      requireCanonicalSourceIdentity: true,
      text: "The Reserve Bank of India set the repo rate at 6.5% in December 2026.",
    },
    {
      url: "https://dbie.rbi.org.in/policy",
      requireCanonicalSourceIdentity: true,
      text: "RBI set the repo rate at 6.5% in December 2026.",
    },
  ]);
  assert.equal(sameOrganization.candidateComparisons.length, 0);
  assert.equal(sameOrganization.crossSourceAgreement, "not_assessed");
  assert.ok(sameOrganization.candidates.every(item => !Object.hasOwn(item, "sourceIdentityGroup")));

  const samePublisherAcrossDomains = buildEvidenceReview([
    {
      url: "https://www.bbc.com/news/business",
      requireCanonicalSourceIdentity: true,
      text: "The Reserve Bank of India set the repo rate at 6.5% in December 2026.",
    },
    {
      url: "https://www.bbc.co.uk/news/business",
      requireCanonicalSourceIdentity: true,
      text: "RBI set the repo rate at 6.5% in December 2026.",
    },
  ]);
  assert.equal(samePublisherAcrossDomains.candidateComparisons.length, 0);
  assert.equal(samePublisherAcrossDomains.crossSourceAgreement, "not_assessed");

  const distinctOrganizations = buildEvidenceReview([
    {
      url: "https://www.rbi.org.in/policy",
      requireCanonicalSourceIdentity: true,
      text: "The Reserve Bank of India set the repo rate at 6.5% in December 2026.",
    },
    {
      url: "https://www.bis.org/policy",
      requireCanonicalSourceIdentity: true,
      text: "RBI set the repo rate at 6.5% in December 2026.",
    },
  ]);
  assert.equal(distinctOrganizations.candidateComparisons.length, 1);
  assert.equal(
    distinctOrganizations.candidateComparisons[0].result,
    "same_numeric_value_candidate_unverified",
  );
  assert.match(
    distinctOrganizations.limitations.join(" "),
    /do not prove truth or source independence/,
  );
});

test("unmapped sources are withheld when canonical source grouping is required", () => {
  const review = buildEvidenceReview([
    {
      url: "https://source-one.example.org/policy",
      requireCanonicalSourceIdentity: true,
      text: "The Reserve Bank of India set the repo rate at 6.5% in December 2026.",
    },
    {
      url: "https://source-two.example.org/policy",
      requireCanonicalSourceIdentity: true,
      text: "RBI set the repo rate at 6.5% in December 2026.",
    },
  ]);
  assert.equal(review.candidateComparisons.length, 0);
  assert.equal(review.crossSourceAgreement, "not_assessed");
});

test("different metric phrases within one topic are not compared", () => {
  const review = buildEvidenceReview([
    {
      url: "https://rbi.org.in/repo-rate",
      text: "The Reserve Bank of India kept the repo rate unchanged at 6.5% in December 2026.",
    },
    {
      url: "https://www.bis.org/policy-rate",
      text: "RBI kept the policy rate unchanged at 6.5% in December 2026.",
    },
  ]);
  assert.equal(review.candidates[0].topicTags[0], "policy_rate");
  assert.equal(review.candidates[1].topicTags[0], "policy_rate");
  assert.notEqual(
    review.candidates[0].contextNormalization.metric.phrase,
    review.candidates[1].contextNormalization.metric.phrase,
  );
  assert.equal(review.candidateComparisons.length, 0);
  assert.equal(review.crossSourceAgreement, "not_assessed");
});

test("different extracted values require review and are never labelled verified conflicts", () => {
  const review = buildEvidenceReview([
    {
      url: "https://rbi.org.in/statement",
      text: "The Reserve Bank of India set its repo rate at 6.5% in December 2026.",
    },
    {
      url: "https://www.bis.org/statement",
      text: "RBI set its repo rate at 6.25% in December 2026.",
    },
  ]);
  assert.equal(review.candidateComparisons.length, 1);
  assert.equal(review.candidateComparisons[0].result, "different_numeric_values_candidate_unverified");
  assert.equal(review.crossSourceAgreement, "candidate_value_differences_require_human_review");
  assert.equal(review.crossSourceConflicts, "not_assessed");
  assert.ok(review.limitations.some(item => item.includes("not labelled contradictions")));
});

test("ambiguous entities and missing context remain unassessed", () => {
  const review = buildEvidenceReview([
    {
      url: "https://rbi.org.in/mixed",
      text: "RBI and SEBI discussed the repo rate at 6.5% in December 2026.",
    },
    {
      url: "https://www.bis.org/mixed",
      text: "RBI discussed the repo rate at 6.5% in December 2026.",
    },
  ]);
  assert.equal(review.candidates[0].contextNormalization.entity.status, "multiple_entities_ambiguous");
  assert.equal(review.candidateComparisons.length, 0);
  assert.equal(review.crossSourceAgreement, "not_assessed");
  assert.equal(review.crossSourceConflicts, "not_assessed");
});

test("quarter labels do not double-count their embedded fiscal year", () => {
  const candidates = extractCandidateFinancialClaims(
    "The RBI policy rate was 6.5% during Q1 FY2026.",
    { url: "https://rbi.org.in/quarterly" },
  );
  assert.equal(candidates.length, 1);
  assert.deepEqual(candidates[0].periodMentions, ["Q1 FY2026"]);
  assert.equal(candidates[0].numericMentions.length, 1);
  assert.equal(candidates[0].numericMentions[0].raw, "6.5%");
  assert.equal(candidates[0].contextNormalization.reportingPeriod.key, "FISCAL_QUARTER:2026:Q1");
});

test("candidate source references stay compact while retaining source-index traceability", () => {
  const longUrl = "https://rbi.org.in/press/" + "x".repeat(700);
  const candidates = extractCandidateFinancialClaims(
    "The RBI repo rate was maintained at 6.5% in December 2026.",
    { url: longUrl, title: "RBI " + "policy ".repeat(30) },
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].sourceUrl.length, 512);
  assert.equal(candidates[0].sourceUrlTruncated, true);
  assert.equal(candidates[0].sourceTitle.length, 120);
  assert.equal(candidates[0].sourceTitleTruncated, true);
});

test("saved evidence review limits each source to two candidates and flags truncation", () => {
  const claims = Array.from({ length: 4 }, (_, index) =>
    "The RBI set its repo rate at " + (6 + index / 10) + "% in December 2026.");
  const review = buildEvidenceReview([{
    url: "https://rbi.org.in/multiple",
    text: claims.join(" "),
  }]);
  assert.equal(review.candidateCount, 2);
  assert.equal(review.candidateExtractionTruncated, true);
  assert.deepEqual(review.candidates.map(item => item.sourceIndex), [0, 0]);
  assert.ok(review.candidates.every(item => !Object.hasOwn(item, "sourceUrl")));
});

test("empty evidence review is explicit and never invents claims", () => {
  const evidence = buildEvidenceReview([{ url: "https://rbi.org.in/", text: "No numerical policy statement appears here." }]);
  assert.equal(evidence.status, "no_candidate_numeric_financial_statements_detected");
  assert.equal(evidence.candidateCount, 0);
  assert.deepEqual(evidence.candidates, []);
  assert.equal(evidence.crossSourceAgreement, "not_assessed");
});
