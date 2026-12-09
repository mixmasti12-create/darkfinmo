import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createLocalAgentOsServer } from "../agent-os/server.mjs";

const MODEL_NAME = "qwen2.5:0.5b";
const SEC_INDEX_URL = "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html";
const TOKEN = "darkfinmo-node-real-source-qualification-token-2026";
const SEARCH_QUERY = "Apple Inc 2026 annual 10-K filing SEC official finance source";

function jsonResponse(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function modelPayload(content) {
  const raw = String(content ?? "");
  const newline = raw.indexOf("\n");
  return JSON.parse(newline >= 0 ? raw.slice(newline + 1) : raw);
}

function action(decision, fields = {}) {
  return {
    decision,
    actionSummary: fields.actionSummary ?? "Executed the next bounded finance-research step.",
    toolId: fields.toolId ?? "",
    toolInput: fields.toolInput ?? {},
    resultSummary: fields.resultSummary ?? "",
    evidenceFactIds: fields.evidenceFactIds ?? [],
  };
}

const temp = mkdtempSync(join(tmpdir(), "darkfinmo-node-real-source-"));
const modelCalls = [];
const searchCalls = [];
const realFetchCalls = [];
const modelServer = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/api/tags") {
      jsonResponse(res, 200, {
        models: [{
          name: MODEL_NAME,
          size: 380_000_000,
          digest: "sha256:darkfinmo-node-real-source-fixture",
          modified_at: "2026-12-09T00:00:00.000Z",
          details: { family: "qwen2", parameter_size: "0.5B", quantization_level: "Q4_0" },
        }],
      });
      return;
    }
    if (req.method === "GET" && req.url === "/api/version") {
      jsonResponse(res, 200, { version: "0.13.0-test" });
      return;
    }
    if (req.method !== "POST" || req.url !== "/api/chat") {
      jsonResponse(res, 404, { error: "not_found" });
      return;
    }

    let raw = "";
    for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw);
    modelCalls.push(request);
    const properties = request.format?.properties ?? {};
    const user = request.messages?.at(-1)?.content ?? "";
    if (!properties.decision?.enum?.includes("call_tool")) {
      throw new Error("Unexpected local model schema: " + Object.keys(properties).join(","));
    }
    const payload = modelPayload(user);
    const agentId = payload.agent?.agentId;
    const step = payload.currentStep;
    let output;

    if (agentId === "data-scout") {
      if (step === 1) {
        output = action("call_tool", {
          actionSummary: "Search the finance-only official source index for an SEC filing lead.",
          toolId: "finance.public_search",
          toolInput: { query: SEARCH_QUERY, limit: 1 },
        });
      } else if (step === 2) {
        output = action("call_tool", {
          actionSummary: "Fetch the original SEC filing index through the production allowlisted official-source reader.",
          toolId: "finance.source_fetch",
          toolInput: { url: SEC_INDEX_URL },
        });
      } else {
        const evidenceFactIds = [...new Set(
          (payload.completedSteps ?? []).flatMap(item => item.evidenceFactIds ?? []),
        )];
        output = action("complete", {
          actionSummary: "Completed public finance-source research and retained separate search-lead and official-page evidence.",
          resultSummary: "Retrieved the original SEC filing index and saved its bounded text, source URL, retrieval timestamp and content hash. The record is a source capture, not an independent verification of filing claims or issuer identity.",
          evidenceFactIds,
        });
      }
    } else if (agentId === "risk-auditor") {
      if (step === 1) {
        output = action("call_tool", {
          actionSummary: "Independently verify the exact Data Scout task, source-capture integrity, content hash, allowlisted URL and evidence lineage.",
          toolId: "risk.artifact.verify",
          toolInput: { targetTaskId: payload.task?.input?.targetTaskId },
        });
      } else {
        output = action("complete", {
          actionSummary: "Completed the independent artifact-integrity review and persisted the invocation-bound verification receipt.",
          resultSummary: "Risk reviewed the exact Data Scout artifact and its evidence linkage. Source truth, independent corroboration, publisher authentication and reuse rights remain unassessed.",
        });
      }
    } else {
      output = action("request_review", {
        actionSummary: "Unexpected role in this bounded acceptance; stop and request Commander review.",
      });
    }

    jsonResponse(res, 200, {
      model: request.model,
      created_at: new Date().toISOString(),
      message: { role: "assistant", content: JSON.stringify(output) },
      done: true,
      prompt_eval_count: 40,
      eval_count: 16,
      total_duration: 1_000_000_000,
      load_duration: 100_000_000,
    });
  } catch (error) {
    jsonResponse(res, 500, { error: String(error?.message ?? error).slice(0, 500) });
  }
});

let companion = null;
let modelListening = false;

try {
  await new Promise((resolve, reject) => {
    modelServer.once("error", reject);
    modelServer.listen(0, "127.0.0.1", resolve);
  });
  modelListening = true;
  const modelAddress = modelServer.address();
  assert.ok(modelAddress && typeof modelAddress === "object");

  const companionOptions = {
    dbPath: join(temp, "node-agent-os.sqlite"),
    token: TOKEN,
    ollamaOrigin: "http://127.0.0.1:" + modelAddress.port,
    schedulerIntervalMs: 60_000,
    financeFetch: async (url, options = {}) => {
      realFetchCalls.push({ url, method: options.method ?? "GET", redirect: options.redirect ?? "follow" });
      return globalThis.fetch(url, options);
    },
    webSearch: {
      async search(query) {
        searchCalls.push(query);
        const retrievedAt = new Date().toISOString();
        return {
          provider: "fixed-node-real-source-qualification-lead",
          searchNode: "test-supplied-public-source-lead",
          retrievedAt,
          searchSources: [{
            name: "Deterministic acceptance lead",
            type: "fixed_test_input",
            status: "ok",
            resultCount: 1,
          }],
          searchSourceCount: 1,
          results: [{
            title: "Apple Inc. Form 10-K — SEC filing index",
            url: SEC_INDEX_URL,
            snippet: "Fixed qualification lead only; the SEC index must be fetched before relying on filing metadata.",
            engine: "fixed_acceptance_input",
            publishedDate: null,
            publicationDateStatus: "not_provided",
            retrievedAt,
            searchProviders: ["fixed_acceptance_input"],
          }],
        };
      },
    },
  };

  companion = createLocalAgentOsServer(companionOptions);
  const bound = await companion.start(0);
  let base = "http://127.0.0.1:" + bound.port;
  const headers = {
    authorization: "Bearer " + companion.token,
    "content-type": "application/json",
    accept: "application/json",
  };

  async function api(path, method = "GET", body) {
    const response = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json();
    assert.equal(response.ok, true, method + " " + path + " failed: " + JSON.stringify(payload));
    return payload;
  }

  const inventory = await api("/models/inspect", "POST", {});
  assert.equal(inventory.connected, true);
  assert.equal(inventory.modelCount, 1);
  assert.equal(inventory.models[0].modelName, MODEL_NAME);
  for (const agentId of ["data-scout", "risk-auditor"]) {
    const assigned = await api("/models/assign", "POST", {
      agentId,
      modelName: MODEL_NAME,
      assignedByAgentId: "commander",
    });
    assert.equal(assigned.modelAvailable, true);
  }

  const mission = await api("/missions", "POST", {
    objective: "Finance-only research of an official SEC annual filing index, followed by independent verification of source-capture integrity.",
    createdByAgentId: "commander",
    priority: 3,
  });
  const dataTask = await api("/missions/" + mission.missionId + "/tasks", "POST", {
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Find the official SEC annual finance filing index for Apple Inc, retrieve the original page and retain a timestamped, source-bound evidence record. Do not infer investment implications.",
    input: { query: SEARCH_QUERY, limit: 1 },
  });

  const dataResult = await api("/agents/data-scout/run-next", "POST", {});
  assert.equal(dataResult.status, "completed", "Data Scout execution failed: " + JSON.stringify(dataResult));
  assert.equal(dataResult.taskId, dataTask.taskId);
  assert.match(dataResult.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(searchCalls.length, 1);
  assert.equal(realFetchCalls.length, 1);
  assert.equal(realFetchCalls[0].url, SEC_INDEX_URL);
  assert.equal(realFetchCalls[0].method, "GET");
  assert.equal(realFetchCalls[0].redirect, "manual");
  assert.equal(modelCalls.filter(item => item.messages?.[0]?.content?.includes("Data Scout")).length >= 3, true);

  const dataTaskAfterRun = companion.core.getMission(mission.missionId).tasks.find(item => item.taskId === dataTask.taskId);
  assert.equal(dataTaskAfterRun.status, "completed");
  assert.equal(dataTaskAfterRun.verificationStatus, "pending");

  const dataArtifact = companion.core.listArtifacts(mission.missionId).find(item => item.taskId === dataTask.taskId);
  assert.ok(dataArtifact);
  assert.equal(dataArtifact.contentHash, dataTaskAfterRun.outputHash);
  const sourceFetchResult = dataResult.artifact.toolResults.find(item => item.toolId === "finance.source_fetch");
  assert.ok(sourceFetchResult);
  assert.equal(sourceFetchResult.result.sourceUrl, SEC_INDEX_URL);
  assert.ok(sourceFetchResult.result.excerpt.length >= 80);
  assert.match(sourceFetchResult.result.title, /EDGAR Filing Documents/i,
    "SEC's archive index title identifies the accession; issuer and form identifiers are checked in the captured body.");
  assert.ok(Number.isFinite(Date.parse(sourceFetchResult.result.retrievedAtUtc)));

  const sourceFacts = companion.core.listEvidence(mission.missionId).filter(item =>
    item.recordedByAgentId === "data-scout"
      && item.sourceLocation === SEC_INDEX_URL
      && item.claim.startsWith("Official-source page retrieved:"),
  );
  assert.equal(sourceFacts.length, 1);
  const sourceFact = sourceFacts[0];
  assert.equal(sourceFact.domain, "financial_research");
  assert.equal(sourceFact.freshness.status, "fresh");
  const sourcePayload = JSON.parse(sourceFact.content);
  assert.equal(sourcePayload.sourceUrl, SEC_INDEX_URL);
  assert.equal(sourcePayload.evidenceStatus, "official_domain_source_retrieved_but_claims_not_independently_verified");
  assert.equal(sourcePayload.extraction, "bounded_plain_text");
  assert.equal(sourcePayload.retrievedAtUtc, sourceFact.retrievedAtUtc);
  assert.ok(sourcePayload.excerpt.length >= 80);
  assert.match(sourcePayload.excerpt, /0000320193-26-000026/);
  assert.match(sourcePayload.excerpt, /Form 10-K/i);
  assert.equal(sourceFact.contentSha256,
    "sha256:" + createHash("sha256").update(sourceFact.content, "utf8").digest("hex"));

  const searchFacts = companion.core.listEvidence(mission.missionId).filter(item =>
    item.recordedByAgentId === "data-scout"
      && item.sourceLocation === SEC_INDEX_URL
      && item.claim.startsWith("Unverified public search lead:"),
  );
  assert.equal(searchFacts.length, 1);
  assert.equal(JSON.parse(searchFacts[0].content).evidenceStatus, "unverified_search_lead");

  const dataScoutInvocation = companion.core.listToolInvocations({
    taskId: dataTask.taskId,
    agentId: "data-scout",
    limit: 20,
  }).find(item => item.toolId === "finance.source_fetch");
  assert.ok(dataScoutInvocation);
  assert.equal(dataScoutInvocation.status, "succeeded");
  // The invocation projection deliberately omits raw tool parameters; bind
  // the private input via its hash and validate the URL in the artifact/evidence.
  assert.match(dataScoutInvocation.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(dataScoutInvocation.outputHash, /^sha256:[a-f0-9]{64}$/);

  const riskTask = await api("/missions/" + mission.missionId + "/tasks", "POST", {
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify the exact Data Scout annual-filing research artifact, official-source URL, capture hash, freshness and invocation-bound evidence lineage. Do not claim financial-statement truth or investment conclusions.",
    input: { targetTaskId: dataTask.taskId },
  });
  const riskResult = await api("/agents/risk-auditor/run-next", "POST", {});
  assert.equal(riskResult.status, "completed", "Risk Auditor execution failed: " + JSON.stringify(riskResult));
  assert.equal(riskResult.taskId, riskTask.taskId);

  const riskToolResult = riskResult.artifact.toolResults.find(item => item.toolId === "risk.artifact.verify");
  assert.ok(riskToolResult);
  assert.equal(riskToolResult.result.checks.taskCompleted, true);
  assert.equal(riskToolResult.result.checks.artifactHashMatchesTask, true);
  assert.equal(riskToolResult.result.checks.evidenceLinksExist, true);
  assert.equal(riskToolResult.result.checks.dataScoutSourceEvidenceIntegrity, true);
  assert.equal(riskToolResult.result.sourceEvidenceAssessment.passed, true);
  assert.equal(riskToolResult.result.sourceEvidenceAssessment.officialPageCaptureCount, 1);
  assert.equal(riskToolResult.result.sourceEvidenceAssessment.claimCorroborationStatus, "not_assessed");
  assert.equal(riskToolResult.result.dataScoutFinancialClaimReview.claimTruthStatus, "not_assessed");

  const targetAfterRisk = companion.core.getMission(mission.missionId).tasks.find(item => item.taskId === dataTask.taskId);
  assert.equal(targetAfterRisk.verificationStatus, "passed");
  const receiptBeforeRestart = companion.core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: dataTask.taskId,
  })[0];
  assert.ok(receiptBeforeRestart?.passed);
  assert.equal(receiptBeforeRestart.targetTaskId, dataTask.taskId);
  assert.equal(receiptBeforeRestart.targetArtifactId, dataArtifact.artifactId);
  assert.equal(receiptBeforeRestart.targetArtifactHash, dataArtifact.contentHash);
  assert.equal(receiptBeforeRestart.reviewerTaskId, riskTask.taskId);

  const riskInvocation = companion.core.listToolInvocations({
    taskId: riskTask.taskId,
    agentId: "risk-auditor",
    limit: 20,
  }).find(item => item.toolId === "risk.artifact.verify");
  assert.ok(riskInvocation);
  assert.equal(riskInvocation.status, "succeeded");
  assert.equal(receiptBeforeRestart.reviewerInvocationId, riskInvocation.invocationId);
  assert.equal(receiptBeforeRestart.reviewerOutputHash, riskInvocation.outputHash);
  assert.match(receiptBeforeRestart.reviewerOutputHash, /^sha256:[a-f0-9]{64}$/);

  const checkpointsBeforeRestart = companion.core.listCheckpoints({ taskId: dataTask.taskId, limit: 20 });
  assert.ok(checkpointsBeforeRestart.length >= 3, "Data Scout must persist checkpoints after its tool calls and completion.");
  const evidenceBeforeRestart = companion.core.listEvidence(mission.missionId);
  const dataArtifactBeforeRestart = companion.core.listArtifacts(mission.missionId).find(item => item.taskId === dataTask.taskId);
  const riskArtifactBeforeRestart = companion.core.listArtifacts(mission.missionId).find(item => item.taskId === riskTask.taskId);
  const dataInvocationBeforeRestart = dataScoutInvocation;
  const riskInvocationBeforeRestart = riskInvocation;

  await companion.close();
  companion = createLocalAgentOsServer(companionOptions);
  const recovered = await companion.start(0);
  base = "http://127.0.0.1:" + recovered.port;

  const recoveredMission = companion.core.getMission(mission.missionId);
  assert.ok(recoveredMission);
  assert.equal(recoveredMission.tasks.find(item => item.taskId === dataTask.taskId).status, "completed");
  assert.equal(recoveredMission.tasks.find(item => item.taskId === dataTask.taskId).verificationStatus, "passed");
  assert.equal(recoveredMission.tasks.find(item => item.taskId === riskTask.taskId).status, "completed");
  assert.deepEqual(companion.core.listEvidence(mission.missionId), evidenceBeforeRestart);
  assert.deepEqual(
    companion.core.listArtifacts(mission.missionId).find(item => item.taskId === dataTask.taskId),
    dataArtifactBeforeRestart,
  );
  assert.deepEqual(
    companion.core.listArtifacts(mission.missionId).find(item => item.taskId === riskTask.taskId),
    riskArtifactBeforeRestart,
  );
  assert.deepEqual(
    companion.core.listTaskVerificationReceipts({ missionId: mission.missionId, taskId: dataTask.taskId })[0],
    receiptBeforeRestart,
  );
  assert.deepEqual(
    companion.core.listToolInvocations({ taskId: dataTask.taskId, agentId: "data-scout", limit: 20 })
      .find(item => item.invocationId === dataInvocationBeforeRestart.invocationId),
    dataInvocationBeforeRestart,
  );
  assert.deepEqual(
    companion.core.listToolInvocations({ taskId: riskTask.taskId, agentId: "risk-auditor", limit: 20 })
      .find(item => item.invocationId === riskInvocationBeforeRestart.invocationId),
    riskInvocationBeforeRestart,
  );
  assert.deepEqual(
    companion.core.listCheckpoints({ taskId: dataTask.taskId, limit: 20 }),
    checkpointsBeforeRestart,
  );

  const snapshot = await api("/snapshot");
  assert.equal(snapshot.worker.enabled, false, "Automatic task execution must remain disabled in this qualification.");
  assert.deepEqual(
    [...new Set(modelCalls.flatMap(call => {
      const match = String(call.messages?.at(-1)?.content ?? "").match(/"agentId":"(data-scout|risk-auditor)"/);
      return match ? [match[1]] : [];
    }))].sort(),
    ["data-scout", "risk-auditor"],
  );

  console.log(
    "PASS: Node Agent OS Data Scout used its registered public-search and official-source tools, retrieved the real SEC filing index through the production allowlisted page reader, persisted exact source/evidence/tool lineage, received an independent invocation-bound Risk receipt, and recovered the evidence, artifacts, invocations and checkpoints after reopening the same SQLite database. Search lead and model actions were fixed test inputs; factual truth, issuer authentication, source independence and content-reuse rights remain unassessed.",
  );
} finally {
  if (companion) await companion.close().catch(() => {});
  if (modelListening) await new Promise(resolve => modelServer.close(resolve));
  rmSync(temp, { recursive: true, force: true });
}
