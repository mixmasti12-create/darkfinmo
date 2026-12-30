const FORMAT = "darkfinmo.entity-core-recovery";
const VERSION = 1;
const KDF_ITERATIONS = 310_000;
const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
const MAX_ENVELOPE_BYTES = Math.ceil(MAX_BACKUP_BYTES * 4 / 3) + 8_192;
const MAX_TASKS = 1_000;
const MAX_TRACE_EVENTS = 10_000;
const MAX_MEMORIES = 160;
const MAX_PRIVATE_MEMORIES_PER_AGENT = 80;
const MAX_CHECKPOINTS = 480;
const MAX_WORKSPACES = 60;
const MAX_MODEL_INVOCATIONS = 6_000;
const MAX_TASK_BENCHMARK_RECEIPTS = 100;
const SHA256 = /^sha256:[a-f0-9]{64}$/i;
const AGENT_IDS = new Set([
  "commander", "data-scout", "quant-strategist",
  "risk-auditor", "ux-intelligence", "evolution-agent",
]);
const TASK_STATUSES = new Set([
  "created", "running", "waiting-for-input", "waiting-for-approval", "delegated",
  "completed", "failed", "interrupted", "cancelled",
]);
const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AAD = "DarkFinMo Entity Core account recovery v1";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function requireAccountId(value) {
  if (typeof value !== "string" || !ACCOUNT_UUID.test(value.trim())) {
    throw new TypeError("A verified signed-in account UUID is required for Entity Core recovery.");
  }
  return value.trim().toLowerCase();
}

function requireObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(field + " must be a structured object.");
  }
  return value;
}

function requireArray(value, field, maximum) {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new Error(field + " is missing or exceeds its recovery limit.");
  }
  return value;
}

function requireText(value, field, maximum = 500) {
  if (typeof value !== "string" || !value.trim() || value.length > maximum) {
    throw new Error(field + " is missing or exceeds its recovery limit.");
  }
  return value;
}

function requireTimestamp(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new Error(field + " must be a valid timestamp.");
  }
}

function jsonClone(value, field) {
  let encoded;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw new Error(field + " is not serialisable.");
  }
  if (typeof encoded !== "string") throw new Error(field + " is not serialisable.");
  return JSON.parse(encoded);
}

function privateMemoryMap(state, accountId, taskIds) {
  const source = state.agentMemories && typeof state.agentMemories === "object" && !Array.isArray(state.agentMemories)
    ? state.agentMemories : {};
  const result = {};
  for (const agentId of AGENT_IDS) {
    const rows = Array.isArray(source[agentId]) ? source[agentId] : [];
    const owned = rows.filter((row) => row && typeof row === "object"
      && typeof row.accountId === "string"
      && row.accountId.toLowerCase() === accountId);
    if (owned.length) result[agentId] = owned.slice(-MAX_PRIVATE_MEMORIES_PER_AGENT);
  }
  return result;
}

export function createEntityCoreRecoverySnapshot(state, inputAccountId, createdAt = new Date().toISOString(), sidecars = {}) {
  requireObject(state, "Entity Core state");
  const accountId = requireAccountId(inputAccountId);
  requireTimestamp(createdAt, "Recovery creation time");

  const tasks = (Array.isArray(state.tasks) ? state.tasks : [])
    .filter((task) => task && typeof task === "object"
      && typeof task.canonicalAccountId === "string"
      && task.canonicalAccountId.toLowerCase() === accountId)
    .slice(-MAX_TASKS);
  const taskIds = new Set(tasks.map((task) => task.taskId).filter((value) => typeof value === "string" && value.trim()));
  const suppliedSidecars = sidecars && typeof sidecars === "object" && !Array.isArray(sidecars) ? sidecars : {};
  const modelInvocations = (Array.isArray(suppliedSidecars.modelInvocations) ? suppliedSidecars.modelInvocations : [])
    .filter((item) => item && item.accountId === accountId && typeof item.taskId === "string" && taskIds.has(item.taskId))
    .slice(-MAX_MODEL_INVOCATIONS);
  const taskBenchmarkReceipts = (Array.isArray(suppliedSidecars.taskBenchmarkReceipts) ? suppliedSidecars.taskBenchmarkReceipts : [])
    .filter((item) => item && item.accountId === accountId && item.sourceRuntime === "entity-core"
      && typeof item.benchmarkTaskId === "string" && taskIds.has(item.benchmarkTaskId))
    .slice(-MAX_TASK_BENCHMARK_RECEIPTS);
  const agentMemories = privateMemoryMap(state, accountId, taskIds);
  const referencedMemoryIds = new Set();
  for (const task of tasks) {
    for (const id of Array.isArray(task.evidenceMemoryIds) ? task.evidenceMemoryIds : []) {
      if (typeof id === "string" && id.trim()) referencedMemoryIds.add(id);
    }
  }
  for (const rows of Object.values(agentMemories)) {
    for (const memory of rows) {
      for (const id of Array.isArray(memory.evidenceRefs) ? memory.evidenceRefs : []) {
        if (typeof id === "string" && id.trim()) referencedMemoryIds.add(id);
      }
    }
  }

  const claimDispositions = (Array.isArray(state.executionClaimDispositions) ? state.executionClaimDispositions : [])
    .filter((item) => item && item.accountId === accountId && taskIds.has(item.taskId))
    .slice(-2_000);
  for (const disposition of claimDispositions) {
    for (const source of Array.isArray(disposition.sources) ? disposition.sources : []) {
      if (typeof source?.memoryId === "string" && source.memoryId.trim()) referencedMemoryIds.add(source.memoryId);
    }
  }

  const snapshot = {
    format: FORMAT,
    version: VERSION,
    accountId,
    createdAt: new Date(createdAt).toISOString(),
    state: {
      tasks,
      taskTrace: (Array.isArray(state.taskTrace) ? state.taskTrace : [])
        .filter((item) => item && taskIds.has(item.taskId)).slice(-MAX_TRACE_EVENTS),
      memories: (Array.isArray(state.memories) ? state.memories : [])
        .filter((item) => item && referencedMemoryIds.has(item.id)).slice(-MAX_MEMORIES),
      agentMemories,
      agentCheckpoints: (Array.isArray(state.agentCheckpoints) ? state.agentCheckpoints : [])
        .filter((item) => item && taskIds.has(item.taskId)).slice(-MAX_CHECKPOINTS),
      agentWorkspaces: (Array.isArray(state.agentWorkspaces) ? state.agentWorkspaces : [])
        .filter((item) => item && taskIds.has(item.taskId)).slice(-MAX_WORKSPACES),
      executionToolInvocations: (Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [])
        .filter((item) => item && item.accountId === accountId && taskIds.has(item.taskId)).slice(-5_000),
      executionVerifications: (Array.isArray(state.executionVerifications) ? state.executionVerifications : [])
        .filter((item) => item && item.accountId === accountId && taskIds.has(item.taskId)).slice(-2_000),
      executionClaimDispositions: claimDispositions,
      modelInvocations,
      taskBenchmarkReceipts,
    },
  };
  return validateEntityCoreRecoverySnapshot(snapshot, accountId);
}

export function validateEntityCoreRecoverySnapshot(input, expectedAccountId) {
  const snapshot = requireObject(input, "Recovery backup");
  const accountId = requireAccountId(expectedAccountId);
  if (snapshot.format !== FORMAT || snapshot.version !== VERSION
    || requireAccountId(snapshot.accountId) !== accountId) {
    throw new Error("This backup is not a supported Entity Core recovery file for the currently signed-in account.");
  }
  requireTimestamp(snapshot.createdAt, "Recovery creation time");
  const state = requireObject(snapshot.state, "Recovery state");
  const tasks = requireArray(state.tasks, "Recovery task list", MAX_TASKS);
  const taskIds = new Set();
  const tasksById = new Map();
  for (const [index, taskValue] of tasks.entries()) {
    const task = requireObject(taskValue, "Recovery task " + (index + 1));
    const taskId = requireText(task.taskId, "Task ID", 240);
    requireText(task.traceId, "Task trace ID", 240);
    requireText(task.query, "Task objective", 12_000);
    if (requireAccountId(task.canonicalAccountId) !== accountId
      || !TASK_STATUSES.has(task.status)
      || !["general", "finance-news"].includes(task.domain)
      || typeof task.capabilityId !== "string" || !task.capabilityId.trim() || task.capabilityId.length > 120
      || !Array.isArray(task.evidenceMemoryIds) || task.evidenceMemoryIds.length > 500) {
      throw new Error("A task in this backup is malformed or belongs to another account.");
    }
    requireTimestamp(task.createdAt, "Task creation time");
    requireTimestamp(task.updatedAt, "Task update time");
    if (taskIds.has(taskId)) throw new Error("The recovery backup contains duplicate task identities.");
    taskIds.add(taskId);
    tasksById.set(taskId, task);
  }

  const trace = requireArray(state.taskTrace, "Task trace", MAX_TRACE_EVENTS);
  const traceIds = new Set();
  for (const [index, eventValue] of trace.entries()) {
    const event = requireObject(eventValue, "Task trace event " + (index + 1));
    const eventId = requireText(event.eventId, "Task trace event ID", 240);
    if (!taskIds.has(event.taskId) || traceIds.has(eventId)) {
      throw new Error("A task trace event is unlinked or duplicated.");
    }
    const task = tasksById.get(event.taskId);
    if (!task || event.traceId !== task.traceId) {
      throw new Error("A task trace event does not match its exact task trace identity.");
    }
    requireTimestamp(event.occurredAt, "Task trace timestamp");
    traceIds.add(eventId);
  }

  const memories = requireArray(state.memories, "Evidence memory", MAX_MEMORIES);
  const memoryIds = new Set();
  for (const [index, memoryValue] of memories.entries()) {
    const memory = requireObject(memoryValue, "Evidence memory " + (index + 1));
    const memoryId = requireText(memory.id, "Evidence memory ID", 240);
    requireText(memory.title, "Evidence memory title", 200);
    requireText(memory.content, "Evidence memory content", 8_000);
    requireText(memory.source, "Evidence memory source", 240);
    requireTimestamp(memory.recordedAt, "Evidence memory timestamp");
    if (memoryIds.has(memoryId)) throw new Error("The recovery backup contains duplicate evidence memory identities.");
    memoryIds.add(memoryId);
  }

  const rawPrivateMemories = requireObject(state.agentMemories, "Private employee memories");
  for (const [agentId, rowsValue] of Object.entries(rawPrivateMemories)) {
    if (!AGENT_IDS.has(agentId)) throw new Error("The recovery backup contains an unknown employee memory namespace.");
    const rows = requireArray(rowsValue, "Private employee memory", MAX_PRIVATE_MEMORIES_PER_AGENT);
    const ids = new Set();
    for (const [index, rowValue] of rows.entries()) {
      const row = requireObject(rowValue, "Private memory " + (index + 1));
      const id = requireText(row.id, "Private memory ID", 240);
      if (requireAccountId(row.accountId) !== accountId || ids.has(id)) {
        throw new Error("Private employee memory is duplicated or belongs to another account.");
      }
      requireText(row.title, "Private memory title", 200);
      requireText(row.content, "Private memory content", 2_000);
      requireText(row.source, "Private memory source", 240);
      requireTimestamp(row.recordedAt, "Private memory timestamp");
      if (!Array.isArray(row.evidenceRefs) || row.evidenceRefs.length > 20) {
        throw new Error("A private memory has invalid evidence references.");
      }
      ids.add(id);
    }
  }

  const checkpoints = requireArray(state.agentCheckpoints, "Agent checkpoints", MAX_CHECKPOINTS);
  for (const checkpointValue of checkpoints) {
    const item = requireObject(checkpointValue, "Agent checkpoint");
    if (!AGENT_IDS.has(item.agentId) || !taskIds.has(item.taskId)
      || typeof item.traceId !== "string" || item.traceId !== tasksById.get(item.taskId)?.traceId
      || typeof item.stepId !== "string"
      || !["started", "completed", "failed"].includes(item.phase)
      || !Number.isInteger(item.attempt) || item.attempt < 0
      || !item.state || typeof item.state !== "object" || Array.isArray(item.state)) {
      throw new Error("An agent checkpoint is malformed or unlinked from an owned task.");
    }
    requireTimestamp(item.recordedAt, "Agent checkpoint timestamp");
  }

  const workspaces = requireArray(state.agentWorkspaces, "Agent workspaces", MAX_WORKSPACES);
  const workspaceKeys = new Set();
  for (const workspaceValue of workspaces) {
    const item = requireObject(workspaceValue, "Agent workspace");
    const workspaceKey = String(item.agentId) + ":" + String(item.taskId);
    if (!AGENT_IDS.has(item.agentId) || !taskIds.has(item.taskId)
      || typeof item.traceId !== "string" || item.traceId !== tasksById.get(item.taskId)?.traceId
      || workspaceKeys.has(workspaceKey)
      || !Array.isArray(item.artifacts) || item.artifacts.length > 80) {
      throw new Error("An agent workspace is malformed or unlinked from an owned task.");
    }
    workspaceKeys.add(workspaceKey);
    for (const artifactValue of item.artifacts) {
      const artifact = requireObject(artifactValue, "Agent workspace artifact");
      requireText(artifact.id, "Workspace artifact ID", 240);
      requireText(artifact.stepId, "Workspace artifact step ID", 120);
      requireText(artifact.title, "Workspace artifact title", 200);
      requireText(artifact.content, "Workspace artifact content", 2_000);
      requireTimestamp(artifact.recordedAt, "Workspace artifact timestamp");
      if (!Array.isArray(artifact.evidenceRefs) || artifact.evidenceRefs.length > 20) {
        throw new Error("An agent workspace artifact has invalid evidence references.");
      }
    }
    requireTimestamp(item.updatedAt, "Workspace update time");
  }

  for (const [field, maximum] of [["executionToolInvocations", 5_000], ["executionVerifications", 2_000]]) {
    const rows = requireArray(state[field], field, maximum);
    const ids = new Set();
    for (const rowValue of rows) {
      const row = requireObject(rowValue, field + " record");
      const idField = field === "executionToolInvocations" ? "invocationId" : "verificationId";
      const id = requireText(row[idField], field + " identity", 240);
      if (!taskIds.has(row.taskId) || row.accountId !== accountId || ids.has(id)
        || row.traceId !== tasksById.get(row.taskId)?.traceId) {
        throw new Error(field + " contains an unowned, unlinked or duplicated record.");
      }
      ids.add(id);
    }
  }

  const modelInvocations = requireArray(state.modelInvocations ?? [], "Entity Core model invocations", MAX_MODEL_INVOCATIONS);
  const modelInvocationIds = new Set();
  for (const rowValue of modelInvocations) {
    const row = requireObject(rowValue, "Entity Core model invocation");
    const id = requireText(row.invocationId, "Model invocation ID", 180);
    const task = tasksById.get(row.taskId);
    if (!taskIds.has(row.taskId) || row.accountId !== accountId || modelInvocationIds.has(id)
      || !AGENT_IDS.has(row.agentId)
      || row.providerId !== "browser-webgpu" || row.providerKind !== "browser_webllm" || row.executionLocation !== "browser"
      || (task.executionRunId && row.executionRunId && task.executionRunId !== row.executionRunId)) {
      throw new Error("An Entity Core model invocation is unowned, unlinked, cross-runtime or duplicated.");
    }
    requireText(row.modelId, "Model invocation model ID", 180);
    const identityStatus = row.modelIdentityStatus;
    const artifactIdentity = row.modelArtifactIdentity;
    if (identityStatus === undefined && artifactIdentity === undefined) {
      // Backward-compatible v1 invocation written before loader identity was
      // carried into Entity Core's private invocation ledger.
    } else if (identityStatus === "unattested" && (artifactIdentity == null)) {
      // A regular browser-local call can be recorded without a model proof,
      // but it can never qualify a model benchmark.
    } else if (identityStatus === "verified") {
      const identity = requireObject(artifactIdentity, "Verified model artifact identity");
      if (identity.attestationVersion !== 1 || !SHA256.test(String(identity.modelDigest ?? ""))
        || typeof identity.modelRepository !== "string" || !identity.modelRepository.trim()
        || !/^[a-f0-9]{40}$/i.test(String(identity.modelRevision ?? ""))
        || identity.webLlmPackageVersion !== "0.2.89"
        || !/^[a-f0-9]{40}$/i.test(String(identity.modelLibraryRepositoryRevision ?? ""))
        || !/^[a-f0-9]{64}$/i.test(String(identity.modelLibrarySha256 ?? ""))) {
        throw new Error("An Entity Core verified invocation has an invalid pinned model identity summary.");
      }
    } else {
      throw new Error("An Entity Core model invocation has an inconsistent verified/unattested identity record.");
    }
    requireText(row.promptTemplateId, "Model invocation prompt template", 180);
    requireText(row.inputContractId, "Model invocation input contract", 180);
    if (!SHA256.test(String(row.promptHash ?? ""))
      || (row.outputHash != null && !SHA256.test(String(row.outputHash)))) {
      throw new Error("An Entity Core model invocation has an invalid content digest.");
    }
    if (row.status !== "succeeded" && row.status !== "failed") {
      throw new Error("An Entity Core model invocation has an invalid terminal status.");
    }
    if (row.status === "succeeded" && !row.outputHash) {
      throw new Error("A successful Entity Core model invocation is missing its output digest.");
    }
    if (!Number.isSafeInteger(row.durationMs) || row.durationMs < 0 || row.durationMs > 3_600_000
      || !["permitted", "blocked", "requires_review", "not_evaluated"].includes(row.safetyDisposition)) {
      throw new Error("An Entity Core model invocation has invalid duration or safety metadata.");
    }
    if (row.stepId != null) requireText(row.stepId, "Model invocation step ID", 240);
    if (row.executionRunId != null) requireText(row.executionRunId, "Model invocation run ID", 240);
    requireTimestamp(row.recordedAt, "Model invocation timestamp");
    modelInvocationIds.add(id);
  }

  const taskBenchmarkReceipts = requireArray(state.taskBenchmarkReceipts ?? [], "Entity Core Quant benchmark receipts", MAX_TASK_BENCHMARK_RECEIPTS);
  const taskBenchmarkReceiptIds = new Set();
  const modelInvocationsById = new Map(modelInvocations.map((item) => [item.invocationId, item]));
  for (const rowValue of taskBenchmarkReceipts) {
    const row = requireObject(rowValue, "Entity Core Quant benchmark receipt");
    const task = tasksById.get(row.benchmarkTaskId);
    const artifact = requireObject(row.artifact, "Quant benchmark artifact");
    const riskReview = requireObject(row.riskReview, "Quant benchmark Risk review");
    const receiptId = requireText(row.receiptId, "Quant benchmark receipt ID", 500);
    if (!task || row.accountId !== accountId || row.sourceRuntime !== "entity-core"
      || row.agentId !== "quant-strategist" || row.taskType !== null
      || (row.complexity !== "standard" && row.complexity !== "complex")
      || row.providerId !== "browser-webgpu" || row.providerKind !== "browser_webllm"
      || row.syntheticDataOnly !== true || row.modelPassed !== true
      || row.status !== "qualified" || row.qualified !== true
      || taskBenchmarkReceiptIds.has(receiptId)
      || receiptId !== row.benchmarkTaskId + ":" + row.benchmarkRunId + ":" + row.suiteId
      || (task.executionRunId && task.executionRunId !== row.benchmarkRunId)) {
      throw new Error("An Entity Core Quant benchmark receipt is unowned, unlinked, unqualified or duplicated.");
    }
    requireText(row.suiteId, "Quant benchmark suite ID", 180);
    if (!Number.isInteger(row.suiteVersion) || row.suiteVersion < 1) throw new Error("Quant benchmark suite version is invalid.");
    requireText(row.capabilityId, "Quant benchmark capability ID", 160);
    requireText(row.workUnitType, "Quant benchmark work unit", 120);
    requireText(row.taskProfileId, "Quant benchmark task profile", 180);
    requireText(row.modelName, "Quant benchmark model ID", 180);
    if (!SHA256.test(String(row.modelDigest ?? "")) || !SHA256.test(String(row.artifactHash ?? ""))) {
      throw new Error("An Entity Core Quant benchmark receipt has an invalid model or artifact digest.");
    }
    requireText(row.benchmarkTaskId, "Quant benchmark task ID", 240);
    requireText(row.benchmarkRunId, "Quant benchmark run ID", 240);
    requireText(row.verificationId, "Quant benchmark Risk verification ID", 240);
    requireTimestamp(row.recordedAt, "Quant benchmark recorded time");
    requireTimestamp(row.reviewedAt, "Quant benchmark reviewed time");
    if (Date.parse(row.reviewedAt) < Date.parse(row.recordedAt)
      || !Number.isInteger(row.checksPassed) || !Number.isInteger(row.checksTotal)
      || row.checksTotal < 1 || row.checksPassed !== row.checksTotal) {
      throw new Error("An Entity Core Quant benchmark receipt has invalid review metadata.");
    }
    if (artifact.sourceRuntime !== "entity-core" || artifact.agentId !== "quant-strategist"
      || artifact.taskId !== row.benchmarkTaskId || artifact.traceId !== task.traceId
      || artifact.executionRunId !== row.benchmarkRunId || artifact.accountId !== accountId
      || artifact.suiteId !== row.suiteId || artifact.suiteVersion !== row.suiteVersion
      || artifact.taskProfileId !== row.taskProfileId || artifact.complexity !== row.complexity
      || artifact.modelName !== row.modelName || artifact.modelDigest !== row.modelDigest
      || artifact.providerId !== "browser-webgpu" || artifact.providerKind !== "browser_webllm"
      || artifact.syntheticDataOnly !== true || artifact.modelPassed !== true
      || !Array.isArray(artifact.caseResults) || artifact.caseResults.length !== 5) {
      throw new Error("An Entity Core Quant benchmark artifact does not match its exact account, task, run, model or suite.");
    }
    if (riskReview.sourceRuntime !== "entity-core" || riskReview.reviewerAgentId !== "risk-auditor"
      || (riskReview.reviewerModelDigest != null && riskReview.reviewerModelDigest !== row.modelDigest)
      || riskReview.reviewScope !== "model_task_benchmark_artifact_integrity"
      || riskReview.status !== "passed" || riskReview.passed !== true
      || riskReview.targetTaskId !== row.benchmarkTaskId || riskReview.targetRunId !== row.benchmarkRunId
      || riskReview.reviewerTaskId !== row.benchmarkTaskId || riskReview.reviewerRunId !== row.benchmarkRunId
      || riskReview.targetArtifactHash !== row.artifactHash || riskReview.accountId !== accountId
      || riskReview.verificationId !== row.verificationId
      || typeof riskReview.reviewerInvocationId !== "string" || !riskReview.reviewerInvocationId.trim()
      || !SHA256.test(String(riskReview.reviewerOutputHash ?? ""))
      || !Number.isInteger(riskReview.checksTotal) || riskReview.checksTotal < 1
      || riskReview.checksPassed !== riskReview.checksTotal
      || riskReview.reviewedAt !== row.reviewedAt
      || (artifact.caseResults.some((item) => item?.modelInvocation?.modelDigest != null)
        && riskReview.reviewerModelDigest !== row.modelDigest)) {
      throw new Error("An Entity Core Quant benchmark receipt lacks its exact same-runtime Risk review.");
    }
    const verifiedInvocationLineageRequired = artifact.caseResults.some((item) => item?.modelInvocation?.modelDigest != null)
      || riskReview.reviewerModelDigest != null;
    for (const caseResult of artifact.caseResults) {
      const invocation = caseResult && typeof caseResult === "object" ? caseResult.modelInvocation : null;
      const stored = invocation && modelInvocationsById.get(invocation.invocationId);
      if (!stored || stored.agentId !== "quant-strategist" || stored.accountId !== accountId
        || stored.taskId !== row.benchmarkTaskId || stored.executionRunId !== row.benchmarkRunId
        || stored.modelId !== row.modelName || stored.outputHash !== invocation.outputHash
        || (verifiedInvocationLineageRequired && (invocation.modelDigest !== row.modelDigest
          || stored.modelIdentityStatus !== "verified"
          || stored.modelArtifactIdentity?.modelDigest !== row.modelDigest))) {
        throw new Error("A Quant benchmark case is missing its exact owner-bound Entity Core model invocation.");
      }
    }
    const storedRiskInvocation = modelInvocationsById.get(riskReview.reviewerInvocationId);
    if (!storedRiskInvocation || storedRiskInvocation.agentId !== "risk-auditor"
      || storedRiskInvocation.accountId !== accountId || storedRiskInvocation.taskId !== row.benchmarkTaskId
      || storedRiskInvocation.executionRunId !== row.benchmarkRunId || storedRiskInvocation.modelId !== row.modelName
      || storedRiskInvocation.outputHash !== riskReview.reviewerOutputHash
      || (verifiedInvocationLineageRequired && (riskReview.reviewerModelDigest !== row.modelDigest
        || storedRiskInvocation.modelIdentityStatus !== "verified"
        || storedRiskInvocation.modelArtifactIdentity?.modelDigest !== row.modelDigest))) {
      throw new Error("A Quant benchmark receipt is missing its exact owner-bound Risk model invocation.");
    }
    taskBenchmarkReceiptIds.add(receiptId);
  }

  const dispositions = requireArray(state.executionClaimDispositions, "Owner review dispositions", 2_000);
  const dispositionIds = new Set();
  for (const rowValue of dispositions) {
    const row = requireObject(rowValue, "Owner review disposition");
    const id = requireText(row.dispositionId, "Disposition ID", 240);
    if (row.accountId !== accountId || !taskIds.has(row.taskId) || dispositionIds.has(id)
      || row.traceId !== tasksById.get(row.taskId)?.traceId) {
      throw new Error("An owner review disposition is unowned, unlinked or duplicated.");
    }
    dispositionIds.add(id);
  }

  const normalizedSnapshot = {
    ...snapshot,
    state: {
      ...state,
      modelInvocations,
      taskBenchmarkReceipts,
    },
  };
  return jsonClone(normalizedSnapshot, "Recovery backup");
}

function mergeKeyed(existing, incoming, keyOf) {
  const result = [];
  const seen = new Set();
  for (const item of [...(Array.isArray(existing) ? existing : []), ...incoming]) {
    const key = keyOf(item);
    if (key === null || key === undefined || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function mergeKeyedBounded(existing, incoming, keyOf, maximum) {
  const result = Array.isArray(existing) ? existing.map((item) => jsonClone(item, "Existing Entity Core ledger")) : [];
  const seen = new Set(result.map(keyOf));
  let added = 0;
  let skipped = 0;
  for (const item of incoming) {
    const key = keyOf(item);
    if (key === null || key === undefined || seen.has(key)) continue;
    if (result.length >= maximum) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    result.push(jsonClone(item, "Recovered Entity Core ledger record"));
    added += 1;
  }
  return { rows: result, added, skipped };
}

function mergeWorkspaceRows(existing, incoming) {
  const result = Array.isArray(existing) ? existing.map((item) => jsonClone(item, "Existing workspace")) : [];
  let addedArtifacts = 0;
  let skippedWorkspaces = 0;
  let skippedArtifacts = 0;
  for (const next of incoming) {
    const index = result.findIndex((item) => item.agentId === next.agentId && item.taskId === next.taskId);
    if (index < 0) {
      if (result.length >= MAX_WORKSPACES) {
        skippedWorkspaces += 1;
        skippedArtifacts += next.artifacts.length;
        continue;
      }
      result.push(jsonClone(next, "Recovery workspace"));
      addedArtifacts += next.artifacts.length;
      continue;
    }
    const prior = result[index];
    if (prior.traceId !== next.traceId) {
      skippedWorkspaces += 1;
      skippedArtifacts += next.artifacts.length;
      continue;
    }
    const priorArtifacts = Array.isArray(prior.artifacts) ? prior.artifacts : [];
    const mergedArtifacts = mergeKeyed(priorArtifacts, next.artifacts, (item) => item.id);
    const artifacts = mergedArtifacts.slice(0, 80);
    addedArtifacts += Math.max(0, artifacts.length - priorArtifacts.length);
    skippedArtifacts += Math.max(0, mergedArtifacts.length - artifacts.length);
    result[index] = {
      ...prior,
      artifacts,
      updatedAt: Date.parse(next.updatedAt) > Date.parse(prior.updatedAt)
        ? next.updatedAt : prior.updatedAt,
    };
  }
  return { rows: result.slice(0, MAX_WORKSPACES), addedArtifacts, skippedWorkspaces, skippedArtifacts };
}

function markInterruptedTask(task, importedAt) {
  if (task.status !== "running") return jsonClone(task, "Recovered task");
  const next = {
    ...task,
    status: "interrupted",
    updatedAt: importedAt,
    executionSessionId: null,
    executionHeartbeatAt: null,
    canonicalPendingEvents: [],
    canonicalPendingCheckpoints: [],
  };
  if (!next.canonicalTaskId) next.canonicalCreateIdempotencyKey = null;
  return next;
}

export function mergeEntityCoreRecoverySnapshot(currentState, inputSnapshot, importedAt = new Date().toISOString()) {
  requireTimestamp(importedAt, "Recovery import time");
  const accountId = requireAccountId(inputSnapshot?.accountId);
  const snapshot = validateEntityCoreRecoverySnapshot(inputSnapshot, accountId);
  const current = currentState && typeof currentState === "object" && !Array.isArray(currentState)
    ? currentState : {};
  const imported = snapshot.state;
  const importedTasks = imported.tasks.map((task) => markInterruptedTask(task, importedAt));
  const tasks = mergeKeyed(current.tasks, importedTasks, (item) => item.taskId);
  const taskIds = new Set(imported.tasks.map((item) => item.taskId));
  const addedTasks = Math.max(0, tasks.length - (Array.isArray(current.tasks) ? current.tasks.length : 0));

  const agentMemories = { ...(current.agentMemories ?? {}) };
  let addedPrivateMemories = 0;
  let skippedPrivateMemories = 0;
  for (const [agentId, rows] of Object.entries(imported.agentMemories)) {
    const prior = Array.isArray(agentMemories[agentId]) ? agentMemories[agentId] : [];
    const merged = mergeKeyed(prior, rows, (item) => item.id);
    const retained = merged.slice(0, MAX_PRIVATE_MEMORIES_PER_AGENT);
    addedPrivateMemories += Math.max(0, retained.length - prior.length);
    skippedPrivateMemories += Math.max(0, merged.length - retained.length);
    agentMemories[agentId] = retained;
  }

  const workspaces = mergeWorkspaceRows(current.agentWorkspaces, imported.agentWorkspaces);
  const importedRunningTaskIds = new Set(imported.tasks.filter((task) => task.status === "running").map((task) => task.taskId));
  const toolInvocations = imported.executionToolInvocations.map((item) =>
    item.status === "started" && importedRunningTaskIds.has(item.taskId)
      ? { ...item, status: "interrupted", endedAtUtc: importedAt }
      : item);
  const mergedToolInvocations = mergeKeyed(current.executionToolInvocations, toolInvocations, (item) => item.invocationId);
  const mergedVerifications = mergeKeyed(current.executionVerifications, imported.executionVerifications, (item) => item.verificationId);
  const mergedDispositions = mergeKeyed(current.executionClaimDispositions, imported.executionClaimDispositions, (item) => item.dispositionId);
  const mergedModelInvocations = mergeKeyedBounded(current.modelInvocations, imported.modelInvocations, (item) => item.invocationId, MAX_MODEL_INVOCATIONS);
  const mergedTaskBenchmarkReceipts = mergeKeyedBounded(current.taskBenchmarkReceipts, imported.taskBenchmarkReceipts, (item) => item.receiptId, MAX_TASK_BENCHMARK_RECEIPTS);
  const mergedTrace = mergeKeyed(current.taskTrace, imported.taskTrace, (item) => item.eventId);
  const mergedMemories = mergeKeyed(current.memories, imported.memories, (item) => item.id);

  const allCheckpoints = mergeKeyed(current.agentCheckpoints, imported.agentCheckpoints, (item) =>
    item.checkpointId || [item.agentId, item.taskId, item.executionRunId ?? "", item.stepId, item.phase, item.attempt].join(":"));
  const mergedCheckpoints = allCheckpoints.slice(0, MAX_CHECKPOINTS);
  const skippedCheckpoints = Math.max(0, allCheckpoints.length - mergedCheckpoints.length);

  const mergedState = {
    ...current,
    tasks,
    taskTrace: mergedTrace,
    memories: mergedMemories,
    agentMemories,
    agentCheckpoints: mergedCheckpoints,
    agentWorkspaces: workspaces.rows,
    executionToolInvocations: mergedToolInvocations,
    executionVerifications: mergedVerifications,
    executionClaimDispositions: mergedDispositions,
    modelInvocations: mergedModelInvocations.rows,
    taskBenchmarkReceipts: mergedTaskBenchmarkReceipts.rows,
  };

  return {
    state: mergedState,
    counts: {
      importedTasks: addedTasks,
      importedTaskTraceEvents: Math.max(0, mergedTrace.length - (Array.isArray(current.taskTrace) ? current.taskTrace.length : 0)),
      importedEvidenceMemories: Math.max(0, mergedMemories.length - (Array.isArray(current.memories) ? current.memories.length : 0)),
      importedPrivateMemories: addedPrivateMemories,
      skippedPrivateMemoriesForCapacity: skippedPrivateMemories,
      importedCheckpoints: Math.max(0, mergedState.agentCheckpoints.length - (Array.isArray(current.agentCheckpoints) ? current.agentCheckpoints.length : 0)),
      skippedCheckpointsForCapacity: skippedCheckpoints,
      importedWorkspaceArtifacts: workspaces.addedArtifacts,
      skippedWorkspacesForCapacity: workspaces.skippedWorkspaces,
      skippedWorkspaceArtifactsForCapacity: workspaces.skippedArtifacts,
      importedToolInvocations: Math.max(0, mergedToolInvocations.length - (Array.isArray(current.executionToolInvocations) ? current.executionToolInvocations.length : 0)),
      importedRiskVerifications: Math.max(0, mergedVerifications.length - (Array.isArray(current.executionVerifications) ? current.executionVerifications.length : 0)),
      importedOwnerDispositions: Math.max(0, mergedDispositions.length - (Array.isArray(current.executionClaimDispositions) ? current.executionClaimDispositions.length : 0)),
      importedModelInvocations: mergedModelInvocations.added,
      skippedModelInvocationsForCapacity: mergedModelInvocations.skipped,
      importedTaskBenchmarkReceipts: mergedTaskBenchmarkReceipts.added,
      skippedTaskBenchmarkReceiptsForCapacity: mergedTaskBenchmarkReceipts.skipped,
      interruptedTasks: importedRunningTaskIds.size,
      preservedExistingTaskCount: Math.max(0, imported.tasks.length - addedTasks),
    },
  };
}

function bytesToBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function base64ToBytes(value, field) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error(field + " is not valid base64 data.");
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function deriveBackupKey(passphrase, salt, cryptoProvider) {
  if (typeof passphrase !== "string" || passphrase.length < 12 || passphrase.length > 256) {
    throw new Error("Use a recovery passphrase of at least 12 characters.");
  }
  const material = await cryptoProvider.subtle.importKey(
    "raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"],
  );
  return cryptoProvider.subtle.deriveKey({
    name: "PBKDF2", salt, iterations: KDF_ITERATIONS, hash: "SHA-256",
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptEntityCoreRecoverySnapshot(inputSnapshot, passphrase, cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("Web Crypto is unavailable; Entity Core recovery export is disabled.");
  }
  const snapshot = validateEntityCoreRecoverySnapshot(inputSnapshot, inputSnapshot?.accountId);
  const plaintext = encoder.encode(JSON.stringify(snapshot));
  if (plaintext.byteLength > MAX_BACKUP_BYTES) throw new Error("Entity Core recovery backup exceeds the 20 MB limit.");
  const salt = cryptoProvider.getRandomValues(new Uint8Array(16));
  const iv = cryptoProvider.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(passphrase, salt, cryptoProvider);
  const ciphertext = new Uint8Array(await cryptoProvider.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: encoder.encode(AAD), tagLength: 128,
  }, key, plaintext));
  const envelope = {
    format: FORMAT,
    version: VERSION,
    encryption: {
      algorithm: "AES-256-GCM",
      kdf: "PBKDF2-SHA-256",
      iterations: KDF_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
    },
    ciphertext: bytesToBase64(ciphertext),
  };
  return JSON.stringify(envelope);
}

export async function decryptEntityCoreRecoverySnapshot(input, passphrase, expectedAccountId, cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider?.subtle) throw new Error("Web Crypto is unavailable; Entity Core recovery import is disabled.");
  const accountId = requireAccountId(expectedAccountId);
  let envelope;
  try {
    const text = typeof input === "string" ? input : decoder.decode(input);
    if (encoder.encode(text).byteLength > MAX_ENVELOPE_BYTES) throw new Error("Encrypted backup file exceeds the supported 20 MB payload limit.");
    envelope = JSON.parse(text);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "Backup file is not valid UTF-8 JSON.");
  }
  requireObject(envelope, "Encrypted backup");
  const encryption = requireObject(envelope.encryption, "Backup encryption settings");
  if (envelope.format !== FORMAT || envelope.version !== VERSION
    || encryption.algorithm !== "AES-256-GCM" || encryption.kdf !== "PBKDF2-SHA-256"
    || encryption.iterations !== KDF_ITERATIONS) {
    throw new Error("This is not a supported encrypted DarkFinMo Entity Core backup.");
  }
  const salt = base64ToBytes(encryption.salt, "Backup salt");
  const iv = base64ToBytes(encryption.iv, "Backup nonce");
  const ciphertext = base64ToBytes(envelope.ciphertext, "Backup ciphertext");
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 17 || ciphertext.length > MAX_BACKUP_BYTES + 16) {
    throw new Error("Encrypted backup metadata or size is invalid.");
  }
  const key = await deriveBackupKey(passphrase, salt, cryptoProvider);
  let plaintext;
  try {
    plaintext = await cryptoProvider.subtle.decrypt({
      name: "AES-GCM", iv, additionalData: encoder.encode(AAD), tagLength: 128,
    }, key, ciphertext);
  } catch {
    throw new Error("Backup could not be decrypted. Check the passphrase and file integrity.");
  }
  let snapshot;
  try {
    snapshot = JSON.parse(decoder.decode(plaintext));
  } catch {
    throw new Error("The decrypted backup payload is not valid UTF-8 JSON.");
  }
  return validateEntityCoreRecoverySnapshot(snapshot, accountId);
}

function stableRecoveryValue(value) {
  if (Array.isArray(value)) return "[" + value.map(stableRecoveryValue).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ":" + stableRecoveryValue(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function recoveryIdentityMatches(existing, incoming, keyOf, valueOf = (item) => item) {
  const byKey = new Map();
  for (const item of Array.isArray(existing) ? existing : []) {
    const key = keyOf(item);
    if (key !== null && key !== undefined && !byKey.has(key)) byKey.set(key, item);
  }
  let matches = 0;
  let conflicts = 0;
  for (const item of incoming) {
    const key = keyOf(item);
    if (key === null || key === undefined || !byKey.has(key)) continue;
    matches += 1;
    if (stableRecoveryValue(valueOf(byKey.get(key))) !== stableRecoveryValue(valueOf(item))) {
      conflicts += 1;
    }
  }
  return { matches, conflicts };
}

export function summarizeEntityCoreRecoveryMerge(currentState, inputSnapshot, importedAt = new Date().toISOString()) {
  requireTimestamp(importedAt, "Recovery import time");
  const accountId = requireAccountId(inputSnapshot?.accountId);
  const snapshot = validateEntityCoreRecoverySnapshot(inputSnapshot, accountId);
  const current = currentState && typeof currentState === "object" && !Array.isArray(currentState)
    ? currentState : {};
  const imported = snapshot.state;
  const projected = mergeEntityCoreRecoverySnapshot(current, snapshot, importedAt);
  const identityMatches = {};
  const contentConflicts = {};
  const add = (name, result) => {
    identityMatches[name] = result.matches;
    contentConflicts[name] = result.conflicts;
  };

  add("tasks", recoveryIdentityMatches(
    current.tasks,
    imported.tasks.map((item) => markInterruptedTask(item, importedAt)),
    (item) => item.taskId,
  ));
  add("traceEvents", recoveryIdentityMatches(
    current.taskTrace, imported.taskTrace, (item) => item.eventId,
  ));
  add("evidenceMemories", recoveryIdentityMatches(
    current.memories, imported.memories, (item) => item.id,
  ));

  const existingPrivate = [];
  const incomingPrivate = [];
  for (const [agentId, rows] of Object.entries(current.agentMemories ?? {})) {
    if (Array.isArray(rows)) for (const row of rows) existingPrivate.push({ agentId, row });
  }
  for (const [agentId, rows] of Object.entries(imported.agentMemories ?? {})) {
    if (Array.isArray(rows)) for (const row of rows) incomingPrivate.push({ agentId, row });
  }
  add("privateMemories", recoveryIdentityMatches(
    existingPrivate,
    incomingPrivate,
    (item) => item.agentId + ":" + item.row.id,
    (item) => item.row,
  ));

  const checkpointKey = (item) => item.checkpointId
    || [item.agentId, item.taskId, item.executionRunId ?? "", item.stepId, item.phase, item.attempt].join(":");
  add("checkpoints", recoveryIdentityMatches(
    current.agentCheckpoints, imported.agentCheckpoints, checkpointKey,
  ));

  const existingWorkspaces = Array.isArray(current.agentWorkspaces) ? current.agentWorkspaces : [];
  const incomingWorkspaces = Array.isArray(imported.agentWorkspaces) ? imported.agentWorkspaces : [];
  add("workspaces", recoveryIdentityMatches(
    existingWorkspaces,
    incomingWorkspaces,
    (item) => item.agentId + ":" + item.taskId,
    (item) => ({ traceId: item.traceId }),
  ));
  const flattenArtifacts = (rows) => rows.flatMap((workspace) =>
    (Array.isArray(workspace.artifacts) ? workspace.artifacts : []).map((artifact) => ({
      agentId: workspace.agentId,
      taskId: workspace.taskId,
      artifact,
    })));
  add("workspaceArtifacts", recoveryIdentityMatches(
    flattenArtifacts(existingWorkspaces),
    flattenArtifacts(incomingWorkspaces),
    (item) => item.agentId + ":" + item.taskId + ":" + item.artifact.id,
    (item) => item.artifact,
  ));

  add("toolInvocations", recoveryIdentityMatches(
    current.executionToolInvocations,
    imported.executionToolInvocations.map((item) =>
      item.status === "started" && imported.tasks.some((task) => task.taskId === item.taskId && task.status === "running")
        ? { ...item, status: "interrupted", endedAtUtc: importedAt }
        : item),
    (item) => item.invocationId,
  ));
  add("riskVerifications", recoveryIdentityMatches(
    current.executionVerifications, imported.executionVerifications, (item) => item.verificationId,
  ));
  add("ownerDispositions", recoveryIdentityMatches(
    current.executionClaimDispositions, imported.executionClaimDispositions, (item) => item.dispositionId,
  ));
  add("modelInvocations", recoveryIdentityMatches(
    current.modelInvocations, imported.modelInvocations, (item) => item.invocationId,
  ));
  add("quantReceipts", recoveryIdentityMatches(
    current.taskBenchmarkReceipts, imported.taskBenchmarkReceipts, (item) => item.receiptId,
  ));

  const totalIdentityMatches = Object.values(identityMatches).reduce((sum, value) => sum + value, 0);
  const totalContentConflicts = Object.values(contentConflicts).reduce((sum, value) => sum + value, 0);
  return {
    counts: projected.counts,
    identityMatches,
    contentConflicts,
    totalIdentityMatches,
    totalContentConflicts,
  };
}

export function summarizeEntityCoreRecoverySnapshot(snapshot) {
  const accountId = requireAccountId(snapshot?.accountId);
  const valid = validateEntityCoreRecoverySnapshot(snapshot, accountId);
  const state = valid.state;
  return {
    createdAt: valid.createdAt,
    taskCount: state.tasks.length,
    evidenceMemoryCount: state.memories.length,
    privateMemoryCount: Object.values(state.agentMemories).reduce((total, rows) => total + rows.length, 0),
    checkpointCount: state.agentCheckpoints.length,
    workspaceCount: state.agentWorkspaces.length,
    toolInvocationCount: state.executionToolInvocations.length,
    riskVerificationCount: state.executionVerifications.length,
    ownerDispositionCount: state.executionClaimDispositions.length,
    modelInvocationCount: state.modelInvocations.length,
    taskBenchmarkReceiptCount: state.taskBenchmarkReceipts.length,
    interruptedTaskCount: state.tasks.filter((task) => task.status === "running").length,
  };
}

export const ENTITY_CORE_RECOVERY_LIMITS = Object.freeze({
  maxBackupBytes: MAX_BACKUP_BYTES,
  kdfIterations: KDF_ITERATIONS,
});
