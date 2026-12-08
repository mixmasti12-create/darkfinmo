import test from "node:test";
import assert from "node:assert/strict";
import {
  extractBrowserQuantSourceCandidates,
  validateBrowserQuantSourceCandidateLineage,
} from "../src/browser-agent-os/quant-source-candidates.mjs";

const source = {
  factId: "fact-browser-annual-report",
  taskId: "task-browser-data-scout",
  agentId: "data-scout",
  sourceLocation: "https://issuer.example/investors/annual-report",
  retrievedAtUtc: "2026-12-08T10:00:00.000Z",
  freshness: { status: "fresh" },
  content: "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.",
};

test("Browser Quant candidate extraction requires one explicit entity, metric, period and comparable numeric value", async () => {
  const candidates = await extractBrowserQuantSourceCandidates([source], source.taskId);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].entityLabel, "Acme Holdings Ltd");
  assert.equal(candidates[0].metricKey, "revenue");
  assert.equal(candidates[0].reportingPeriodKey, "FY:2025-2026");
  assert.equal(candidates[0].displayValue, 120);
  assert.equal(candidates[0].normalizedValue, 1_200_000_000);
  assert.equal(candidates[0].unitKey, "currency:INR");
  assert.equal(candidates[0].sourceFactId, source.factId);
  assert.equal(candidates[0].claimTruthStatus, "not_assessed");
  assert.equal(candidates[0].sourceIndependenceStatus, "not_assessed");
  assert.equal(candidates[0].interpretation, "illustrative_sensitivity_not_forecast");
});

test("Browser Quant candidate IDs are stable for the same source fact and sentence", async () => {
  const first = await extractBrowserQuantSourceCandidates([source], source.taskId);
  const second = await extractBrowserQuantSourceCandidates([{ ...source }], source.taskId);
  assert.equal(first[0].candidateId, second[0].candidateId);
});

test("ambiguous, incomplete, stale or mismatched source statements are not candidate inputs", async () => {
  const cases = [
    { ...source, content: "Acme Holdings Ltd reported revenue of INR 120 crore and net profit of INR 18 crore for FY2025-26." },
    { ...source, content: "Acme Holdings Ltd reported revenue of INR 120 crore." },
    { ...source, content: "Acme Holdings Ltd reported revenue of 120 for FY2025-26." },
    { ...source, content: "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.", freshness: { status: "stale" } },
    { ...source, content: "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.", taskId: "another-task" },
  ];
  for (const item of cases) {
    assert.deepEqual(await extractBrowserQuantSourceCandidates([item], source.taskId), []);
  }
});

test("Browser Quant candidate extraction rejects ambiguous entities and currency-free financial values", async () => {
  const ambiguous = {
    ...source,
    content: "Acme Holdings Ltd and Beta Industries Ltd reported revenue of INR 120 crore for FY2025-26.",
  };
  const noCurrency = {
    ...source,
    content: "Acme Holdings Ltd reported revenue of 120 crore for FY2025-26.",
  };
  assert.deepEqual(await extractBrowserQuantSourceCandidates([ambiguous], source.taskId), []);
  assert.deepEqual(await extractBrowserQuantSourceCandidates([noCurrency], source.taskId), []);
});

test("percentage candidates use percentage units and normalize basis points", async () => {
  const fact = {
    ...source,
    factId: "fact-rbi-policy",
    sourceLocation: "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=1",
    content: "The Reserve Bank of India changed the repo rate by 25 bps for Q3 FY2026.",
  };
  const candidates = await extractBrowserQuantSourceCandidates([fact], source.taskId);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].entityKey, "reserve_bank_of_india");
  assert.equal(candidates[0].metricKey, "policy_rate");
  assert.equal(candidates[0].normalizedValue, 0.25);
  assert.equal(candidates[0].unitKey, "percent");
});


test("Risk lineage verifier binds task input, exact candidate, source evidence and stored calculation", async () => {
  const candidate = (await extractBrowserQuantSourceCandidates([source], source.taskId))[0];
  const binding = {
    sourceTaskId: source.taskId,
    candidateId: candidate.candidateId,
    sourceFactId: source.factId,
  };
  const requestedCalculation = {
    operation: "scenario_sensitivity",
    bullChangePercent: 25,
    baseChangePercent: 0,
    stressChangePercent: -20,
  };
  const candidateReview = {
    sourceTaskId: candidate.sourceTaskId,
    candidateId: candidate.candidateId,
    sourceFactId: candidate.sourceFactId,
    normalizedValue: candidate.normalizedValue,
    unitKey: candidate.unitKey,
    metricKey: candidate.metricKey,
    reportingPeriodKey: candidate.reportingPeriodKey,
    retrievedAtUtc: candidate.retrievedAtUtc,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    interpretation: "illustrative_sensitivity_not_forecast",
  };
  const calculation = {
    operation: "scenario_sensitivity",
    inputs: {
      ...requestedCalculation,
      baseValue: candidate.normalizedValue,
      sourceBinding: binding,
      sourceCandidateSnapshot: {
        sourceTaskId: candidate.sourceTaskId,
        candidateId: candidate.candidateId,
        sourceFactId: candidate.sourceFactId,
        entityKey: candidate.entityKey,
        metricKey: candidate.metricKey,
        reportingPeriodKey: candidate.reportingPeriodKey,
        normalizedValue: candidate.normalizedValue,
        unitKey: candidate.unitKey,
        retrievedAtUtc: candidate.retrievedAtUtc,
      },
    },
  };
  const args = {
    binding,
    candidateReview,
    expectedCandidate: candidate,
    calculation,
    evidenceFactIds: [source.factId],
    requestedCalculation,
  };
  assert.equal(validateBrowserQuantSourceCandidateLineage(args), true);
  assert.equal(validateBrowserQuantSourceCandidateLineage({
    ...args,
    calculation: { ...calculation, inputs: { ...calculation.inputs, baseValue: 99 } },
  }), false);
  assert.equal(validateBrowserQuantSourceCandidateLineage({
    ...args,
    candidateReview: { ...candidateReview, candidateId: "forged-candidate" },
  }), false);
  assert.equal(validateBrowserQuantSourceCandidateLineage({
    ...args,
    evidenceFactIds: [],
  }), false);
  assert.equal(validateBrowserQuantSourceCandidateLineage({
    ...args,
    requestedCalculation: { ...requestedCalculation, baseValue: 120 },
  }), false);
});
