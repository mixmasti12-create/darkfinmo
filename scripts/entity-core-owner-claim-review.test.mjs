import test from "node:test";
import assert from "node:assert/strict";
import { createInitialEntityState, recordEntityAgentCheckpoint } from "../src/autonomous-entity-core.ts";
import { loadEntityCoreOwnerClaimReview } from "../src/entity-core-owner-claim-review.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const task = {
  taskId: "finance-task-owner-review",
  traceId: "finance-trace-owner-review",
  executionRunId: "finance-run-owner-review",
  capabilityId: "finance-news.direct-research",
  status: "completed",
  canonicalAccountId: owner,
};
const output = {
  summary: "Source output fixture.",
  sources: [{ title: "Example", url: "https://example.com/source", retrievedAt: "2026-12-09T08:00:00.000Z" }],
  dataScoutSynthesis: { status: "completed", findings: [{ claim: "Fixture claim only.", sourceRefs: ["S1"] }] },
  entityCoreToolInvocation: { invocationId: "scout-invocation", outputHash: "sha256:" + "a".repeat(64) },
};

function stateWithCheckpoint(runId = task.executionRunId) {
  let state = createInitialEntityState();
  state = recordEntityAgentCheckpoint(state, {
    agentId: "data-scout",
    taskId: task.taskId,
    traceId: task.traceId,
    executionRunId: runId,
    stepId: "collect-finance-evidence",
    phase: "completed",
    state: { output },
  });
  state.executionVerifications = [{
    verificationId: "risk-source-provenance-1",
    taskId: task.taskId,
    traceId: task.traceId,
    executionRunId: task.executionRunId,
    accountId: owner,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-finance-evidence",
    reviewerStepId: "audit-finance-evidence",
    reviewScope: "source-provenance",
    verificationStatus: "passed",
  }];
  return state;
}

test("owner review projects only the exact completed Data Scout run after its matching passing Risk receipt", async () => {
  const state = stateWithCheckpoint();
  const calls = [];
  const claimDispositions = {
    async project(input) {
      calls.push(["project", input]);
      return { readiness: "risk_passed_unverified_claims_available", candidates: [{ candidateId: "entity_claim_12345678901234567890" }] };
    },
    async list(input) {
      calls.push(["list", input]);
      return [{ dispositionId: "owner-disposition-1", revision: 1 }];
    },
  };
  const result = await loadEntityCoreOwnerClaimReview({ state, task, accountId: owner, claimDispositions });
  assert.equal(result.verificationId, "risk-source-provenance-1");
  assert.equal(result.readiness, "risk_passed_unverified_claims_available");
  assert.equal(result.candidates.length, 1);
  assert.equal(result.history[0].revision, 1);
  assert.deepEqual(calls[0][1].reviewedOutput, output);
  assert.equal(calls[0][1].executionRunId, task.executionRunId);
  assert.equal(calls[0][1].verificationId, "risk-source-provenance-1");
});

test("owner review refuses a checkpoint from a different execution run", async () => {
  const state = stateWithCheckpoint("older-run");
  const claimDispositions = {
    async project() { throw new Error("must not project"); },
    async list() { throw new Error("must not list"); },
  };
  await assert.rejects(
    () => loadEntityCoreOwnerClaimReview({ state, task, accountId: owner, claimDispositions }),
    /exact completed Data Scout output is unavailable/,
  );
});

test("owner review refuses missing or failed Risk provenance verification", async () => {
  const state = stateWithCheckpoint();
  state.executionVerifications[0].verificationStatus = "failed";
  const claimDispositions = {
    async project() { throw new Error("must not project"); },
    async list() { throw new Error("must not list"); },
  };
  await assert.rejects(
    () => loadEntityCoreOwnerClaimReview({ state, task, accountId: owner, claimDispositions }),
    /No matching account-bound passing Risk Auditor source-provenance verification/,
  );
});

test("owner review refuses unsigned or wrong-account tasks and non-finance work", async () => {
  const state = stateWithCheckpoint();
  const claimDispositions = { async project() {}, async list() { return []; } };
  await assert.rejects(
    () => loadEntityCoreOwnerClaimReview({ state, task: { ...task, canonicalAccountId: null }, accountId: owner, claimDispositions }),
    /authenticated account that owns this exact task/,
  );
  await assert.rejects(
    () => loadEntityCoreOwnerClaimReview({ state, task: { ...task, canonicalAccountId: "22222222-2222-4222-8222-222222222222" }, accountId: owner, claimDispositions }),
    /authenticated account that owns this exact task/,
  );
  await assert.rejects(
    () => loadEntityCoreOwnerClaimReview({ state, task: { ...task, capabilityId: "general.public-web-research" }, accountId: owner, claimDispositions }),
    /completed Finance & News research task/,
  );
});
