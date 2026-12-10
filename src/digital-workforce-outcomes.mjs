const ROLE_NAMES = Object.freeze({
  commander: "Commander",
  "data-scout": "Data Scout",
  "quant-strategist": "Quant Strategist",
  "risk-auditor": "Risk Auditor",
  "ux-intelligence": "UX Intelligence",
  "evolution-agent": "Evolution Agent",
});

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function numberValue(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function textValue(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function metricRows(rows, fields) {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(value => {
    if (!isRecord(value) || typeof value.agentId !== "string") return [];
    const agentId = value.agentId;
    return [{
      agentId,
      displayName: textValue(value.displayName, ROLE_NAMES[agentId] ?? agentId),
      completed: numberValue(value[fields.completed]),
      riskVerified: numberValue(value[fields.verified]),
      unverified: numberValue(value[fields.unverified]),
      reviewsPassed: numberValue(value[fields.reviewsPassed]),
      reviewsFailed: numberValue(value[fields.reviewsFailed]),
      sampleMayBeTruncated: value.sampleMayBeTruncated === true,
    }];
  });
}

function total(rows, key) {
  return rows.reduce((sum, row) => sum + numberValue(row[key]), 0);
}

const NODE_FIELDS = Object.freeze({
  completed: "completedDeliverableCount",
  verified: "invocationBoundRiskVerifiedDeliverableCount",
  unverified: "unverifiedCompletedDeliverableCount",
  reviewsPassed: "riskReviewPassedReceiptCount",
  reviewsFailed: "riskReviewFailedReceiptCount",
});
const BROWSER_FIELDS = NODE_FIELDS;
const ENTITY_FIELDS = Object.freeze({
  completed: "completedStepCount",
  verified: "riskVerifiedStepCount",
  unverified: "unverifiedCompletedStepCount",
  reviewsPassed: "passedReviewCount",
  reviewsFailed: "failedReviewCount",
});

/** Normalize only the Node Agent OS report; never reads another runtime's records. */
export function normalizeNodeAgentPerformanceReport(value) {
  if (!isRecord(value) || value.scope !== "finance_only" || !isRecord(value.operationalOutcomeSample)) {
    throw new Error("Node Agent OS did not return its finance-only outcome report.");
  }
  const sample = value.operationalOutcomeSample;
  const sampling = isRecord(sample.sampling) ? sample.sampling : {};
  const outerSampling = isRecord(value.sampling) ? value.sampling : {};
  const agents = metricRows(sample.agentMetrics, NODE_FIELDS);
  if (!agents.length) throw new Error("Node Agent OS returned no agent outcome rows.");
  return {
    runtime: "node-agent-os",
    title: "Node Agent OS · Termux",
    scope: "Finance-only · Node SQLite ledger",
    unitLabel: "completed deliverables",
    sampleLabel: "Sampled missions",
    reviewsLabel: "Risk review receipts",
    generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : null,
    sampled: numberValue(sample.sampledMissionCount),
    completed: total(agents, "completed"),
    riskVerified: total(agents, "riskVerified"),
    unverified: total(agents, "unverified"),
    reviewsPassed: total(agents, "reviewsPassed"),
    reviewsFailed: total(agents, "reviewsFailed"),
    sampleMayBeTruncated: sampling.sampleMayBeTruncated === true
      || outerSampling.sampleMayBeTruncated === true,
    agents,
    interpretation: textValue(value.interpretation, "Node Agent OS reports only its own bounded local ledger."),
  };
}

/** Normalize only the Browser Agent OS report from this browser profile's IndexedDB. */
export function normalizeBrowserAgentOutcomeReport(value) {
  if (!isRecord(value) || value.runtime !== "browser-agent-os" || value.scope !== "finance_only") {
    throw new Error("Browser Agent OS did not return its finance-only outcome report.");
  }
  const sampling = isRecord(value.sampling) ? value.sampling : {};
  const agents = metricRows(value.agentMetrics, BROWSER_FIELDS);
  if (!agents.length) throw new Error("Browser Agent OS returned no agent outcome rows.");
  return {
    runtime: "browser-agent-os",
    title: "Browser Agent OS",
    scope: "Finance-only · this browser profile's IndexedDB",
    unitLabel: "completed deliverables",
    sampleLabel: "Sampled missions",
    reviewsLabel: "Risk review receipts",
    generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : null,
    sampled: numberValue(value.sampledMissionCount),
    completed: total(agents, "completed"),
    riskVerified: total(agents, "riskVerified"),
    unverified: total(agents, "unverified"),
    reviewsPassed: total(agents, "reviewsPassed"),
    reviewsFailed: total(agents, "reviewsFailed"),
    sampleMayBeTruncated: sampling.sampleMayBeTruncated === true,
    agents,
    interpretation: textValue(value.interpretation, "Browser Agent OS reports only its own IndexedDB ledger."),
  };
}

/** Normalize only account-linked Entity Core records from the current browser profile. */
export function normalizeEntityCoreOutcomeReport(value) {
  if (!isRecord(value) || value.status !== "available" || value.runtime !== "entity-core") {
    const reason = isRecord(value) && typeof value.reason === "string" ? value.reason : "report_unavailable";
    throw new Error("Entity Core outcome report unavailable: " + reason.replace(/_/g, " ") + ".");
  }
  const sampling = isRecord(value.sampling) ? value.sampling : {};
  const agents = metricRows(value.agentMetrics, ENTITY_FIELDS);
  if (!agents.length) throw new Error("Entity Core returned no agent outcome rows.");
  return {
    runtime: "entity-core",
    title: "Entity Core",
    scope: "Authenticated account · local browser state",
    unitLabel: "completed specialist steps",
    sampleLabel: "Sampled canonical tasks",
    reviewsLabel: "Risk review records",
    generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : null,
    sampled: numberValue(value.sampledTaskCount),
    completed: numberValue(value.completedStepDeliverableCount),
    riskVerified: numberValue(value.riskVerifiedStepCount),
    unverified: numberValue(value.unverifiedCompletedStepCount),
    reviewsPassed: numberValue(value.riskReviewPassedCount),
    reviewsFailed: numberValue(value.riskReviewFailedCount),
    sampleMayBeTruncated: sampling.sampleMayBeTruncated === true,
    agents,
    interpretation: textValue(value.interpretation, "Entity Core reports only account-linked records in this browser profile."),
  };
}
