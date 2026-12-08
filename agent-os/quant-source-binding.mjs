import { createHash } from "node:crypto";

function reject(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function verifyStoredHash(value, expected) {
  return typeof expected === "string" && /^sha256:[a-f0-9]{64}$/.test(expected)
    && "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex") === expected;
}

function requireLatestCompletedDataScoutTask(mission, selectedTask) {
  const completedTasks = (Array.isArray(mission?.tasks) ? mission.tasks : []).filter(task =>
    task.agentId === "data-scout"
    && task.taskType === "finance_research"
    && task.status === "completed");
  if (completedTasks.length <= 1) return;
  const selectedCompletedAt = Date.parse(selectedTask?.completedAt ?? "");
  if (!Number.isFinite(selectedCompletedAt)) {
    throw reject(
      "quant_source_task_not_latest_completed_data_scout_task",
      "The selected Data Scout task has no reliable completion timestamp for ordering against other completed research tasks.",
    );
  }
  for (const task of completedTasks) {
    if (task.taskId === selectedTask.taskId) continue;
    const completedAt = Date.parse(task.completedAt ?? "");
    if (!Number.isFinite(completedAt) || completedAt === selectedCompletedAt || completedAt > selectedCompletedAt) {
      throw reject(
        "quant_source_task_not_latest_completed_data_scout_task",
        "A newer or ambiguously ordered completed Data Scout task exists; its Risk review must be resolved before using an older source candidate.",
      );
    }
  }
}

/**
 * Resolve one numeric candidate only from the exact Risk-passed Data Scout
 * artifact. A candidate remains unverified: this helper binds its lineage and
 * captured numeric value; it does not promote the publisher claim to fact.
 */
export function resolveRiskPassedDataScoutCandidate(core, missionId, targetTaskId, selection) {
  if (!core || typeof core.getMission !== "function"
    || typeof core.listArtifacts !== "function"
    || typeof core.listTaskVerificationReceipts !== "function"
    || typeof core.listEvidence !== "function"
    || typeof core.listToolInvocations !== "function") {
    throw reject("quant_source_reader_unavailable", "The persistent source-evidence reader is unavailable.");
  }
  if (!selection || typeof selection !== "object" || Array.isArray(selection)
    || typeof selection.candidateId !== "string" || !/^claim_[a-f0-9]{20}$/.test(selection.candidateId)
    || typeof selection.sourceFactId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(selection.sourceFactId)) {
    throw reject("quant_source_candidate_invalid", "Select one exact claim candidate and its source evidence ID.");
  }

  const mission = core.getMission(missionId);
  const sourceTask = mission?.tasks?.find(task => task.taskId === targetTaskId);
  if (sourceTask) requireLatestCompletedDataScoutTask(mission, sourceTask);
  if (!sourceTask || sourceTask.agentId !== "data-scout" || sourceTask.taskType !== "finance_research"
    || sourceTask.status !== "completed" || sourceTask.verificationStatus !== "passed"
    || !/^sha256:[a-f0-9]{64}$/.test(sourceTask.outputHash ?? "")) {
    throw reject("quant_source_not_verified", "Quant requires the exact completed Data Scout task to pass Risk review first.");
  }

  const sourceArtifact = core.listArtifacts(missionId).find(item => item.taskId === targetTaskId);
  if (!sourceArtifact || sourceArtifact.contentHash !== sourceTask.outputHash
    || !verifyStoredHash(sourceArtifact.content, sourceArtifact.contentHash)
    || sourceArtifact.content?.taskId !== targetTaskId
    || !Array.isArray(sourceArtifact.content?.evidenceFactIds)
    || !sourceArtifact.content.evidenceFactIds.includes(selection.sourceFactId)) {
    throw reject("quant_source_artifact_mismatch", "The selected source must belong to the exact persisted Data Scout artifact.");
  }

  const verification = core.listTaskVerificationReceipts({ missionId, taskId: targetTaskId, limit: 20 })
    .find(item => item.passed === true && item.reviewerAgentId === "risk-auditor");
  if (!verification || !verification.reviewerTaskId || !verification.reviewerRunId
    || !verification.reviewerInvocationId
    || verification.checks?.dataScoutSourceEvidenceIntegrity !== true
    || verification.checks?.dataScoutClaimCandidateReviewBound !== true) {
    throw reject("quant_source_risk_receipt_missing", "The Data Scout source needs an invocation-bound Risk receipt covering source integrity and claim-candidate lineage.");
  }

  const reviewerTask = mission.tasks.find(task => task.taskId === verification.reviewerTaskId);
  const reviewerArtifact = core.listArtifacts(missionId).find(item => item.taskId === verification.reviewerTaskId);
  if (!reviewerTask || reviewerTask.agentId !== "risk-auditor" || reviewerTask.taskType !== "risk_review"
    || reviewerTask.status !== "completed" || reviewerArtifact?.contentHash !== reviewerTask.outputHash
    || !verifyStoredHash(reviewerArtifact?.content, reviewerArtifact?.contentHash)
    || reviewerArtifact.content?.runId !== verification.reviewerRunId) {
    throw reject("quant_source_risk_artifact_mismatch", "The source Risk review artifact does not match its persisted reviewer receipt.");
  }

  const persistedReviewerInvocations = core.listToolInvocations({
    taskId: verification.reviewerTaskId,
    runId: verification.reviewerRunId,
    agentId: "risk-auditor",
    limit: 500,
  });
  const matchingReviewerInvocations = Array.isArray(persistedReviewerInvocations)
    ? persistedReviewerInvocations.filter(item => item.invocationId === verification.reviewerInvocationId)
    : [];
  if (matchingReviewerInvocations.length !== 1) {
    throw reject("quant_source_risk_invocation_mismatch", "The persisted Risk invocation ledger must contain exactly one record for the receipt's reviewer invocation.");
  }
  const reviewerInvocation = matchingReviewerInvocations[0];
  if (reviewerInvocation.missionId !== missionId
    || reviewerInvocation.taskId !== verification.reviewerTaskId
    || reviewerInvocation.runId !== verification.reviewerRunId
    || reviewerInvocation.agentId !== "risk-auditor"
    || reviewerInvocation.toolId !== "risk.artifact.verify"
    || reviewerInvocation.status !== "succeeded"
    || !/^sha256:[a-f0-9]{64}$/.test(reviewerInvocation.inputHash ?? "")
    || !/^sha256:[a-f0-9]{64}$/.test(verification.reviewerOutputHash ?? "")
    || reviewerInvocation.outputHash !== verification.reviewerOutputHash) {
    throw reject("quant_source_risk_invocation_mismatch", "The persisted Risk invocation must match the receipt's mission, reviewer task/run, agent, tool, terminal state and output hash.");
  }

  const reviewCalls = (Array.isArray(reviewerArtifact.content?.toolResults) ? reviewerArtifact.content.toolResults : [])
    .filter(item => item?.toolId === "risk.artifact.verify"
      && item.toolInvocationId === verification.reviewerInvocationId
      && item.result?.targetTaskId === targetTaskId);
  if (reviewCalls.length !== 1) {
    throw reject("quant_source_risk_invocation_mismatch", "The source Risk receipt does not identify one exact persisted verification invocation.");
  }
  const riskResult = reviewCalls[0].result;
  const claimReview = riskResult.dataScoutFinancialClaimReview;
  const sourceAssessment = riskResult.sourceEvidenceAssessment;
  if (riskResult.verificationPassed !== true
    || sourceAssessment?.passed !== true
    || claimReview?.claimTruthStatus !== "not_assessed"
    || claimReview?.sourceIndependenceStatus !== "not_assessed"
    || claimReview?.crossSourceConflicts !== "not_assessed"
    || !Array.isArray(claimReview.sourceFactIds)
    || !Array.isArray(claimReview.candidates)) {
    throw reject("quant_source_claim_review_invalid", "The persisted Risk review does not contain a passing, explicitly unverified claim-candidate assessment.");
  }

  const candidate = claimReview.candidates.find(item => item.candidateId === selection.candidateId);
  if (!candidate || candidate.status !== "candidate_unverified"
    || !Number.isInteger(candidate.sourceIndex) || candidate.sourceIndex < 0
    || candidate.sourceIndex >= claimReview.sourceFactIds.length
    || claimReview.sourceFactIds[candidate.sourceIndex] !== selection.sourceFactId
    || !sourceAssessment.sourceChecks?.some(item => item.factId === selection.sourceFactId
      && item.status === "official_page_capture" && item.passed === true)) {
    throw reject("quant_source_candidate_lineage_mismatch", "The selected candidate is not linked to this Risk-passed official-page source fact.");
  }

  const context = candidate.contextNormalization;
  const metric = context?.metric;
  const entity = context?.entity;
  const period = context?.reportingPeriod;
  const numeric = context?.numericValue;
  if (metric?.status !== "single_metric_phrase_candidate" || !metric.key || !metric.phrase
    || entity?.status !== "explicit_entity_candidate_unverified" || !entity.key
    || period?.status !== "explicit_period_candidate_unverified" || !period.key
    || numeric?.status !== "comparable_candidate_value_unverified"
    || typeof numeric.unitKey !== "string" || !numeric.unitKey
    || !Number.isFinite(numeric.normalizedValue) || numeric.normalizedValue <= 0) {
    throw reject("quant_source_candidate_not_comparable", "The candidate lacks one explicit entity, metric, reporting period and positive comparable numeric value.");
  }

  const fact = core.listEvidence(missionId, 500).find(item => item.factId === selection.sourceFactId);
  if (!fact || fact.recordedByAgentId !== "data-scout" || fact.domain !== "financial_research") {
    throw reject("quant_source_fact_missing", "The selected official-page evidence fact is not present in the Data Scout finance ledger.");
  }
  if (fact.freshness?.status !== "fresh") {
    throw reject("quant_source_fact_stale", "The selected official-page evidence has expired and must be refreshed and Risk-reviewed again.");
  }
  const actualHash = "sha256:" + createHash("sha256").update(String(fact.content ?? ""), "utf8").digest("hex");
  if (fact.contentSha256 !== actualHash) {
    throw reject("quant_source_fact_hash_mismatch", "The selected source evidence content hash no longer matches its stored payload.");
  }
  let payload;
  try { payload = JSON.parse(fact.content); } catch {
    throw reject("quant_source_fact_payload_invalid", "The selected source evidence is not a structured official-page capture.");
  }
  if (payload?.evidenceStatus !== "official_domain_source_retrieved_but_claims_not_independently_verified"
    || payload?.sourceUrl !== fact.sourceLocation
    || payload?.retrievedAtUtc !== fact.retrievedAtUtc
    || typeof payload?.excerpt !== "string" || payload.excerpt.length < 80) {
    throw reject("quant_source_fact_payload_mismatch", "The selected source page does not match its persisted URL, retrieval time and capture metadata.");
  }

  return Object.freeze({
    candidateId: candidate.candidateId,
    sourceFactId: selection.sourceFactId,
    baseValue: numeric.normalizedValue,
    unitKey: numeric.unitKey,
    metricKey: metric.key,
    metricPhrase: metric.phrase,
    entityKey: entity.key,
    reportingPeriodKey: period.key,
    candidateStatus: "candidate_unverified",
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
  });
}


/**
 * Return the small, owner-visible candidate options for one exact Data Scout
 * task. Each option is re-resolved through the same full lineage/freshness
 * checks used by Quant execution. Raw publisher excerpts are never projected.
 */
export function listRiskPassedDataScoutCandidates(core, missionId, targetTaskId, limit = 3) {
  const maximum = Number.isSafeInteger(limit) ? Math.max(1, Math.min(3, limit)) : 3;
  const mission = core?.getMission?.(missionId);
  const sourceTask = mission?.tasks?.find(task => task.taskId === targetTaskId);
  if (!sourceTask || sourceTask.agentId !== "data-scout" || sourceTask.taskType !== "finance_research"
    || sourceTask.status !== "completed" || sourceTask.verificationStatus !== "passed") return [];

  const verification = core.listTaskVerificationReceipts({ missionId, taskId: targetTaskId, limit: 20 })
    .find(item => item.passed === true && item.reviewerAgentId === "risk-auditor");
  if (!verification?.reviewerTaskId || !verification.reviewerRunId || !verification.reviewerInvocationId) return [];
  const reviewerTask = mission.tasks.find(task => task.taskId === verification.reviewerTaskId);
  const reviewerArtifact = core.listArtifacts(missionId).find(item => item.taskId === verification.reviewerTaskId);
  if (!reviewerTask || reviewerTask.agentId !== "risk-auditor" || reviewerTask.taskType !== "risk_review"
    || reviewerTask.status !== "completed" || reviewerArtifact?.contentHash !== reviewerTask.outputHash
    || reviewerArtifact.content?.runId !== verification.reviewerRunId) return [];
  const reviewCalls = (Array.isArray(reviewerArtifact.content?.toolResults) ? reviewerArtifact.content.toolResults : [])
    .filter(item => item?.toolId === "risk.artifact.verify"
      && item.toolInvocationId === verification.reviewerInvocationId
      && item.result?.targetTaskId === targetTaskId);
  if (reviewCalls.length !== 1) return [];
  const claimReview = reviewCalls[0].result?.dataScoutFinancialClaimReview;
  if (reviewCalls[0].result?.verificationPassed !== true
    || claimReview?.claimTruthStatus !== "not_assessed"
    || claimReview?.sourceIndependenceStatus !== "not_assessed"
    || claimReview?.crossSourceConflicts !== "not_assessed"
    || !Array.isArray(claimReview?.candidates) || !Array.isArray(claimReview?.sourceFactIds)) return [];

  const options = [];
  for (const candidate of claimReview.candidates) {
    if (options.length >= maximum) break;
    if (candidate?.status !== "candidate_unverified"
      || !Number.isInteger(candidate.sourceIndex) || candidate.sourceIndex < 0
      || candidate.sourceIndex >= claimReview.sourceFactIds.length) continue;
    const sourceFactId = claimReview.sourceFactIds[candidate.sourceIndex];
    try {
      const resolved = resolveRiskPassedDataScoutCandidate(core, missionId, targetTaskId, {
        candidateId: candidate.candidateId, sourceFactId,
      });
      const fact = core.listEvidence(missionId, 500).find(item => item.factId === sourceFactId);
      const sourceUrl = new URL(fact.sourceLocation);
      if (sourceUrl.protocol !== "https:") continue;
      options.push(Object.freeze({
        candidateId: resolved.candidateId,
        sourceFactId: resolved.sourceFactId,
        entityKey: resolved.entityKey.slice(0, 120),
        metricKey: resolved.metricKey.slice(0, 120),
        metricPhrase: resolved.metricPhrase.slice(0, 160),
        reportingPeriodKey: resolved.reportingPeriodKey.slice(0, 80),
        baseValue: resolved.baseValue,
        unitKey: resolved.unitKey.slice(0, 80),
        sourceDomain: sourceUrl.hostname.slice(0, 120),
        sourceUrl: sourceUrl.toString().slice(0, 1_000),
        retrievedAtUtc: fact.retrievedAtUtc,
        status: "candidate_unverified",
        claimTruthStatus: "not_assessed",
        sourceIndependenceStatus: "not_assessed",
        interpretation: "illustrative_sensitivity_not_forecast",
      }));
    } catch {
      // Invalid or expired candidates are deliberately absent from owner choices.
    }
  }
  return options;
}
