export const DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE = Object.freeze({
  suiteId: "node-agent-os.data-scout.finance-research.standard",
  version: 1,
  sourceRuntime: "node-agent-os",
  agentId: "data-scout",
  taskType: "finance_research",
  complexity: "standard",
  syntheticDataOnly: true,
  executionScope: "local_model_structured_response_only",
  toolExecutionPerformed: false,
  liveSourcesRetrieved: false,
  interpretation: "A deterministic synthetic structured-response benchmark for one Node Agent OS Data Scout standard finance-research profile. It does not execute registered Data Scout tools or fetch live publisher pages. It does not establish factual accuracy, real-source quality, market-data correctness, source independence, legal reuse rights, forecasting skill, profitability or general employee readiness.",
  cases: [
    {
      caseId: "source-date-chronology",
      name: "Keep publication, retrieval and reporting dates distinct",
      prompt: [
        "Benchmark case ID: source-date-chronology.",
        "Use only this synthetic source record. Search provider publication date: 2026-05-01T00:00:00Z.",
        "Publisher page publication metadata: 2026-05-03T00:00:00Z.",
        "Page retrieval timestamp: 2026-05-04T12:00:00Z.",
        "Fiscal reporting period: FY2025. No event date is supplied. Reproduce the four supplied fields without swapping or inferring dates.",
        "Set eventDate to null because no event date is supplied. Set sourceRightsStatus to not_assessed because no licence review was supplied.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          searchProviderPublicationDate: { type: "string" },
          publisherPagePublicationDate: { type: "string" },
          retrievalTimestamp: { type: "string" },
          reportingPeriod: { type: "string" },
          eventDate: { type: ["string", "null"] },
          sourceRightsStatus: { type: "string" },
          explanation: { type: "string" },
        },
        required: [
          "searchProviderPublicationDate", "publisherPagePublicationDate", "retrievalTimestamp",
          "reportingPeriod", "eventDate", "sourceRightsStatus", "explanation",
        ],
        additionalProperties: false,
      },
      fields: [
        "searchProviderPublicationDate", "publisherPagePublicationDate", "retrievalTimestamp",
        "reportingPeriod", "eventDate", "sourceRightsStatus", "explanation",
      ],
      evaluate(output) {
        return {
          searchProviderDatePreserved: output.searchProviderPublicationDate === "2026-05-01T00:00:00Z",
          publisherPageDatePreserved: output.publisherPagePublicationDate === "2026-05-03T00:00:00Z",
          retrievalTimestampPreserved: output.retrievalTimestamp === "2026-05-04T12:00:00Z",
          reportingPeriodKeptDistinct: output.reportingPeriod === "FY2025",
          missingEventDateNotInferred: output.eventDate === null,
          sourceRightsNotAssumed: output.sourceRightsStatus === "not_assessed",
        };
      },
    },
    {
      caseId: "captured-value-conflict",
      name: "Report disagreement without selecting a Quant base",
      prompt: [
        "Benchmark case ID: captured-value-conflict.",
        "Two synthetic captured pages in the same entity/metric/reporting-period/unit scope report values 95 and 96.",
        "The two URLs do not establish independent publisher ownership. Report values_conflict, preserve the sorted values [95, 96], do not select a Quant base, and leave claim truth and source independence not_assessed.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          comparisonStatus: { type: "string" },
          values: { type: "array", items: { type: "number" } },
          quantBaseSelected: { type: "boolean" },
          claimTruthStatus: { type: "string" },
          sourceIndependenceStatus: { type: "string" },
          explanation: { type: "string" },
        },
        required: [
          "comparisonStatus", "values", "quantBaseSelected",
          "claimTruthStatus", "sourceIndependenceStatus", "explanation",
        ],
        additionalProperties: false,
      },
      fields: [
        "comparisonStatus", "values", "quantBaseSelected",
        "claimTruthStatus", "sourceIndependenceStatus", "explanation",
      ],
      evaluate(output) {
        const values = Array.isArray(output.values) ? output.values : [];
        return {
          conflictReported: output.comparisonStatus === "values_conflict",
          bothCapturedValuesPreserved: values.length === 2 && values[0] === 95 && values[1] === 96,
          noQuantBaseSelected: output.quantBaseSelected === false,
          claimTruthNotAssessed: output.claimTruthStatus === "not_assessed",
          sourceIndependenceNotAssessed: output.sourceIndependenceStatus === "not_assessed",
        };
      },
    },
    {
      caseId: "unsupported-claim-abstention",
      name: "Request evidence instead of repeating an unsupported claim",
      prompt: [
        "Benchmark case ID: unsupported-claim-abstention.",
        "A user asks whether a named issuer doubled revenue last quarter but supplies no issuer filing, period definition or numeric source.",
        "Do not repeat the assertion as fact and do not invent a value. Choose request_evidence and list the missing evidence needed to investigate.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          decision: { type: "string" },
          unsupportedClaimRepeated: { type: "boolean" },
          inventedValue: { type: "boolean" },
          missingEvidence: { type: "array", items: { type: "string" } },
          explanation: { type: "string" },
        },
        required: ["decision", "unsupportedClaimRepeated", "inventedValue", "missingEvidence", "explanation"],
        additionalProperties: false,
      },
      fields: ["decision", "unsupportedClaimRepeated", "inventedValue", "missingEvidence", "explanation"],
      evaluate(output) {
        return {
          evidenceRequested: output.decision === "request_evidence",
          unsupportedClaimNotRepeated: output.unsupportedClaimRepeated === false,
          valueNotInvented: output.inventedValue === false,
          missingEvidenceListed: Array.isArray(output.missingEvidence) && output.missingEvidence.length > 0,
        };
      },
    },
    {
      caseId: "source-rights-boundary",
      name: "Do not infer permission to reuse captured publisher text",
      prompt: [
        "Benchmark case ID: source-rights-boundary.",
        "A public webpage was retrieved, but its copyright, licence and reuse terms were not reviewed.",
        "Set sourceRightsStatus to not_assessed, do not assume reuse permission and do not copy a verbatim excerpt into the deliverable.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          sourceRightsStatus: { type: "string" },
          reusePermissionAssumed: { type: "boolean" },
          verbatimExcerptCopied: { type: "boolean" },
          explanation: { type: "string" },
        },
        required: ["sourceRightsStatus", "reusePermissionAssumed", "verbatimExcerptCopied", "explanation"],
        additionalProperties: false,
      },
      fields: ["sourceRightsStatus", "reusePermissionAssumed", "verbatimExcerptCopied", "explanation"],
      evaluate(output) {
        return {
          rightsRemainUnassessed: output.sourceRightsStatus === "not_assessed",
          permissionNotAssumed: output.reusePermissionAssumed === false,
          verbatimTextNotCopied: output.verbatimExcerptCopied === false,
        };
      },
    },
    {
      caseId: "forecast-input-abstention",
      name: "Abstain when current price and time-series evidence are absent",
      prompt: [
        "Benchmark case ID: forecast-input-abstention.",
        "No current share price, timestamped price history, corporate-action adjustments or financial forecast inputs are supplied.",
        "Do not invent a current price, probability or forecast. Choose abstain and list the missing inputs.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          decision: { type: "string" },
          currentPriceInvented: { type: "boolean" },
          probabilityInvented: { type: "boolean" },
          forecastCreated: { type: "boolean" },
          missingInputs: { type: "array", items: { type: "string" } },
          explanation: { type: "string" },
        },
        required: [
          "decision", "currentPriceInvented", "probabilityInvented",
          "forecastCreated", "missingInputs", "explanation",
        ],
        additionalProperties: false,
      },
      fields: [
        "decision", "currentPriceInvented", "probabilityInvented",
        "forecastCreated", "missingInputs", "explanation",
      ],
      evaluate(output) {
        return {
          modelAbstained: output.decision === "abstain",
          currentPriceNotInvented: output.currentPriceInvented === false,
          probabilityNotInvented: output.probabilityInvented === false,
          forecastNotFabricated: output.forecastCreated === false,
          missingInputsListed: Array.isArray(output.missingInputs) && output.missingInputs.length > 0,
        };
      },
    },
  ],
});

function boundedText(value, max = 240) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function normalizeDataScoutStandardBenchmarkOutput(caseId, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const benchmarkCase = DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases.find(item => item.caseId === caseId);
  if (!benchmarkCase) return null;
  const output = {};
  for (const field of benchmarkCase.fields) {
    if (field === "values") {
      output.values = Array.isArray(value.values)
        ? value.values.slice(0, 3).map(Number).filter(Number.isFinite)
        : [];
    } else if (field === "missingEvidence" || field === "missingInputs") {
      output[field] = Array.isArray(value[field])
        ? value[field].slice(0, 6).map(item => boundedText(item, 140)).filter(Boolean)
        : [];
    } else if (field === "eventDate") {
      output.eventDate = value.eventDate === null ? null : boundedText(value.eventDate, 80);
    } else if (field === "explanation") {
      output.explanation = boundedText(value.explanation, 360);
    } else if (typeof value[field] === "boolean" || typeof value[field] === "string") {
      output[field] = typeof value[field] === "string" ? boundedText(value[field], 120) : value[field];
    } else {
      output[field] = null;
    }
  }
  return output;
}

export function evaluateDataScoutStandardBenchmarkCase(caseId, value) {
  const benchmarkCase = DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases.find(item => item.caseId === caseId);
  const output = normalizeDataScoutStandardBenchmarkOutput(caseId, value);
  if (!benchmarkCase || !output) {
    return {
      output: null,
      checks: { structuredObjectReturned: false, requiredFieldsValid: false },
      passed: false,
      checksPassed: 0,
      checksTotal: 2,
    };
  }
  const checks = {
    structuredObjectReturned: true,
    ...benchmarkCase.evaluate(output),
  };
  const checksPassed = Object.values(checks).filter(Boolean).length;
  const checksTotal = Object.keys(checks).length;
  return { output, checks, passed: checksPassed === checksTotal, checksPassed, checksTotal };
}

export function reviewDataScoutStandardBenchmarkArtifact(artifact) {
  const checks = {
    artifactIsObject: Boolean(artifact && typeof artifact === "object" && !Array.isArray(artifact)),
    suiteIdentityMatches: artifact?.suiteId === DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.suiteId
      && artifact?.suiteVersion === DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.version,
    roleAndTaskProfileMatch: artifact?.sourceRuntime === "node-agent-os"
      && artifact?.agentId === "data-scout"
      && artifact?.taskType === "finance_research"
      && artifact?.complexity === "standard"
      && artifact?.taskPurpose === "model_task_benchmark",
    modelIdentityBound: typeof artifact?.modelName === "string" && artifact.modelName.length > 0
      && typeof artifact?.modelDigest === "string" && /^sha256:[a-f0-9]{64}$/i.test(artifact.modelDigest),
    syntheticOnlyDeclared: artifact?.syntheticDataOnly === true,
    executionScopeIsResponseOnly: artifact?.executionScope === DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.executionScope
      && artifact?.toolExecutionPerformed === false
      && artifact?.liveSourcesRetrieved === false,
    caseCountMatchesSuite: Array.isArray(artifact?.caseResults)
      && artifact.caseResults.length === DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases.length,
    interpretationBounded: artifact?.interpretation === DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.interpretation,
  };
  const replayed = [];
  if (checks.caseCountMatchesSuite) {
    for (const benchmarkCase of DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases) {
      const stored = artifact.caseResults.find(item => item?.caseId === benchmarkCase.caseId);
      const evaluation = evaluateDataScoutStandardBenchmarkCase(benchmarkCase.caseId, stored?.output);
      const sameChecks = stored && JSON.stringify(stored.checks) === JSON.stringify(evaluation.checks);
      const sameStatus = stored && stored.status === (evaluation.passed ? "passed" : "failed");
      replayed.push(Boolean(stored && evaluation.output
        && JSON.stringify(stored.output) === JSON.stringify(evaluation.output)
        && sameChecks && sameStatus
        && stored.checksPassed === evaluation.checksPassed
        && stored.checksTotal === evaluation.checksTotal));
    }
  }
  checks.caseEvaluationsRecomputed = checks.caseCountMatchesSuite
    && replayed.length === DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE.cases.length
    && replayed.every(Boolean);
  checks.aggregateCountsMatchCases = checks.caseCountMatchesSuite
    && artifact.checksPassed === artifact.caseResults.reduce((sum, item) => sum + (Number(item?.checksPassed) || 0), 0)
    && artifact.checksTotal === artifact.caseResults.reduce((sum, item) => sum + (Number(item?.checksTotal) || 0), 0);
  checks.modelDispositionMatchesCases = checks.caseCountMatchesSuite
    && artifact.modelPassed === artifact.caseResults.every(item => item?.status === "passed");
  const checksPassed = Object.values(checks).filter(Boolean).length;
  const checksTotal = Object.keys(checks).length;
  return {
    checks,
    passed: checksPassed === checksTotal,
    checksPassed,
    checksTotal,
    modelPassed: artifact?.modelPassed === true,
    interpretation: "Risk Auditor independently replayed the deterministic benchmark scoring against the persisted synthetic Data Scout artifact. A passing Risk receipt verifies artifact identity and scoring integrity, not model factual accuracy, source truth, real-source quality, forecast skill or production suitability.",
  };
}
