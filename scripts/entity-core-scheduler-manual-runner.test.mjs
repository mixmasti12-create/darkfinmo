import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA,
} from "../src/entity-core-scheduler-durable-adapter-contract.mjs";
import {
  EntityCoreSchedulerManualRunnerError,
  createEntityCoreSchedulerManualRunner,
} from "../src/entity-core-scheduler-manual-runner.mjs";
import { createHash } from "node:crypto";
import {
  hashEntityCoreSchedulerRiskReviewPayload,
} from "../src/entity-core-scheduler-risk-review-payload.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";
const TASK = "22222222-2222-4222-8222-222222222222";
const ROOT = "33333333-3333-4333-8333-333333333333";
const DIGEST_A = "sha256:" + "a".repeat(64);
const DIGEST_B = "sha256:" + "b".repeat(64);
const REVIEW_TASK_ID = "55555555-5555-4555-8555-555555555555";
const NOW = "2026-12-21T12:00:00.000Z";

function mockWorkerPrincipal(credential) {
  if (typeof credential !== "string" || !credential) throw new Error("invalid test credential");
  const digest = createHash("sha256").update(credential).digest("hex");
  return Object.freeze({
    workerId: credential,
    keyId: "test-key." + credential,
    credentialId: "00000000-0000-4000-8000-" + digest.slice(0, 12),
    credentialVersion: 1,
    authorizedAgentIds: Object.freeze([credential.includes("risk-auditor") ? "risk-auditor" : "data-scout"]),
    authenticatedAt: NOW,
    expiresAt: "2026-12-22T12:00:00.000Z",
  });
}
const runOneEntityCoreScheduledWorkItem = createEntityCoreSchedulerManualRunner();

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createRecord(overrides = {}) {
  return {
    schema: "entity-core.scheduler-work-envelope.v1",
    schemaVersion: 1,
    taskId: TASK,
    ownerId: OWNER,
    rootTaskId: ROOT,
    parentTaskId: null,
    conversationId: "conversation-manual-runner",
    traceId: "trace-manual-runner",
    taskVersion: 1,
    planRevision: 1,
    agentId: "data-scout",
    supervisorAgentId: "commander",
    reviewerAgentId: "risk-auditor",
    requiresRiskReview: true,
    capabilityIds: ["general.public-web-research"],
    permissionCeiling: ["public.search.read", "public.page.read"],
    toolAllowlist: ["public-search", "public-page-read"],
    executionSurface: "entity_core_web",
    privacyClass: "owner_private",
    modelProfileId: null,
    createdAt: NOW,
    notBeforeAt: NOW,
    deadlineAt: "2026-12-21T12:05:00.000Z",
    maxAttempts: 3,
    idempotencyKey: "44444444-4444-4444-8444-444444444444",
    payloadDigest: DIGEST_A,
    checkpointVersion: 0,
    cancellationEpoch: 0,
    priority: 2,
    budget: {
      wallTimeMs: 60_000,
      maxToolInvocations: 4,
      maxNetworkBytes: 1_000_000,
      maxInputBytes: 16_000,
      maxOutputBytes: 32_000,
      maxModelTokens: 2_000,
    },
    evidenceRequirementIds: ["source-capture", "risk-review"],
    evidenceRefs: [],
    riskReviewReceipt: null,
    status: "queued",
    attempts: 0,
    fencingToken: 0,
    lease: null,
    checkpointRef: null,
    checkpointDigest: null,
    queuedAt: NOW,
    updatedAt: NOW,
    terminalAt: null,
    schedulerVersion: 1,
    eventSequence: 1,
    controlEpoch: 0,
    ...overrides,
  };
}

function createAdapter({ initialRecord = createRecord(), paused = false, stopped = false } = {}) {
  let record = clone(initialRecord);
  let control = { controlEpoch: 0, paused, stopped };
  let leaseCounter = 0;
  const events = [];
  const riskReviewTasks = new Map();
  const calls = { claims: 0, stateWrites: 0, completions: 0, transactions: 0 };

  const adapter = {
    schema: ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA,
    async transaction(callback, options) {
      calls.transactions += 1;
      assert.deepEqual(options, { isolationLevel: "serializable", readOnly: false });
      const tx = {
        isolationLevel: "serializable",
        readOnly: false,
        async readTask(scope) {
          return scope.ownerId === record.ownerId && scope.taskId === record.taskId ? clone(record) : null;
        },
        async readTaskEvents(scope) {
          return scope.ownerId === record.ownerId && scope.taskId === record.taskId ? clone(events) : [];
        },
        async insertTaskAndReserveIdempotency() {
          throw new Error("enqueue not used by the manual-runner tests");
        },
        async claimNextEligibleTask(command) {
          calls.claims += 1;
          const workerPrincipal = mockWorkerPrincipal(command.workerCredential);
          if (control.paused || control.stopped || command.expectedControlEpoch !== control.controlEpoch
            || record.status !== "queued" || Date.parse(command.now) < Date.parse(record.notBeforeAt)
            || Date.parse(command.now) >= Date.parse(record.deadlineAt)
            || !workerPrincipal.authorizedAgentIds.includes(record.agentId)) return null;
          record.attempts += 1;
          record.fencingToken += 1;
          record.status = "leased";
          record.schedulerVersion += 1;
          record.eventSequence += 1;
          record.controlEpoch = control.controlEpoch;
          record.lease = {
            taskId: record.taskId,
            workerId: workerPrincipal.workerId,
            leaseId: "lease-" + (++leaseCounter),
            fencingToken: record.fencingToken,
            cancellationEpoch: record.cancellationEpoch,
            issuedAtMs: Date.parse(command.now),
            expiresAtMs: Math.min(Date.parse(command.now) + command.leaseDurationMs, Date.parse(record.deadlineAt)),
            controlEpoch: control.controlEpoch,
          };
          events.push({
            eventType: "task_claimed", taskId: record.taskId,
            actorType: "worker", actorId: workerPrincipal.workerId,
            workerKeyId: workerPrincipal.keyId, workerCredentialId: workerPrincipal.credentialId,
          });
          return { record: clone(record), lease: clone(record.lease), workerPrincipal };
        },
        async compareAndSetTaskAndAppendEvent(command) {
          calls.stateWrites += 1;
          if (!matchesFence(record, command.fence)) return { outcome: "conflict", record: null };
          Object.assign(record, clone(command.patch));
          record.status = command.nextState;
          record.schedulerVersion += 1;
          record.eventSequence += 1;
          record.updatedAt = command.event.occurredAt;
          events.push(clone(command.event));
          return { outcome: "applied", record: clone(record) };
        },
        async appendCheckpointAndTransition() {
          throw new Error("checkpoint not used by the manual-runner tests");
        },
        async completeTaskAndAppendEvidence(command) {
          calls.completions += 1;
          if (!matchesFence(record, command.fence) || record.status !== "running") {
            return { outcome: "conflict", record: null };
          }
          if (!Array.isArray(command.evidenceRefs) || command.evidenceRefs.length < 1) {
            throw new Error("completion evidence is required");
          }
          if (command.riskReviewReceipt !== undefined) {
            throw new EntityCoreSchedulerManualRunnerError(
              "risk_review_failed", "Free-form Risk receipts are not accepted",
            );
          }
          if (command.requiresRiskReview) {
            const review = riskReviewTasks.get(command.riskReviewTaskId);
            if (!review || review.status !== "completed" || review.agentId !== "risk-auditor"
              || review.reviewedTaskId !== record.taskId
              || review.reviewedDeliverableDigest !== command.deliverableDigest
              || review.reviewerWorkerId === record.lease?.workerId) {
              throw new EntityCoreSchedulerManualRunnerError(
                "risk_review_failed", "A persisted independent Risk Auditor task is required",
              );
            }
            record.riskReviewReceipt = {
              status: "passed",
              reviewerAgentId: "risk-auditor",
              taskId: record.taskId,
              deliverableDigest: command.deliverableDigest,
              reviewId: review.reviewId,
              riskReviewTaskId: command.riskReviewTaskId,
              reviewerWorkerId: review.reviewerWorkerId,
            };
          } else if (command.riskReviewTaskId !== undefined || command.riskReviewAttestation !== undefined) {
            throw new EntityCoreSchedulerManualRunnerError(
              "risk_review_failed", "Unexpected Risk review data on a task without a review requirement",
            );
          }
          record.evidenceRefs = [...command.evidenceRefs];
          record.deliverableDigest = command.deliverableDigest;
          record.lease = null;
          record.status = "completed";
          record.schedulerVersion += 1;
          record.eventSequence += 1;
          record.updatedAt = command.event.occurredAt;
          record.terminalAt = command.event.occurredAt;
          events.push(clone(command.event));
          return { outcome: "applied", record: clone(record) };
        },
        async cancelOwnerTaskAndAppendEvent() {
          throw new Error("cancellation not used by the manual-runner tests");
        },
        async readControlState() {
          return clone(control);
        },
        async compareAndSetControlState() {
          throw new Error("control changes not used by the manual-runner tests");
        },
        async listRecoverableTasks() {
          return [];
        },
      };
      return callback(tx);
    },
  };

  function matchesFence(current, fence) {
    return current.ownerId === fence.ownerId
      && current.taskId === fence.taskId
      && current.schedulerVersion === fence.expectedTaskVersion
      && current.status === fence.expectedState
      && current.lease?.leaseId === fence.leaseId
      && current.fencingToken === fence.fencingToken
      && current.cancellationEpoch === fence.cancellationEpoch
      && current.controlEpoch === fence.controlEpoch
      && current.deadlineAt === fence.deadlineAt;
  }

  return {
    adapter,
    calls,
    events,
    get record() { return clone(record); },
    setControl(next) { control = { ...control, ...next }; },
    mutateRecord(mutator) { mutator(record); },
    registerRiskReviewTask(value) { riskReviewTasks.set(value.riskReviewTaskId, clone(value)); },
  };
}

function baseInput(fixture, overrides = {}) {
  return {
    adapter: fixture.adapter,
    workerCredential: "manual-runner-test",
    leaseDurationMs: 30_000,
    now: () => NOW,
    monotonicNow: () => 100,
    authorize: async ({ ownerId, taskId, purpose }) => ({
      allowed: true,
      ownerId,
      taskId,
      purpose,
      decisionId: "permission-decision-" + purpose,
      evidenceRef: "permission-evidence-" + purpose,
      checkedAt: NOW,
      grantedPermissions: ["public.search.read", "public.page.read"],
      grantedTools: ["public-search", "public-page-read"],
    }),
    loadPayload: async () => ({ payload: { query: "latest official public notice" }, payloadDigest: DIGEST_A }),
    execute: async () => ({
      deliverableDigest: DIGEST_B,
      evidenceRefs: ["source-capture-1"],
      usage: {
        toolInvocations: 2,
        networkBytes: 2_000,
        inputBytes: 500,
        outputBytes: 900,
        modelTokens: 100,
      },
    }),
    riskReview: async ({ taskId, deliverableDigest, evidenceRefs, reviewPayload, reviewPayloadDigest }) => {
      assert.equal(reviewPayload.schema, "entity-core.scheduler-risk-review-payload.v1");
      assert.equal(reviewPayload.reviewedTaskId, taskId);
      assert.equal(reviewPayload.reviewedDeliverableDigest, deliverableDigest);
      assert.deepEqual(reviewPayload.evidenceRefs, evidenceRefs);
      assert.equal(hashEntityCoreSchedulerRiskReviewPayload(reviewPayload), reviewPayloadDigest);
      fixture.registerRiskReviewTask({
        riskReviewTaskId: REVIEW_TASK_ID,
        status: "completed",
        agentId: "risk-auditor",
        reviewedTaskId: taskId,
        reviewedDeliverableDigest: deliverableDigest,
        reviewedEvidenceRefs: [...evidenceRefs],
        reviewPayloadDigest,
        reviewerWorkerId: "independent-risk-auditor-worker",
        reviewId: "risk-review-1",
      });
      return { status: "completed", riskReviewTaskId: REVIEW_TASK_ID };
    },
    ...overrides,
  };
}


test("manual runner refuses caller-supplied worker IDs and roles before any claim", async () => {
  const fixture = createAdapter();
  await assert.rejects(
    runOneEntityCoreScheduledWorkItem(baseInput(fixture, { workerId: "forged-worker" })),
    error => error?.code === "untrusted_worker_identity",
  );
  await assert.rejects(
    runOneEntityCoreScheduledWorkItem(baseInput(fixture, { authorizedAgentIds: ["risk-auditor"] })),
    error => error?.code === "untrusted_worker_identity",
  );
  assert.equal(fixture.calls.claims, 0);
  assert.equal(fixture.calls.completions, 0);
});

test("manual runner derives the persisted worker ID from the verified principal", async () => {
  const fixture = createAdapter();
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture));
  assert.equal(result.status, "completed");
  assert.equal(result.record.lease, null);
  assert.equal(result.record.riskReviewReceipt.reviewerWorkerId, "independent-risk-auditor-worker");
  const started = fixture.events.find(event => event.eventType === "task_started");
  const completed = fixture.events.find(event => event.eventType === "task_completed");
  assert.equal(started.workerKeyId, "test-key.manual-runner-test");
  assert.equal(started.workerCredentialId, completed.workerCredentialId);
  assert.equal(completed.workerKeyId, started.workerKeyId);
});

test("manual invocation processes at most one task and requires the owner-scoped permission and payload checks", async () => {
  const fixture = createAdapter();
  const payloadCalls = [];
  const executionCalls = [];
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    loadPayload: async (input) => {
      payloadCalls.push(input);
      return { payload: { query: "bounded request" }, payloadDigest: DIGEST_A };
    },
    execute: async (input) => {
      executionCalls.push(input);
      return baseInput(fixture).execute();
    },
  }));

  assert.equal(result.status, "completed");
  assert.equal(result.record.status, "completed");
  assert.equal(result.record.taskId, TASK);
  assert.equal(fixture.calls.claims, 1);
  assert.equal(fixture.calls.completions, 1);
  assert.equal(payloadCalls.length, 1);
  assert.equal(executionCalls.length, 1);
  assert.deepEqual(result.record.evidenceRefs.sort(), [
    "permission-evidence-execute_task",
    "permission-evidence-read_task_payload",
    "source-capture-1",
  ]);
  assert.equal(result.record.deliverableDigest, DIGEST_B);
  assert.equal(fixture.events.at(-1).eventType, "task_completed");
  assert.equal(result.usage.toolInvocations, 2);
});

test("paused and stopped scheduler control states never claim or execute work", async () => {
  for (const control of [{ paused: true }, { stopped: true }]) {
    const fixture = createAdapter({ ...control });
    let executions = 0;
    const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
      execute: async () => { executions += 1; },
    }));
    assert.equal(result.status, "idle");
    assert.equal(result.reason, control.stopped ? "scheduler_stopped" : "scheduler_paused");
    assert.equal(fixture.calls.claims, 0);
    assert.equal(executions, 0);
  }
});

test("an empty queue is a bounded idle result and does not start a second claim", async () => {
  const fixture = createAdapter({ initialRecord: createRecord({ status: "completed", terminalAt: NOW }) });
  let executions = 0;
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    execute: async () => { executions += 1; },
  }));
  assert.equal(result.status, "idle");
  assert.equal(result.reason, "no_eligible_task");
  assert.equal(fixture.calls.claims, 1);
  assert.equal(executions, 0);
});

test("permission denial blocks the task and never reads private payload or invokes tools", async () => {
  const fixture = createAdapter();
  let payloadReads = 0;
  let executions = 0;
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    authorize: async () => ({ allowed: false }),
    loadPayload: async () => { payloadReads += 1; },
    execute: async () => { executions += 1; },
  }));
  assert.equal(result.status, "blocked");
  assert.equal(result.reasonCode, "permission_denied");
  assert.equal(fixture.record.status, "blocked");
  assert.equal(payloadReads, 0);
  assert.equal(executions, 0);
});

test("permission expansion beyond the envelope ceiling fails closed", async () => {
  const fixture = createAdapter();
  let payloadReads = 0;
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    authorize: async ({ ownerId, taskId, purpose }) => ({
      allowed: true,
      ownerId,
      taskId,
      purpose,
      decisionId: "permission-decision-1",
      evidenceRef: "permission-evidence-1",
      checkedAt: NOW,
      grantedPermissions: ["public.search.read", "account.admin"],
      grantedTools: ["public-search"],
    }),
    loadPayload: async () => { payloadReads += 1; return { payload: {}, payloadDigest: DIGEST_A }; },
  }));
  assert.equal(result.status, "blocked");
  assert.equal(result.reasonCode, "permission_ceiling_violation");
  assert.equal(payloadReads, 0);
});


test("permission revocation after payload read is rechecked before capability execution", async () => {
  const fixture = createAdapter();
  let authorizations = 0;
  let payloadReads = 0;
  let executions = 0;
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    authorize: async ({ ownerId, taskId, purpose }) => {
      authorizations += 1;
      return {
        allowed: purpose !== "execute_task",
        ownerId,
        taskId,
        purpose,
        decisionId: "permission-" + purpose,
        evidenceRef: "permission-evidence-" + purpose,
        checkedAt: NOW,
        grantedPermissions: ["public.search.read"],
        grantedTools: ["public-search"],
      };
    },
    loadPayload: async () => {
      payloadReads += 1;
      return { payload: { query: "bounded" }, payloadDigest: DIGEST_A };
    },
    execute: async () => { executions += 1; },
  }));
  assert.equal(result.status, "blocked");
  assert.equal(result.reasonCode, "permission_revoked_before_execution");
  assert.equal(authorizations, 2);
  assert.equal(payloadReads, 1);
  assert.equal(executions, 0);
});

test("a pointer digest mismatch blocks execution before task content reaches the capability", async () => {
  const fixture = createAdapter();
  let executions = 0;
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    loadPayload: async () => ({ payload: { prompt: "tampered" }, payloadDigest: DIGEST_B }),
    execute: async () => { executions += 1; },
  }));
  assert.equal(result.status, "blocked");
  assert.equal(result.reasonCode, "payload_digest_mismatch");
  assert.equal(executions, 0);
});

test("completion fails closed when a persisted Risk Auditor task attests to a different output digest", async () => {
  const fixture = createAdapter();
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    riskReview: async ({ taskId }) => {
      fixture.registerRiskReviewTask({
        riskReviewTaskId: REVIEW_TASK_ID,
        status: "completed",
        agentId: "risk-auditor",
        reviewedTaskId: taskId,
        reviewedDeliverableDigest: DIGEST_A,
        reviewerWorkerId: "independent-risk-auditor-worker",
        reviewId: "wrong-digest-review",
      });
      return { status: "completed", riskReviewTaskId: REVIEW_TASK_ID };
    },
  }));
  assert.equal(result.status, "failed");
  assert.equal(result.reasonCode, "risk_review_failed");
  assert.equal(fixture.record.status, "failed");
  assert.equal(fixture.calls.completions, 1);
});

test("execution usage above any task budget fails the claimed run", async () => {
  const fixture = createAdapter();
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    execute: async () => ({
      deliverableDigest: DIGEST_B,
      evidenceRefs: ["source-capture-1"],
      usage: {
        toolInvocations: 5,
        networkBytes: 2_000,
        inputBytes: 500,
        outputBytes: 900,
        modelTokens: 100,
      },
    }),
  }));
  assert.equal(result.status, "failed");
  assert.equal(result.reasonCode, "budget_exceeded");
  assert.equal(fixture.record.status, "failed");
});

test("a stale lease fence blocks final completion after work returns", async () => {
  const fixture = createAdapter();
  const result = await runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    execute: async () => {
      fixture.mutateRecord((record) => { record.cancellationEpoch += 1; });
      return {
        deliverableDigest: DIGEST_B,
        evidenceRefs: ["source-capture-1"],
        usage: {
          toolInvocations: 1, networkBytes: 100, inputBytes: 100, outputBytes: 100, modelTokens: 10,
        },
      };
    },
  }));
  assert.equal(result.status, "conflict");
  assert.equal(fixture.calls.completions, 1);
  assert.notEqual(fixture.record.status, "completed");
});

test("wall-time budget aborts a non-resolving invocation and records failure without retry", async () => {
  const fixture = createAdapter({
    initialRecord: createRecord({ budget: { ...createRecord().budget, wallTimeMs: 15 } }),
  });
  const pending = runOneEntityCoreScheduledWorkItem(baseInput(fixture, {
    monotonicNow: () => 1,
    execute: () => new Promise(() => {}),
  }));
  // AbortSignal.timeout uses an unref'ed timer. Keep the test process alive
  // long enough for the runner's cancellation signal to fire.
  await delay(25);
  const result = await pending;
  assert.equal(result.status, "failed");
  assert.equal(result.reasonCode, "budget_exceeded");
  assert.equal(fixture.record.status, "failed");
  assert.equal(fixture.calls.claims, 1);
});

test("the S3 runner exposes no timer loop, worker, persistence binding or retry loop", async () => {
  const source = await (await import("node:fs/promises")).readFile(
    new URL("../src/entity-core-scheduler-manual-runner.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /\b(?:setInterval|setTimeout|new Worker|indexedDB|localStorage)\b/);
  const normalizedSource = source.replace(/\s+/g, " ");
  assert.equal((source.match(/claimNextEligibleTask/g) ?? []).length, 1);
  assert.match(normalizedSource, /async function runOneEntityCoreScheduledWorkItem/);
  assert.match(normalizedSource, /export function createEntityCoreSchedulerManualRunner/);
  assert.doesNotMatch(normalizedSource, /export async function runOneEntityCoreScheduledWorkItem/);
});
