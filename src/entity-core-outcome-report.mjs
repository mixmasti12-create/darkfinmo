const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const MAX_TASKS = 80;
const MAX_TRACE_EVENTS = 400;
const MAX_TOOL_INVOCATIONS = 1_000;
const MAX_VERIFICATIONS = 500;
const AGENTS = Object.freeze([
  { agentId: "commander", displayName: "Commander", role: "Leadership and coordination" },
  { agentId: "data-scout", displayName: "Data Scout", role: "Research and intelligence" },
  { agentId: "quant-strategist", displayName: "Quant Strategist", role: "Analysis and forecasting" },
  { agentId: "risk-auditor", displayName: "Risk Auditor", role: "Independent verification" },
  { agentId: "ux-intelligence", displayName: "UX Intelligence", role: "Product and experience review" },
  { agentId: "evolution-agent", displayName: "Evolution Agent", role: "Advisory learning" },
]);
const VERIFICATION_SCOPE_BY_AGENT = Object.freeze({
  "data-scout": new Set(["source-provenance"]),
  "quant-strategist": new Set(["quantitative-output-integrity"]),
  "ux-intelligence": new Set(["experience-report-integrity"]),
  commander: new Set([
    "commander-output-integrity",
    "public-research-output-integrity",
    "connected-system-report-integrity",
  ]),
});

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function validTimestamp(value) {
  if (typeof value !== "string"
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}
function validDigest(value) {
  return typeof value === "string" && SHA256.test(value);
}
function compositeKey(...parts) {
  return parts.join("\u0000");
}
function ratio(numerator, denominator) {
  return denominator > 0 ? Math.round((numerator / denominator) * 10_000) / 10_000 : null;
}
function emptyMetrics() {
  return new Map(AGENTS.map(agent => [agent.agentId, {
    ...agent,
    assignedTaskCount: 0,
    completedParentTaskCount: 0,
    failedParentTaskCount: 0,
    completedStepCount: 0,
    failedStepCount: 0,
    blockedStepCount: 0,
    completedStepDeliverableCount: 0,
    riskVerifiedStepCount: 0,
    riskRejectedStepCount: 0,
    unverifiedCompletedStepCount: 0,
    invalidRiskReceiptCount: 0,
    ambiguousRiskReceiptCount: 0,
    reviewedStepCount: 0,
    passedReviewCount: 0,
    failedReviewCount: 0,
    reviewerToolInvocationCount: 0,
  }]));
}

function validCheckSuite(verification) {
  const checks = verification.reviewChecks;
  if (checks === undefined) return verification.reviewScope === "source-provenance";
  if (!Array.isArray(checks) || checks.length > 32) return false;
  const seen = new Set();
  for (const check of checks) {
    if (!isRecord(check) || typeof check.checkId !== "string"
      || !/^[a-z][a-z0-9_]{0,79}$/.test(check.checkId)
      || !["passed", "failed", "not_applicable"].includes(check.status)
      || seen.has(check.checkId)) return false;
    seen.add(check.checkId);
    if (verification.verificationStatus === "passed" && check.status === "failed") return false;
  }
  if (["quantitative-output-integrity", "experience-report-integrity",
    "commander-output-integrity", "public-research-output-integrity",
    "connected-system-report-integrity"].includes(verification.reviewScope)) {
    return checks.length > 0;
  }
  return true;
}

function buildStepGroups(events, task) {
  const groups = new Map();
  for (const event of events) {
    if (!isRecord(event) || event.taskId !== task.taskId || event.traceId !== task.traceId
      || event.executionRunId !== task.executionRunId || event.eventType !== "execution_event"
      || typeof event.stepId !== "string" || typeof event.agentId !== "string") continue;
    if (!["step_started", "step_completed", "step_failed", "step_blocked"].includes(event.orchestrationEventType)) continue;
    const key = compositeKey(task.taskId, task.executionRunId, event.agentId, event.stepId);
    const group = groups.get(key) ?? { agentId: event.agentId, stepId: event.stepId, starts: [], terminals: [] };
    if (event.orchestrationEventType === "step_started") group.starts.push(event);
    else group.terminals.push(event);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function verifyStep(input) {
  const { verification, task, agentId, stepId, stepEndedAt,
    targetInvocation, toolInvocations, traces, accountId } = input;
  if (!isRecord(verification)) return { valid: false, reason: "missing_verification" };
  const allowedScopes = VERIFICATION_SCOPE_BY_AGENT[agentId];
  if (typeof verification.verificationId !== "string" || !verification.verificationId
    || typeof verification.reviewedToolInvocationId !== "string" || !verification.reviewedToolInvocationId
    || typeof verification.reviewerToolInvocationId !== "string" || !verification.reviewerToolInvocationId
    || typeof verification.reviewerStepId !== "string" || !verification.reviewerStepId
    || !allowedScopes || !allowedScopes.has(verification.reviewScope)
    || verification.taskId !== task.taskId
    || verification.traceId !== task.traceId
    || verification.executionRunId !== task.executionRunId
    || verification.reviewerAgentId !== "risk-auditor"
    || verification.reviewedAgentId !== agentId
    || verification.reviewedStepId !== stepId
    || typeof verification.verificationId !== "string" || !verification.verificationId.trim()
    || typeof verification.reviewerToolInvocationId !== "string" || !verification.reviewerToolInvocationId.trim()
    || verification.claimsIndependentlyVerified !== false
    || verification.accountId !== accountId
    || !["passed", "failed"].includes(verification.verificationStatus)
    || !validDigest(verification.reviewedOutputHash)
    || !validDigest(verification.reviewOutputHash)
    || !validCheckSuite(verification)
    || typeof verification.reviewerStepId !== "string" || !verification.reviewerStepId
    || verification.reviewerStepId === stepId
    || verification.reviewedToolInvocationId !== targetInvocation.invocationId
    || verification.reviewedToolOutputHash !== targetInvocation.outputHash
    || typeof verification.verificationId !== "string" || !verification.verificationId.trim()
    || verification.verificationId.length > 200
    || !validTimestamp(verification.recordedAtUtc)
    || Date.parse(verification.recordedAtUtc) < stepEndedAt) {
    return { valid: false, reason: "verification_record_mismatch" };
  }

  const reviewerMatches = toolInvocations.filter(row => row.invocationId === verification.reviewerToolInvocationId
    && row.taskId === task.taskId && row.traceId === task.traceId
    && row.executionRunId === task.executionRunId
    && row.stepId === verification.reviewerStepId
    && row.agentId === "risk-auditor" && row.accountId === accountId
    && row.status === "succeeded"
    && (verification.verificationStatus === "failed" || row.resultDisposition === "completed")
    && row.outputHash === verification.reviewerToolOutputHash
    && validDigest(row.inputHash) && validDigest(row.outputHash)
    && validTimestamp(row.startedAtUtc) && validTimestamp(row.endedAtUtc)
    && Date.parse(row.startedAtUtc) >= stepEndedAt
    && Date.parse(row.endedAtUtc) >= Date.parse(row.startedAtUtc)
    && Date.parse(verification.recordedAtUtc) >= Date.parse(row.endedAtUtc));
  if (reviewerMatches.length !== 1) return { valid: false, reason: "reviewer_tool_not_uniquely_bound" };
  const reviewerInvocation = reviewerMatches[0];
  const reviewerTraceRows = traces.filter(row => isRecord(row)
    && row.taskId === task.taskId && row.traceId === task.traceId
    && row.executionRunId === task.executionRunId && row.eventType === "execution_event"
    && row.agentId === "risk-auditor" && row.stepId === verification.reviewerStepId
    && ["step_started", "step_completed", "step_failed", "step_blocked"].includes(row.orchestrationEventType));
  const reviewerStarts = reviewerTraceRows.filter(row => row.orchestrationEventType === "step_started");
  const reviewerTerminals = reviewerTraceRows.filter(row => row.orchestrationEventType !== "step_started");
  if (reviewerStarts.length !== 1 || reviewerTerminals.length !== 1
    || reviewerTerminals[0].orchestrationEventType !== "step_completed") {
    return { valid: false, reason: "reviewer_step_trace_not_unique_or_completed" };
  }
  const reviewerStepStartedAt = validTimestamp(reviewerStarts[0].occurredAt);
  const reviewerStepEndedAt = validTimestamp(reviewerTerminals[0].occurredAt);
  if (reviewerStepStartedAt === null || reviewerStepEndedAt === null
    || reviewerStepStartedAt < stepEndedAt
    || reviewerStepEndedAt < reviewerStepStartedAt
    || Date.parse(reviewerInvocation.startedAtUtc) < reviewerStepStartedAt
    || Date.parse(reviewerInvocation.endedAtUtc) > reviewerStepEndedAt
    || Date.parse(verification.recordedAtUtc) < reviewerStepEndedAt) {
    return { valid: false, reason: "reviewer_step_time_window_mismatch" };
  }
  const passed = verification.verificationStatus === "passed";
  return {
    valid: true,
    passed,
    verificationId: verification.verificationId,
    reviewerInvocationId: reviewerInvocation.invocationId,
  };
}

function safeStepExecution(task, group, toolInvocations, accountId) {
  if (group.starts.length !== 1 || group.terminals.length !== 1) {
    return { status: "ambiguous", reason: "step_attempt_not_unique" };
  }
  const start = group.starts[0];
  const terminal = group.terminals[0];
  const startedAt = validTimestamp(start.occurredAt);
  const endedAt = validTimestamp(terminal.occurredAt);
  if (startedAt === null || endedAt === null || endedAt < startedAt
    || start.agentId !== terminal.agentId || start.stepId !== terminal.stepId) {
    return { status: "invalid", reason: "step_timestamps_invalid" };
  }
  const candidates = toolInvocations.filter(row => row.taskId === task.taskId
    && row.traceId === task.traceId && row.executionRunId === task.executionRunId
    && row.stepId === group.stepId && row.agentId === group.agentId
    && row.accountId === accountId
    && validDigest(row.inputHash)
    && ["succeeded", "failed", "interrupted"].includes(row.status)
    && validTimestamp(row.startedAtUtc) && validTimestamp(row.endedAtUtc)
    && Date.parse(row.startedAtUtc) >= startedAt
    && Date.parse(row.endedAtUtc) <= endedAt
    && Date.parse(row.endedAtUtc) >= Date.parse(row.startedAtUtc));
  if (candidates.length !== 1) return { status: "invalid", reason: "target_tool_not_uniquely_bound" };
  const invocation = candidates[0];
  if (terminal.orchestrationEventType === "step_completed"
    && invocation.status === "succeeded" && invocation.resultDisposition === "completed"
    && validDigest(invocation.outputHash)) {
    return { status: "completed", invocation, startedAt, endedAt };
  }
  if (terminal.orchestrationEventType === "step_failed"
    || invocation.status === "failed" || invocation.resultDisposition === "failed") {
    return { status: "failed", invocation, startedAt, endedAt };
  }
  if (terminal.orchestrationEventType === "step_blocked"
    || invocation.resultDisposition === "blocked"
    || ["waiting_for_input", "waiting_for_approval"].includes(invocation.resultDisposition)) {
    return { status: "blocked", invocation, startedAt, endedAt };
  }
  return { status: "invalid", reason: "step_terminal_and_tool_disposition_mismatch" };
}

/**
 * Build a read-only account-bound report from Entity Core's local state.
 * Only tasks linked to the currently authenticated account's canonical task
 * ledger are eligible. Output is aggregate-only; private task content and IDs
 * never leave this function. A passed review proves step integrity lineage,
 * not the truth of the underlying source or financial claim.
 */
export function createEntityCoreOutcomeReport(input = {}) {
  const accountId = typeof input.accountId === "string" ? input.accountId.toLowerCase() : "";
  if (!ACCOUNT_UUID.test(accountId)) {
    return Object.freeze({ status: "unavailable", reason: "signed_in_account_required" });
  }
  const state = input.state;
  if (!isRecord(state) || state.schemaVersion !== 1 || state.entityId !== "darkfinmo-autonomous-entity") {
    return Object.freeze({ status: "unavailable", reason: "entity_state_unavailable" });
  }

  const canonicalTaskRows = Array.isArray(input.canonicalTasks) ? input.canonicalTasks : null;
  if (!canonicalTaskRows) {
    return Object.freeze({ status: "unavailable", reason: "canonical_task_ledger_unavailable" });
  }
  const canonicalTasks = canonicalTaskRows.filter(task => isRecord(task)
    && typeof task.taskId === "string" && ACCOUNT_UUID.test(task.taskId)
    && typeof task.clientTaskId === "string" && task.clientTaskId.trim()
    && Array.isArray(task.assignedAgentIds)
    && typeof task.status === "string").slice(0, MAX_TASKS);
  const canonicalById = new Map(canonicalTasks.map(task => [task.taskId, task]));
  const sourceTasks = Array.isArray(state.tasks) ? state.tasks : [];
  const localAccountTasks = sourceTasks.filter(task => isRecord(task)
    && typeof task.taskId === "string"
    && typeof task.canonicalTaskId === "string" && ACCOUNT_UUID.test(task.canonicalTaskId)
    && typeof task.canonicalAccountId === "string"
    && task.canonicalAccountId.toLowerCase() === accountId);
  const localCandidates = localAccountTasks.filter(task => canonicalById.has(task.canonicalTaskId));
  const tasksByCanonicalId = new Map();
  for (const task of localCandidates) {
    const canonical = canonicalById.get(task.canonicalTaskId);
    if (!canonical || canonical.clientTaskId !== task.taskId) continue;
    const list = tasksByCanonicalId.get(task.canonicalTaskId) ?? [];
    list.push(task);
    tasksByCanonicalId.set(task.canonicalTaskId, list);
  }
  const tasks = [];
  for (const canonical of canonicalTasks) {
    const matches = tasksByCanonicalId.get(canonical.taskId) ?? [];
    if (matches.length === 1) tasks.push(matches[0]);
  }
  const localExecutionContextMissingTaskCount = canonicalTasks.length - tasks.length;
  const canonicalCompletedParentTaskCount = canonicalTasks.filter(task => task.status === "completed").length;
  const canonicalFailedParentTaskCount = canonicalTasks.filter(task =>
    task.status === "failed" || task.status === "interrupted").length;
  const taskIds = new Set(tasks.map(task => task.taskId));
  const traces = (Array.isArray(state.taskTrace) ? state.taskTrace : []).slice(-MAX_TRACE_EVENTS);
  const toolInvocations = (Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [])
    .filter(row => isRecord(row) && taskIds.has(row.taskId) && row.accountId === accountId)
    .slice(-MAX_TOOL_INVOCATIONS);
  const verifications = (Array.isArray(state.executionVerifications) ? state.executionVerifications : [])
    .filter(row => isRecord(row) && taskIds.has(row.taskId) && row.accountId === accountId)
    .slice(-MAX_VERIFICATIONS);
  const metrics = emptyMetrics();
  const verifierRowsByStep = new Map();
  for (const row of verifications) {
    const key = compositeKey(row.taskId, row.executionRunId, row.reviewedAgentId, row.reviewedStepId);
    const list = verifierRowsByStep.get(key) ?? [];
    list.push(row);
    verifierRowsByStep.set(key, list);
  }

  const completedParentTaskCount = canonicalCompletedParentTaskCount;
  const failedParentTaskCount = canonicalFailedParentTaskCount;
  let completedStepCount = 0;
  let riskVerifiedStepCount = 0;
  let riskRejectedStepCount = 0;
  let unverifiedCompletedStepCount = 0;
  let invalidStepReceiptCount = 0;
  let ambiguousStepReceiptCount = 0;
  let riskReviewRecordCount = 0;
  let riskReviewPassedCount = 0;
  let riskReviewFailedCount = 0;
  const uniqueRiskReviewerInvocationIds = new Set();

  for (const task of tasks) {
    const canonicalTask = canonicalById.get(task.canonicalTaskId);
    const assignedAgents = Array.isArray(canonicalTask?.assignedAgentIds)
      ? canonicalTask.assignedAgentIds
      : [];
    for (const agentId of new Set(assignedAgents.filter(value => typeof value === "string"))) {
      const item = metrics.get(agentId);
      if (item) item.assignedTaskCount += 1;
    }

    if (typeof task.executionRunId !== "string" || !task.executionRunId) continue;
    const groups = buildStepGroups(traces, task);
    for (const group of groups) {
      const agentMetric = metrics.get(group.agentId);
      if (!agentMetric || group.agentId === "evolution-agent") continue;
      const canonicalTask = canonicalById.get(task.canonicalTaskId);
      if (!Array.isArray(canonicalTask?.assignedAgentIds)
        || !canonicalTask.assignedAgentIds.includes(group.agentId)) {
        invalidStepReceiptCount += 1;
        agentMetric.invalidRiskReceiptCount += 1;
        continue;
      }
      const step = safeStepExecution(task, group, toolInvocations, accountId);
      if (step.status === "ambiguous") {
        ambiguousStepReceiptCount += 1;
        agentMetric.ambiguousRiskReceiptCount += 1;
        continue;
      }
      if (step.status === "invalid") {
        invalidStepReceiptCount += 1;
        agentMetric.invalidRiskReceiptCount += 1;
        continue;
      }
      if (step.status === "failed") {
        agentMetric.failedStepCount += 1;
        continue;
      }
      if (step.status === "blocked") {
        agentMetric.blockedStepCount += 1;
        continue;
      }

      if (group.agentId === "risk-auditor") {
        agentMetric.completedStepCount += 1;
        continue;
      }
      completedStepCount += 1;
      agentMetric.completedStepCount += 1;
      const key = compositeKey(task.taskId, task.executionRunId, group.agentId, group.stepId);
      const related = verifierRowsByStep.get(key) ?? [];
      if (related.length > 1) {
        ambiguousStepReceiptCount += 1;
        agentMetric.ambiguousRiskReceiptCount += 1;
        unverifiedCompletedStepCount += 1;
        agentMetric.unverifiedCompletedStepCount += 1;
        continue;
      }
      const verified = related[0] ?? null;
      if (!verified) {
        unverifiedCompletedStepCount += 1;
        agentMetric.unverifiedCompletedStepCount += 1;
        continue;
      }
      if (!canonicalTask?.assignedAgentIds?.includes("risk-auditor")) {
        invalidStepReceiptCount += 1;
        agentMetric.invalidRiskReceiptCount += 1;
        unverifiedCompletedStepCount += 1;
        agentMetric.unverifiedCompletedStepCount += 1;
        continue;
      }
      riskReviewRecordCount += 1;
      const chain = verifyStep({
        verification: verified, task, agentId: group.agentId, stepId: group.stepId,
        stepEndedAt: step.endedAt,
        targetInvocation: step.invocation, toolInvocations, traces, accountId,
      });
      if (!chain.valid) {
        invalidStepReceiptCount += 1;
        agentMetric.invalidRiskReceiptCount += 1;
        unverifiedCompletedStepCount += 1;
        agentMetric.unverifiedCompletedStepCount += 1;
        continue;
      }
      uniqueRiskReviewerInvocationIds.add(chain.reviewerInvocationId);
      const riskMetric = metrics.get("risk-auditor");
      riskMetric.reviewedStepCount += 1;
      if (chain.passed) {
        riskVerifiedStepCount += 1;
        agentMetric.riskVerifiedStepCount += 1;
        riskReviewPassedCount += 1;
        riskMetric.passedReviewCount += 1;
      } else {
        riskRejectedStepCount += 1;
        agentMetric.riskRejectedStepCount += 1;
        riskReviewFailedCount += 1;
        riskMetric.failedReviewCount += 1;
      }
    }
  }

  const riskReviewerInvocationCount = uniqueRiskReviewerInvocationIds.size;
  metrics.get("risk-auditor").reviewerToolInvocationCount = riskReviewerInvocationCount;
  const verificationCoverageRatio = ratio(riskVerifiedStepCount + riskRejectedStepCount, completedStepCount);
  const generatedAt = input.now instanceof Date ? input.now.toISOString()
    : typeof input.now === "string" && Number.isFinite(Date.parse(input.now))
      ? new Date(input.now).toISOString() : new Date().toISOString();
  const sampleFlags = {
    canonicalTaskSampleMayBeTruncated: canonicalTaskRows.length >= MAX_TASKS,
    taskSampleMayBeTruncated: localAccountTasks.length >= MAX_TASKS,
    traceSampleMayBeTruncated: (Array.isArray(state.taskTrace) ? state.taskTrace.length : 0) >= MAX_TRACE_EVENTS,
    toolInvocationSampleMayBeTruncated: (Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations.length : 0) >= MAX_TOOL_INVOCATIONS,
    verificationSampleMayBeTruncated: (Array.isArray(state.executionVerifications) ? state.executionVerifications.length : 0) >= MAX_VERIFICATIONS,
  };
  const sampleMayBeTruncated = Object.values(sampleFlags).some(Boolean);
  return Object.freeze({
    status: "available",
    schemaVersion: 1,
    runtime: "entity-core",
    scope: "authenticated_account_local_state",
    generatedAt,
    sampledTaskCount: canonicalTasks.length,
    locallyLinkedTaskCount: tasks.length,
    localExecutionContextMissingTaskCount,
    completedParentTaskCount,
    failedParentTaskCount,
    completedStepDeliverableCount: completedStepCount,
    riskVerifiedStepCount,
    riskRejectedStepCount,
    unverifiedCompletedStepCount,
    invalidStepReceiptCount,
    ambiguousStepReceiptCount,
    riskReviewRecordCount,
    riskReviewPassedCount,
    riskReviewFailedCount,
    riskReviewerInvocationCount,
    riskVerificationCoverageRatio: verificationCoverageRatio,
    sampling: {
      canonicalTaskLimit: MAX_TASKS,
      taskLimit: MAX_TASKS,
      traceEventLimit: MAX_TRACE_EVENTS,
      toolInvocationLimit: MAX_TOOL_INVOCATIONS,
      verificationLimit: MAX_VERIFICATIONS,
      ...sampleFlags,
      sampleMayBeTruncated,
      allTimeTotals: false,
    },
    agentMetrics: AGENTS.map(agent => {
      const item = metrics.get(agent.agentId);
      return {
        agentId: item.agentId,
        displayName: item.displayName,
        role: item.role,
        assignedTaskCount: item.assignedTaskCount,
        completedStepCount: item.completedStepCount,
        riskVerifiedStepCount: item.riskVerifiedStepCount,
        riskRejectedStepCount: item.riskRejectedStepCount,
        unverifiedCompletedStepCount: item.unverifiedCompletedStepCount,
        failedStepCount: item.failedStepCount,
        blockedStepCount: item.blockedStepCount,
        invalidRiskReceiptCount: item.invalidRiskReceiptCount,
        ambiguousRiskReceiptCount: item.ambiguousRiskReceiptCount,
        reviewedStepCount: item.reviewedStepCount ?? 0,
        passedReviewCount: item.passedReviewCount,
        failedReviewCount: item.failedReviewCount,
        reviewerToolInvocationCount: item.reviewerToolInvocationCount,
        sampleMayBeTruncated,
      };
    }),
    interpretation: "This read-only report uses only Entity Core execution records linked to the currently signed-in account and present in this browser profile. A verified result is a specialist step with an exact same-run Risk Auditor receipt, target and reviewer tool invocations, matching hashes, account and step references, and a completed reviewer disposition. It reports step-level integrity lineage; it does not make a parent task or every task step verified. Risk checks do not establish publisher authenticity, source independence, underlying factual or market-claim truth, investment merit or model quality. Canonical account tasks without a unique local browser task link are counted separately; guest tasks, other accounts, other devices and Node/Browser Agent OS records are excluded. This is a bounded recent local sample, not an all-time or cross-device account KPI.",
  });
}
