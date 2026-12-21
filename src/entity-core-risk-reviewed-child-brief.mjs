function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requiredText(value, field, maximum = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new Error("Risk-reviewed child brief blocked: " + field + " is missing or invalid.");
  }
  return value.trim();
}

function normalizedAccountId(value, field) {
  if (value == null) return null;
  return requiredText(value, field, 80).toLowerCase();
}

function stableJson(value) {
  if (value === null || typeof value !== "object") {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new Error("Risk-reviewed child brief blocked: an output is not JSON serializable.");
    return encoded;
  }
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function sha256Json(value) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Risk-reviewed child brief blocked: Web Crypto is unavailable.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(stableJson(value)));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function exactOne(values, label) {
  if (values.length !== 1) {
    throw new Error("Risk-reviewed child brief blocked: expected exactly one " + label + "; found " + values.length + ".");
  }
  return values[0];
}

function sameStringSet(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length === 0 || left.length !== right.length) return false;
  const a = left.filter((value) => typeof value === "string").sort();
  const b = right.filter((value) => typeof value === "string").sort();
  return a.length === left.length && b.length === right.length
    && new Set(a).size === a.length && new Set(b).size === b.length
    && a.every((value, index) => value === b[index]);
}

function safeSourceUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function validateTask(task, label) {
  if (!isRecord(task)) throw new Error("Risk-reviewed child brief blocked: " + label + " task is missing.");
  return {
    taskId: requiredText(task.taskId, label + " task ID", 120),
    traceId: requiredText(task.traceId, label + " trace ID", 120),
    executionRunId: requiredText(task.executionRunId, label + " execution-run ID", 180),
    conversationId: requiredText(task.conversationId, label + " conversation ID", 160),
    domain: requiredText(task.domain, label + " task domain", 80),
    capabilityId: requiredText(task.capabilityId, label + " capability ID", 120),
    accountId: normalizedAccountId(task.canonicalAccountId, label + " account ID"),
  };
}

function checkpointOutput(task, stageId, agentId, label) {
  if (!Array.isArray(task.capabilityCheckpoints)) {
    throw new Error("Risk-reviewed child brief blocked: " + label + " task has no persisted capability checkpoints.");
  }
  const checkpoint = exactOne(task.capabilityCheckpoints.filter((item) =>
    item?.stageId === stageId && item?.agentId === agentId),
  label + " " + stageId + " checkpoint");
  if (checkpoint.status !== "completed") {
    throw new Error("Risk-reviewed child brief blocked: " + label + " checkpoint is not completed.");
  }
  if (typeof task.capabilityInputFingerprint !== "string"
    || !/^[a-f0-9]{8}$/i.test(task.capabilityInputFingerprint)
    || checkpoint.inputFingerprint !== task.capabilityInputFingerprint) {
    throw new Error("Risk-reviewed child brief blocked: " + label + " checkpoint is stale or belongs to another task input.");
  }
  if (!isRecord(checkpoint.output)) {
    throw new Error("Risk-reviewed child brief blocked: " + label + " checkpoint has no structured output.");
  }
  return checkpoint.output;
}

function withoutToolReceipt(value, additionalWrapperFields = []) {
  const output = { ...value };
  delete output.entityCoreToolInvocation;
  for (const field of additionalWrapperFields) delete output[field];
  return output;
}

function sameOutput(left, right, label) {
  if (stableJson(left) !== stableJson(right)) {
    throw new Error("Risk-reviewed child brief blocked: " + label + " output differs from its persisted task checkpoint.");
  }
}

function validatePlannedStep(task, stepId, agentId, executorId, label, singleStep = false) {
  const steps = task.executionPlan?.steps;
  if (!Array.isArray(steps) || (singleStep && steps.length !== 1)) {
    throw new Error("Risk-reviewed child brief blocked: " + label + " task has no bounded immutable execution plan.");
  }
  const step = exactOne(steps.filter((item) => item?.stepId === stepId), label + " planned " + stepId + " step");
  if (step.agentId !== agentId || step.executorId !== executorId) {
    throw new Error("Risk-reviewed child brief blocked: " + label + " plan does not bind the exact specialist identity and executor.");
  }
}

function invocationReceipt(output, label) {
  const receipt = output?.entityCoreToolInvocation;
  if (!isRecord(receipt)
    || typeof receipt.invocationId !== "string" || !receipt.invocationId.trim()
    || typeof receipt.outputHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(receipt.outputHash)) {
    throw new Error("Risk-reviewed child brief blocked: " + label + " tool invocation receipt is missing or invalid.");
  }
  return receipt;
}

function verifyInvocation(rows, task, stepId, agentId, toolId, receipt, label) {
  if (!Array.isArray(rows)) {
    throw new Error("Risk-reviewed child brief blocked: persisted tool invocation rows are required.");
  }
  const invocation = exactOne(rows.filter((item) =>
    item?.invocationId === receipt.invocationId
      && item?.taskId === task.taskId
      && item?.traceId === task.traceId
      && item?.executionRunId === task.executionRunId
      && item?.stepId === stepId
      && item?.agentId === agentId
      && (item.accountId ?? null) === task.accountId
      && item?.toolId === toolId
      && item?.status === "succeeded"
      && item?.resultDisposition === "completed"
      && item?.outputHash === receipt.outputHash),
  label + " successful task/run/account-bound tool invocation");
  return invocation;
}

/**
 * Builds a bounded UX Intelligence brief from two completed direct child
 * tasks: Data Scout collection and Risk Auditor source-provenance review.
 *
 * The parent and both child records must already be persisted in Entity
 * Core's existing task ledger. Invocation rows and the passing Risk receipt
 * must retain the exact cross-task reviewed-task link. This function does
 * not fetch sources, execute agents, write external data or assert claim truth.
 */
export async function createEntityCoreRiskReviewedChildBrief({
  parentTask,
  dataScoutTask,
  riskTask,
  dataScoutOutput,
  riskOutput,
  verifications = [],
  toolInvocations = [],
} = {}) {
  const parent = validateTask(parentTask, "Commander parent");
  const scoutTask = validateTask(dataScoutTask, "Data Scout child");
  const auditorTask = validateTask(riskTask, "Risk Auditor child");

  if (parentTask.status !== "running" || parentTask.parentTaskId) {
    throw new Error("Risk-reviewed child brief blocked: Commander parent must be a running root task.");
  }
  if (parent.capabilityId !== "finance-news.direct-research" || parent.domain !== "finance-news") {
    throw new Error("Risk-reviewed child brief blocked: parent is outside Finance & News direct research.");
  }
  if (dataScoutTask.status !== "completed" || riskTask.status !== "completed") {
    throw new Error("Risk-reviewed child brief blocked: both specialist child tasks must be completed.");
  }
  if (scoutTask.taskId === auditorTask.taskId || scoutTask.traceId === auditorTask.traceId
    || scoutTask.executionRunId === auditorTask.executionRunId
    || parent.taskId === scoutTask.taskId || parent.taskId === auditorTask.taskId
    || parent.traceId === scoutTask.traceId || parent.traceId === auditorTask.traceId
    || parent.executionRunId === scoutTask.executionRunId || parent.executionRunId === auditorTask.executionRunId) {
    throw new Error("Risk-reviewed child brief blocked: parent and specialist child task, trace and run identities must be distinct.");
  }
  for (const [task, label] of [[scoutTask, "Data Scout"], [auditorTask, "Risk Auditor"]]) {
    if (task.capabilityId !== parent.capabilityId || task.domain !== parent.domain
      || task.conversationId !== parent.conversationId || task.accountId !== parent.accountId) {
      throw new Error("Risk-reviewed child brief blocked: " + label + " child does not match the parent conversation, domain, capability and account.");
    }
  }
  if (dataScoutTask.parentTaskId !== parent.taskId || riskTask.parentTaskId !== parent.taskId) {
    throw new Error("Risk-reviewed child brief blocked: Data Scout and Risk Auditor must be direct children of the Commander parent.");
  }
  for (const [task, label] of [[dataScoutTask, "Data Scout"], [riskTask, "Risk Auditor"]]) {
    if (Array.isArray(task.childTaskIds) && task.childTaskIds.length > 0) {
      throw new Error("Risk-reviewed child brief blocked: " + label + " child cannot introduce nested tasks.");
    }
  }
  if (!Array.isArray(parentTask.childTaskIds) || parentTask.childTaskIds.length !== 2
    || new Set(parentTask.childTaskIds).size !== 2
    || !parentTask.childTaskIds.includes(scoutTask.taskId)
    || !parentTask.childTaskIds.includes(auditorTask.taskId)) {
    throw new Error("Risk-reviewed child brief blocked: parent task index must contain exactly the Data Scout and Risk Auditor child IDs.");
  }

  validatePlannedStep(parentTask, "review-finance-report-ux", "ux-intelligence", "entity-core-finance-news-ux-review", "Commander parent");
  validatePlannedStep(dataScoutTask, "collect-finance-evidence", "data-scout", "entity-core-finance-news", "Data Scout", true);
  validatePlannedStep(riskTask, "audit-finance-evidence", "risk-auditor", "entity-core-finance-news-risk-audit", "Risk Auditor", true);
  const persistedScoutOutput = checkpointOutput(dataScoutTask, "collect-finance-evidence", "data-scout", "Data Scout");
  const persistedRiskOutput = checkpointOutput(riskTask, "audit-finance-evidence", "risk-auditor", "Risk Auditor");
  if (!isRecord(dataScoutOutput) || !isRecord(riskOutput)) {
    throw new Error("Risk-reviewed child brief blocked: both specialist outputs must be structured records.");
  }
  // Checkpoints retain the bounded durable projection, not every wrapper field
  // in the tool response. Bind the source manifest and explicit persisted data.
  sameOutput(persistedScoutOutput.sources, dataScoutOutput.sources, "Data Scout source manifest");
  sameOutput(persistedRiskOutput.sources, riskOutput.acceptedSources, "Risk accepted source manifest");
  if (!sameStringSet(persistedRiskOutput.evidenceMemoryIds, riskOutput.evidenceRefs)) {
    throw new Error("Risk-reviewed child brief blocked: Risk evidence references differ from the persisted child checkpoint.");
  }
  if (persistedRiskOutput.audit
    && persistedRiskOutput.audit.acceptedSourceCount !== riskOutput.acceptedSources?.length) {
    throw new Error("Risk-reviewed child brief blocked: accepted-source count differs from the persisted Risk audit checkpoint.");
  }

  if (riskOutput.taskDisposition !== "completed" || riskOutput.sourceProvenanceStatus !== "passed") {
    throw new Error("Risk-reviewed child brief blocked: the Risk Auditor child did not complete a passing source-provenance review.");
  }
  const scoutReceipt = invocationReceipt(dataScoutOutput, "Data Scout");
  const riskReceipt = invocationReceipt(riskOutput, "Risk Auditor");
  const scoutInvocation = verifyInvocation(
    toolInvocations, scoutTask, "collect-finance-evidence", "data-scout",
    "entity-core-finance-news", scoutReceipt, "Data Scout",
  );
  const riskInvocation = verifyInvocation(
    toolInvocations, auditorTask, "audit-finance-evidence", "risk-auditor",
    "entity-core-finance-news-risk-audit", riskReceipt, "Risk Auditor",
  );

  if (!Array.isArray(verifications)) {
    throw new Error("Risk-reviewed child brief blocked: persisted Risk verification records are required.");
  }
  const verification = exactOne(verifications.filter((item) =>
    item?.taskId === auditorTask.taskId
      && item?.traceId === auditorTask.traceId
      && item?.executionRunId === auditorTask.executionRunId
      && (item.accountId ?? null) === auditorTask.accountId
      && item?.reviewerAgentId === "risk-auditor"
      && item?.reviewedAgentId === "data-scout"
      && item?.reviewScope === "source-provenance"
      && item?.reviewedTaskId === scoutTask.taskId
      && item?.reviewedTraceId === scoutTask.traceId
      && item?.reviewedExecutionRunId === scoutTask.executionRunId
      && item?.reviewedStepId === "collect-finance-evidence"
      && item?.reviewerStepId === "audit-finance-evidence"),
  "cross-task Data Scout/Risk source-provenance verification");

  const scoutOutputHash = await sha256Json(dataScoutOutput);
  // The Universal Agent Runtime decorates the handler result after the
  // capability invocation hash is recorded. Exclude only those runtime-owned
  // envelope fields; preserve the actual Risk result, sources and evidence.
  const riskOutputHash = await sha256Json(withoutToolReceipt(riskOutput, [
    "agentId",
    "memoryWriteStatus",
    "workspaceWriteStatus",
    "memoryWriteError",
    "workspaceWriteError",
  ]));
  const receiptFailures = [
    ...(verification.verificationStatus !== "passed" ? ["verificationStatus"] : []),
    ...(verification.claimsIndependentlyVerified !== false ? ["claimsIndependentlyVerified"] : []),
    ...(verification.reviewedToolInvocationId !== scoutInvocation.invocationId ? ["reviewedToolInvocationId"] : []),
    ...(verification.reviewedToolOutputHash !== scoutInvocation.outputHash ? ["reviewedToolOutputHash"] : []),
    ...(verification.reviewerToolInvocationId !== riskInvocation.invocationId ? ["reviewerToolInvocationId"] : []),
    ...(verification.reviewerToolOutputHash !== riskInvocation.outputHash ? ["reviewerToolOutputHash"] : []),
    ...(verification.reviewedOutputHash !== scoutOutputHash ? ["reviewedOutputHash"] : []),
    ...(riskInvocation.outputHash !== riskOutputHash ? ["riskOutputHash"] : []),
    ...(!(typeof verification.reviewOutputHash === "string"
      && /^sha256:[a-f0-9]{64}$/.test(verification.reviewOutputHash)) ? ["reviewOutputHash"] : []),
  ];
  if (receiptFailures.length) {
    const riskOutputKeys = Object.keys(withoutToolReceipt(riskOutput)).sort();
    throw new Error(
      "Risk-reviewed child brief blocked: persisted Risk receipt mismatch in " + receiptFailures.join(", ")
      + ". Risk tool hash=" + riskInvocation.outputHash
      + "; recomputed output hash=" + riskOutputHash
      + "; Risk output fields=" + riskOutputKeys.join(",") + ".",
    );
  }

  if (!Array.isArray(dataScoutOutput.sources) || dataScoutOutput.sources.length < 1 || dataScoutOutput.sources.length > 6
    || !Array.isArray(riskOutput.acceptedSources) || riskOutput.acceptedSources.length < 1 || riskOutput.acceptedSources.length > 6) {
    throw new Error("Risk-reviewed child brief blocked: Data Scout and Risk source manifests must each contain one to six sources.");
  }
  if (!Array.isArray(riskOutput.evidenceRefs) || riskOutput.evidenceRefs.length < 1 || riskOutput.evidenceRefs.length > 40
    || !sameStringSet(riskOutput.evidenceRefs, verification.evidenceRefs)) {
    throw new Error("Risk-reviewed child brief blocked: evidence references do not match the exact passing Risk receipt.");
  }

  const scoutByUrl = new Map();
  for (const source of dataScoutOutput.sources) {
    const url = safeSourceUrl(source?.url);
    if (!url || scoutByUrl.has(url)) {
      throw new Error("Risk-reviewed child brief blocked: Data Scout source manifest contains an unsafe or duplicate URL.");
    }
    scoutByUrl.set(url, source);
  }
  const acceptedUrls = new Set();
  const sources = riskOutput.acceptedSources.map((source) => {
    const url = safeSourceUrl(source?.url);
    const original = url ? scoutByUrl.get(url) : null;
    if (!url || !original) {
      throw new Error("Risk-reviewed child brief blocked: a Risk-accepted source is absent from the exact Data Scout child manifest.");
    }
    if (acceptedUrls.has(url)) {
      throw new Error("Risk-reviewed child brief blocked: Risk accepted the same source URL more than once.");
    }
    acceptedUrls.add(url);
    for (const field of ["title", "publishedAt", "retrievedAt", "pageRetrievedAt", "pageStatus"]) {
      if ((source[field] ?? null) !== (original[field] ?? null)) {
        throw new Error("Risk-reviewed child brief blocked: Risk altered Data Scout source metadata (" + field + ").");
      }
    }
    const retrievedAt = typeof source.retrievedAt === "string" ? source.retrievedAt : "";
    if (!retrievedAt.endsWith("Z") || !Number.isFinite(Date.parse(retrievedAt))) {
      throw new Error("Risk-reviewed child brief blocked: a Risk-accepted source has no explicit UTC retrieval timestamp.");
    }
    return {
      title: typeof source.title === "string" ? source.title.slice(0, 220) : "Untitled source",
      url,
      publicationDate: typeof source.publishedAt === "string" ? source.publishedAt.slice(0, 80) : null,
      retrievedAtUtc: new Date(retrievedAt).toISOString(),
      pageRetrievedAtUtc: typeof source.pageRetrievedAt === "string" && source.pageRetrievedAt.endsWith("Z")
        && Number.isFinite(Date.parse(source.pageRetrievedAt))
        ? new Date(source.pageRetrievedAt).toISOString() : null,
      pageStatus: source.pageStatus === "retrieved-unverified" || source.pageStatus === "search-snippet-only"
        ? source.pageStatus : "not_classified",
    };
  });

  return {
    schemaVersion: 1,
    parentTaskId: parent.taskId,
    parentTraceId: parent.traceId,
    parentExecutionRunId: parent.executionRunId,
    accountId: parent.accountId,
    dataScoutTaskId: scoutTask.taskId,
    dataScoutTraceId: scoutTask.traceId,
    dataScoutExecutionRunId: scoutTask.executionRunId,
    dataScoutInvocationId: scoutInvocation.invocationId,
    dataScoutInvocationOutputHash: scoutInvocation.outputHash,
    riskTaskId: auditorTask.taskId,
    riskTraceId: auditorTask.traceId,
    riskExecutionRunId: auditorTask.executionRunId,
    riskInvocationId: riskInvocation.invocationId,
    riskInvocationOutputHash: riskInvocation.outputHash,
    verificationId: requiredText(verification.verificationId, "Risk verification ID", 200),
    evidenceRefs: [...riskOutput.evidenceRefs],
    sourceCount: sources.length,
    sources,
    claimTruthStatus: "not_assessed",
    publisherAuthenticityStatus: "not_authenticated",
    sourceIndependenceStatus: "not_assessed",
    eventDatePolicy: "not_inferred",
    interpretation: "risk_verified_child_task_source_capture_integrity_only",
  };
}
