import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { createAgentOS } from "../agent-os/core.mjs";
import { createAgentRuntime } from "../agent-os/runtime.mjs";
import { createTrustedToolExecutors } from "../agent-os/tool-adapters.mjs";

const RBI_PRESS_RELEASE_URL = "https://rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=64162";
const RESEARCH_QUERY = "RBI Second Meeting of Payments Regulatory Board press release December 9 2026";
const MISSION_OBJECTIVE = "Complete a finance research task using the official RBI press release about the Payments Regulatory Board. Preserve the printed page date in the original source excerpt while recording retrieval time as separate capture metadata; do not semantically classify the printed date. Do not infer policy impact or investment implications.";

function action(decision, values = {}) {
  return {
    decision,
    actionSummary: values.actionSummary ?? "Run one bounded acceptance step through the Node Agent Runtime.",
    toolId: values.toolId ?? "",
    toolInput: values.toolInput ?? {},
    resultSummary: values.resultSummary ?? "",
    evidenceFactIds: values.evidenceFactIds ?? [],
  };
}

function parseModelPayload(messages) {
  const content = messages.at(-1)?.content;
  const marker = "Choose the next action based on this structured mission context:\n";
  assert.equal(typeof content, "string", "Runtime must send the structured specialist task context.");
  assert.ok(content.startsWith(marker), "Runtime prompt must retain its versioned action-context envelope.");
  return JSON.parse(content.slice(marker.length));
}

const modelCalls = [];
const deterministicAcceptanceModel = {
  listAssignments() {
    return ["data-scout", "risk-auditor"].map((agentId) => ({
      agentId,
      modelName: "test-only-deterministic-action-adapter",
      modelAvailable: true,
    }));
  },
  async generate(request) {
    const payload = parseModelPayload(request.messages);
    const agentId = request.agentId;
    const step = payload.currentStep;
    modelCalls.push({ agentId, step, promptTemplateId: request.promptTemplateId });

    if (agentId === "data-scout") {
      if (step === 1) {
        return { output: action("call_tool", {
          actionSummary: "Record a fixed RBI source lead, then require the real official-page fetch before using its contents.",
          toolId: "finance.public_search",
          toolInput: { query: RESEARCH_QUERY, limit: 1 },
        }) };
      }
      if (step === 2) {
        return { output: action("call_tool", {
          actionSummary: "Retrieve the original RBI press-release page through the guarded Node finance-source adapter.",
          toolId: "finance.source_fetch",
          toolInput: { url: RBI_PRESS_RELEASE_URL },
        }) };
      }
      const evidenceFactIds = [...new Set((payload.completedSteps ?? []).flatMap((item) => item.evidenceFactIds ?? []))];
      return { output: action("complete", {
        actionSummary: "Completed the RBI press-release retrieval and retained the source evidence IDs.",
        resultSummary: "The real RBI press-release page was retrieved and persisted. Its printed date remains in the captured source excerpt, while retrieval time is stored separately; the printed date is not semantically classified. No policy-impact or investment conclusion was made.",
        evidenceFactIds,
      }) };
    }

    if (agentId === "risk-auditor") {
      if (step === 1) {
        return { output: action("call_tool", {
          actionSummary: "Independently verify the exact Data Scout artifact, source metadata, content hashes, ownership, freshness and invocation lineage.",
          toolId: "risk.artifact.verify",
          toolInput: { targetTaskId: payload.task?.input?.targetTaskId },
        }) };
      }
      return { output: action("complete", {
        actionSummary: "Recorded the independent Risk review against the completed Data Scout deliverable.",
        resultSummary: "Risk review completed. Passing capture integrity does not establish claim truth, publisher authenticity, content-reuse rights or source independence.",
      }) };
    }

    throw new Error("Unexpected specialist in real-source acceptance: " + String(agentId));
  },
};

const searchCalls = [];
const webSearch = {
  async search(query) {
    searchCalls.push(query);
    const retrievedAt = new Date().toISOString();
    return {
      provider: "fixed-real-source-acceptance-lead",
      searchNode: "deterministic-test-input",
      searchStrategy: "fixed_lead_for_real_page_capture_qualification",
      retrievedAt,
      searchSourceCount: 1,
      searchSources: [{
        name: "Fixed RBI press-release lead",
        type: "acceptance_fixture",
        status: "ok",
        resultCount: 1,
      }],
      results: [{
        title: "Reserve Bank of India — Second Meeting of Payments Regulatory Board",
        url: RBI_PRESS_RELEASE_URL,
        snippet: "Fixed test lead only. The page itself must be retrieved before the release text is used.",
        engine: "fixed_acceptance_input",
        publishedDate: null,
        publicationDateStatus: "not_provided",
        retrievedAt,
      }],
    };
  },
};

const actualPageFetches = [];
async function fetchOfficialPage(url, options = {}) {
  const parsed = new URL(url);
  assert.equal(parsed.protocol, "https:");
  assert.equal(parsed.hostname, "rbi.org.in");
  actualPageFetches.push({ url: parsed.toString(), method: options.method ?? "GET" });

  // The adapter retains its host allowlist, manual redirect policy, timeout and
  // 1 MB response ceiling. Supply a descriptive test User-Agent; no account data, API key or paid provider is involved.
  const headers = new Headers(options.headers ?? {});
  headers.set("user-agent", "DarkFinMo real-source acceptance test (https://github.com/mixmasti12-create/darkfinmo)");
  return fetch(url, { ...options, headers });
}

const tempDir = mkdtempSync(join(tmpdir(), "darkfinmo-node-real-source-"));
const dbPath = join(tempDir, "node-agent-os.sqlite");
let core = null;

try {
  core = createAgentOS({ dbPath });
  const trustedToolExecutors = createTrustedToolExecutors({
    core,
    fetchImpl: fetchOfficialPage,
    webSearch,
  });
  const agentRuntime = createAgentRuntime({
    core,
    modelCentre: deterministicAcceptanceModel,
    toolExecutors: trustedToolExecutors,
    maxSteps: 5,
  });

  const mission = core.createMission({
    createdByAgentId: "commander",
    objective: MISSION_OBJECTIVE,
    priority: 3,
  });
  assert.equal(mission.scope, "finance_only");

  const dataScoutTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Retrieve the RBI Payments Regulatory Board press release and persist its original public-source evidence.",
    input: { query: RESEARCH_QUERY },
  });

  const dataScoutResult = await agentRuntime.runNext("data-scout");
  assert.equal(dataScoutResult.status, "completed",
    "Data Scout must finish the real-source task: " + JSON.stringify({ errorCode: dataScoutResult.errorCode, error: dataScoutResult.error, steps: dataScoutResult.steps }));
  assert.equal(dataScoutResult.taskId, dataScoutTask.taskId);
  assert.match(dataScoutResult.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(dataScoutResult.steps.map((item) => item.toolId), ["finance.public_search", "finance.source_fetch"]);

  assert.deepEqual(searchCalls, [RESEARCH_QUERY],
    "Search discovery is a fixed acceptance lead, not a live search-provider claim.");
  assert.equal(actualPageFetches.length, 1,
    "The actual allowlisted finance-source adapter must make one public HTTPS page request.");
  assert.equal(actualPageFetches[0].url, RBI_PRESS_RELEASE_URL);

  const evidenceBeforeRisk = core.listEvidence(mission.missionId, 100);
  const sourceFact = evidenceBeforeRisk.find((item) =>
    item.sourceLocation === RBI_PRESS_RELEASE_URL
    && item.claim.startsWith("Official-source page retrieved:"));
  assert.ok(sourceFact, "The exact RBI page retrieval must be persisted as a distinct evidence fact.");
  assert.match(sourceFact.contentSha256 ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.ok(Number.isFinite(Date.parse(sourceFact.retrievedAtUtc)));
  const sourcePayload = JSON.parse(sourceFact.content);
  assert.equal(sourcePayload.evidenceStatus, "official_domain_source_retrieved_but_claims_not_independently_verified");
  assert.equal(sourcePayload.sourceUrl, RBI_PRESS_RELEASE_URL);
  assert.equal(sourcePayload.retrievedAtUtc, sourceFact.retrievedAtUtc);
  assert.match(sourcePayload.contentType, /text\/html/i);
  assert.match(sourcePayload.excerpt, /Second Meeting of Payments Regulatory Board/i);
  assert.match(sourcePayload.excerpt, /Payments Regulatory Board/i);
  assert.match(sourcePayload.excerpt, /Dec 09, 2026/i, "The page's printed date must remain visible in the retrieved page text; date semantics remain unclassified.");
  assert.match(sourcePayload.excerpt, /digital payments/i, "The release's finance-domain topic must be present in the retrieved text.");
  const expectedSourceHash = "sha256:" + createHash("sha256").update(sourceFact.content, "utf8").digest("hex");
  assert.equal(sourceFact.contentSha256, expectedSourceHash,
    "The evidence ledger hash must bind the exact persisted source payload.");

  const dataScoutInvocations = core.listToolInvocations({ taskId: dataScoutTask.taskId, limit: 20 });
  const pageFetchInvocation = dataScoutInvocations.find((item) => item.toolId === "finance.source_fetch");
  assert.ok(pageFetchInvocation, "The real page fetch must have its own tool invocation record.");
  assert.equal(pageFetchInvocation.status, "succeeded");
  assert.ok(/^sha256:[a-f0-9]{64}$/.test(pageFetchInvocation.outputHash ?? ""));

  const riskTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify the exact Data Scout RBI press-release capture, evidence hashes, source identity mapping, freshness and invocation lineage.",
    input: { targetTaskId: dataScoutTask.taskId },
  });
  const riskResult = await agentRuntime.runNext("risk-auditor");
  assert.equal(riskResult.status, "completed",
    "Risk Auditor must complete its independent review: " + JSON.stringify({ errorCode: riskResult.errorCode, error: riskResult.error, steps: riskResult.steps }));
  assert.equal(riskResult.taskId, riskTask.taskId);
  assert.deepEqual(riskResult.steps.map((item) => item.toolId), ["risk.artifact.verify"]);

  const riskToolResult = riskResult.artifact.toolResults.find((item) => item.toolId === "risk.artifact.verify");
  assert.ok(riskToolResult);
  assert.equal(riskToolResult.result.verificationPassed, true);
  assert.equal(riskToolResult.result.checks.dataScoutSourceEvidenceIntegrity, true);
  assert.equal(riskToolResult.result.checks.dataScoutClaimCandidateReviewBound, true);
  assert.equal(riskToolResult.result.sourceEvidenceAssessment.sourceCaptureStatus, "search_and_official_page_captures");
  assert.equal(riskToolResult.result.sourceEvidenceAssessment.officialPageCaptureCount, 1);
  assert.equal(riskToolResult.result.sourceEvidenceAssessment.searchLeadCount, 1);
  assert.equal(riskToolResult.result.sourceEvidenceAssessment.claimCorroborationStatus, "not_assessed");

  const verifiedMission = core.getMission(mission.missionId);
  const verifiedDataScoutTask = verifiedMission.tasks.find((item) => item.taskId === dataScoutTask.taskId);
  assert.equal(verifiedDataScoutTask.verificationStatus, "passed");
  const receipt = core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: dataScoutTask.taskId,
    limit: 10,
  })[0];
  assert.ok(receipt?.passed);
  assert.equal(receipt.targetRunId, dataScoutResult.runId);
  assert.equal(receipt.targetArtifactHash, dataScoutResult.outputHash);
  assert.equal(receipt.reviewerTaskId, riskTask.taskId);
  const riskInvocation = core.listToolInvocations({ taskId: riskTask.taskId, limit: 20 })
    .find((item) => item.toolId === "risk.artifact.verify");
  assert.ok(riskInvocation);
  assert.equal(riskInvocation.status, "succeeded");
  assert.equal(receipt.reviewerInvocationId, riskInvocation.invocationId);
  assert.equal(receipt.reviewerOutputHash, riskInvocation.outputHash);

  assert.deepEqual(
    modelCalls.map((item) => item.agentId + ":" + item.step),
    ["data-scout:1", "data-scout:2", "data-scout:3", "risk-auditor:1", "risk-auditor:2"],
  );
  assert.ok(modelCalls.every((item) => item.promptTemplateId === "node-agent-os.specialist-action.v1"));
  assert.ok(!core.listToolInvocations({ limit: 100 })
    .some((item) => /trade|order|broker|external.write/i.test(item.toolId)),
  "This acceptance must not create any financial transaction or external-write invocation.");

  const acceptedSourceFactId = sourceFact.factId;
  const acceptedSourceHash = sourceFact.contentSha256;
  const acceptedReceiptId = receipt.verificationId;
  core.close();
  core = null;

  // Reopen the same independent Node Agent OS SQLite ledger. Entity Core and
  // Browser Agent OS stores are not read, merged or modified by this test.
  core = createAgentOS({ dbPath });
  const recoveredMission = core.getMission(mission.missionId);
  assert.equal(recoveredMission.tasks.find((item) => item.taskId === dataScoutTask.taskId).verificationStatus, "passed");
  assert.equal(recoveredMission.tasks.find((item) => item.taskId === riskTask.taskId).status, "completed");
  const recoveredSourceFact = core.listEvidence(mission.missionId, 100).find((item) => item.factId === acceptedSourceFactId);
  assert.ok(recoveredSourceFact);
  assert.equal(recoveredSourceFact.contentSha256, acceptedSourceHash);
  assert.deepEqual(JSON.parse(recoveredSourceFact.content), sourcePayload);
  const recoveredReceipt = core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: dataScoutTask.taskId,
    limit: 10,
  }).find((item) => item.verificationId === acceptedReceiptId);
  assert.ok(recoveredReceipt?.passed);
  assert.equal(recoveredReceipt.reviewerInvocationId, riskInvocation.invocationId);
  assert.equal(recoveredReceipt.reviewerOutputHash, riskInvocation.outputHash);

  console.log("PASS: Node Agent OS executed Data Scout against the real RBI press-release page, persisted exact source content and hashes, completed an invocation-bound independent Risk review, and recovered the evidence and receipt after reopening its own SQLite ledger. Search discovery was a fixed lead; the test model was a deterministic action adapter; claim truth, publisher authenticity, source independence, reuse rights, model quality and investment conclusions remain unassessed.");
} finally {
  try { core?.close(); } catch {}
  rmSync(tempDir, { recursive: true, force: true });
}
