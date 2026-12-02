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

test("empty evidence review is explicit and never invents claims", () => {
  const evidence = buildEvidenceReview([{ url: "https://rbi.org.in/", text: "No numerical policy statement appears here." }]);
  assert.equal(evidence.status, "no_candidate_numeric_financial_statements_detected");
  assert.equal(evidence.candidateCount, 0);
  assert.deepEqual(evidence.candidates, []);
  assert.equal(evidence.crossSourceAgreement, "not_assessed");
});
