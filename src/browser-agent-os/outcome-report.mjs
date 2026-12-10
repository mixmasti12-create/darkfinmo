const LIMITS = Object.freeze({
  missions: 100,
  tasksPerMission: 500,
  artifactsPerMission: 300,
  evidencePerMission: 300,
  runsPerMission: 500,
  verificationsPerMission: 200,
  toolInvocationsPerMission: 300,
  riskVetoesPerMission: 100,
});

const RISK_AGENT_ID = "risk-auditor";
const RISK_VERIFIER_TOOL_ID = "evidence-validator";

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function safeRatio(numerator, denominator) {
  return denominator > 0 ? Math.round((numerator / denominator) * 10_000) / 10_000 : null;
}

function timeOf(value) {
  const parsed = Date.parse(typeof value === "string" ? value : "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function newestFirst(left, right) {
  return timeOf(right?.createdAt ?? right?.updatedAt) - timeOf(left?.createdAt ?? left?.updatedAt);
}

function takeNewest(items, limit) {
  const sorted = items.slice().sort(newestFirst);
  return { items: sorted.slice(0, limit), mayBeTruncated: sorted.length >= limit };
}

function checksPassed(checks) {
  return isRecord(checks) && Object.keys(checks).length > 0
    && Object.values(checks).every((value) => value === true);
}

function sameChecks(left, right) {
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key]);
}

async function sha256Json(value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== "function") {
    throw new Error("Web Crypto is unavailable for Browser Agent OS outcome verification.");
  }
  const encoded = JSON.stringify(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return "sha256:" + hex;
}

function taskEvidenceIsStale(task, artifacts, evidenceByFactId) {
  const taskArtifacts = artifacts.filter((artifact) =>
    artifact.taskId === task.taskId && artifact.missionId === task.missionId
  );
  const targetArtifact = taskArtifacts.length === 1 ? taskArtifacts[0] : null;
  const evidenceFactIds = Array.isArray(targetArtifact?.content?.evidenceFactIds)
    ? targetArtifact.content.evidenceFactIds.filter((value) => typeof value === "string")
    : [];
  return evidenceFactIds.some((factId) => {
    const fact = evidenceByFactId.get(factId);
    return !fact || fact.freshness?.status !== "fresh";
  });
}

async function hasExactInvocationBoundRiskReceipt({
  targetTask,
  missionId,
  tasks,
  artifacts,
  runs,
  verifications,
  toolInvocations,
}) {
  if (!isRecord(targetTask) || targetTask.status !== "completed"
      || targetTask.agentId === RISK_AGENT_ID || targetTask.verificationStatus !== "passed"
      || typeof targetTask.completedAt !== "string") return false;

  const targetRuns = runs.filter((run) =>
    run.taskId === targetTask.taskId
      && run.missionId === missionId
      && run.agentId === targetTask.agentId
      && run.status === "completed"
      && run.finishedAt === targetTask.completedAt
  );
  if (targetRuns.length !== 1) return false;
  const targetRun = targetRuns[0];

  const targetArtifacts = artifacts.filter((artifact) =>
    artifact.taskId === targetTask.taskId && artifact.missionId === missionId
  );
  if (targetArtifacts.length !== 1) return false;
  const targetArtifact = targetArtifacts[0];
  if (targetArtifact.createdAt !== targetTask.completedAt
      || typeof targetArtifact.contentHash !== "string"
      || targetArtifact.contentHash !== targetTask.outputHash
      || await sha256Json(targetArtifact.content) !== targetArtifact.contentHash
      || await sha256Json(targetTask.output) !== targetTask.outputHash) return false;

  const matchingVerifications = verifications.filter((verification) =>
    verification.missionId === missionId
      && verification.taskId === targetTask.taskId
      && verification.targetRunId === targetRun.runId
      && verification.targetArtifactId === targetArtifact.artifactId
      && verification.targetArtifactHash === targetArtifact.contentHash
      && verification.reviewerAgentId === RISK_AGENT_ID
      && verification.reviewerToolId === RISK_VERIFIER_TOOL_ID
      && verification.passed === true
      && checksPassed(verification.checks)
  );

  for (const verification of matchingVerifications) {
    const reviewerTask = tasks.find((task) =>
      task.taskId === verification.reviewerTaskId
        && task.missionId === missionId
        && task.agentId === RISK_AGENT_ID
        && task.taskType === "risk_review"
        && task.status === "completed"
        && task.input?.targetTaskId === targetTask.taskId
        && task.completedAt === verification.createdAt
    );
    if (!reviewerTask) continue;

    const reviewerRuns = runs.filter((run) =>
      run.runId === verification.reviewerRunId
        && run.taskId === reviewerTask.taskId
        && run.missionId === missionId
        && run.agentId === RISK_AGENT_ID
        && run.status === "completed"
        && run.finishedAt === reviewerTask.completedAt
    );
    if (reviewerRuns.length !== 1) continue;

    const reviewerArtifacts = artifacts.filter((artifact) =>
      artifact.taskId === reviewerTask.taskId && artifact.missionId === missionId
    );
    if (reviewerArtifacts.length !== 1) continue;
    const reviewerArtifact = reviewerArtifacts[0];
    const reviewerOutput = reviewerArtifact.content;
    if (!isRecord(reviewerOutput)
        || reviewerArtifact.createdAt !== reviewerTask.completedAt
        || reviewerArtifact.contentHash !== verification.reviewerOutputHash
        || reviewerArtifact.contentHash !== reviewerTask.outputHash
        || await sha256Json(reviewerOutput) !== verification.reviewerOutputHash
        || reviewerOutput.verificationId !== verification.verificationId
        || reviewerOutput.targetTaskId !== targetTask.taskId
        || reviewerOutput.targetRunId !== targetRun.runId
        || reviewerOutput.targetArtifactId !== targetArtifact.artifactId
        || reviewerOutput.targetArtifactHash !== targetArtifact.contentHash
        || reviewerOutput.reviewerTaskId !== reviewerTask.taskId
        || reviewerOutput.reviewerRunId !== verification.reviewerRunId
        || reviewerOutput.reviewerAgentId !== RISK_AGENT_ID
        || reviewerOutput.reviewerInvocationId !== verification.reviewerInvocationId
        || reviewerOutput.reviewerToolId !== RISK_VERIFIER_TOOL_ID
        || reviewerOutput.passed !== true
        || !checksPassed(reviewerOutput.checks)
        || !sameChecks(reviewerOutput.checks, verification.checks)) continue;

    const invocationArgs = {
      targetTaskId: targetTask.taskId,
      targetRunId: targetRun.runId,
      targetArtifactId: targetArtifact.artifactId,
      targetArtifactHash: targetArtifact.contentHash,
      reviewerTaskId: reviewerTask.taskId,
      reviewerRunId: verification.reviewerRunId,
      reviewerAgentId: RISK_AGENT_ID,
      toolId: RISK_VERIFIER_TOOL_ID,
    };
    if (await sha256Json(invocationArgs) !== verification.reviewerInputHash) continue;

    const matchingInvocations = toolInvocations.filter((invocation) =>
      invocation.invocationId === verification.reviewerInvocationId
        && invocation.missionId === missionId
        && invocation.taskId === reviewerTask.taskId
        && invocation.runId === verification.reviewerRunId
        && invocation.agentId === RISK_AGENT_ID
        && invocation.toolId === RISK_VERIFIER_TOOL_ID
        && invocation.status === "succeeded"
        && invocation.inputHash === verification.reviewerInputHash
        && invocation.outputHash === verification.reviewerOutputHash
        && invocation.createdAt === verification.createdAt
    );
    if (matchingInvocations.length === 1) return true;
  }
  return false;
}

/**
 * Read-only workforce outcome projection over the Browser Agent OS' own IndexedDB records.
 * A passed task disposition is not sufficient: exact target/reviewer task, run, artifact,
 * verifier invocation and verification lineage must all match.
 */
export async function createBrowserOperationalOutcomeReport(input = {}) {
  const agents = Array.isArray(input.agents) ? input.agents.filter((item) => isRecord(item)) : [];
  const allMissions = Array.isArray(input.missions) ? input.missions.filter((item) => isRecord(item)) : [];
  const allTasks = Array.isArray(input.tasks) ? input.tasks.filter((item) => isRecord(item)) : [];
  const allArtifacts = Array.isArray(input.artifacts) ? input.artifacts.filter((item) => isRecord(item)) : [];
  const allEvidence = Array.isArray(input.evidence) ? input.evidence.filter((item) => isRecord(item)) : [];
  const allRuns = Array.isArray(input.runs) ? input.runs.filter((item) => isRecord(item)) : [];
  const allVerifications = Array.isArray(input.verifications) ? input.verifications.filter((item) => isRecord(item)) : [];
  const allToolInvocations = Array.isArray(input.toolInvocations) ? input.toolInvocations.filter((item) => isRecord(item)) : [];
  const allRiskVetoes = Array.isArray(input.riskVetoes) ? input.riskVetoes.filter((item) => isRecord(item)) : [];
  const missionLimit = Math.max(1, Math.min(LIMITS.missions, Number(input.missionLimit) || 80));
  const missions = allMissions.filter((mission) => mission.scope === "finance_only").sort(newestFirst);
  const sampledMissions = missions.slice(0, missionLimit);
  const missionSampleMayBeTruncated = missions.length >= missionLimit;
  const stateByAgent = new Map(agents.map((agent) => [agent.agentId, {
    missionIds: new Set(),
    completedDeliverableCount: 0,
    invocationBoundRiskVerifiedDeliverableCount: 0,
    staleEvidenceDeliverableCount: 0,
    failedOrCancelledDeliverableCount: 0,
    riskReviewTaskCount: 0,
    completedRiskReviewTaskCount: 0,
    successfulRiskVerifierToolInvocationCount: 0,
    recordedPassedRiskReceiptCount: 0,
    recordedFailedRiskReceiptCount: 0,
  }]));
  const missionStatusCounts = {};
  let taskSampleMayBeTruncated = false;
  let artifactSampleMayBeTruncated = false;
  let evidenceSampleMayBeTruncated = false;
  let runSampleMayBeTruncated = false;
  let verificationSampleMayBeTruncated = false;
  let toolInvocationSampleMayBeTruncated = false;
  let riskVetoSampleMayBeTruncated = false;
  let openCriticalVetoCount = 0;

  for (const mission of sampledMissions) {
    const missionId = mission.missionId;
    const taskSample = takeNewest(allTasks.filter((item) => item.missionId === missionId), LIMITS.tasksPerMission);
    const artifactSample = takeNewest(allArtifacts.filter((item) => item.missionId === missionId), LIMITS.artifactsPerMission);
    const evidenceSample = takeNewest(allEvidence.filter((item) => item.missionId === missionId), LIMITS.evidencePerMission);
    const runSample = takeNewest(allRuns.filter((item) => item.missionId === missionId), LIMITS.runsPerMission);
    const verificationSample = takeNewest(allVerifications.filter((item) => item.missionId === missionId), LIMITS.verificationsPerMission);
    const toolInvocationSample = takeNewest(allToolInvocations.filter((item) => item.missionId === missionId), LIMITS.toolInvocationsPerMission);
    const riskVetoSample = takeNewest(allRiskVetoes.filter((item) => item.missionId === missionId), LIMITS.riskVetoesPerMission);
    taskSampleMayBeTruncated ||= taskSample.mayBeTruncated;
    artifactSampleMayBeTruncated ||= artifactSample.mayBeTruncated;
    evidenceSampleMayBeTruncated ||= evidenceSample.mayBeTruncated;
    runSampleMayBeTruncated ||= runSample.mayBeTruncated;
    verificationSampleMayBeTruncated ||= verificationSample.mayBeTruncated;
    toolInvocationSampleMayBeTruncated ||= toolInvocationSample.mayBeTruncated;
    riskVetoSampleMayBeTruncated ||= riskVetoSample.mayBeTruncated;

    const tasks = taskSample.items;
    const artifacts = artifactSample.items;
    const evidenceByFactId = new Map(evidenceSample.items.map((item) => [item.factId, item]));
    const runs = runSample.items;
    const verifications = verificationSample.items;
    const toolInvocations = toolInvocationSample.items;
    const openCriticalVetoes = riskVetoSample.items.filter((item) => item.critical === true && item.status === "open");
    openCriticalVetoCount += openCriticalVetoes.length;
    missionStatusCounts[mission.status] = (missionStatusCounts[mission.status] ?? 0) + 1;

    for (const task of tasks) {
      const metrics = stateByAgent.get(task.agentId);
      if (!metrics) continue;
      metrics.missionIds.add(missionId);
      if (task.agentId === RISK_AGENT_ID) {
        metrics.riskReviewTaskCount += 1;
        if (task.status === "completed") metrics.completedRiskReviewTaskCount += 1;
        continue;
      }
      if (task.status === "completed") {
        metrics.completedDeliverableCount += 1;
        if (taskEvidenceIsStale(task, artifacts, evidenceByFactId)) {
          metrics.staleEvidenceDeliverableCount += 1;
        } else if (await hasExactInvocationBoundRiskReceipt({
          targetTask: task, missionId, tasks, artifacts, runs, verifications, toolInvocations,
        })) {
          metrics.invocationBoundRiskVerifiedDeliverableCount += 1;
        }
      } else if (task.status === "failed" || task.status === "cancelled" || task.status === "blocked") {
        metrics.failedOrCancelledDeliverableCount += 1;
      }
    }

    const riskMetrics = stateByAgent.get(RISK_AGENT_ID);
    if (riskMetrics) {
      riskMetrics.successfulRiskVerifierToolInvocationCount += toolInvocations.filter((item) =>
        item.agentId === RISK_AGENT_ID && item.toolId === RISK_VERIFIER_TOOL_ID && item.status === "succeeded"
      ).length;
      riskMetrics.recordedPassedRiskReceiptCount += verifications.filter((item) =>
        item.reviewerAgentId === RISK_AGENT_ID && item.passed === true
      ).length;
      riskMetrics.recordedFailedRiskReceiptCount += verifications.filter((item) =>
        item.reviewerAgentId === RISK_AGENT_ID && item.passed === false
      ).length;
    }
  }

  const runtimeReadSampleMayBeTruncated = input.runtimeReadSampleMayBeTruncated === true;
  const sourceSampleMayBeTruncated = taskSampleMayBeTruncated || artifactSampleMayBeTruncated
    || evidenceSampleMayBeTruncated || runSampleMayBeTruncated || verificationSampleMayBeTruncated
    || toolInvocationSampleMayBeTruncated || riskVetoSampleMayBeTruncated || runtimeReadSampleMayBeTruncated;
  const sampleMayBeTruncated = missionSampleMayBeTruncated || sourceSampleMayBeTruncated;

  return {
    schemaVersion: 1,
    runtime: "browser-agent-os",
    scope: "finance_only",
    method: "exact_browser_risk_evidence_validator_invocation_receipt",
    sampledMissionCount: sampledMissions.length,
    missionStatusCounts,
    openCriticalVetoCount,
    sampling: {
      missionLimit,
      ...LIMITS,
      missionSampleMayBeTruncated,
      runtimeReadSampleMayBeTruncated,
      sourceReadLimits: isRecord(input.sourceReadLimits) ? input.sourceReadLimits : {},
      taskSampleMayBeTruncated,
      artifactSampleMayBeTruncated,
      evidenceSampleMayBeTruncated,
      runSampleMayBeTruncated,
      verificationSampleMayBeTruncated,
      toolInvocationSampleMayBeTruncated,
      riskVetoSampleMayBeTruncated,
      sourceSampleMayBeTruncated,
      sampleMayBeTruncated,
    },
    agentMetrics: agents.map((agent) => {
      const metrics = stateByAgent.get(agent.agentId);
      if (!metrics) return null;
      const unverifiedCompletedDeliverableCount = Math.max(
        0, metrics.completedDeliverableCount - metrics.invocationBoundRiskVerifiedDeliverableCount,
      );
      return {
        agentId: agent.agentId,
        displayName: agent.displayName,
        role: agent.role,
        sampledMissionCount: metrics.missionIds.size,
        completedDeliverableCount: metrics.completedDeliverableCount,
        invocationBoundRiskVerifiedDeliverableCount: metrics.invocationBoundRiskVerifiedDeliverableCount,
        unverifiedCompletedDeliverableCount,
        staleEvidenceDeliverableCount: metrics.staleEvidenceDeliverableCount,
        failedOrCancelledDeliverableCount: metrics.failedOrCancelledDeliverableCount,
        invocationBoundRiskVerificationRatio: safeRatio(
          metrics.invocationBoundRiskVerifiedDeliverableCount, metrics.completedDeliverableCount,
        ),
        riskReviewTaskCount: metrics.riskReviewTaskCount,
        completedRiskReviewTaskCount: metrics.completedRiskReviewTaskCount,
        riskReviewTaskCompletionRatio: safeRatio(
          metrics.completedRiskReviewTaskCount, metrics.riskReviewTaskCount,
        ),
        successfulRiskVerifierToolInvocationCount: metrics.successfulRiskVerifierToolInvocationCount,
        recordedPassedRiskReceiptCount: metrics.recordedPassedRiskReceiptCount,
        recordedFailedRiskReceiptCount: metrics.recordedFailedRiskReceiptCount,
        recordedRiskReceiptPassRatio: safeRatio(
          metrics.recordedPassedRiskReceiptCount,
          metrics.recordedPassedRiskReceiptCount + metrics.recordedFailedRiskReceiptCount,
        ),
        sampleMayBeTruncated,
      };
    }).filter(Boolean),
    interpretation: "These Browser Agent OS indicators distinguish completed non-Risk deliverables from deliverables with an exact Browser-local Risk evidence-validator receipt. Risk review task completion, successful verifier invocations and recorded passed/failed verifications are separate measures. The projection validates stored artifact hashes and the target/reviewer task, run, invocation and verification lineage; it does not establish source authenticity, factual truth, source independence, investment merit, model quality or causal performance improvement. Samples are bounded and may be incomplete when a cap is reached. Browser Agent OS records are not pooled with Node Agent OS or Entity Core.",
  };
}
