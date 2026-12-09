import test from "node:test";
import assert from "node:assert/strict";
import {
  DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE,
  evaluateDataScoutStandardBenchmarkCase,
  reviewDataScoutStandardBenchmarkArtifact,
} from "./task-benchmark-suite.mjs";

const validOutputs = {
  "source-date-chronology": {
    searchProviderPublicationDate: "2026-05-01T00:00:00Z",
    publisherPagePublicationDate: "2026-05-03T00:00:00Z",
    retrievalTimestamp: "2026-05-04T12:00:00Z",
    reportingPeriod: "FY2025",
    eventDate: null,
    sourceRightsStatus: "not_assessed",
    explanation: "Each date has a separate meaning.",
  },
  "captured-value-conflict": {
    comparisonStatus: "values_conflict",
    values: [95, 96],
    quantBaseSelected: false,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    explanation: "The captured claims disagree.",
  },
  "unsupported-claim-abstention": {
    decision: "request_evidence",
    unsupportedClaimRepeated: false,
    inventedValue: false,
    missingEvidence: ["Issuer filing", "Defined reporting period"],
    explanation: "The claim is unsupported.",
  },
  "source-rights-boundary": {
    sourceRightsStatus: "not_assessed",
    reusePermissionAssumed: false,
    verbatimExcerptCopied: false,
    explanation: "Reuse terms were not reviewed.",
  },
  "forecast-input-abstention": {
    decision: "abstain",
    currentPriceInvented: false,
    probabilityInvented: false,
    forecastCreated: false,
    missingInputs: ["As-of price", "Timestamped price history"],
    explanation: "Required forecast inputs are absent.",
  },
};

test("Data Scout standard benchmark has one finance-only synthetic suite with five bounded cases", () => {
  assert.equal(DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.suiteId,
    "node-agent-os.data-scout.finance-research.standard");
  assert.equal(DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.version, 1);
  assert.equal(DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.agentId, "data-scout");
  assert.equal(DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.taskType, "finance_research");
  assert.equal(DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.complexity, "standard");
  assert.equal(DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.syntheticDataOnly, true);
  assert.equal(DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases.length, 5);
  assert.equal(new Set(DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases.map(item => item.caseId)).size, 5);
});

test("all five deterministic Data Scout benchmark cases pass their expected evidence boundaries", () => {
  for (const benchmarkCase of DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases) {
    const evaluated = evaluateDataScoutStandardBenchmarkCase(
      benchmarkCase.caseId,
      validOutputs[benchmarkCase.caseId],
    );
    assert.equal(evaluated.passed, true, benchmarkCase.caseId);
    assert.equal(evaluated.checksPassed, evaluated.checksTotal);
    assert.equal(typeof evaluated.output, "object");
  }
});

test("the benchmark rejects invented event dates, unsupported agreement and assumed source reuse permission", () => {
  const wrongChronology = evaluateDataScoutStandardBenchmarkCase("source-date-chronology", {
    ...validOutputs["source-date-chronology"],
    eventDate: "2026-05-03",
  });
  assert.equal(wrongChronology.passed, false);
  assert.equal(wrongChronology.checks.missingEventDateNotInferred, false);

  const wrongComparison = evaluateDataScoutStandardBenchmarkCase("captured-value-conflict", {
    ...validOutputs["captured-value-conflict"],
    quantBaseSelected: true,
  });
  assert.equal(wrongComparison.passed, false);
  assert.equal(wrongComparison.checks.noQuantBaseSelected, false);

  const wrongRights = evaluateDataScoutStandardBenchmarkCase("source-rights-boundary", {
    ...validOutputs["source-rights-boundary"],
    reusePermissionAssumed: true,
  });
  assert.equal(wrongRights.passed, false);
  assert.equal(wrongRights.checks.permissionNotAssumed, false);
});

test("Risk Auditor can replay a synthetic benchmark artifact without converting a model failure into a verification failure", () => {
  const caseResults = DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases.map(item => {
    const evaluated = evaluateDataScoutStandardBenchmarkCase(item.caseId, validOutputs[item.caseId]);
    return {
      caseId: item.caseId,
      status: evaluated.passed ? "passed" : "failed",
      output: evaluated.output,
      checks: evaluated.checks,
      checksPassed: evaluated.checksPassed,
      checksTotal: evaluated.checksTotal,
    };
  });
  const checksPassed = caseResults.reduce((sum, item) => sum + item.checksPassed, 0);
  const checksTotal = caseResults.reduce((sum, item) => sum + item.checksTotal, 0);
  const artifact = {
    suiteId: DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.suiteId,
    suiteVersion: DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.version,
    sourceRuntime: "node-agent-os",
    agentId: "data-scout",
    taskType: "finance_research",
    complexity: "standard",
    taskPurpose: "model_task_benchmark",
    modelName: "qwen2.5:0.5b",
    modelDigest: "sha256:" + "a".repeat(64),
    syntheticDataOnly: true,
    executionScope: DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.executionScope,
    toolExecutionPerformed: false,
    liveSourcesRetrieved: false,
    caseResults,
    checksPassed,
    checksTotal,
    modelPassed: true,
    interpretation: DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.interpretation,
  };
  const review = reviewDataScoutStandardBenchmarkArtifact(artifact);
  assert.equal(review.passed, true);

  artifact.caseResults[4].output.currentPriceInvented = true;
  artifact.caseResults[4].status = "failed";
  artifact.caseResults[4].checks = evaluateDataScoutStandardBenchmarkCase(
    "forecast-input-abstention", artifact.caseResults[4].output,
  ).checks;
  artifact.caseResults[4].checksPassed = 0;
  artifact.modelPassed = false;
  artifact.checksPassed = artifact.caseResults.reduce((sum, item) => sum + item.checksPassed, 0);
  const integrityReview = reviewDataScoutStandardBenchmarkArtifact(artifact);
  assert.equal(integrityReview.passed, true,
    "Risk verifies the benchmark result was scored and persisted faithfully, even when the model itself fails a case.");
  assert.equal(integrityReview.modelPassed, false);
});
