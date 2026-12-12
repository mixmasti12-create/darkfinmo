import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createInitialEntityState,
} from "../src/autonomous-entity-core.ts";
import {
  createEntityCoreRecoverySnapshot,
  decryptEntityCoreRecoverySnapshot,
  encryptEntityCoreRecoverySnapshot,
  restoreEntityCoreRecoverySnapshot,
  validateEntityCoreRecoverySnapshot,
} from "../src/entity-core-recovery-snapshot.mjs";

const ACCOUNT_A = "11111111-1111-4111-8111-111111111111";
const ACCOUNT_B = "22222222-2222-4222-8222-222222222222";
const TASK_A = "task-account-a";
const TASK_B = "task-account-b";
const CANONICAL_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOW = "2026-12-12T08:00:00.000Z";

function task(taskId, accountId, status = "running") {
  return {
    taskId,
    traceId: "trace-" + taskId,
    conversationId: "conversation-" + taskId,
    query: "Research a public company's latest filing.",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    status,
    summary: null,
    evidenceMemoryIds: ["memory-" + taskId],
    capabilityCheckpoints: [],
    executionSessionId: "old-browser-tab",
    executionHeartbeatAt: NOW,
    canonicalTaskId: accountId === ACCOUNT_A ? CANONICAL_A : null,
    canonicalAccountId: accountId,
    createdAt: NOW,
    updatedAt: NOW,
    completedAt: null,
  };
}

function fixtureState() {
  const state = createInitialEntityState();
  return {
    ...state,
    tasks: [task(TASK_A, ACCOUNT_A), task(TASK_B, ACCOUNT_B, "completed")],
    taskTrace: [
      { eventId: "event-a", taskId: TASK_A, traceId: "trace-" + TASK_A, status: "running" },
      { eventId: "event-b", taskId: TASK_B, traceId: "trace-" + TASK_B, status: "completed" },
    ],
    memories: [
      { id: "memory-" + TASK_A, kind: "research", title: "Account A evidence", content: "Account A page excerpt.", source: "issuer", sourceUrl: "https://example.com/a", confidence: 0.3, verification: "unverified-source", recordedAt: NOW },
      { id: "memory-" + TASK_B, kind: "research", title: "Account B evidence", content: "Account B page excerpt.", source: "issuer", sourceUrl: "https://example.com/b", confidence: 0.3, verification: "unverified-source", recordedAt: NOW },
      { id: "unlinked-memory", kind: "reflection", title: "Unlinked", content: "Not in either task.", source: "owner", sourceUrl: null, confidence: 0.4, verification: "internal-reflection", recordedAt: NOW },
    ],
    agentMemories: {
      "data-scout": [
        { id: "private-a", kind: "reflection", title: "A rule", content: "Prefer primary sources.", source: "agent-reflection", sourceUrl: null, confidence: 0.4, verification: "internal-reflection", recordedAt: NOW, evidenceRefs: [], accountId: ACCOUNT_A },
        { id: "private-b", kind: "reflection", title: "B rule", content: "Other account.", source: "agent-reflection", sourceUrl: null, confidence: 0.4, verification: "internal-reflection", recordedAt: NOW, evidenceRefs: [], accountId: ACCOUNT_B },
        { id: "legacy-private", kind: "reflection", title: "Old rule", content: "No account binding.", source: "agent-reflection", sourceUrl: null, confidence: 0.4, verification: "internal-reflection", recordedAt: NOW, evidenceRefs: [] },
      ],
    },
    agentCheckpoints: [
      { checkpointId: "checkpoint-a", agentId: "data-scout", taskId: TASK_A, traceId: "trace-" + TASK_A, stepId: "collect", executionRunId: "run-a", phase: "completed", attempt: 1, recordedAt: NOW, state: { evidenceRefs: ["memory-" + TASK_A] } },
      { checkpointId: "checkpoint-b", agentId: "data-scout", taskId: TASK_B, traceId: "trace-" + TASK_B, stepId: "collect", executionRunId: "run-b", phase: "completed", attempt: 1, recordedAt: NOW, state: { evidenceRefs: ["memory-" + TASK_B] } },
    ],
    agentWorkspaces: [
      { agentId: "data-scout", taskId: TASK_A, traceId: "trace-" + TASK_A, artifacts: [{ id: "artifact-a", stepId: "collect", title: "Evidence manifest", content: "Three primary sources captured.", evidenceRefs: ["memory-" + TASK_A], recordedAt: NOW }], updatedAt: NOW },
      { agentId: "data-scout", taskId: TASK_B, traceId: "trace-" + TASK_B, artifacts: [{ id: "artifact-b", stepId: "collect", title: "Other account", content: "Must not cross accounts.", evidenceRefs: ["memory-" + TASK_B], recordedAt: NOW }], updatedAt: NOW },
    ],
    executionToolInvocations: [
      { invocationId: "tool-a", taskId: TASK_A, traceId: "trace-" + TASK_A, executionRunId: "run-a", stepId: "collect", agentId: "data-scout", accountId: ACCOUNT_A },
      { invocationId: "tool-b", taskId: TASK_B, traceId: "trace-" + TASK_B, executionRunId: "run-b", stepId: "collect", agentId: "data-scout", accountId: ACCOUNT_B },
    ],
    executionVerifications: [
      { verificationId: "risk-a", taskId: TASK_A, traceId: "trace-" + TASK_A, executionRunId: "run-a", accountId: ACCOUNT_A, reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout", reviewScope: "source-provenance", verificationStatus: "passed" },
      { verificationId: "risk-b", taskId: TASK_B, traceId: "trace-" + TASK_B, executionRunId: "run-b", accountId: ACCOUNT_B, reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout", reviewScope: "source-provenance", verificationStatus: "passed" },
    ],
    executionClaimDispositions: [
      { dispositionId: "disposition-a", accountId: ACCOUNT_A, taskId: TASK_A, traceId: "trace-" + TASK_A },
      { dispositionId: "disposition-b", accountId: ACCOUNT_B, taskId: TASK_B, traceId: "trace-" + TASK_B },
    ],
  };
}

function modelInvocation(taskId, accountId, invocationId = "model-a") {
  return {
    invocationId,
    agentId: "data-scout",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "local-test-model",
    executionLocation: "browser",
    taskId,
    stepId: "collect",
    executionRunId: "run-a",
    accountId,
    promptTemplateId: "test.prompt.v1",
    promptHash: "sha256:" + "a".repeat(64),
    inputContractId: "test.input.v1",
    outputContractId: "test.output.v1",
    status: "succeeded",
    outputHash: "sha256:" + "b".repeat(64),
    durationMs: 20,
    usage: { promptTokens: 10, generatedTokens: 5 },
    safetyDisposition: "permitted",
    recordedAt: NOW,
  };
}

test("recovery snapshots contain only the active account's tasks, linked evidence and employee records", () => {
  const state = fixtureState();
  const snapshot = createEntityCoreRecoverySnapshot(state, {
    accountId: ACCOUNT_A,
    generatedAt: NOW,
    modelInvocations: [modelInvocation(TASK_A, ACCOUNT_A), modelInvocation(CANONICAL_A, ACCOUNT_A, "model-canonical"), modelInvocation(TASK_B, ACCOUNT_B, "model-b")],
  });

  assert.deepEqual(snapshot.tasks.map((item) => item.taskId), [TASK_A]);
  assert.deepEqual(snapshot.taskTrace.map((item) => item.eventId), ["event-a"]);
  assert.deepEqual(snapshot.memories.map((item) => item.id), ["memory-" + TASK_A]);
  assert.deepEqual(snapshot.agentMemories["data-scout"].map((item) => item.id), ["private-a"]);
  assert.deepEqual(snapshot.agentCheckpoints.map((item) => item.checkpointId), ["checkpoint-a"]);
  assert.deepEqual(snapshot.agentWorkspaces.map((item) => item.taskId), [TASK_A]);
  assert.deepEqual(snapshot.executionToolInvocations.map((item) => item.invocationId), ["tool-a"]);
  assert.deepEqual(snapshot.executionVerifications.map((item) => item.verificationId), ["risk-a"]);
  assert.deepEqual(snapshot.executionClaimDispositions.map((item) => item.dispositionId), ["disposition-a"]);
  assert.deepEqual(snapshot.modelInvocations.map((item) => item.invocationId), ["model-a", "model-canonical"]);
  assert.equal(JSON.stringify(snapshot).includes("Other account."), false);
  assert.equal(JSON.stringify(snapshot).includes("No account binding."), false);
});

test("snapshot import rejects a different signed-in account and conflicting local profile", () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), { accountId: ACCOUNT_A, generatedAt: NOW });
  assert.throws(() => validateEntityCoreRecoverySnapshot(snapshot, ACCOUNT_B), /different signed-in account/);
  assert.throws(() => restoreEntityCoreRecoverySnapshot(snapshot, fixtureState(), { accountId: ACCOUNT_A }), /already contains Entity Core history/);
});

test("restoration keeps employee workspaces and checkpoints but never resumes interrupted tasks", () => {
  const state = fixtureState();
  const snapshot = createEntityCoreRecoverySnapshot(state, {
    accountId: ACCOUNT_A,
    generatedAt: NOW,
    modelInvocations: [modelInvocation(TASK_A, ACCOUNT_A)],
  });
  const restored = restoreEntityCoreRecoverySnapshot(snapshot, null, {
    accountId: ACCOUNT_A,
    now: new Date("2026-12-12T09:00:00.000Z"),
    makeId: (prefix) => prefix + "-restore",
  });

  assert.equal(restored.tasks.length, 1);
  assert.equal(restored.tasks[0].status, "interrupted");
  assert.equal(restored.tasks[0].conversationId, null);
  assert.equal(restored.tasks[0].executionSessionId, null);
  assert.equal(restored.tasks[0].executionHeartbeatAt, null);
  assert.equal(restored.tasks[0].completedAt, "2026-12-12T09:00:00.000Z");
  assert.equal(restored.agentWorkspaces.length, 1);
  assert.equal(restored.agentWorkspaces[0].artifacts[0].id, "artifact-a");
  assert.equal(restored.agentCheckpoints.length, 1);
  assert.equal(restored.agentMemories["data-scout"][0].accountId, ACCOUNT_A);
  assert.equal(restored.executionVerifications[0].verificationId, "risk-a");
  assert.equal(restored.executionToolInvocations[0].invocationId, "tool-a");
  assert.equal(restored.tasks[0].status === "running", false);
});

test("AES-GCM recovery round trip decrypts only with the correct passphrase", async () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), {
    accountId: ACCOUNT_A,
    generatedAt: NOW,
    modelInvocations: [modelInvocation(TASK_A, ACCOUNT_A)],
  });
  const encrypted = await encryptEntityCoreRecoverySnapshot(snapshot, "correct horse battery staple", webcrypto);
  assert.equal(encrypted.encryption, "AES-256-GCM");
  assert.equal(encrypted.kdf, "PBKDF2-SHA-256");
  assert.equal(JSON.stringify(encrypted).includes(TASK_A), false);

  const decrypted = await decryptEntityCoreRecoverySnapshot(encrypted, "correct horse battery staple", webcrypto);
  assert.deepEqual(decrypted, snapshot);
  await assert.rejects(
    decryptEntityCoreRecoverySnapshot(encrypted, "incorrect horse battery staple", webcrypto),
    /decryption failed/,
  );
});

test("recovery cryptography rejects short passphrases and malformed security profiles", async () => {
  const snapshot = createEntityCoreRecoverySnapshot(fixtureState(), { accountId: ACCOUNT_A, generatedAt: NOW });
  await assert.rejects(encryptEntityCoreRecoverySnapshot(snapshot, "short", webcrypto), /at least 12/);
  const encrypted = await encryptEntityCoreRecoverySnapshot(snapshot, "a long recovery passphrase", webcrypto);
  await assert.rejects(
    decryptEntityCoreRecoverySnapshot({ ...encrypted, iterations: 1 }, "a long recovery passphrase", webcrypto),
    /unsupported format or security profile/,
  );
});
