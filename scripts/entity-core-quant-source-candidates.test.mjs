import test from "node:test";
import assert from "node:assert/strict";
import {
  extractEntityCoreQuantSourceCandidates,
  createEntityCoreQuantSourceBoundSensitivity,
  reviewEntityCoreQuantSourceBoundSensitivity,
} from "../src/entity-core-quant-source-candidates.mjs";

const NOW = "2026-12-09T10:00:00.000Z";
const PAGE = "Acme Holdings Ltd reported revenue of INR 120 crore in FY2025-26 in its audited annual financial statements filed with the official exchange.";
function source(overrides = {}) {
  return {
    title: "Annual results",
    url: "https://example.com/results",
    snippet: "Revenue INR 999 crore",
    publishedAt: null,
    retrievedAt: NOW,
    pageTitle: "Annual results",
    pageRetrievedAt: NOW,
    pageExcerpt: PAGE,
    pageStatus: "retrieved-unverified",
    ...overrides,
  };
}

test("Entity Core extracts one deterministic candidate only from a fresh full-page capture", async () => {
  const candidates = await extractEntityCoreQuantSourceCandidates([source()], "task-finance-1", { now: NOW });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].candidateStatus, "candidate_unverified");
  assert.equal(candidates[0].claimTruthStatus, "not_assessed");
  assert.equal(candidates[0].sourceIndependenceStatus, "not_assessed");
  assert.equal(candidates[0].normalizedValue, 1_200_000_000);
  assert.equal(candidates[0].unitKey, "currency:INR");
  assert.match(candidates[0].pageExcerptSha256, /^sha256:[a-f0-9]{64}$/);
});

test("Entity Core excludes snippets, stale pages, future timestamps and unsafe URLs", async () => {
  const sources = [
    source({ pageStatus: "search-snippet-only" }),
    source({ pageRetrievedAt: "2026-12-01T10:00:00.000Z" }),
    source({ pageRetrievedAt: "2026-12-09T10:10:00.000Z" }),
    source({ url: "http://example.com/results" }),
    source({ url: "https://user:pass@example.com/results" }),
  ];
  assert.deepEqual(await extractEntityCoreQuantSourceCandidates(sources, "task-finance-1", { now: NOW }), []);
});

test("Entity Core rejects ambiguous or multiple numeric claims", async () => {
  const ambiguous = source({ pageExcerpt: "Acme Holdings Ltd reported revenue and net profit of INR 120 crore in FY2025-26 in the annual statement." });
  const multiple = source({ pageExcerpt: "Acme Holdings Ltd reported revenue of INR 120 crore and profit of INR 30 crore in FY2025-26 in its annual statement." });
  assert.deepEqual(await extractEntityCoreQuantSourceCandidates([ambiguous, multiple], "task-finance-1", { now: NOW }), []);
});

test("Entity Core sensitivity is derived from the candidate and Risk evidence reference", async () => {
  const [candidate] = await extractEntityCoreQuantSourceCandidates([source()], "task-finance-1", { now: NOW });
  const sensitivity = createEntityCoreQuantSourceBoundSensitivity(candidate, "memory-source-1", "verification-source-1");
  assert.equal(sensitivity.baseValue, candidate.normalizedValue);
  assert.deepEqual(sensitivity.scenarios.map(item => item.label), ["Bull", "Base", "Stress"]);
  assert.equal(sensitivity.scenarios[0].value, 1_500_000_000);
  const receipt = {
    verificationId: "verification-source-1",
    verificationStatus: "passed",
    reviewedAgentId: "data-scout",
    reviewScope: "source-provenance",
  };
  const result = reviewEntityCoreQuantSourceBoundSensitivity(candidate, sensitivity, ["memory-source-1"], receipt);
  assert.equal(result.verificationStatus, "passed");
  assert.ok(result.checks.every(item => item.status === "passed"));
});

test("Entity Core Risk review rejects altered sensitivity values and missing evidence binding", async () => {
  const [candidate] = await extractEntityCoreQuantSourceCandidates([source()], "task-finance-1", { now: NOW });
  const sensitivity = createEntityCoreQuantSourceBoundSensitivity(candidate, "memory-source-1", "verification-source-1");
  const receipt = { verificationId: "verification-source-1", verificationStatus: "passed", reviewedAgentId: "data-scout", reviewScope: "source-provenance" };
  const tampered = { ...sensitivity, scenarios: sensitivity.scenarios.map((item, index) => index ? item : { ...item, value: 7 }) };
  assert.equal(reviewEntityCoreQuantSourceBoundSensitivity(candidate, tampered, ["memory-source-1"], receipt).verificationStatus, "failed");
  assert.equal(reviewEntityCoreQuantSourceBoundSensitivity(candidate, sensitivity, [], receipt).verificationStatus, "failed");
});


test("Risk can compare the complete ordered candidate set and reject changed or incomplete sets", async () => {
  const sources = [
    source({
      title: "Acme annual results",
      url: "https://example.com/acme-results",
      pageTitle: "Acme annual results",
      pageExcerpt: "Acme Holdings Ltd reported revenue of INR 120 crore in FY2025-26 in its audited annual financial statements.",
    }),
    source({
      title: "Beta annual results",
      url: "https://example.org/beta-results",
      pageTitle: "Beta annual results",
      pageExcerpt: "Beta Industries Ltd reported net profit of INR 30 crore in FY2025-26 in its audited annual financial statements.",
    }),
  ];
  const extracted = await extractEntityCoreQuantSourceCandidates(sources, "task-finance-set", { now: NOW });
  assert.equal(extracted.length, 2);
  const { matchEntityCoreQuantSourceCandidateSet } = await import("../src/entity-core-quant-source-candidates.mjs");
  const reviewed = extracted.map((item, index) => ({
    ...item,
    sourceEvidenceRef: "entity-memory-" + (index + 1),
  }));
  assert.equal(matchEntityCoreQuantSourceCandidateSet(reviewed, extracted), true);
  assert.equal(matchEntityCoreQuantSourceCandidateSet(reviewed.slice(0, 1), extracted), false);
  assert.equal(matchEntityCoreQuantSourceCandidateSet(reviewed, extracted.slice(0, 1)), false);
  const tampered = reviewed.map((item, index) => index === 0 ? { ...item, normalizedValue: 7 } : item);
  assert.equal(matchEntityCoreQuantSourceCandidateSet(tampered, extracted), false);
  const missingEvidence = reviewed.map((item, index) => index === 1 ? { ...item, sourceEvidenceRef: "" } : item);
  assert.equal(matchEntityCoreQuantSourceCandidateSet(missingEvidence, extracted), false);
});
