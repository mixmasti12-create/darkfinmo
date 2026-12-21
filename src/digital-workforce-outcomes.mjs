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

function numberValue(value, field = "Outcome count") {
  // Missing optional counters remain compatible with older report versions,
  // but a present malformed value must not be silently displayed as zero.
  if (value === undefined || value === null) return 0;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(field + " must be a non-negative safe integer.");
  }
  return value;
}
function optionalBoolean(value, field) {
  if (value === undefined || value === null) return false;
  if (typeof value !== "boolean") throw new Error(field + " must be a boolean.");
  return value;
}

function textValue(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function metricRows(rows, fields) {
  if (!Array.isArray(rows)) throw new Error("Outcome report agent metrics must be an array.");
  const seen = new Set();
  return rows.map((value, index) => {
    if (!isRecord(value) || typeof value.agentId !== "string" || !Object.hasOwn(ROLE_NAMES, value.agentId)) {
      throw new Error("Outcome report agent metric " + index + " has an unknown or malformed canonical role ID.");
    }
    const agentId = value.agentId;
    if (seen.has(agentId)) throw new Error("Outcome report contains duplicate metrics for " + agentId + ".");
    seen.add(agentId);
    if (value.displayName !== undefined && value.displayName !== null
      && (typeof value.displayName !== "string" || value.displayName.length > 100)) {
      throw new Error("Outcome report displayName must be a bounded string for " + agentId + ".");
    }
    // The canonical role registry owns display labels; report rows cannot
    // rename an employee in the owner-facing workforce view.
    const displayName = ROLE_NAMES[agentId];
    return {
      agentId,
      displayName,
      completed: numberValue(value[fields.completed], agentId + "." + fields.completed),
      riskVerified: numberValue(value[fields.verified], agentId + "." + fields.verified),
      unverified: numberValue(value[fields.unverified], agentId + "." + fields.unverified),
      reviewsPassed: numberValue(value[fields.reviewsPassed], agentId + "." + fields.reviewsPassed),
      reviewsFailed: numberValue(value[fields.reviewsFailed], agentId + "." + fields.reviewsFailed),
      sampleMayBeTruncated: optionalBoolean(value.sampleMayBeTruncated, agentId + ".sampleMayBeTruncated"),
    };
  });
}

function total(rows, key) {
  return rows.reduce((sum, row) => {
    const next = sum + numberValue(row[key], key);
    if (!Number.isSafeInteger(next)) {
      throw new Error("Outcome report aggregate " + key + " exceeds safe integer precision.");
    }
    return next;
  }, 0);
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
    sampled: numberValue(sample.sampledMissionCount, "Node sampledMissionCount"),
    completed: total(agents, "completed"),
    riskVerified: total(agents, "riskVerified"),
    unverified: total(agents, "unverified"),
    reviewsPassed: total(agents, "reviewsPassed"),
    reviewsFailed: total(agents, "reviewsFailed"),
    sampleMayBeTruncated: optionalBoolean(sampling.sampleMayBeTruncated, "Node sampling.sampleMayBeTruncated")
      || optionalBoolean(outerSampling.sampleMayBeTruncated, "Node outer sampling.sampleMayBeTruncated")
      || agents.some((agent) => agent.sampleMayBeTruncated),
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
    sampled: numberValue(value.sampledMissionCount, "Browser sampledMissionCount"),
    completed: total(agents, "completed"),
    riskVerified: total(agents, "riskVerified"),
    unverified: total(agents, "unverified"),
    reviewsPassed: total(agents, "reviewsPassed"),
    reviewsFailed: total(agents, "reviewsFailed"),
    sampleMayBeTruncated: optionalBoolean(sampling.sampleMayBeTruncated, "Browser sampling.sampleMayBeTruncated")
      || agents.some((agent) => agent.sampleMayBeTruncated),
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
    sampled: numberValue(value.sampledTaskCount, "Entity Core sampledTaskCount"),
    completed: numberValue(value.completedStepDeliverableCount, "Entity Core completedStepDeliverableCount"),
    riskVerified: numberValue(value.riskVerifiedStepCount, "Entity Core riskVerifiedStepCount"),
    unverified: numberValue(value.unverifiedCompletedStepCount, "Entity Core unverifiedCompletedStepCount"),
    reviewsPassed: numberValue(value.riskReviewPassedCount, "Entity Core riskReviewPassedCount"),
    reviewsFailed: numberValue(value.riskReviewFailedCount, "Entity Core riskReviewFailedCount"),
    sampleMayBeTruncated: optionalBoolean(sampling.sampleMayBeTruncated, "Entity Core sampling.sampleMayBeTruncated")
      || agents.some((agent) => agent.sampleMayBeTruncated),
    agents,
    interpretation: textValue(value.interpretation, "Entity Core reports only account-linked records in this browser profile."),
  };
}
