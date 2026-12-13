import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { test } from "node:test";
import { createEntityCoreRiskReviewedChildBrief } from "../src/entity-core-risk-reviewed-child-brief.mjs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const hash = (value) => "sha256:" + "a".repeat(64);
const timestamp = "2026-12-13T03:00:00.000Z";

function fixture() {
  const parentTask = {
    taskId: "commander-parent",
    traceId: "commander-trace",
    executionRunId: "commander-run",
    status: "running",
    parentTaskId: null,
    childTaskIds: ["data-scout-child", "risk-auditor-child"],
    conversationId: "finance-news-conversation",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    canonicalAccountId: "account-1",
    capabilityInputFingerprint: "aabbccdd",
    executionPlan: { steps: [{
      stepId: "review-finance-report-ux",
      agentId: "ux-intelligence",
      executorId: "entity-core-finance-news-ux-review",
    }] },
    capabilityCheckpoints: [],
  };
  const dataScoutTask = {
    taskId: "data-scout-child",
    traceId: "data-scout-trace",
    executionRunId: "data-scout-run",
    status: "completed",
    parentTaskId: parentTask.taskId,
    childTaskIds: [],
    conversationId: parentTask.conversationId,
    domain: parentTask.domain,
    capabilityId: parentTask.capabilityId,
    canonicalAccountId: parentTask.canonicalAccountId,
    capabilityInputFingerprint: "a1b2c3d4",
    executionPlan: { steps: [{
      stepId: "collect-finance-evidence",
      agentId: "data-scout",
      executorId: "entity-core-finance-news",
    }] },
    capabilityCheckpoints: [],
  };
  const riskTask = {
    taskId: "risk-auditor-child",
    traceId: "risk-auditor-trace",
    executionRunId: "risk-auditor-run",
    status: "completed",
    parentTaskId: parentTask.taskId,
    childTaskIds: [],
    conversationId: parentTask.conversationId,
    domain: parentTask.domain,
    capabilityId: parentTask.capabilityId,
    canonicalAccountId: parentTask.canonicalAccountId,
    capabilityInputFingerprint: "e5f6a7b8",
    executionPlan: { steps: [{
      stepId: "audit-finance-evidence",
      agentId: "risk-auditor",
      executorId: "entity-core-finance-news-risk-audit",
    }] },
    capabilityCheckpoints: [],
  };
  const dataScoutOutput = {
    sources: [{
      title: "Official filing",
      url: "https://www.example.gov/filing",
      publishedAt: "2026-12-12",
      retrievedAt: timestamp,
      pageRetrievedAt: timestamp,
      pageStatus: "retrieved-unverified",
    }],
    entityCoreToolInvocation: { invocationId: "scout-invocation", outputHash: hash("scout") },
  };
  const riskOutput = {
    taskDisposition: "completed",
    sourceProvenanceStatus: "passed",
    agentId: "risk-auditor",
    memoryWriteStatus: "not-requested",
    workspaceWriteStatus: "not-requested",
    acceptedSources: [{
      title: "Official filing",
      url: "https://www.example.gov/filing",
      publishedAt: "2026-12-12",
      retrievedAt: timestamp,
      pageRetrievedAt: timestamp,
      pageStatus: "retrieved-unverified",
    }],
    evidenceRefs: ["evidence-1"],
    entityCoreToolInvocation: { invocationId: "risk-invocation", outputHash: hash("risk") },
  };
  const persistedScoutOutput = { sources: structuredClone(dataScoutOutput.sources) };
  const persistedRiskOutput = {
    sources: structuredClone(riskOutput.acceptedSources),
    evidenceMemoryIds: [...riskOutput.evidenceRefs],
  };
  dataScoutTask.capabilityCheckpoints = [{
    stageId: "collect-finance-evidence",
    agentId: "data-scout",
    status: "completed",
    inputFingerprint: dataScoutTask.capabilityInputFingerprint,
    output: persistedScoutOutput,
  }];
  riskTask.capabilityCheckpoints = [{
    stageId: "audit-finance-evidence",
    agentId: "risk-auditor",
    status: "completed",
    inputFingerprint: riskTask.capabilityInputFingerprint,
    output: persistedRiskOutput,
  }];
  const toolInvocations = [
    {
      invocationId: "scout-invocation",
      taskId: dataScoutTask.taskId,
      traceId: dataScoutTask.traceId,
      executionRunId: dataScoutTask.executionRunId,
      stepId: "collect-finance-evidence",
      agentId: "data-scout",
      accountId: dataScoutTask.canonicalAccountId,
      toolId: "entity-core-finance-news",
      status: "succeeded",
      resultDisposition: "completed",
      outputHash: dataScoutOutput.entityCoreToolInvocation.outputHash,
    },
    {
      invocationId: "risk-invocation",
      taskId: riskTask.taskId,
      traceId: riskTask.traceId,
      executionRunId: riskTask.executionRunId,
      stepId: "audit-finance-evidence",
      agentId: "risk-auditor",
      accountId: riskTask.canonicalAccountId,
      toolId: "entity-core-finance-news-risk-audit",
      status: "succeeded",
      resultDisposition: "completed",
      outputHash: riskOutput.entityCoreToolInvocation.outputHash,
    },
  ];
  const verifications = [{
    verificationId: "risk-verification-1",
    taskId: riskTask.taskId,
    traceId: riskTask.traceId,
    executionRunId: riskTask.executionRunId,
    accountId: riskTask.canonicalAccountId,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewScope: "source-provenance",
    reviewedTaskId: dataScoutTask.taskId,
    reviewedTraceId: dataScoutTask.traceId,
    reviewedExecutionRunId: dataScoutTask.executionRunId,
    reviewedStepId: "collect-finance-evidence",
    reviewerStepId: "audit-finance-evidence",
    verificationStatus: "passed",
    claimsIndependentlyVerified: false,
    reviewedToolInvocationId: "scout-invocation",
    reviewedToolOutputHash: dataScoutOutput.entityCoreToolInvocation.outputHash,
    reviewerToolInvocationId: "risk-invocation",
    reviewerToolOutputHash: riskOutput.entityCoreToolInvocation.outputHash,
    reviewedOutputHash: "sha256:" + "b".repeat(64),
    reviewOutputHash: "sha256:" + "c".repeat(64),
    evidenceRefs: ["evidence-1"],
  }];
  return { parentTask, dataScoutTask, riskTask, dataScoutOutput, riskOutput, verifications, toolInvocations };
}

async function prepareValidHashes(input) {
  const stableJson = (value) => {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  };
  const digest = async (value) => {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stableJson(value)));
    return "sha256:" + Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  const riskReviewOutput = { ...input.riskOutput };
  for (const key of [
    "entityCoreToolInvocation", "agentId", "memoryWriteStatus",
    "workspaceWriteStatus", "memoryWriteError", "workspaceWriteError",
  ]) delete riskReviewOutput[key];
  input.verifications[0].reviewedOutputHash = await digest(input.dataScoutOutput);
  input.verifications[0].reviewOutputHash = await digest({
    reviewSummary: "Risk verification receipt metadata.",
    reviewerToolOutputHash: input.verifications[0].reviewerToolOutputHash,
    evidenceRefs: input.verifications[0].evidenceRefs,
  });
  input.riskOutput.entityCoreToolInvocation.outputHash = await digest(riskReviewOutput);
  input.verifications[0].reviewerToolOutputHash = input.riskOutput.entityCoreToolInvocation.outputHash;
  input.toolInvocations.find((item) => item.invocationId === input.verifications[0].reviewerToolInvocationId).outputHash =
    input.riskOutput.entityCoreToolInvocation.outputHash;
  return input;
}

test("UX child brief accepts exactly linked Data Scout and Risk children with exact passing cross-task receipts", async () => {
  const input = await prepareValidHashes(fixture());
  const brief = await createEntityCoreRiskReviewedChildBrief(input);
  assert.equal(brief.parentTaskId, input.parentTask.taskId);
  assert.equal(brief.dataScoutTaskId, input.dataScoutTask.taskId);
  assert.equal(brief.riskTaskId, input.riskTask.taskId);
  assert.equal(brief.verificationId, "risk-verification-1");
  assert.deepEqual(brief.evidenceRefs, ["evidence-1"]);
  assert.equal(brief.sourceCount, 1);
  assert.equal(brief.sources[0].url, "https://www.example.gov/filing");
  assert.equal(brief.claimTruthStatus, "not_assessed");
  assert.equal(brief.publisherAuthenticityStatus, "not_authenticated");
  assert.equal(brief.sourceIndependenceStatus, "not_assessed");
});


test("Risk child brief hashes the handler result without Universal Agent Runtime envelope metadata", async () => {
  const input = await prepareValidHashes(fixture());
  input.riskOutput.agentId = "risk-auditor";
  input.riskOutput.memoryWriteStatus = "saved";
  input.riskOutput.workspaceWriteStatus = "not-requested";
  const result = await createEntityCoreRiskReviewedChildBrief(input);
  assert.equal(result.riskTaskId, input.riskTask.taskId);
  assert.equal(result.sourceCount, 1);
});

test("child brief fails closed when parent, child, conversation, domain, account or run lineage differs", async (t) => {
  const cases = [
    ["parent is not running", (x) => { x.parentTask.status = "completed"; }],
    ["data scout is not a direct child", (x) => { x.dataScoutTask.parentTaskId = "another-parent"; }],
    ["risk is not a direct child", (x) => { x.riskTask.parentTaskId = "another-parent"; }],
    ["conversation differs", (x) => { x.riskTask.conversationId = "another-conversation"; }],
    ["domain differs", (x) => { x.dataScoutTask.domain = "general"; }],
    ["account differs", (x) => { x.riskTask.canonicalAccountId = "another-account"; }],
    ["run identity is reused", (x) => { x.riskTask.executionRunId = x.dataScoutTask.executionRunId; }],
    ["child remains active", (x) => { x.dataScoutTask.status = "running"; }],
    ["Data Scout executor assignment differs", (x) => { x.dataScoutTask.executionPlan.steps[0].executorId = "entity-core-finance-news-quant"; }],
    ["Risk child contains an unplanned second role", (x) => { x.riskTask.executionPlan.steps.push({ stepId: "extra", agentId: "commander", executorId: "entity-core-finance-news-synthesis" }); }],
    ["nested child exists", (x) => { x.riskTask.childTaskIds = ["grandchild"]; }],
    ["parent child index is duplicated", (x) => { x.parentTask.childTaskIds = ["data-scout-child", "data-scout-child"]; }],
  ];
  for (const [label, mutate] of cases) {
    await t.test(label, async () => {
      const input = await prepareValidHashes(fixture());
      mutate(input);
      await assert.rejects(() => createEntityCoreRiskReviewedChildBrief(input), /Risk-reviewed child brief blocked/);
    });
  }
});

test("child brief rejects stale checkpoints, tampered outputs and non-matching invocation rows", async (t) => {
  const cases = [
    ["stale Data Scout checkpoint", (x) => { x.dataScoutTask.capabilityInputFingerprint = "deadbeef"; }],
    ["tampered Data Scout output", (x) => { x.dataScoutOutput.sources[0].title = "changed"; }],
    ["tampered Risk output", (x) => { x.riskOutput.evidenceRefs = ["other-evidence"]; }],
    ["persisted Data Scout source differs", (x) => { x.dataScoutTask.capabilityCheckpoints[0].output.sources[0].url = "https://changed.example/filing"; }],
    ["persisted Risk accepted source differs", (x) => { x.riskTask.capabilityCheckpoints[0].output.sources[0].url = "https://changed.example/filing"; }],
    ["persisted Risk evidence differs", (x) => { x.riskTask.capabilityCheckpoints[0].output.evidenceMemoryIds[0] = "other-evidence"; }],
    ["wrong tool run", (x) => { x.toolInvocations[0].executionRunId = "wrong-run"; }],
    ["wrong tool account", (x) => { x.toolInvocations[1].accountId = "another-account"; }],
    ["ambiguous scout receipt", (x) => { x.toolInvocations.push({ ...x.toolInvocations[0] }); }],
    ["verification points to another Data Scout task", (x) => { x.verifications[0].reviewedTaskId = "another-task"; }],
    ["reviewer tool receipt differs", (x) => { x.verifications[0].reviewerToolInvocationId = "another-invocation"; }],
    ["Risk verification failed", (x) => { x.verifications[0].verificationStatus = "failed"; }],
    ["claim truth falsely asserted", (x) => { x.verifications[0].claimsIndependentlyVerified = true; }],
  ];
  for (const [label, mutate] of cases) {
    await t.test(label, async () => {
      const input = await prepareValidHashes(fixture());
      mutate(input);
      await assert.rejects(() => createEntityCoreRiskReviewedChildBrief(input), /Risk-reviewed child brief blocked/);
    });
  }
});

test("child brief excludes unreviewed, unsafe, duplicate and stale sources", async (t) => {
  const cases = [
    ["unreviewed source", (x) => { x.riskOutput.acceptedSources[0].url = "https://unreviewed.example/news"; }],
    ["unsafe source", (x) => { x.riskOutput.acceptedSources[0].url = "http://www.example.gov/filing"; }],
    ["URL credentials", (x) => { x.riskOutput.acceptedSources[0].url = "https://user:pass@www.example.gov/filing"; }],
    ["missing retrieval timestamp", (x) => { delete x.riskOutput.acceptedSources[0].retrievedAt; }],
    ["evidence differs from receipt", (x) => { x.verifications[0].evidenceRefs = ["different-evidence"]; }],
    ["unsupported source count", (x) => { x.riskOutput.acceptedSources = []; }],
  ];
  for (const [label, mutate] of cases) {
    await t.test(label, async () => {
      const input = await prepareValidHashes(fixture());
      mutate(input);
      await assert.rejects(() => createEntityCoreRiskReviewedChildBrief(input), /Risk-reviewed child brief blocked/);
    });
  }
});

test("Risk child cannot rewrite source metadata or duplicate an accepted URL", async (t) => {
  const cases = [
    ["publication date", (x) => { x.riskOutput.acceptedSources[0].publishedAt = "2026-12-01"; }],
    ["retrieval timestamp", (x) => { x.riskOutput.acceptedSources[0].retrievedAt = "2026-12-11T03:00:00.000Z"; }],
    ["page retrieval status", (x) => { x.riskOutput.acceptedSources[0].pageStatus = "search-snippet-only"; }],
    ["duplicate accepted URL", (x) => { x.riskOutput.acceptedSources.push({ ...x.riskOutput.acceptedSources[0] }); }],
  ];
  for (const [label, mutate] of cases) {
    await t.test(label, async () => {
      const input = fixture();
      mutate(input);
      input.riskTask.capabilityCheckpoints[0].output = {
        sources: structuredClone(input.riskOutput.acceptedSources),
        evidenceMemoryIds: [...input.riskOutput.evidenceRefs],
      };
      await prepareValidHashes(input);
      await assert.rejects(() => createEntityCoreRiskReviewedChildBrief(input), /Risk-reviewed child brief blocked/);
    });
  }
});

test("a Risk-passing child brief never upgrades claims, publisher identity, source independence or event dates", async () => {
  const input = await prepareValidHashes(fixture());
  const brief = await createEntityCoreRiskReviewedChildBrief(input);
  assert.deepEqual({
    claimTruthStatus: brief.claimTruthStatus,
    publisherAuthenticityStatus: brief.publisherAuthenticityStatus,
    sourceIndependenceStatus: brief.sourceIndependenceStatus,
    eventDatePolicy: brief.eventDatePolicy,
  }, {
    claimTruthStatus: "not_assessed",
    publisherAuthenticityStatus: "not_authenticated",
    sourceIndependenceStatus: "not_assessed",
    eventDatePolicy: "not_inferred",
  });
});
