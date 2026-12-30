import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createEntityCoreRecoverySnapshot,
  decryptEntityCoreRecoverySnapshot,
  encryptEntityCoreRecoverySnapshot,
  mergeEntityCoreRecoverySnapshot,
  summarizeEntityCoreRecoveryMerge,
  summarizeEntityCoreRecoverySnapshot,
  validateEntityCoreRecoverySnapshot,
} from "../src/entity-core-recovery.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-12-12T01:00:00.000Z";

function task(taskId, accountId, status = "completed", evidenceMemoryIds = []) {
  return {
    taskId,
    traceId: "trace-" + taskId,
    query: "Review the issuer's latest public results.",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    status,
    summary: "A bounded test task.",
    evidenceMemoryIds,
    createdAt: "2026-12-11T09:00:00.000Z",
    updatedAt: "2026-12-11T09:30:00.000Z",
    completedAt: status === "completed" ? "2026-12-11T09:30:00.000Z" : null,
    canonicalAccountId: accountId,
    canonicalTaskId: "canonical-" + taskId,
    canonicalCreateIdempotencyKey: "create-" + taskId,
    executionSessionId: status === "running" ? "session-" + taskId : null,
    executionHeartbeatAt: status === "running" ? "2026-12-11T09:29:00.000Z" : null,
    canonicalPendingEvents: status === "running" ? [{ eventId: "pending-" + taskId }] : [],
    canonicalPendingCheckpoints: status === "running" ? [{ checkpointId: "pending-cp-" + taskId }] : [],
  };
}

function sourceMemory(id, content = "Reported revenue increased year over year.") {
  return {
    id,
    kind: "research",
    title: "Issuer public results",
    content,
    source: "issuer.example",
    sourceUrl: "https://issuer.example/results",
    confidence: 0.8,
    verification: "unverified-source",
    recordedAt: "2026-12-11T09:10:00.000Z",
  };
}


function modelInvocation({
  invocationId,
  agentId = "quant-strategist",
  accountId = OWNER,
  taskId = "task-owned-a",
  executionRunId = "run-task-owned-a",
  modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC",
  outputHash = "sha256:" + "b".repeat(64),
  modelDigest = "sha256:" + "d".repeat(64),
  identityStatus = "verified",
} = {}) {
  return {
    invocationId,
    agentId,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId,
    executionLocation: "browser",
    modelIdentityStatus: identityStatus,
    modelArtifactIdentity: identityStatus === "verified" ? {
      attestationVersion: 1,
      modelDigest,
      modelRepository: "huggingface.co/mlc-ai/" + modelId,
      modelRevision: "a".repeat(40),
      webLlmPackageVersion: "0.2.89",
      modelLibraryRepositoryRevision: "b".repeat(40),
      modelLibrarySha256: "c".repeat(64),
    } : null,
    taskId,
    stepId: agentId === "risk-auditor" ? "quant-risk-review" : "quant-benchmark",
    executionRunId,
    accountId,
    promptTemplateId: "entity-core.quant.synthetic.prompt.v1",
    promptHash: "sha256:" + "a".repeat(64),
    inputContractId: "entity-core.quant.synthetic.input.v1",
    outputContractId: "entity-core.quant.synthetic.output.v1",
    status: "succeeded",
    outputHash,
    durationMs: 42,
    usage: { promptTokens: 100, generatedTokens: 50 },
    safetyDisposition: "permitted",
    recordedAt: NOW,
  };
}

function qualifiedQuantReceipt(invocations) {
  const taskId = "task-owned-a";
  const runId = "run-task-owned-a";
  const suiteId = "entity-core.quant-strategist.finance-news.standard";
  const modelName = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const modelDigest = "sha256:" + "d".repeat(64);
  const artifactHash = "sha256:" + "e".repeat(64);
  const caseResults = invocations.slice(0, 5).map((item, index) => ({
    caseId: ["percentage-change", "compound-growth", "loan-amortization", "short-risk-reward", "scenario-sensitivity"][index],
    modelInvocation: {
      invocationId: item.invocationId,
      outputHash: item.outputHash,
      modelDigest: item.modelArtifactIdentity?.modelDigest ?? "sha256:" + "d".repeat(64),
    },
  }));
  const artifact = {
    sourceRuntime: "entity-core",
    agentId: "quant-strategist",
    capabilityId: "finance-news.direct-research",
    workUnitType: "entity-core-finance-news-quant",
    taskProfileId: "entity-core-capability:finance-news.direct-research",
    complexity: "standard",
    taskPurpose: "model_task_benchmark",
    executionScope: "local_model_structured_response_only",
    toolExecutionPerformed: false,
    liveSourcesRetrieved: false,
    suiteId,
    suiteVersion: 1,
    modelName,
    modelDigest,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    syntheticDataOnly: true,
    taskId,
    traceId: "trace-task-owned-a",
    executionRunId: runId,
    accountId: OWNER,
    caseResults,
    modelPassed: true,
    recordedAt: NOW,
  };
  const riskReview = {
    status: "passed",
    passed: true,
    reviewerAgentId: "risk-auditor",
    sourceRuntime: "entity-core",
    reviewScope: "model_task_benchmark_artifact_integrity",
    targetTaskId: taskId,
    targetRunId: runId,
    targetArtifactHash: artifactHash,
    accountId: OWNER,
    checksTotal: 12,
    checksPassed: 12,
    verificationId: "risk-verification-task-owned-a",
    reviewerTaskId: taskId,
    reviewerRunId: runId,
    reviewerInvocationId: invocations[5].invocationId,
    reviewerOutputHash: invocations[5].outputHash,
    reviewerModelDigest: invocations[5].modelArtifactIdentity?.modelDigest ?? "sha256:" + "d".repeat(64),
    reviewedAt: NOW,
  };
  return {
    receiptId: taskId + ":" + runId + ":" + suiteId,
    accountId: OWNER,
    suiteId,
    suiteVersion: 1,
    sourceRuntime: "entity-core",
    agentId: "quant-strategist",
    taskType: null,
    capabilityId: "finance-news.direct-research",
    workUnitType: "entity-core-finance-news-quant",
    taskProfileId: "entity-core-capability:finance-news.direct-research",
    complexity: "standard",
    modelName,
    modelDigest,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    syntheticDataOnly: true,
    modelPassed: true,
    benchmarkTaskId: taskId,
    benchmarkRunId: runId,
    verificationId: "risk-verification-task-owned-a",
    recordedAt: NOW,
    reviewedAt: NOW,
    artifactHash,
    artifact,
    riskReview,
    status: "qualified",
    qualified: true,
    checksPassed: 5,
    checksTotal: 5,
  };
}

function fixtureState() {
  return {
    schemaVersion: 1,
    entityId: "darkfinmo-autonomous-entity",
    status: "paused",
    cycleCount: 17,
    goals: [{ id: "global-goal" }],
    tasks: [
      task("task-owned-a", OWNER, "running", ["evidence-a"]),
      task("task-other", OTHER, "completed", ["evidence-other"]),
      { ...task("task-unscoped", OWNER), canonicalAccountId: null },
    ],
    taskTrace: [
      { eventId: "trace-event-a", taskId: "task-owned-a", traceId: "trace-task-owned-a", occurredAt: NOW },
      { eventId: "trace-event-other", taskId: "task-other", traceId: "trace-task-other", occurredAt: NOW },
    ],
    memories: [sourceMemory("evidence-a"), sourceMemory("evidence-other", "Other account's source text.")],
    agentMemories: {
      "data-scout": [
        { ...sourceMemory("private-owned", "Owner research notes."), evidenceRefs: ["evidence-a"], accountId: OWNER },
        { ...sourceMemory("private-other", "Other account's private notes."), evidenceRefs: [], accountId: OTHER },
        { ...sourceMemory("private-legacy", "Legacy unscoped notes."), evidenceRefs: [] },
      ],
    },
    agentCheckpoints: [
      { checkpointId: "checkpoint-a", agentId: "data-scout", taskId: "task-owned-a", traceId: "trace-task-owned-a", stepId: "research", phase: "started", attempt: 1, recordedAt: NOW, state: { cursor: 2 } },
      { checkpointId: "checkpoint-other", agentId: "data-scout", taskId: "task-other", traceId: "trace-task-other", stepId: "research", phase: "completed", attempt: 1, recordedAt: NOW, state: {} },
    ],
    agentWorkspaces: [
      { agentId: "data-scout", taskId: "task-owned-a", traceId: "trace-task-owned-a", updatedAt: NOW,
        artifacts: [{ id: "artifact-a", stepId: "research", title: "Source list", content: "Issuer filing page", evidenceRefs: ["evidence-a"], recordedAt: NOW }] },
      { agentId: "data-scout", taskId: "task-other", traceId: "trace-task-other", updatedAt: NOW, artifacts: [] },
    ],
    executionToolInvocations: [
      { invocationId: "tool-a", taskId: "task-owned-a", traceId: "trace-task-owned-a", executionRunId: "run-a", stepId: "research", agentId: "data-scout", toolId: "public-search", capabilityId: "finance-news.direct-research", accountId: OWNER, permissionKeys: ["entity.research.read"], inputHash: "sha256:in", outputHash: "sha256:out", status: "started", startedAtUtc: NOW },
      { invocationId: "tool-other", taskId: "task-other", traceId: "trace-task-other", executionRunId: "run-other", stepId: "research", agentId: "data-scout", toolId: "public-search", capabilityId: "finance-news.direct-research", accountId: OTHER, permissionKeys: [], inputHash: "sha256:in", status: "succeeded", startedAtUtc: NOW },
    ],
    executionVerifications: [
      { verificationId: "risk-a", taskId: "task-owned-a", traceId: "trace-task-owned-a", executionRunId: "run-a", reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout", reviewedStepId: "research", accountId: OWNER, reviewScope: "source-provenance", verificationStatus: "passed", reviewedOutputHash: "sha256:reviewed", reviewOutputHash: "sha256:review", claimsIndependentlyVerified: false, evidenceRefs: ["evidence-a"], recordedAtUtc: NOW },
      { verificationId: "risk-other", taskId: "task-other", traceId: "trace-task-other", executionRunId: "run-other", reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout", reviewedStepId: "research", accountId: OTHER, reviewScope: "source-provenance", verificationStatus: "passed", reviewedOutputHash: "sha256:reviewed", reviewOutputHash: "sha256:review", claimsIndependentlyVerified: false, evidenceRefs: [], recordedAtUtc: NOW },
    ],
    executionClaimDispositions: [
      { dispositionId: "disposition-a", accountId: OWNER, taskId: "task-owned-a", traceId: "trace-task-owned-a", sources: [{ memoryId: "evidence-a" }] },
      { dispositionId: "disposition-other", accountId: OTHER, taskId: "task-other", traceId: "trace-task-other", sources: [] },
    ],
  };
}

test("recovery snapshot exports only exact-account tasks and linked employee records", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  assert.deepEqual(snapshot.state.tasks.map((item) => item.taskId), ["task-owned-a"]);
  assert.deepEqual(snapshot.state.memories.map((item) => item.id), ["evidence-a"]);
  assert.deepEqual(snapshot.state.agentMemories["data-scout"].map((item) => item.id), ["private-owned"]);
  assert.deepEqual(snapshot.state.agentCheckpoints.map((item) => item.checkpointId), ["checkpoint-a"]);
  assert.deepEqual(snapshot.state.agentWorkspaces.map((item) => item.taskId), ["task-owned-a"]);
  assert.deepEqual(snapshot.state.executionToolInvocations.map((item) => item.invocationId), ["tool-a"]);
  assert.deepEqual(snapshot.state.executionVerifications.map((item) => item.verificationId), ["risk-a"]);
  assert.deepEqual(snapshot.state.executionClaimDispositions.map((item) => item.dispositionId), ["disposition-a"]);
  const serialized = JSON.stringify(snapshot);
  assert.doesNotMatch(serialized, /Other account's source text|Other account's private notes|Legacy unscoped notes/);
  assert.equal(summarizeEntityCoreRecoverySnapshot(snapshot).taskCount, 1);
});

test("AES-GCM recovery round-trip is account-bound and rejects a wrong passphrase", async () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  const encrypted = await encryptEntityCoreRecoverySnapshot(snapshot, "correct horse battery staple", webcrypto);
  assert.doesNotMatch(encrypted, /Owner research notes|issuer public results/);
  const restored = await decryptEntityCoreRecoverySnapshot(encrypted, "correct horse battery staple", OWNER, webcrypto);
  assert.equal(restored.accountId, OWNER);
  assert.equal(restored.state.tasks[0].taskId, "task-owned-a");
  await assert.rejects(
    decryptEntityCoreRecoverySnapshot(encrypted, "incorrect passphrase value", OWNER, webcrypto),
    /could not be decrypted/,
  );
  await assert.rejects(
    decryptEntityCoreRecoverySnapshot(encrypted, "correct horse battery staple", OTHER, webcrypto),
    /currently signed-in account/,
  );
});

test("authenticated ciphertext tampering is rejected", async () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  const envelope = JSON.parse(await encryptEntityCoreRecoverySnapshot(snapshot, "backup passphrase 2026", webcrypto));
  const bytes = envelope.ciphertext.split("");
  const index = Math.min(20, bytes.length - 3);
  bytes[index] = bytes[index] === "A" ? "B" : "A";
  envelope.ciphertext = bytes.join("");
  await assert.rejects(
    decryptEntityCoreRecoverySnapshot(JSON.stringify(envelope), "backup passphrase 2026", OWNER, webcrypto),
    /could not be decrypted|not valid base64/,
  );
});

test("restore merges without overwriting existing owner or other-account records and never resumes a run", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  const current = {
    schemaVersion: 1,
    entityId: "darkfinmo-autonomous-entity",
    status: "paused",
    cycleCount: 99,
    goals: [{ id: "keep-global-goal" }],
    tasks: [
      { ...task("task-owned-a", OWNER, "completed"), summary: "Current browser version wins." },
      task("task-other-current", OTHER, "completed"),
    ],
    taskTrace: [{ eventId: "existing-trace-event", taskId: "task-owned-a", traceId: "trace-task-owned-a", occurredAt: NOW }],
    memories: [sourceMemory("evidence-current", "Do not remove local evidence.")],
    agentMemories: { "data-scout": [{ ...sourceMemory("private-current", "Current private note."), evidenceRefs: [], accountId: OWNER }] },
    agentCheckpoints: [],
    agentWorkspaces: [],
    executionToolInvocations: [],
    executionVerifications: [],
    executionClaimDispositions: [],
  };
  const imported = {
    ...snapshot,
    state: {
      ...snapshot.state,
      tasks: [task("task-owned-b", OWNER, "running", ["evidence-b"])],
      taskTrace: [{ eventId: "trace-event-b", taskId: "task-owned-b", traceId: "trace-task-owned-b", occurredAt: NOW }],
      memories: [sourceMemory("evidence-b")],
      agentMemories: { "risk-auditor": [{ ...sourceMemory("private-b", "Imported Risk notes."), evidenceRefs: [], accountId: OWNER }] },
      agentCheckpoints: [{ checkpointId: "checkpoint-b", agentId: "risk-auditor", taskId: "task-owned-b", traceId: "trace-task-owned-b", stepId: "review", phase: "started", attempt: 1, recordedAt: NOW, state: {} }],
      agentWorkspaces: [{ agentId: "risk-auditor", taskId: "task-owned-b", traceId: "trace-task-owned-b", updatedAt: NOW, artifacts: [{ id: "artifact-b", stepId: "review", title: "Review notes", content: "Imported notes", evidenceRefs: [], recordedAt: NOW }] }],
      executionToolInvocations: [{ invocationId: "tool-b", taskId: "task-owned-b", traceId: "trace-task-owned-b", executionRunId: "run-b", stepId: "review", agentId: "risk-auditor", toolId: "review", capabilityId: "finance-news.direct-research", accountId: OWNER, permissionKeys: [], inputHash: "sha256:input", status: "started", startedAtUtc: NOW }],
      executionVerifications: [],
      executionClaimDispositions: [],
    },
  };
  const merged = mergeEntityCoreRecoverySnapshot(current, imported, NOW);
  assert.equal(merged.state.status, "paused");
  assert.equal(merged.state.cycleCount, 99);
  assert.deepEqual(merged.state.goals, [{ id: "keep-global-goal" }]);
  assert.equal(merged.state.tasks.find((item) => item.taskId === "task-owned-a").summary, "Current browser version wins.");
  assert.equal(merged.state.tasks.find((item) => item.taskId === "task-owned-b").status, "interrupted");
  assert.equal(merged.state.tasks.find((item) => item.taskId === "task-owned-b").executionSessionId, null);
  assert.deepEqual(merged.state.tasks.find((item) => item.taskId === "task-owned-b").canonicalPendingEvents, []);
  assert.ok(merged.state.tasks.some((item) => item.taskId === "task-other-current" && item.canonicalAccountId === OTHER));
  assert.ok(merged.state.memories.some((item) => item.id === "evidence-current"));
  assert.ok(merged.state.memories.some((item) => item.id === "evidence-b"));
  assert.ok(merged.state.agentMemories["data-scout"].some((item) => item.id === "private-current"));
  assert.ok(merged.state.agentMemories["risk-auditor"].some((item) => item.id === "private-b"));
  assert.equal(merged.state.agentWorkspaces[0].artifacts[0].id, "artifact-b");
  assert.equal(merged.state.executionToolInvocations[0].status, "interrupted");
  assert.equal(merged.state.executionToolInvocations[0].endedAtUtc, NOW);
  assert.equal(merged.counts.interruptedTasks, 1);
  assert.equal(merged.counts.preservedExistingTaskCount, 0);
});

test("recovery merge preview reports identity overlaps and content conflicts without mutating either input", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  snapshot.state.tasks.push(task("task-owned-new", OWNER, "completed", []));
  const importedTask = snapshot.state.tasks.find((item) => item.taskId === "task-owned-a");
  const importedMemory = snapshot.state.memories.find((item) => item.id === "evidence-a");
  const importedPrivate = snapshot.state.agentMemories["data-scout"][0];
  const importedCheckpoint = snapshot.state.agentCheckpoints[0];
  const importedWorkspace = snapshot.state.agentWorkspaces[0];
  const importedTool = snapshot.state.executionToolInvocations[0];
  const current = {
    ...fixtureState(),
    tasks: [{ ...importedTask, summary: "Destination copy must win." }],
    taskTrace: [{ ...snapshot.state.taskTrace[0], occurredAt: "2026-12-11T10:00:00.000Z" }],
    memories: [{ ...importedMemory, content: "Destination evidence copy must win." }],
    agentMemories: {
      "data-scout": [{ ...importedPrivate, content: "Destination private memory must win." }],
    },
    agentCheckpoints: [{ ...importedCheckpoint, state: { destination: true } }],
    agentWorkspaces: [{
      ...importedWorkspace,
      artifacts: [{ ...importedWorkspace.artifacts[0], content: "Destination artifact must win." }],
    }],
    executionToolInvocations: [{ ...importedTool, status: "succeeded", endedAtUtc: NOW }],
  };
  const currentBefore = structuredClone(current);
  const snapshotBefore = structuredClone(snapshot);

  const preview = summarizeEntityCoreRecoveryMerge(current, snapshot, NOW);

  assert.equal(preview.counts.importedTasks, 1);
  assert.equal(preview.identityMatches.tasks, 1);
  assert.equal(preview.contentConflicts.tasks, 1);
  assert.equal(preview.identityMatches.traceEvents, 1);
  assert.equal(preview.contentConflicts.traceEvents, 1);
  assert.equal(preview.identityMatches.evidenceMemories, 1);
  assert.equal(preview.contentConflicts.evidenceMemories, 1);
  assert.equal(preview.identityMatches.privateMemories, 1);
  assert.equal(preview.contentConflicts.privateMemories, 1);
  assert.equal(preview.identityMatches.checkpoints, 1);
  assert.equal(preview.contentConflicts.checkpoints, 1);
  assert.equal(preview.identityMatches.workspaces, 1);
  assert.equal(preview.contentConflicts.workspaces, 0);
  assert.equal(preview.identityMatches.workspaceArtifacts, 1);
  assert.equal(preview.contentConflicts.workspaceArtifacts, 1);
  assert.equal(preview.identityMatches.toolInvocations, 1);
  assert.equal(preview.contentConflicts.toolInvocations, 1);
  assert.ok(preview.totalIdentityMatches >= 7);
  assert.ok(preview.totalContentConflicts >= 6);
  assert.deepEqual(current, currentBefore, "Preview must never mutate destination data.");
  assert.deepEqual(snapshot, snapshotBefore, "Preview must never mutate encrypted-backup contents.");
});

test("recovery merge preview reports capacity skips using the same merge rules as restore", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  const existingPrivate = Array.from({ length: 80 }, (_, index) => ({
    ...sourceMemory("local-private-" + index),
    evidenceRefs: [],
    accountId: OWNER,
  }));
  const current = {
    ...fixtureState(),
    tasks: [],
    agentMemories: { "data-scout": existingPrivate },
  };
  const preview = summarizeEntityCoreRecoveryMerge(current, snapshot, NOW);
  assert.equal(preview.counts.importedTasks, 2);
  assert.equal(preview.counts.skippedPrivateMemoriesForCapacity, 1);
  assert.equal(preview.counts.importedPrivateMemories, 0);
  assert.equal(preview.totalIdentityMatches, 0);
  assert.equal(preview.totalContentConflicts, 0);
});

test("backup validation rejects cross-account task injection and malformed owner identifiers", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  const crossAccount = structuredClone(snapshot);
  crossAccount.state.tasks[0].canonicalAccountId = OTHER;
  assert.throws(() => validateEntityCoreRecoverySnapshot(crossAccount, OWNER), /belongs to another account/);
  assert.throws(() => createEntityCoreRecoverySnapshot(fixtureState(), "not-an-account"), /signed-in account UUID/);
});


test("recovery merge never evicts existing bounded private memory, checkpoint or workspace data", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  const extraTask = task("task-owned-b", OWNER);
  snapshot.state.tasks.push(extraTask);
  snapshot.state.agentWorkspaces.push({
    agentId: "risk-auditor",
    taskId: extraTask.taskId,
    traceId: extraTask.traceId,
    updatedAt: NOW,
    artifacts: [{ id: "artifact-new-workspace", stepId: "review", title: "New review", content: "New review artifact", evidenceRefs: [], recordedAt: NOW }],
  });
  const existingPrivate = Array.from({ length: 80 }, (_, index) => ({
    ...sourceMemory("current-private-" + index, "Existing private item " + index),
    evidenceRefs: [],
    accountId: OWNER,
  }));
  const existingCheckpoints = Array.from({ length: 480 }, (_, index) => ({
    checkpointId: "current-checkpoint-" + index,
    agentId: "data-scout",
    taskId: "task-owned-a",
    traceId: "trace-task-owned-a",
    stepId: "existing-" + index,
    phase: "completed",
    attempt: 1,
    recordedAt: NOW,
    state: {},
  }));
  const existingWorkspaces = Array.from({ length: 60 }, (_, index) => ({
    agentId: index === 0 ? "data-scout" : "risk-auditor",
    taskId: index === 0 ? "task-owned-a" : "existing-task-" + index,
    traceId: index === 0 ? "trace-task-owned-a" : "trace-existing-" + index,
    updatedAt: NOW,
    artifacts: index === 0
      ? Array.from({ length: 80 }, (_, artifactIndex) => ({
          id: "current-artifact-" + artifactIndex,
          stepId: "existing",
          title: "Existing artifact " + artifactIndex,
          content: "Existing content",
          evidenceRefs: [],
          recordedAt: NOW,
        }))
      : [],
  }));
  const current = {
    tasks: [],
    taskTrace: [],
    memories: [],
    agentMemories: { "data-scout": existingPrivate },
    agentCheckpoints: existingCheckpoints,
    agentWorkspaces: existingWorkspaces,
    executionToolInvocations: [],
    executionVerifications: [],
    executionClaimDispositions: [],
  };
  const merged = mergeEntityCoreRecoverySnapshot(current, snapshot, NOW);
  assert.equal(merged.state.agentMemories["data-scout"].length, 80);
  assert.equal(merged.state.agentMemories["data-scout"][0].id, "current-private-0");
  assert.equal(merged.counts.importedPrivateMemories, 0);
  assert.equal(merged.counts.skippedPrivateMemoriesForCapacity, 1);
  assert.equal(merged.state.agentCheckpoints.length, 480);
  assert.equal(merged.state.agentCheckpoints[0].checkpointId, "current-checkpoint-0");
  assert.equal(merged.counts.importedCheckpoints, 0);
  assert.equal(merged.counts.skippedCheckpointsForCapacity, 1);
  assert.equal(merged.state.agentWorkspaces.length, 60);
  assert.equal(merged.state.agentWorkspaces[0].artifacts[0].id, "current-artifact-0");
  assert.equal(merged.counts.importedWorkspaceArtifacts, 0);
  assert.equal(merged.counts.skippedWorkspacesForCapacity, 1);
  assert.equal(merged.counts.skippedWorkspaceArtifactsForCapacity, 2);
});

test("recovery rejects task-scoped artifacts with a mismatched trace identity", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  const invalidCheckpoint = structuredClone(snapshot);
  invalidCheckpoint.state.agentCheckpoints[0].traceId = "trace-for-another-task";
  assert.throws(() => validateEntityCoreRecoverySnapshot(invalidCheckpoint, OWNER), /checkpoint is malformed or unlinked/);
  const invalidWorkspace = structuredClone(snapshot);
  invalidWorkspace.state.agentWorkspaces[0].traceId = "trace-for-another-task";
  assert.throws(() => validateEntityCoreRecoverySnapshot(invalidWorkspace, OWNER), /workspace is malformed or unlinked/);
  const invalidToolReceipt = structuredClone(snapshot);
  invalidToolReceipt.state.executionToolInvocations[0].traceId = "trace-for-another-task";
  assert.throws(() => validateEntityCoreRecoverySnapshot(invalidToolReceipt, OWNER), /unowned, unlinked or duplicated/);
});

test("recovery exports only account-owned Entity Core model invocations and Risk-qualified Quant receipts", () => {
  const state = fixtureState();
  state.tasks[0].executionRunId = "run-task-owned-a";
  const invocations = Array.from({ length: 5 }, (_, index) => modelInvocation({
    invocationId: "quant-invocation-" + (index + 1),
    outputHash: "sha256:" + String(index + 1).repeat(64),
  }));
  invocations.push(modelInvocation({
    invocationId: "risk-invocation-1",
    agentId: "risk-auditor",
    outputHash: "sha256:" + "f".repeat(64),
  }));
  const receipt = qualifiedQuantReceipt(invocations);
  const sidecars = {
    modelInvocations: [
      ...invocations,
      modelInvocation({ invocationId: "other-account", accountId: OTHER }),
      modelInvocation({ invocationId: "unscoped", accountId: null }),
      modelInvocation({ invocationId: "unlinked-task", taskId: "task-other" }),
    ],
    taskBenchmarkReceipts: [
      receipt,
      { ...receipt, receiptId: "other-owner", accountId: OTHER },
      { ...receipt, receiptId: "foreign-runtime", sourceRuntime: "browser-agent-os" },
      { ...receipt, receiptId: "unlinked-receipt", benchmarkTaskId: "task-other" },
    ],
  };
  const snapshot = createEntityCoreRecoverySnapshot(state, OWNER, NOW, sidecars);
  assert.deepEqual(snapshot.state.modelInvocations.map((item) => item.invocationId),
    invocations.map((item) => item.invocationId));
  assert.deepEqual(snapshot.state.taskBenchmarkReceipts.map((item) => item.receiptId), [receipt.receiptId]);
  assert.equal(summarizeEntityCoreRecoverySnapshot(snapshot).modelInvocationCount, 6);
  assert.equal(summarizeEntityCoreRecoverySnapshot(snapshot).taskBenchmarkReceiptCount, 1);
});

test("recovery sidecar validation rejects changed owner, task/run, cross-runtime and missing Quant lineage", () => {
  const state = fixtureState();
  state.tasks[0].executionRunId = "run-task-owned-a";
  const invocations = Array.from({ length: 5 }, (_, index) => modelInvocation({
    invocationId: "quant-validation-" + (index + 1),
    outputHash: "sha256:" + String(index + 1).repeat(64),
  }));
  invocations.push(modelInvocation({
    invocationId: "risk-validation",
    agentId: "risk-auditor",
    outputHash: "sha256:" + "f".repeat(64),
  }));
  const receipt = qualifiedQuantReceipt(invocations);
  const snapshot = createEntityCoreRecoverySnapshot(state, OWNER, NOW, {
    modelInvocations: invocations,
    taskBenchmarkReceipts: [receipt],
  });

  const wrongOwner = structuredClone(snapshot);
  wrongOwner.state.modelInvocations[0].accountId = OTHER;
  assert.throws(() => validateEntityCoreRecoverySnapshot(wrongOwner, OWNER), /model invocation is unowned/);

  const wrongRun = structuredClone(snapshot);
  wrongRun.state.modelInvocations[0].executionRunId = "different-run";
  assert.throws(() => validateEntityCoreRecoverySnapshot(wrongRun, OWNER), /model invocation is unowned/);

  const foreignReceipt = structuredClone(snapshot);
  foreignReceipt.state.taskBenchmarkReceipts[0].sourceRuntime = "browser-agent-os";
  assert.throws(() => validateEntityCoreRecoverySnapshot(foreignReceipt, OWNER), /Quant benchmark receipt is unowned/);

  const missingInvocation = structuredClone(snapshot);
  missingInvocation.state.modelInvocations = missingInvocation.state.modelInvocations
    .filter((item) => item.invocationId !== "risk-validation");
  assert.throws(() => validateEntityCoreRecoverySnapshot(missingInvocation, OWNER), /missing its exact owner-bound Risk model invocation/);
});

test("v1 recovery files without the new sidecar fields remain valid and merge preserves existing ledger rows", () => {
  const state = fixtureState();
  state.tasks[0].executionRunId = "run-task-owned-a";
  const invocations = Array.from({ length: 5 }, (_, index) => modelInvocation({
    invocationId: "quant-legacy-" + (index + 1),
    outputHash: "sha256:" + String(index + 1).repeat(64),
  }));
  invocations.push(modelInvocation({
    invocationId: "risk-legacy",
    agentId: "risk-auditor",
    outputHash: "sha256:" + "f".repeat(64),
  }));
  const receipt = qualifiedQuantReceipt(invocations);
  const snapshot = createEntityCoreRecoverySnapshot(state, OWNER, NOW, {
    modelInvocations: invocations,
    taskBenchmarkReceipts: [receipt],
  });
  const legacy = structuredClone(snapshot);
  delete legacy.state.modelInvocations;
  delete legacy.state.taskBenchmarkReceipts;
  const validatedLegacy = validateEntityCoreRecoverySnapshot(legacy, OWNER);
  assert.deepEqual(validatedLegacy.state.modelInvocations, []);
  assert.deepEqual(validatedLegacy.state.taskBenchmarkReceipts, []);

  const currentModel = { ...invocations[0], outputHash: "sha256:" + "c".repeat(64) };
  const currentReceipt = { ...receipt, reviewedAt: "2026-12-12T02:00:00.000Z" };
  const merged = mergeEntityCoreRecoverySnapshot({
    modelInvocations: [currentModel],
    taskBenchmarkReceipts: [currentReceipt],
  }, snapshot, NOW);
  assert.equal(merged.state.modelInvocations.length, 6);
  assert.equal(merged.state.modelInvocations.find((item) => item.invocationId === currentModel.invocationId).outputHash, currentModel.outputHash);
  assert.equal(merged.state.taskBenchmarkReceipts.length, 1);
  assert.equal(merged.state.taskBenchmarkReceipts[0].reviewedAt, currentReceipt.reviewedAt);
  assert.equal(merged.counts.importedModelInvocations, 5);
  assert.equal(merged.counts.importedTaskBenchmarkReceipts, 0);
});


test("recovery rejects a Quant/Risk receipt whose invocation was stored without verified model identity", () => {
  const state = fixtureState();
  state.tasks[0].executionRunId = "run-task-owned-a";
  const invocations = Array.from({ length: 5 }, (_, index) => modelInvocation({
    invocationId: "quant-unattested-" + (index + 1),
    outputHash: "sha256:" + String(index + 1).repeat(64),
  }));
  invocations.push(modelInvocation({
    invocationId: "risk-unattested",
    agentId: "risk-auditor",
    outputHash: "sha256:" + "f".repeat(64),
  }));
  invocations[2] = {
    ...invocations[2],
    modelIdentityStatus: "unattested",
    modelArtifactIdentity: null,
  };
  const receipt = qualifiedQuantReceipt(invocations);
  assert.throws(() => createEntityCoreRecoverySnapshot(state, OWNER, NOW, {
    modelInvocations: invocations,
    taskBenchmarkReceipts: [receipt],
  }), /missing its exact owner-bound Entity Core model invocation/);
});

test("recovery rejects a stored verified invocation with a different digest from its benchmark artifact", () => {
  const state = fixtureState();
  state.tasks[0].executionRunId = "run-task-owned-a";
  const invocations = Array.from({ length: 5 }, (_, index) => modelInvocation({
    invocationId: "quant-digest-mismatch-" + (index + 1),
    outputHash: "sha256:" + String(index + 1).repeat(64),
  }));
  invocations.push(modelInvocation({
    invocationId: "risk-digest-mismatch",
    agentId: "risk-auditor",
    outputHash: "sha256:" + "f".repeat(64),
  }));
  invocations[1] = {
    ...invocations[1],
    modelArtifactIdentity: {
      ...invocations[1].modelArtifactIdentity,
      modelDigest: "sha256:" + "0".repeat(64),
    },
  };
  const receipt = qualifiedQuantReceipt(invocations);
  assert.throws(() => createEntityCoreRecoverySnapshot(state, OWNER, NOW, {
    modelInvocations: invocations,
    taskBenchmarkReceipts: [receipt],
  }), /missing its exact owner-bound Entity Core model invocation/);
});

