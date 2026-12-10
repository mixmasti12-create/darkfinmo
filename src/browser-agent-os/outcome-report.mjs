const MAX_MISSIONS = 80;
const MAX_TASKS = 2_000;
const MAX_RUNS = 2_500;
const MAX_ARTIFACTS = 3_000;
const MAX_VERIFICATIONS = 1_000;
const MAX_TOOL_INVOCATIONS = 3_000;
const MAX_TRACE_EVENTS = 4_000;
const MAX_RISK_VETOES = 1_000;
export const BROWSER_OUTCOME_REPORT_LIMITS = Object.freeze({
  missions: MAX_MISSIONS,
  tasks: MAX_TASKS,
  runs: MAX_RUNS,
  artifacts: MAX_ARTIFACTS,
  verifications: MAX_VERIFICATIONS,
  toolInvocations: MAX_TOOL_INVOCATIONS,
  traces: MAX_TRACE_EVENTS,
  riskVetoes: MAX_RISK_VETOES,
});

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function timestamp(value) {
  const parsed = Date.parse(typeof value === "string" ? value : "");
  return Number.isFinite(parsed) ? parsed : null;
}
function newestFirst(left, right, field = "createdAt") {
  return (timestamp(right?.[field]) ?? 0) - (timestamp(left?.[field]) ?? 0);
}
function ratio(numerator, denominator) {
  return denominator > 0 ? Math.round((numerator / denominator) * 10_000) / 10_000 : null;
}
async function sha256Json(value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== "function") {
    throw new Error("Web Crypto is required to verify Browser Agent OS outcome lineage.");
  }
  const encoded = JSON.stringify(value);
  if (typeof encoded !== "string") return null;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded));
  return "sha256:" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
function sameJson(left, right) {
  try { return JSON.stringify(left) === JSON.stringify(right); }
  catch { return false; }
}
function one(rows) {
  return rows.length === 1 ? rows[0] : null;
}
function latestVerificationForTask(rows) {
  if (!rows.length) return { verification: null, ambiguous: false };
  const ordered = [...rows].sort((a, b) => newestFirst(a, b));
  const firstTime = timestamp(ordered[0]?.createdAt);
  if (firstTime === null || (ordered[1] && timestamp(ordered[1]?.createdAt) === firstTime)) {
    return { verification: null, ambiguous: true };
  }
  return { verification: ordered[0], ambiguous: false };
}

async function verifyBrowserRiskReceipt(input) {
  const { verification, task, missionsById, tasksById, runs, artifacts, toolInvocations, traces, riskVetoes } = input;
  if (!isRecord(verification) || !isRecord(task)
    || verification.taskId !== task.taskId || verification.missionId !== task.missionId
    || task.status !== "completed" || task.agentId === "risk-auditor"
    || !missionsById.has(task.missionId)) {
    return { valid: false, reason: "target_task_mismatch" };
  }
  if (task.verificationStatus !== (verification.passed === true ? "passed" : "failed")
    || typeof verification.passed !== "boolean" || typeof verification.critical !== "boolean"
    || verification.reviewerAgentId !== "risk-auditor"
    || verification.reviewerToolId !== "evidence-validator"
    || typeof verification.reviewerTaskId !== "string" || !verification.reviewerTaskId
    || typeof verification.reviewerRunId !== "string" || !verification.reviewerRunId
    || typeof verification.reviewerInvocationId !== "string" || !verification.reviewerInvocationId
    || typeof verification.reason !== "string" || !verification.reason.trim()
    || !isRecord(verification.checks) || Object.keys(verification.checks).length === 0
    || Object.values(verification.checks).some(value => typeof value !== "boolean")) {
    return { valid: false, reason: "invalid_verification_payload" };
  }
  const allChecksPassed = Object.values(verification.checks).every(Boolean);
  if (verification.passed !== allChecksPassed) return { valid: false, reason: "check_disposition_mismatch" };

  const targetRun = one(runs.filter(row => row.runId === verification.targetRunId
    && row.taskId === task.taskId && row.missionId === task.missionId
    && row.agentId === task.agentId && row.status === "completed"
    && row.finishedAt === task.completedAt));
  if (!targetRun || !timestamp(targetRun.startedAt) || !timestamp(targetRun.finishedAt)
    || Date.parse(targetRun.startedAt) > Date.parse(targetRun.finishedAt)) {
    return { valid: false, reason: "target_run_not_bound" };
  }

  const targetArtifact = one(artifacts.filter(row => row.taskId === task.taskId
    && row.missionId === task.missionId));
  if (!targetArtifact || targetArtifact.artifactId !== verification.targetArtifactId
    || targetArtifact.createdAt !== task.completedAt
    || targetArtifact.contentHash !== verification.targetArtifactHash
    || targetArtifact.contentHash !== task.outputHash
    || !isRecord(targetArtifact.content)) {
    return { valid: false, reason: "target_artifact_not_bound" };
  }
  const [targetContentHash, taskOutputHash] = await Promise.all([
    sha256Json(targetArtifact.content), sha256Json(task.output),
  ]);
  if (targetContentHash !== targetArtifact.contentHash || taskOutputHash !== task.outputHash
    || targetContentHash !== taskOutputHash) {
    return { valid: false, reason: "target_artifact_hash_mismatch" };
  }

  const reviewerTask = tasksById.get(verification.reviewerTaskId);
  const reviewerRun = one(runs.filter(row => row.runId === verification.reviewerRunId
    && row.taskId === verification.reviewerTaskId && row.missionId === task.missionId
    && row.agentId === "risk-auditor" && row.status === "completed"));
  if (!reviewerTask || reviewerTask.missionId !== task.missionId
    || reviewerTask.agentId !== "risk-auditor" || reviewerTask.taskType !== "risk_review"
    || reviewerTask.status !== "completed" || !reviewerRun
    || reviewerRun.finishedAt !== reviewerTask.completedAt
    || reviewerTask.completedAt !== verification.createdAt
    || !timestamp(reviewerRun.startedAt) || !timestamp(reviewerRun.finishedAt)
    || Date.parse(reviewerRun.startedAt) > Date.parse(reviewerRun.finishedAt)) {
    return { valid: false, reason: "reviewer_task_run_not_bound" };
  }

  const reviewerArtifact = one(artifacts.filter(row => row.taskId === reviewerTask.taskId
    && row.missionId === task.missionId && row.agentId === "risk-auditor"
    && row.artifactType === "risk_verification_result"));
  if (!reviewerArtifact || reviewerArtifact.createdAt !== verification.createdAt
    || reviewerArtifact.contentHash !== verification.reviewerOutputHash
    || reviewerArtifact.outputHash !== verification.reviewerOutputHash
    || reviewerTask.outputHash !== verification.reviewerOutputHash
    || !isRecord(reviewerArtifact.content) || !isRecord(reviewerTask.output)
    || !sameJson(reviewerArtifact.content, reviewerTask.output)) {
    return { valid: false, reason: "reviewer_artifact_not_bound" };
  }
  if (await sha256Json(reviewerArtifact.content) !== verification.reviewerOutputHash) {
    return { valid: false, reason: "reviewer_output_hash_mismatch" };
  }

  const reviewerOutput = reviewerArtifact.content;
  const expectedOutputFields = {
    verificationId: verification.verificationId,
    targetTaskId: task.taskId,
    targetRunId: targetRun.runId,
    targetArtifactId: targetArtifact.artifactId,
    targetArtifactHash: targetArtifact.contentHash,
    reviewerTaskId: reviewerTask.taskId,
    reviewerRunId: reviewerRun.runId,
    reviewerAgentId: "risk-auditor",
    reviewerInvocationId: verification.reviewerInvocationId,
    reviewerToolId: "evidence-validator",
    passed: verification.passed,
    critical: verification.critical,
    checks: verification.checks,
  };
  for (const [key, value] of Object.entries(expectedOutputFields)) {
    if (!sameJson(reviewerOutput[key], value)) return { valid: false, reason: "reviewer_output_field_mismatch" };
  }
  if (reviewerOutput.summary !== verification.reason
    || !Array.isArray(reviewerOutput.evidenceFactIds)
    || !Array.isArray(reviewerOutput.calculationIds)) {
    return { valid: false, reason: "reviewer_output_payload_mismatch" };
  }
  const targetEvidenceIds = Array.isArray(targetArtifact.content.evidenceFactIds)
    ? targetArtifact.content.evidenceFactIds.filter(value => typeof value === "string") : [];
  const targetCalculationIds = Array.isArray(targetArtifact.content.calculationIds)
    ? targetArtifact.content.calculationIds.filter(value => typeof value === "string") : [];
  if (!sameJson(reviewerOutput.evidenceFactIds, targetEvidenceIds)
    || !sameJson(reviewerOutput.calculationIds, targetCalculationIds)) {
    return { valid: false, reason: "reviewer_output_evidence_binding_mismatch" };
  }

  const veto = one(riskVetoes.filter(row => row.taskId === task.taskId
    && row.missionId === task.missionId && row.issuedByAgentId === "risk-auditor"
    && row.createdAt === verification.createdAt));
  const expectedVetoId = !verification.passed && verification.critical ? veto?.vetoId ?? null : null;
  if ((reviewerOutput.vetoId ?? null) !== expectedVetoId) {
    return { valid: false, reason: "reviewer_veto_binding_mismatch" };
  }

  const invocationArgs = {
    targetTaskId: task.taskId,
    targetRunId: targetRun.runId,
    targetArtifactId: targetArtifact.artifactId,
    targetArtifactHash: targetArtifact.contentHash,
    reviewerTaskId: reviewerTask.taskId,
    reviewerRunId: reviewerRun.runId,
    reviewerAgentId: "risk-auditor",
    toolId: "evidence-validator",
  };
  const expectedInputHash = await sha256Json(invocationArgs);
  if (expectedInputHash !== verification.reviewerInputHash) {
    return { valid: false, reason: "reviewer_input_hash_mismatch" };
  }
  const invocation = one(toolInvocations.filter(row => row.invocationId === verification.reviewerInvocationId
    && row.taskId === reviewerTask.taskId && row.runId === reviewerRun.runId
    && row.missionId === task.missionId && row.agentId === "risk-auditor"
    && row.toolId === "evidence-validator" && row.status === "succeeded"
    && row.createdAt === verification.createdAt));
  if (!invocation || invocation.inputHash !== expectedInputHash
    || invocation.outputHash !== verification.reviewerOutputHash) {
    return { valid: false, reason: "reviewer_tool_invocation_not_bound" };
  }

  const terminalEventType = verification.passed ? "risk_verification_passed" : "risk_verification_failed";
  const terminalTrace = one(traces.filter(row => row.missionId === task.missionId
    && row.agentId === "risk-auditor" && row.eventType === terminalEventType
    && row.createdAt === verification.createdAt
    && row.details?.verificationId === verification.verificationId
    && row.details?.targetTaskId === task.taskId
    && row.details?.reviewerTaskId === reviewerTask.taskId
    && row.details?.reviewerRunId === reviewerRun.runId));
  if (!terminalTrace) return { valid: false, reason: "reviewer_terminal_trace_missing" };

  return { valid: true, passed: verification.passed, reviewerInvocationId: invocation.invocationId };
}

/**
 * Read-only aggregate over Browser Agent OS' own IndexedDB ledger.
 * It intentionally omits task IDs, mission IDs, objectives, output and source text.
 */
export async function createBrowserAgentOutcomeReport(input = {}) {
  const agents = Array.isArray(input.agents) ? input.agents.filter(isRecord) : [];
  const sourceMissions = Array.isArray(input.missions) ? input.missions.filter(isRecord) : [];
  const financeMissions = sourceMissions.filter(row => row.scope === "finance_only"
    && typeof row.missionId === "string");
  const missions = [...financeMissions].sort((a, b) => newestFirst(a, b)).slice(0, MAX_MISSIONS);
  const missionIds = new Set(missions.map(row => row.missionId));
  const missionsById = new Map(missions.map(row => [row.missionId, row]));

  const sourceTasks = (Array.isArray(input.tasks) ? input.tasks : [])
    .filter(row => isRecord(row) && missionIds.has(row.missionId))
    .sort((a, b) => newestFirst(a, b, "updatedAt"));
  const sourceRuns = (Array.isArray(input.runs) ? input.runs : [])
    .filter(row => isRecord(row) && missionIds.has(row.missionId))
    .sort((a, b) => newestFirst(a, b, "finishedAt"));
  const sourceArtifacts = (Array.isArray(input.artifacts) ? input.artifacts : [])
    .filter(row => isRecord(row) && missionIds.has(row.missionId)).sort((a, b) => newestFirst(a, b));
  const sourceVerifications = (Array.isArray(input.verifications) ? input.verifications : [])
    .filter(row => isRecord(row) && missionIds.has(row.missionId)).sort((a, b) => newestFirst(a, b));
  const sourceToolInvocations = (Array.isArray(input.toolInvocations) ? input.toolInvocations : [])
    .filter(row => isRecord(row) && missionIds.has(row.missionId)).sort((a, b) => newestFirst(a, b));
  const sourceTraces = (Array.isArray(input.traces) ? input.traces : [])
    .filter(row => isRecord(row) && missionIds.has(row.missionId)).sort((a, b) => newestFirst(a, b));
  const sourceRiskVetoes = (Array.isArray(input.riskVetoes) ? input.riskVetoes : [])
    .filter(row => isRecord(row) && missionIds.has(row.missionId)).sort((a, b) => newestFirst(a, b));

  const tasks = sourceTasks.slice(0, MAX_TASKS);
  const runs = sourceRuns.slice(0, MAX_RUNS);
  const artifacts = sourceArtifacts.slice(0, MAX_ARTIFACTS);
  const verifications = sourceVerifications.slice(0, MAX_VERIFICATIONS);
  const toolInvocations = sourceToolInvocations.slice(0, MAX_TOOL_INVOCATIONS);
  const traces = sourceTraces.slice(0, MAX_TRACE_EVENTS);
  const riskVetoes = sourceRiskVetoes.slice(0, MAX_RISK_VETOES);
  const sourceLimitFlags = {
    missionSampleMayBeTruncated: financeMissions.length >= MAX_MISSIONS,
    taskSampleMayBeTruncated: sourceTasks.length >= MAX_TASKS,
    runSampleMayBeTruncated: sourceRuns.length >= MAX_RUNS,
    artifactSampleMayBeTruncated: sourceArtifacts.length >= MAX_ARTIFACTS,
    verificationSampleMayBeTruncated: sourceVerifications.length >= MAX_VERIFICATIONS,
    toolInvocationSampleMayBeTruncated: sourceToolInvocations.length >= MAX_TOOL_INVOCATIONS,
    traceSampleMayBeTruncated: sourceTraces.length >= MAX_TRACE_EVENTS,
    riskVetoSampleMayBeTruncated: sourceRiskVetoes.length >= MAX_RISK_VETOES,
    sourceReadSampleMayBeTruncated: input.sourceReadSampleMayBeTruncated === true,
  };
  const sampleMayBeTruncated = Object.values(sourceLimitFlags).some(Boolean);
  const tasksById = new Map(tasks.map(row => [row.taskId, row]));
  const metrics = new Map(agents.map(agent => [agent.agentId, {
    missionIds: new Set(),
    completedDeliverableCount: 0,
    invocationBoundRiskVerifiedDeliverableCount: 0,
    unverifiedCompletedDeliverableCount: 0,
    riskReviewTaskCount: 0,
    completedRiskReviewTaskCount: 0,
    riskVerifierToolInvocationCount: 0,
    riskReviewPassedReceiptCount: 0,
    riskReviewFailedReceiptCount: 0,
    ambiguousReviewReceiptCount: 0,
    invalidReviewReceiptCount: 0,
  }]));

  const verificationsByTask = new Map();
  for (const row of verifications) {
    if (typeof row.taskId !== "string" || typeof row.missionId !== "string") continue;
    const key = row.missionId + "::" + row.taskId;
    const list = verificationsByTask.get(key) ?? [];
    list.push(row);
    verificationsByTask.set(key, list);
  }

  const completedTasks = tasks.filter(row => row.status === "completed" && row.agentId !== "risk-auditor");
  for (const task of tasks) {
    const item = metrics.get(task.agentId);
    if (!item) continue;
    item.missionIds.add(task.missionId);
    if (task.agentId === "risk-auditor" && task.taskType === "risk_review") {
      item.riskReviewTaskCount += 1;
      if (task.status === "completed") item.completedRiskReviewTaskCount += 1;
    }
  }
  for (const task of completedTasks) {
    const item = metrics.get(task.agentId);
    if (!item) continue;
    item.completedDeliverableCount += 1;
    const latest = latestVerificationForTask(verificationsByTask.get(task.missionId + "::" + task.taskId) ?? []);
    if (latest.ambiguous) {
      item.ambiguousReviewReceiptCount += 1;
      item.unverifiedCompletedDeliverableCount += 1;
      continue;
    }
    if (!latest.verification) {
      item.unverifiedCompletedDeliverableCount += 1;
      continue;
    }
    const result = await verifyBrowserRiskReceipt({
      verification: latest.verification, task, missionsById, tasksById,
      runs, artifacts, toolInvocations, traces, riskVetoes,
    });
    if (!result.valid) {
      item.invalidReviewReceiptCount += 1;
      item.unverifiedCompletedDeliverableCount += 1;
      continue;
    }
    if (result.passed) item.invocationBoundRiskVerifiedDeliverableCount += 1;
    else item.unverifiedCompletedDeliverableCount += 1;
    const riskMetric = metrics.get("risk-auditor");
    if (riskMetric) {
      if (result.passed) riskMetric.riskReviewPassedReceiptCount += 1;
      else riskMetric.riskReviewFailedReceiptCount += 1;
      riskMetric.riskVerifierToolInvocationCount += 1;
    }
  }

  const generatedAt = input.now instanceof Date ? input.now.toISOString()
    : typeof input.now === "string" && Number.isFinite(Date.parse(input.now))
      ? new Date(input.now).toISOString() : new Date().toISOString();

  return {
    schemaVersion: 1,
    runtime: "browser-agent-os",
    scope: "finance_only",
    method: "exact_browser_indexeddb_risk_task_run_artifact_invocation_and_trace_chain",
    generatedAt,
    sampledMissionCount: missions.length,
    sampling: {
      missionLimit: MAX_MISSIONS, taskLimit: MAX_TASKS, runLimit: MAX_RUNS,
      artifactLimit: MAX_ARTIFACTS, verificationLimit: MAX_VERIFICATIONS,
      toolInvocationLimit: MAX_TOOL_INVOCATIONS, traceLimit: MAX_TRACE_EVENTS,
      riskVetoLimit: MAX_RISK_VETOES, ...sourceLimitFlags,
      sourceReadLimits: isRecord(input.sourceReadLimits) ? input.sourceReadLimits : {},
      sampleMayBeTruncated, allTimeTotals: false,
    },
    agentMetrics: agents.map(agent => {
      const item = metrics.get(agent.agentId);
      return {
        agentId: agent.agentId, displayName: agent.displayName, role: agent.role,
        sampledMissionCount: item.missionIds.size,
        completedDeliverableCount: item.completedDeliverableCount,
        invocationBoundRiskVerifiedDeliverableCount: item.invocationBoundRiskVerifiedDeliverableCount,
        unverifiedCompletedDeliverableCount: item.unverifiedCompletedDeliverableCount,
        invocationBoundRiskVerificationRatio: ratio(
          item.invocationBoundRiskVerifiedDeliverableCount, item.completedDeliverableCount),
        riskReviewTaskCount: item.riskReviewTaskCount,
        completedRiskReviewTaskCount: item.completedRiskReviewTaskCount,
        riskReviewTaskCompletionRatio: ratio(item.completedRiskReviewTaskCount, item.riskReviewTaskCount),
        riskVerifierToolInvocationCount: item.riskVerifierToolInvocationCount,
        riskReviewPassedReceiptCount: item.riskReviewPassedReceiptCount,
        riskReviewFailedReceiptCount: item.riskReviewFailedReceiptCount,
        riskReviewReceiptPassRatio: ratio(item.riskReviewPassedReceiptCount,
          item.riskReviewPassedReceiptCount + item.riskReviewFailedReceiptCount),
        ambiguousReviewReceiptCount: item.ambiguousReviewReceiptCount,
        invalidReviewReceiptCount: item.invalidReviewReceiptCount,
        sampleMayBeTruncated,
      };
    }),
    interpretation: "These Browser Agent OS indicators use only this browser profile's own IndexedDB records. A verified deliverable requires an exact completed task/run/artifact and Risk reviewer task/run/artifact/tool-invocation/terminal-trace chain with matching hashes and checks. This records integrity lineage and reviewer disposition; it does not establish publisher authenticity, source independence, claim truth, reuse rights, investment merit or model quality. Task completion, exact Risk verification and Risk review activity are separate measures. Samples are bounded and are not all-time totals. Node Agent OS and Entity Core maintain separate ledgers and require separate runtime-owned reports.",
  };
}
