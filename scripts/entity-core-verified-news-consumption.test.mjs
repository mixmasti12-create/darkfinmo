import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createEntityCoreVerifiedNewsConsumption } from "../src/entity-core-verified-news-consumption.mjs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

async function sha256(value) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function fixture() {
  const task = {
    taskId: "entity-task-news-1",
    traceId: "entity-trace-news-1",
    executionRunId: "entity-run-news-1",
    capabilityId: "finance-news.direct-research",
  };
  const accountId = "a23f4d6b-3c11-4c50-8f43-885edc450001";
  const source = {
    title: "Central bank policy communication",
    url: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx",
    publishedAt: "2026-12-12T09:00:00.000Z",
    retrievedAt: "2026-12-12T09:02:00.000Z",
    pageRetrievedAt: "2026-12-12T09:03:00.000Z",
    pageStatus: "retrieved-unverified",
  };
  const scoutReceipt = { invocationId: "inv-data-scout-1", outputHash: "sha256:" + "a".repeat(64) };
  const evidenceRefs = ["entity-memory-news-1"];
  const scoutOutput = {
    taskDisposition: "completed",
    summary: "Data Scout collected one source.",
    sources: [source],
    evidenceRefs: [],
    entityCoreToolInvocation: scoutReceipt,
  };
  const riskReceipt = { invocationId: "inv-risk-audit-1", outputHash: "sha256:" + "b".repeat(64) };
  const riskOutput = {
    taskDisposition: "completed",
    sourceProvenanceStatus: "passed",
    summary: "Risk Auditor passed source provenance checks.",
    evidenceRefs,
    entityCoreToolInvocation: riskReceipt,
  };
  const verifications = [{
    verificationId: "verification-news-1",
    taskId: task.taskId,
    traceId: task.traceId,
    executionRunId: task.executionRunId,
    accountId,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-finance-evidence",
    reviewerStepId: "audit-finance-evidence",
    reviewScope: "source-provenance",
    verificationStatus: "passed",
    claimsIndependentlyVerified: false,
    reviewedOutputHash: await sha256(stableJson(scoutOutput)),
    reviewedToolInvocationId: scoutReceipt.invocationId,
    reviewedToolOutputHash: scoutReceipt.outputHash,
    reviewerToolInvocationId: riskReceipt.invocationId,
    reviewerToolOutputHash: riskReceipt.outputHash,
    evidenceRefs,
  }];
  const toolInvocations = [
    {
      invocationId: scoutReceipt.invocationId,
      taskId: task.taskId,
      traceId: task.traceId,
      executionRunId: task.executionRunId,
      stepId: "collect-finance-evidence",
      agentId: "data-scout",
      accountId,
      toolId: "entity-core-finance-news",
      status: "succeeded",
      resultDisposition: "completed",
      outputHash: scoutReceipt.outputHash,
    },
    {
      invocationId: riskReceipt.invocationId,
      taskId: task.taskId,
      traceId: task.traceId,
      executionRunId: task.executionRunId,
      stepId: "audit-finance-evidence",
      agentId: "risk-auditor",
      accountId,
      toolId: "entity-core-finance-news-risk-audit",
      status: "succeeded",
      resultDisposition: "completed",
      outputHash: riskReceipt.outputHash,
    },
  ];
  return {
    task,
    accountId,
    acceptedSources: [{ ...source }],
    evidenceRefs,
    priorOutputs: [
      { stepId: "collect-finance-evidence", agentId: "data-scout", output: scoutOutput },
      { stepId: "audit-finance-evidence", agentId: "risk-auditor", output: riskOutput },
    ],
    verifications,
    toolInvocations,
  };
}

test("UX news consumption requires the exact same-task Data Scout and Risk invocation pair", async () => {
  const input = await fixture();
  const result = await createEntityCoreVerifiedNewsConsumption(input);
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.verificationId, "verification-news-1");
  assert.equal(result.dataScoutInvocationId, "inv-data-scout-1");
  assert.equal(result.riskInvocationId, "inv-risk-audit-1");
  assert.deepEqual(result.evidenceRefs, ["entity-memory-news-1"]);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].retrievedAtUtc, "2026-12-12T09:02:00.000Z");
  assert.equal(result.sources[0].pageRetrievedAtUtc, "2026-12-12T09:03:00.000Z");
  assert.equal(result.claimTruthStatus, "not_assessed");
  assert.equal(result.publisherAuthenticityStatus, "not_authenticated");
  assert.equal(result.sourceIndependenceStatus, "not_assessed");
  assert.equal(result.eventDatePolicy, "not_inferred");
});

test("UX news consumption blocks a failed, missing or ambiguous Risk receipt", async () => {
  const failed = await fixture();
  failed.verifications[0].verificationStatus = "failed";
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(failed), /does not pass/);

  const missing = await fixture();
  missing.verifications = [];
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(missing), /expected exactly one/);

  const ambiguous = await fixture();
  ambiguous.verifications.push({ ...ambiguous.verifications[0] });
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(ambiguous), /expected exactly one/);
});

test("UX news consumption blocks mismatched task, run, account, invocation and reviewed output", async () => {
  const wrongTask = await fixture();
  wrongTask.task.traceId = "another-trace";
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(wrongTask), /expected exactly one/);

  const wrongAccount = await fixture();
  wrongAccount.accountId = "b23f4d6b-3c11-4c50-8f43-885edc450002";
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(wrongAccount), /expected exactly one/);

  const wrongInvocation = await fixture();
  wrongInvocation.verifications[0].reviewedToolInvocationId = "another-invocation";
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(wrongInvocation), /does not bind both exact invocations/);

  const wrongRiskHash = await fixture();
  wrongRiskHash.verifications[0].reviewerToolOutputHash = "sha256:" + "c".repeat(64);
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(wrongRiskHash), /does not bind both exact invocations/);

  const alteredOutput = await fixture();
  alteredOutput.priorOutputs[0].output.summary = "Tampered after Risk review";
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(alteredOutput), /no longer matches the exact output/);
});

test("UX news consumption accepts only Risk-reviewed source URLs and evidence references", async () => {
  const outsideManifest = await fixture();
  outsideManifest.acceptedSources = [{
    title: "Unexpected source",
    url: "https://www.rbi.org.in/not-the-reviewed-source",
    retrievedAt: "2026-12-12T09:02:00.000Z",
  }];
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(outsideManifest), /absent from the exact Data Scout manifest/);

  const mismatchedEvidence = await fixture();
  mismatchedEvidence.evidenceRefs = ["another-evidence-id"];
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(mismatchedEvidence), /do not match the exact Risk-reviewed evidence set/);
});

test("UX news consumption rejects incomplete task lineage and unsafe retrieval metadata", async () => {
  const missingRun = await fixture();
  missingRun.task.executionRunId = null;
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(missingRun), /execution-run ID/);

  const unsafe = await fixture();
  unsafe.acceptedSources[0].url = "http://www.rbi.org.in/unsafe";
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(unsafe), /absent from the exact Data Scout manifest/);

  const noSources = await fixture();
  noSources.acceptedSources = [];
  await assert.rejects(createEntityCoreVerifiedNewsConsumption(noSources), /Risk accepted no usable news sources/);
});
