import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveEntityCoreSourceSensitivity,
  extractEntityCoreSourceCandidates,
  getEntityCoreSourceSensitivityAssumptions,
  reviewEntityCoreSourceSensitivity,
} from "../src/entity-core-source-candidate-sensitivity.mjs";

function retrievedSource(overrides = {}) {
  return {
    title: "Acme Corporation FY 2025 financial results",
    url: "https://reports.example.test/acme/fy2025",
    snippet: "Acme Corporation reported revenue of USD 500 million for FY 2025.",
    publishedAt: "2025-05-12",
    retrievedAt: "2026-12-09T00:00:00.000Z",
    pageTitle: "Acme Corporation FY 2025 annual report",
    pagePublishedAt: "2025-05-12",
    pageRetrievedAt: "2026-12-09T00:00:01.000Z",
    pageExcerpt: "Acme Corporation reported revenue of USD 500 million for FY 2025.",
    pageStatus: "retrieved-unverified",
    ...overrides,
  };
}

test("Entity Core extracts a candidate only from captured retrieved-unverified page text", async () => {
  const candidates = await extractEntityCoreSourceCandidates([
    retrievedSource(),
    retrievedSource({
      url: "https://snippet-only.example.test/acme",
      pageExcerpt: null,
      pageRetrievedAt: null,
      pageStatus: "search-snippet-only",
    }),
  ], "entity-task-1");

  assert.equal(candidates.length, 1);
  const [candidate] = candidates;
  assert.equal(candidate.sourceTaskId, "entity-task-1");
  assert.equal(candidate.sourceStepId, "collect-finance-evidence");
  assert.equal(candidate.entityKey, "acme_corp");
  assert.equal(candidate.metricKey, "revenue");
  assert.equal(candidate.reportingPeriodKey, "FY:2025");
  assert.equal(candidate.displayValue, 500);
  assert.equal(candidate.normalizedValue, 500_000_000);
  assert.equal(candidate.unitKey, "currency:USD");
  assert.equal(candidate.candidateStatus, "unverified_candidate");
  assert.equal(candidate.claimTruthStatus, "not_assessed");
  assert.equal(candidate.sourceIndependenceStatus, "not_assessed");
  assert.match(candidate.sourceContentHash, /^[a-f0-9]{64}$/);
  assert.match(candidate.claimHash, /^[a-f0-9]{64}$/);
  assert.equal(candidate.sourceUrl, "https://reports.example.test/acme/fy2025");
});

test("Entity Core rejects insecure, undated, snippet-only, ambiguous and multi-value source claims", async () => {
  const candidates = await extractEntityCoreSourceCandidates([
    retrievedSource({ url: "http://reports.example.test/acme" }),
    retrievedSource({ pageRetrievedAt: "not-a-date" }),
    retrievedSource({ pageStatus: "search-snippet-only" }),
    retrievedSource({
      pageExcerpt: "Acme Corporation reported revenue of USD 500 million and USD 480 million for FY 2025.",
    }),
    retrievedSource({
      pageExcerpt: "Acme Corporation and Beta Limited reported revenue of USD 500 million for FY 2025.",
    }),
    retrievedSource({
      pageExcerpt: "Acme Corporation reported revenue and net income of USD 500 million for FY 2025.",
    }),
  ], "entity-task-ambiguous");
  assert.deepEqual(candidates, []);
});

test("Entity Core candidate IDs bind the exact task, page capture and claim", async () => {
  const source = retrievedSource();
  const first = await extractEntityCoreSourceCandidates([source], "entity-task-1");
  const replay = await extractEntityCoreSourceCandidates([source], "entity-task-1");
  const otherTask = await extractEntityCoreSourceCandidates([source], "entity-task-2");
  const changedPage = await extractEntityCoreSourceCandidates([
    retrievedSource({ pageExcerpt: "Acme Corporation reported net income of USD 80 million for FY 2025." }),
  ], "entity-task-1");
  assert.equal(first[0].candidateId, replay[0].candidateId);
  assert.notEqual(first[0].candidateId, otherTask[0].candidateId);
  assert.notEqual(first[0].candidateId, changedPage[0].candidateId);
  assert.notEqual(first[0].sourceContentHash, changedPage[0].sourceContentHash);
});

test("Quant sensitivity derives its base from the unique candidate only after the source Risk gate passes", async () => {
  const [candidate] = await extractEntityCoreSourceCandidates([retrievedSource()], "entity-task-1");
  await assert.rejects(
    deriveEntityCoreSourceSensitivity(candidate, { sourceRiskStatus: "pending" }),
    /passing source Risk gate/,
  );

  const sensitivity = await deriveEntityCoreSourceSensitivity(candidate, { sourceRiskStatus: "passed" });
  assert.equal(sensitivity.operation, "scenario_sensitivity");
  assert.equal(sensitivity.baseValue, candidate.normalizedValue);
  assert.equal(sensitivity.forecastGenerated, false);
  assert.equal(sensitivity.tradingDecisionGenerated, false);
  assert.deepEqual(sensitivity.assumptions, getEntityCoreSourceSensitivityAssumptions());
  assert.deepEqual(sensitivity.scenarios.map((item) => item.relativeChangePct), [-10, 0, 10]);
  assert.deepEqual(sensitivity.scenarios.map((item) => item.impliedValue), [
    450_000_000, 500_000_000, 550_000_000,
  ]);
});

test("Risk Auditor verifies the sensitivity against the exact source candidate and rejects tampering", async () => {
  const [candidate] = await extractEntityCoreSourceCandidates([retrievedSource()], "entity-task-1");
  const sensitivity = await deriveEntityCoreSourceSensitivity(candidate, { sourceRiskStatus: "passed" });
  const accepted = reviewEntityCoreSourceSensitivity(sensitivity, candidate, "passed");
  assert.equal(accepted.verificationStatus, "passed");
  assert.ok(accepted.checks.every((item) => item.status === "passed"));

  const tampered = reviewEntityCoreSourceSensitivity({
    ...sensitivity,
    sourceBinding: { ...sensitivity.sourceBinding, sourceContentHash: "f".repeat(64) },
    assumptions: sensitivity.assumptions.map((item, index) => index === 0
      ? { ...item, relativeChangePct: 99 } : item),
    scenarios: sensitivity.scenarios.map((item, index) => index === 0
      ? { ...item, impliedValue: 1 } : item),
  }, candidate, "passed");
  assert.equal(tampered.verificationStatus, "failed");
  assert.ok(tampered.checks.some((item) => item.checkId === "source_content_and_claim_hashes_match" && item.status === "failed"));
  assert.ok(tampered.checks.some((item) => item.checkId === "scenario_values_match_deterministic_assumptions" && item.status === "failed"));
  assert.ok(tampered.checks.some((item) => item.checkId === "scenario_assumptions_match_reviewed_policy" && item.status === "failed"));
  assert.equal(reviewEntityCoreSourceSensitivity(sensitivity, candidate, "failed").verificationStatus, "failed");
});
