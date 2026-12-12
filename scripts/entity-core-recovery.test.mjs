import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createEntityCoreRecoverySnapshot,
  decryptEntityCoreRecoverySnapshot,
  encryptEntityCoreRecoverySnapshot,
  mergeEntityCoreRecoverySnapshot,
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

test("backup validation rejects cross-account task injection and malformed owner identifiers", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), OWNER, NOW);
  const crossAccount = structuredClone(snapshot);
  crossAccount.state.tasks[0].canonicalAccountId = OTHER;
  assert.throws(() => validateEntityCoreRecoverySnapshot(crossAccount, OWNER), /belongs to another account/);
  assert.throws(() => createEntityCoreRecoverySnapshot(fixtureState(), "not-an-account"), /signed-in account UUID/);
});
