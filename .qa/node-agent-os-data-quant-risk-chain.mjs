import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { createAgentOS } from "../agent-os/core.mjs";
import { createAgentRuntime } from "../agent-os/runtime.mjs";
import { createTrustedToolExecutors } from "../agent-os/tool-adapters.mjs";

const RBI_MINUTES_URL = "https://rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=64162";
const RESEARCH_QUERY = "RBI Payments Regulatory Board press release December 2026 digital payments official";
const MISSION_OBJECTIVE = "Research official RBI monetary-policy material, preserve source provenance, run an owner-supplied illustrative sensitivity, and independently verify each specialist deliverable. No trading or investment recommendation is requested.";
const SCENARIO_INPUT = Object.freeze({
  baseValue: 1000,
  bullChangePercent: 8,
  baseChangePercent: 2,
  stressChangePercent: -12,
});

function action(decision, values = {}) {
  return {
    decision,
    actionSummary: values.actionSummary ?? "Run one bounded specialist action through the Node Agent Runtime.",
    toolId: values.toolId ?? "",
    toolInput: values.toolInput ?? {},
    resultSummary: values.resultSummary ?? "",
    evidenceFactIds: values.evidenceFactIds ?? [],
  };
}

function parseModelPayload(messages) {
  const content = messages.at(-1)?.content;
  const marker = "Choose the next action based on this structured mission context:\n";
  assert.equal(typeof content, "string", "Agent Runtime must supply its structured mission context.");
  assert.ok(content.startsWith(marker), "The runtime action prompt must retain the expected input envelope.");
  return JSON.parse(content.slice(marker.length));
}

const modelCalls = [];
const testActionModelCentre = {
  listAssignments() {
    return ["data-scout", "quant-strategist", "risk-auditor"].map((agentId) => ({
      agentId,
      modelName: "test-only-deterministic-action-adapter",
      modelAvailable: true,
    }));
  },

  async generate(request) {
    const payload = parseModelPayload(request.messages);
    const agentId = request.agentId;
    const step = payload.currentStep;
    modelCalls.push({
      agentId,
      step,
      taskId: payload.task?.taskId,
      promptTemplateId: request.promptTemplateId,
    });

    if (agentId === "data-scout") {
      if (step === 1) {
        return { output: action("call_tool", {
          actionSummary: "Record a fixed official-domain RBI research lead; the lead itself is not treated as source evidence.",
          toolId: "finance.public_search",
          toolInput: { query: RESEARCH_QUERY, limit: 1 },
        }) };
      }
      if (step === 2) {
        return { output: action("call_tool", {
          actionSummary: "Retrieve the original RBI Payments Regulatory Board press-release page through the guarded official-source reader.",
          toolId: "finance.source_fetch",
          toolInput: { url: RBI_MINUTES_URL },
        }) };
      }
      const evidenceFactIds = [...new Set(
        (payload.completedSteps ?? []).flatMap((item) => item.evidenceFactIds ?? []),
      )];
      return { output: action("complete", {
        actionSummary: "Completed public-source research and retained the exact source and search-lead evidence identifiers.",
        resultSummary: "The original RBI release page and the fixed search lead were persisted with provenance. The source text is not represented as independent proof of any claim, and the search lead is not a verified source.",
        evidenceFactIds,
      }) };
    }

    if (agentId === "risk-auditor") {
      if (step === 1) {
        return { output: action("call_tool", {
          actionSummary: "Independently inspect the exact specialist artifact, source/evidence references, stored hashes and invocation lineage.",
          toolId: "risk.artifact.verify",
          toolInput: { targetTaskId: payload.task?.input?.targetTaskId },
        }) };
      }
      return { output: action("complete", {
        actionSummary: "Completed the independent artifact review and recorded the verification receipt through the trusted runtime.",
        resultSummary: "Risk review completed. Passing structural and calculation integrity does not prove external claim truth, source independence, forecast quality or investment merit.",
      }) };
    }

    if (agentId === "quant-strategist") {
      if (step === 1) {
        const approvedCalculation = payload.task?.input?.calculation;
        assert.equal(approvedCalculation?.toolId, "quant.scenario.create",
          "Quantitative work must use the one Commander-supplied scenario tool.");
        assert.deepEqual(approvedCalculation?.toolInput, SCENARIO_INPUT,
          "The test action model may not change the Commander-supplied numeric assumptions.");
        const sourceFact = (payload.eligibleEvidence ?? []).find((item) =>
          item.sourceLocation === RBI_MINUTES_URL
          && item.claim.startsWith("Official-source page retrieved:"));
        assert.ok(sourceFact, "The Risk-reviewed Data Scout source must be available as contextual evidence.");
        return { output: action("call_tool", {
          actionSummary: "Calculate the exact owner-supplied bull/base/stress sensitivity without deriving its base value from the RBI source.",
          toolId: approvedCalculation.toolId,
          toolInput: approvedCalculation.toolInput,
          evidenceFactIds: [sourceFact.factId],
        }) };
      }
      const sourceFact = (payload.eligibleEvidence ?? []).find((item) =>
        item.sourceLocation === RBI_MINUTES_URL
        && item.claim.startsWith("Official-source page retrieved:"));
      return { output: action("complete", {
        actionSummary: "Completed the deterministic hypothetical sensitivity and retained the exact RBI source reference as contextual research provenance.",
        resultSummary: "Three hypothetical percentage-change cases were calculated from the Commander-supplied base value. The RBI page was linked as research context only; it did not supply the base value. These cases are not forecasts, probabilities or investment recommendations.",
        evidenceFactIds: sourceFact ? [sourceFact.factId] : [],
      }) };
    }

    throw new Error("Unexpected specialist in L2 workflow qualification: " + String(agentId));
  },
};

const searchCalls = [];
const fixedSearchLeadAdapter = {
  async search(query) {
    searchCalls.push(query);
    const retrievedAt = new Date().toISOString();
    return {
      provider: "fixed-lead-real-source-qualification",
      searchNode: "deterministic-test-input",
      searchStrategy: "fixed_lead_for_real_page_capture_qualification",
      retrievedAt,
      searchSourceCount: 1,
      searchSources: [{
        name: "Fixed RBI official-domain lead",
        type: "acceptance_fixture",
        status: "ok",
        resultCount: 1,
      }],
      results: [{
        title: "Reserve Bank of India — Minutes of the Monetary Policy Committee Meeting, October 5 to 7, 2026",
        url: RBI_MINUTES_URL,
        snippet: "Fixed test lead only. Data Scout must retrieve the original page before using any of its text.",
        engine: "fixed_acceptance_input",
        publishedDate: null,
        publicationDateStatus: "not_provided",
        retrievedAt,
      }],
    };
  },
};

const pageFetches = [];
async function fetchOfficialPage(url, options = {}) {
  const parsed = new URL(url);
  assert.equal(parsed.protocol, "https:");
  assert.equal(parsed.hostname, "rbi.org.in");
  pageFetches.push({ url: parsed.toString(), method: options.method ?? "GET" });
  return fetch(url, options);
}

const tempDir = mkdtempSync(join(tmpdir(), "darkfinmo-node-data-quant-risk-"));
const dbPath = join(tempDir, "agent-os.sqlite");
let core = null;

try {
  core = createAgentOS({ dbPath });
  const trustedToolExecutors = createTrustedToolExecutors({
    core,
    fetchImpl: fetchOfficialPage,
    webSearch: fixedSearchLeadAdapter,
  });
  const agentRuntime = createAgentRuntime({
    core,
    modelCentre: testActionModelCentre,
    toolExecutors: trustedToolExecutors,
    maxSteps: 6,
  });

  const mission = core.createMission({
    createdByAgentId: "commander",
    objective: MISSION_OBJECTIVE,
    priority: 3,
  });
  assert.equal(mission.scope, "finance_only");

  // Stage 1 — Data Scout performs public-source retrieval through its own tool loop.
  const dataScoutTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Retrieve the original RBI Payments Regulatory Board press-release page and preserve the search lead and page capture as separate evidence records.",
    input: { query: RESEARCH_QUERY, limit: 1 },
  });
  const dataScoutResult = await agentRuntime.runNext("data-scout");
  assert.equal(dataScoutResult.status, "completed",
    "Data Scout failed: " + JSON.stringify({ errorCode: dataScoutResult.errorCode, error: dataScoutResult.error, steps: dataScoutResult.steps }));
  assert.equal(dataScoutResult.taskId, dataScoutTask.taskId);
  assert.match(dataScoutResult.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(dataScoutResult.steps.map((item) => item.toolId), [
    "finance.public_search",
    "finance.source_fetch",
  ]);
  assert.deepEqual(searchCalls, [RESEARCH_QUERY],
    "Search discovery is a fixed lead, not a live-provider quality claim.");
  assert.equal(pageFetches.length, 1, "The trusted adapter must retrieve one real public RBI page.");
  assert.equal(pageFetches[0].url, RBI_MINUTES_URL);

  const dataScoutEvidence = core.listEvidence(mission.missionId, 100);
  const officialFact = dataScoutEvidence.find((item) =>
    item.sourceLocation === RBI_MINUTES_URL
    && item.claim.startsWith("Official-source page retrieved:"));
  assert.ok(officialFact, "Data Scout must persist the actual official-source page capture.");
  assert.equal(officialFact.recordedByAgentId, "data-scout");
  assert.equal(officialFact.domain, "financial_research");
  assert.equal(officialFact.freshness.status, "fresh");
  assert.match(officialFact.contentSha256 ?? "", /^sha256:[a-f0-9]{64}$/);
  const sourcePayload = JSON.parse(officialFact.content);
  assert.equal(sourcePayload.evidenceStatus, "official_domain_source_retrieved_but_claims_not_independently_verified");
  assert.equal(sourcePayload.sourceUrl, RBI_MINUTES_URL);
  assert.equal(sourcePayload.retrievedAtUtc, officialFact.retrievedAtUtc);
  assert.match(sourcePayload.contentType, /text\/html/i);
  assert.ok(typeof sourcePayload.title === "string" && sourcePayload.title.length > 0);
  assert.match(sourcePayload.excerpt, /Second Meeting of Payments Regulatory Board/i);
  assert.match(sourcePayload.excerpt, /Dec 09, 2026/i);
  assert.match(sourcePayload.excerpt, /digital payments/i);
  assert.ok(Number.isFinite(Date.parse(officialFact.retrievedAtUtc)));
  const dataScoutInvocations = core.listToolInvocations({ taskId: dataScoutTask.taskId, limit: 20 });
  assert.deepEqual(dataScoutInvocations.map((item) => item.toolId).sort(), [
    "finance.public_search",
    "finance.source_fetch",
  ].sort());
  assert.ok(dataScoutInvocations.every((item) => item.status === "succeeded"));

  // Stage 2 — Risk Auditor reviews Data Scout independently before Quant may run.
  const dataRiskTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify the exact Data Scout RBI page capture, source metadata, evidence hashes and artifact/invocation lineage before downstream Quant work.",
    input: { targetTaskId: dataScoutTask.taskId },
  });
  const dataRiskResult = await agentRuntime.runNext("risk-auditor");
  assert.equal(dataRiskResult.status, "completed",
    "Risk Auditor failed on Data Scout: " + JSON.stringify({ errorCode: dataRiskResult.errorCode, error: dataRiskResult.error, steps: dataRiskResult.steps }));
  assert.equal(dataRiskResult.taskId, dataRiskTask.taskId);
  assert.deepEqual(dataRiskResult.steps.map((item) => item.toolId), ["risk.artifact.verify"]);
  const dataRiskToolResult = dataRiskResult.artifact.toolResults.find((item) => item.toolId === "risk.artifact.verify");
  assert.ok(dataRiskToolResult);
  assert.equal(dataRiskToolResult.result.verificationPassed, true);
  assert.equal(dataRiskToolResult.result.checks.dataScoutSourceEvidenceIntegrity, true);
  assert.equal(dataRiskToolResult.result.checks.dataScoutClaimCandidateReviewBound, true);
  assert.equal(dataRiskToolResult.result.sourceEvidenceAssessment.passed, true);
  assert.equal(dataRiskToolResult.result.sourceEvidenceAssessment.officialPageCaptureCount, 1);
  assert.equal(dataRiskToolResult.result.sourceEvidenceAssessment.searchLeadCount, 1);
  assert.equal(dataRiskToolResult.result.sourceEvidenceAssessment.claimCorroborationStatus, "not_assessed");
  assert.equal(dataRiskToolResult.result.dataScoutFinancialClaimReview.claimTruthStatus, "not_assessed");
  assert.equal(dataRiskToolResult.result.dataScoutFinancialClaimReview.sourceIndependenceStatus, "not_assessed");

  const afterDataRisk = core.getMission(mission.missionId);
  const dataScoutAfterRisk = afterDataRisk.tasks.find((item) => item.taskId === dataScoutTask.taskId);
  assert.equal(dataScoutAfterRisk.verificationStatus, "passed",
    "Quant's upstream source task must be Risk-passed before it can be consumed.");

  const dataRiskReceipt = core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: dataScoutTask.taskId,
    limit: 10,
  }).find((item) => item.passed === true);
  assert.ok(dataRiskReceipt);
  assert.equal(dataRiskReceipt.reviewerAgentId, "risk-auditor");
  assert.equal(dataRiskReceipt.reviewerTaskId, dataRiskTask.taskId);
  const dataRiskInvocation = core.listToolInvocations({ taskId: dataRiskTask.taskId, limit: 20 })
    .find((item) => item.toolId === "risk.artifact.verify");
  assert.ok(dataRiskInvocation);
  assert.equal(dataRiskInvocation.status, "succeeded");
  assert.equal(dataRiskReceipt.reviewerInvocationId, dataRiskInvocation.invocationId);
  assert.equal(dataRiskReceipt.reviewerOutputHash, dataRiskInvocation.outputHash);

  // Stage 3 — Commander supplies exact, bounded scenario assumptions to Quant.
  // The source is linked as context only; it does not determine the base value.
  const quantitativeTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "quant-strategist",
    requestedByAgentId: "commander",
    taskType: "quantitative_review",
    objective: "Run the owner-supplied hypothetical bull/base/stress sensitivity on base value 1000. Retain the Risk-reviewed RBI page as contextual evidence only; do not derive the base value from it or describe the scenarios as forecasts.",
    input: {
      targetTaskId: dataScoutTask.taskId,
      calculation: { toolId: "quant.scenario.create", toolInput: SCENARIO_INPUT },
      handoffDispatchKey: "acceptance:" + mission.missionId + ":quantitative_review",
    },
  });
  const quantResult = await agentRuntime.runNext("quant-strategist");
  assert.equal(quantResult.status, "completed",
    "Quant Strategist failed: " + JSON.stringify({ errorCode: quantResult.errorCode, error: quantResult.error, steps: quantResult.steps }));
  assert.equal(quantResult.taskId, quantitativeTask.taskId);
  assert.equal(quantResult.artifact.resumedFromCheckpoint, false);
  assert.deepEqual(quantResult.steps.map((item) => item.toolId), ["quant.scenario.create"]);
  assert.ok(quantResult.artifact.evidenceFactIds.includes(officialFact.factId),
    "Quant's completed deliverable must retain the exact Data Scout source reference.");
  assert.equal(quantResult.artifact.calculationIds.length, 1);
  const calculationId = quantResult.artifact.calculationIds[0];
  const calculation = core.listQuantCalculations(mission.missionId, 20)
    .find((item) => item.calcId === calculationId);
  assert.ok(calculation);
  assert.equal(calculation.taskId, quantitativeTask.taskId);
  assert.equal(calculation.agentId, "quant-strategist");
  assert.deepEqual(calculation.inputs, SCENARIO_INPUT);
  assert.equal(calculation.result.scenarios[0].label, "Bull");
  assert.equal(calculation.result.scenarios[0].value, 1080);
  assert.equal(calculation.result.scenarios[1].label, "Base");
  assert.equal(calculation.result.scenarios[1].value, 1020);
  assert.equal(calculation.result.scenarios[2].label, "Stress");
  assert.equal(calculation.result.scenarios[2].value, 880);
  assert.match(calculation.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(calculation.resultHash, /^sha256:[a-f0-9]{64}$/);

  // Stage 4 — Risk Auditor independently recalculates and verifies Quant.
  const quantRiskTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify the exact Quant sensitivity artifact, source reference, calculation inputs/result hashes and deterministic recalculation.",
    input: { targetTaskId: quantitativeTask.taskId },
  });
  const quantRiskResult = await agentRuntime.runNext("risk-auditor");
  assert.equal(quantRiskResult.status, "completed",
    "Risk Auditor failed on Quant: " + JSON.stringify({ errorCode: quantRiskResult.errorCode, error: quantRiskResult.error, steps: quantRiskResult.steps }));
  assert.equal(quantRiskResult.taskId, quantRiskTask.taskId);
  assert.deepEqual(quantRiskResult.steps.map((item) => item.toolId), ["risk.artifact.verify"]);
  const quantRiskToolResult = quantRiskResult.artifact.toolResults.find((item) => item.toolId === "risk.artifact.verify");
  assert.ok(quantRiskToolResult);
  assert.equal(quantRiskToolResult.result.verificationPassed, true);
  assert.equal(quantRiskToolResult.result.checks.taskCompleted, true);
  assert.equal(quantRiskToolResult.result.checks.artifactHashMatchesTask, true);
  assert.equal(quantRiskToolResult.result.checks.evidenceLinksExist, true);
  assert.equal(quantRiskToolResult.result.checks.calculationLinksExist, true);
  assert.equal(quantRiskToolResult.result.checks.calculationHashesMatch, true);
  assert.equal(quantRiskToolResult.result.checks.independentRecalculationsPass, true);

  const quantTaskAfterRisk = core.getMission(mission.missionId).tasks.find((item) => item.taskId === quantitativeTask.taskId);
  assert.equal(quantTaskAfterRisk.verificationStatus, "passed");
  const quantRiskReceipt = core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: quantitativeTask.taskId,
    limit: 10,
  }).find((item) => item.passed === true);
  assert.ok(quantRiskReceipt);
  assert.equal(quantRiskReceipt.reviewerAgentId, "risk-auditor");
  assert.equal(quantRiskReceipt.reviewerTaskId, quantRiskTask.taskId);
  const quantRiskInvocation = core.listToolInvocations({ taskId: quantRiskTask.taskId, limit: 20 })
    .find((item) => item.toolId === "risk.artifact.verify");
  assert.ok(quantRiskInvocation);
  assert.equal(quantRiskInvocation.status, "succeeded");
  assert.equal(quantRiskReceipt.reviewerInvocationId, quantRiskInvocation.invocationId);
  assert.equal(quantRiskReceipt.reviewerOutputHash, quantRiskInvocation.outputHash);

  assert.deepEqual(
    modelCalls.map((item) => item.agentId + ":" + item.step),
    [
      "data-scout:1", "data-scout:2", "data-scout:3",
      "risk-auditor:1", "risk-auditor:2",
      "quant-strategist:1", "quant-strategist:2",
      "risk-auditor:1", "risk-auditor:2",
    ],
  );
  assert.ok(modelCalls.every((item) => item.promptTemplateId === "node-agent-os.specialist-action.v1"));
  const allMissionInvocations = [
    ...core.listToolInvocations({ taskId: dataScoutTask.taskId, limit: 20 }),
    ...core.listToolInvocations({ taskId: dataRiskTask.taskId, limit: 20 }),
    ...core.listToolInvocations({ taskId: quantitativeTask.taskId, limit: 20 }),
    ...core.listToolInvocations({ taskId: quantRiskTask.taskId, limit: 20 }),
  ];
  assert.ok(!allMissionInvocations.some((item) => /trade|order|broker|external\.write/i.test(item.toolId)),
    "The finance workflow must not create a trade, broker or external-write invocation.");

  // Stage 5 — close and reopen the independent Node Agent OS ledger.
  const dataScoutArtifactBeforeRestart = core.listArtifacts(mission.missionId).find((item) => item.taskId === dataScoutTask.taskId);
  const dataRiskArtifactBeforeRestart = core.listArtifacts(mission.missionId).find((item) => item.taskId === dataRiskTask.taskId);
  const quantArtifactBeforeRestart = core.listArtifacts(mission.missionId).find((item) => item.taskId === quantitativeTask.taskId);
  const quantRiskArtifactBeforeRestart = core.listArtifacts(mission.missionId).find((item) => item.taskId === quantRiskTask.taskId);
  const sourceFactBeforeRestart = core.listEvidence(mission.missionId, 100).find((item) => item.factId === officialFact.factId);
  const calculationBeforeRestart = core.listQuantCalculations(mission.missionId, 20).find((item) => item.calcId === calculationId);
  assert.ok(dataScoutArtifactBeforeRestart && dataRiskArtifactBeforeRestart);
  assert.ok(quantArtifactBeforeRestart && quantRiskArtifactBeforeRestart);
  assert.ok(sourceFactBeforeRestart && calculationBeforeRestart);

  const dataRiskReceiptBeforeRestart = core.listTaskVerificationReceipts({
    missionId: mission.missionId, taskId: dataScoutTask.taskId, limit: 10,
  }).find((item) => item.verificationId === dataRiskReceipt.verificationId);
  const quantRiskReceiptBeforeRestart = core.listTaskVerificationReceipts({
    missionId: mission.missionId, taskId: quantitativeTask.taskId, limit: 10,
  }).find((item) => item.verificationId === quantRiskReceipt.verificationId);
  assert.deepEqual(dataRiskReceiptBeforeRestart, dataRiskReceipt);
  assert.deepEqual(quantRiskReceiptBeforeRestart, quantRiskReceipt);

  core.close();
  core = null;
  core = createAgentOS({ dbPath });

  const recoveredMission = core.getMission(mission.missionId);
  assert.ok(recoveredMission);
  assert.equal(recoveredMission.tasks.find((item) => item.taskId === dataScoutTask.taskId).verificationStatus, "passed");
  assert.equal(recoveredMission.tasks.find((item) => item.taskId === quantitativeTask.taskId).verificationStatus, "passed");
  assert.equal(recoveredMission.tasks.find((item) => item.taskId === dataRiskTask.taskId).status, "completed");
  assert.equal(recoveredMission.tasks.find((item) => item.taskId === quantRiskTask.taskId).status, "completed");

  const dataScoutArtifactAfterRestart = core.listArtifacts(mission.missionId).find((item) => item.taskId === dataScoutTask.taskId);
  const dataRiskArtifactAfterRestart = core.listArtifacts(mission.missionId).find((item) => item.taskId === dataRiskTask.taskId);
  const quantArtifactAfterRestart = core.listArtifacts(mission.missionId).find((item) => item.taskId === quantitativeTask.taskId);
  const quantRiskArtifactAfterRestart = core.listArtifacts(mission.missionId).find((item) => item.taskId === quantRiskTask.taskId);
  const sourceFactAfterRestart = core.listEvidence(mission.missionId, 100).find((item) => item.factId === officialFact.factId);
  const calculationAfterRestart = core.listQuantCalculations(mission.missionId, 20).find((item) => item.calcId === calculationId);
  assert.deepEqual(dataScoutArtifactAfterRestart, dataScoutArtifactBeforeRestart);
  assert.deepEqual(dataRiskArtifactAfterRestart, dataRiskArtifactBeforeRestart);
  assert.deepEqual(quantArtifactAfterRestart, quantArtifactBeforeRestart);
  assert.deepEqual(quantRiskArtifactAfterRestart, quantRiskArtifactBeforeRestart);
  assert.deepEqual(sourceFactAfterRestart, sourceFactBeforeRestart);
  assert.deepEqual(calculationAfterRestart, calculationBeforeRestart);

  const dataRiskReceiptAfterRestart = core.listTaskVerificationReceipts({
    missionId: mission.missionId, taskId: dataScoutTask.taskId, limit: 10,
  }).find((item) => item.verificationId === dataRiskReceipt.verificationId);
  const quantRiskReceiptAfterRestart = core.listTaskVerificationReceipts({
    missionId: mission.missionId, taskId: quantitativeTask.taskId, limit: 10,
  }).find((item) => item.verificationId === quantRiskReceipt.verificationId);
  const dataRiskInvocationAfterRestart = core.listToolInvocations({ taskId: dataRiskTask.taskId, limit: 20 })
    .find((item) => item.invocationId === dataRiskReceipt.reviewerInvocationId);
  const quantRiskInvocationAfterRestart = core.listToolInvocations({ taskId: quantRiskTask.taskId, limit: 20 })
    .find((item) => item.invocationId === quantRiskReceipt.reviewerInvocationId);
  assert.deepEqual(dataRiskReceiptAfterRestart, dataRiskReceipt);
  assert.deepEqual(quantRiskReceiptAfterRestart, quantRiskReceipt);
  assert.equal(dataRiskInvocationAfterRestart.outputHash, dataRiskReceipt.reviewerOutputHash);
  assert.equal(quantRiskInvocationAfterRestart.outputHash, quantRiskReceipt.reviewerOutputHash);

  console.log("PASS: Node Agent OS completed the real RBI Data Scout retrieval, separate Risk verification, exact Commander-supplied Quant sensitivity, second independent Risk verification, and close/reopen recovery of source evidence, specialist artifacts, deterministic calculation and both invocation-bound verification receipts. Search discovery and model action decisions were deterministic test fixtures; source claims, source independence, forecast quality and investment merit remain unassessed. No trading or external-write tool was executed.");
} finally {
  try { core?.close(); } catch {}
  rmSync(tempDir, { recursive: true, force: true });
}
