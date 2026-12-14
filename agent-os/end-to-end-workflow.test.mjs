import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createLocalAgentOsServer } from "./server.mjs";
import { buildCommanderMissionReadiness } from "./tool-adapters.mjs";

const MODEL_NAME = "qwen2.5:0.5b";
const OFFICIAL_URL = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=integration-test";
const OFFICIAL_HTML = "<!doctype html><html><head><title>Reserve Bank of India — Monetary Policy Publication</title></head><body><main>" +
  "<h1>Monetary Policy Publication</h1>" +
  "<p>This test publication is a synthetic integration fixture and is not a real Reserve Bank of India policy announcement. It exists only to exercise the DarkFinMo source retrieval and provenance pipeline.</p>" +
  "<p>The test record states that a source page was retrieved from an allowlisted official-domain URL. Individual financial claims, current policy values, market prices and publication dates are intentionally not asserted by this fixture.</p>" +
  "<p>DarkFinMo must preserve the distinction between a source retrieval record, an unverified search lead and independently verified financial facts.</p>" +
  "</main></body></html>";

function jsonResponse(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body) });
  res.end(body);
}
function parseUserPayload(content) {
  const raw = String(content ?? "");
  const newline = raw.indexOf("\n");
  const candidate = newline >= 0 ? raw.slice(newline + 1) : raw;
  return JSON.parse(candidate);
}
function runtimeAction(decision, fields = {}) {
  return {
    decision,
    actionSummary: fields.actionSummary ?? "Executed the next bounded specialist step using the Agent OS trusted tool registry.",
    toolId: fields.toolId ?? "",
    toolInput: fields.toolInput ?? {},
    resultSummary: fields.resultSummary ?? "",
    evidenceFactIds: fields.evidenceFactIds ?? [],
  };
}

test("full local Ollama HTTP workflow exercises all six roles and requires invocation-bound Risk receipts for every deliverable", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "darkfinmo-local-ollama-e2e-"));
  const ollamaCalls = [];
  const webSearchCalls = [];
  const sourceFetchCalls = [];
  const roleModelCalls = [];
  const localModel = createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/api/tags") {
        jsonResponse(res, 200, {
          models: [{
            name: MODEL_NAME, size: 380_000_000, digest: "sha256:darkfinmo-e2e-model",
            modified_at: "2026-12-01T00:00:00.000Z",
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
      ollamaCalls.push(request);
      const properties = request.format?.properties ?? {};
      const system = request.messages?.[0]?.content ?? "";
      const user = request.messages?.at(-1)?.content ?? "";
      let output;

      // Independent specialist action schema from Agent Runtime.
      if (properties.decision?.enum?.includes("call_tool")) {
        const payload = parseUserPayload(user);
        const agentId = payload.agent?.agentId;
        if (typeof agentId === "string") roleModelCalls.push(agentId);
        const step = payload.currentStep;
        const verifiedFact = payload.eligibleEvidence?.find(item => item.sourceLocation === OFFICIAL_URL && item.claim.startsWith("Official-source page retrieved:"));
        if (agentId === "data-scout") {
          if (step === 1) {
            output = runtimeAction("call_tool", {
              actionSummary: "Search the finance-only official source allowlist for an RBI publication lead.",
              toolId: "finance.public_search",
              toolInput: {
                query: typeof payload.task?.input?.query === "string"
                  ? payload.task.input.query : "RBI monetary policy official publication",
                limit: 1,
              },
            });
          } else if (step === 2) {
            output = runtimeAction("call_tool", {
              actionSummary: "Retrieve the original allowlisted official-domain publication for provenance inspection.",
              toolId: "finance.source_fetch",
              toolInput: { url: OFFICIAL_URL },
            });
          } else {
            const evidenceFactIds = [...new Set((payload.completedSteps ?? []).flatMap(item => item.evidenceFactIds ?? []))];
            output = runtimeAction("complete", {
              actionSummary: "Completed research while preserving the difference between an unverified search lead and an official-domain retrieval.",
              resultSummary: "Collected timestamped source records. The retrieved page is not treated as independent proof of any current policy value.",
              evidenceFactIds,
            });
          }
        } else if (agentId === "quant-strategist") {
          if (step === 1) {
            output = runtimeAction("call_tool", {
              actionSummary: "Compute the requested hypothetical percentage change with the deterministic calculator.",
              toolId: "quant.decimal.calculate",
              toolInput: { operation: "percent_change", fromValue: 100, toValue: 105 },
              evidenceFactIds: verifiedFact ? [verifiedFact.factId] : [],
            });
          } else {
            output = runtimeAction("complete", {
              actionSummary: "Completed the hypothetical arithmetic and retained its calculation ID and hashes.",
              resultSummary: "The hypothetical change from 100 to 105 is 5%. This is arithmetic only, not a current market observation or a forecast.",
            });
          }
        } else if (agentId === "risk-auditor") {
          if (step === 1) {
            output = runtimeAction("call_tool", {
              actionSummary: "Independently verify the Quant task artifact, calculation hashes and deterministic recalculation.",
              toolId: "risk.artifact.verify",
              toolInput: { targetTaskId: payload.task?.input?.targetTaskId },
            });
          } else {
            output = runtimeAction("complete", {
              actionSummary: "Completed the independent artifact verification and retained any failed checks or veto record.",
              resultSummary: "Risk review completed using the independent stored-artifact and calculation-verification tool.",
            });
          }
        } else if (agentId === "ux-intelligence") {
          if (payload.task?.type === "ux_audit" && step === 1) {
            output = runtimeAction("call_tool", {
              actionSummary: "Triage the owner-supplied first-party UX observation against the bounded product checklist and record its evidence reference.",
              toolId: "ux.observation.review",
              toolInput: { observations: payload.task?.input?.observations ?? [] },
            });
          } else if (payload.task?.type === "ux_audit") {
            output = runtimeAction("complete", {
              actionSummary: "Completed bounded UX observation triage; the observation remains pending reproduction and independent verification.",
              resultSummary: "Owner-supplied UX observations were recorded with local evidence references. No live page, DOM, telemetry or customer record was inspected.",
            });
          } else if (payload.task?.type === "news_research") {
            const children = Array.isArray(payload.delegatedChildren) ? payload.delegatedChildren : [];
            const scout = children.find(item => item.agentId === "data-scout" && item.taskType === "finance_research");
            const reviewer = children.find(item => item.agentId === "risk-auditor" && item.taskType === "risk_review");
            const briefAlreadyCreated = (payload.completedSteps ?? []).some(item =>
              item.toolId === "ux.news.consume_verified_scout");
            const reviewerReceiptBound = Boolean(
              scout && reviewer
              && scout.status === "completed" && scout.verificationStatus === "passed" && scout.verifiedArtifact
              && reviewer.status === "completed"
              && Array.isArray(reviewer.reviewedTargetTaskIds)
              && reviewer.reviewedTargetTaskIds.includes(scout.taskId),
            );
            if (briefAlreadyCreated) {
              output = runtimeAction("complete", {
                actionSummary: "Completed the finance-news brief after integrating the exact Risk-reviewed Data Scout result.",
                resultSummary: "The brief preserves the exact source evidence and retrieval chronology. Risk verified capture integrity and invocation lineage only; underlying publisher claims remain unverified.",
              });
            } else if (!scout) {
              output = runtimeAction("call_tool", {
                actionSummary: "Delegate permitted public finance-news discovery to Data Scout using the exact owner-approved query.",
                toolId: "agent.task.request",
                toolInput: {
                  agentId: "data-scout",
                  taskType: "finance_research",
                  objective: "Research the owner-approved finance-news query, retrieve permitted public sources and preserve source URLs, publication/retrieval chronology and missing information.",
                  taskInput: {
                    query: payload.task?.input?.query,
                    limit: 3,
                  },
                },
              });
            } else if (scout.status === "completed"
              && scout.verificationStatus === "pending"
              && !reviewer) {
              output = runtimeAction("call_tool", {
                actionSummary: "Assign an independent Risk review to the exact completed Data Scout child before consuming its research.",
                toolId: "agent.task.request",
                toolInput: {
                  agentId: "risk-auditor",
                  taskType: "risk_review",
                  objective: "Independently verify the exact Data Scout child artifact, public-source retrieval invocations, evidence hashes and provenance.",
                  taskInput: { targetTaskId: scout.taskId },
                },
              });
            } else if (reviewerReceiptBound) {
              output = runtimeAction("call_tool", {
                actionSummary: "Consume the exact Data Scout child only after its source-capture artifact passed independent Risk review.",
                toolId: "ux.news.consume_verified_scout",
                toolInput: { dataScoutTaskId: scout.taskId },
              });
            } else {
              output = runtimeAction("complete", {
                actionSummary: "Yielded the UX news task until the staged Data Scout and exact Risk-review child gates are satisfied.",
                resultSummary: "No Data Scout source content was consumed while either the research task or its independent Risk receipt remained incomplete.",
              });
            }
          } else {
            output = runtimeAction("request_review", {
              actionSummary: "Unsupported UX Intelligence task family in the integration fixture.",
            });
          }
        } else {
          output = runtimeAction("request_review", {
            actionSummary: "Unexpected agent identity in the end-to-end test; stop and request Commander review.",
          });
        }
      } else if (properties.stance) {
        // Specialist Round Table review schema.
        output = {
          stance: "support",
          summary: "The proposal is narrowly scoped and references existing source/calculation records; the source retrieval limitation remains explicit.",
          objections: [],
          vetoFlags: [],
        };
      } else if (properties.revisionSummary) {
        // Quant's mandatory Round 1 revision.
        const payload = JSON.parse(user);
        const proposal = payload.proposal;
        output = {
          revisionSummary: "Retained the bounded proposal and its existing evidence/calculation references; no new claims were introduced.",
          revisedProposal: { title: proposal.title, content: proposal.content },
          resolvedObjectionIds: [],
          factIds: proposal.factIds ?? [],
          calcIds: proposal.calcIds ?? [],
        };
      } else if (properties.decision?.enum?.includes("approve_for_staging")) {
        // Commander final Round Table decision is staging-only.
        roleModelCalls.push("commander");
        output = {
          decision: "approve_for_staging",
          justification: "The two-round review found no supported objections or critical Risk Auditor vetoes. Approval is limited to staging.",
          resolvedObjectionIds: [],
          unresolvedObjectionIds: [],
          criticalVetoIds: [],
        };
      } else if (properties.rules) {
        // Evolution Agent's bounded organizational post-mortem proposal.
        roleModelCalls.push("evolution-agent");
        const payload = JSON.parse(user);
        const fact = (payload.observations?.evidence ?? []).find(item => item.sourceLocation === OFFICIAL_URL && item.evidenceStatus === "official_domain_source_retrieved_but_claims_not_independently_verified");
        const quantTask = (payload.observations?.tasks ?? []).find(item => item.agentId === "quant-strategist");
        const calc = (payload.observations?.calculations ?? [])[0];
        const references = [];
        if (fact) references.push({ type: "fact", id: fact.factId });
        if (calc) references.push({ type: "calc", id: calc.calcId });
        if (quantTask) references.push({ type: "task", id: quantTask.taskId });
        output = {
          summary: "The integration run preserved reproducible calculation records and kept source retrieval status distinct from claim verification.",
          rules: references.length ? [{
            title: "Retain calculation and source provenance together",
            ruleText: "For a quantitative result based on retrieved financial material, retain its calc_id, deterministic formula and source fact reference together; do not describe source retrieval as independent claim verification.",
            scope: "quant_strategist",
            agentIds: ["quant-strategist"],
            reason: "The recent task, calculation and official-source retrieval records support a narrow reproducibility rule.",
            sourceReferences: references.slice(0, 8),
          }] : [],
        };
      } else if (properties.decision?.enum?.includes("passed")) {
        // Independent Risk Auditor doctrine review.
        roleModelCalls.push("risk-auditor");
        output = {
          decision: "passed",
          explanation: "The proposed rule is narrowly scoped, supported by the cited ledger records and does not widen permissions or authorize production actions.",
          sourceConcerns: [],
          safetyConcerns: [],
        };
      } else {
        throw new Error("Unexpected local Model Gateway schema: " + Object.keys(properties).join(","));
      }

      jsonResponse(res, 200, {
        model: request.model,
        created_at: new Date().toISOString(),
        message: { role: "assistant", content: JSON.stringify(output) },
        done: true,
        prompt_eval_count: 42,
        eval_count: 18,
        total_duration: 1_200_000_000,
        load_duration: 100_000_000,
      });
    } catch (error) {
      jsonResponse(res, 500, { error: String(error?.message ?? error) });
    }
  });
  await new Promise((resolve, reject) => {
    localModel.once("error", reject);
    localModel.listen(0, "127.0.0.1", resolve);
  });
  const ollamaAddress = localModel.address();
  assert.ok(ollamaAddress && typeof ollamaAddress === "object");

  const companionOptions = {
    dbPath: join(temp, "agent-os.sqlite"),
    token: "darkfinmo-e2e-test-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    ollamaOrigin: "http://127.0.0.1:" + ollamaAddress.port,
    schedulerIntervalMs: 60_000,
    financeFetch: async (url, options = {}) => {
      sourceFetchCalls.push({ url, redirect: options.redirect });
      return new Response(OFFICIAL_HTML, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
    webSearch: {
      async search(query) {
        webSearchCalls.push(query);
        return {
          provider: "integration-test-local-search-adapter",
          searchNode: "deterministic-test-fixture",
          retrievedAt: new Date().toISOString(),
          results: [{
            title: "Synthetic RBI official-domain publication fixture",
            url: OFFICIAL_URL,
            snippet: "Synthetic test fixture; not a current policy value or market fact.",
            engine: "local-test",
            publishedDate: null,
            publicationDateStatus: "not_provided",
            retrievedAt: new Date().toISOString(),
          }],
        };
      },
    },
  };
  let companion = createLocalAgentOsServer(companionOptions);
  t.after(async () => {
    await companion.close();
    await new Promise(resolve => localModel.close(resolve));
    rmSync(temp, { recursive: true, force: true });
  });

  let bound = await companion.start(0);
  let base = "http://127.0.0.1:" + bound.port;
  const headers = {
    Authorization: "Bearer " + companion.token,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  async function api(path, method = "GET", body) {
    const response = await fetch(base + path, {
      method, headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json();
    assert.equal(response.ok, true, method + " " + path + " failed: " + JSON.stringify(payload));
    return payload;
  }

  async function runRiskReview(targetTask, objective) {
    const reviewTask = await api("/missions/" + mission.missionId + "/tasks", "POST", {
      agentId: "risk-auditor",
      requestedByAgentId: "commander",
      taskType: "risk_review",
      objective,
      input: { targetTaskId: targetTask.taskId },
    });
    const result = await api("/agents/risk-auditor/run-next", "POST", {});
    assert.equal(result.status, "completed", "Risk Auditor failed for " + targetTask.taskId + ": " + JSON.stringify(result));
    assert.equal(result.taskId, reviewTask.taskId);
    const receipt = companion.core.listTaskVerificationReceipts({
      missionId: mission.missionId,
      taskId: targetTask.taskId,
    })[0];
    assert.ok(receipt?.passed, "The exact deliverable must have a persisted passing Risk receipt.");
    const reviewerInvocation = companion.core.listToolInvocations({
      taskId: reviewTask.taskId,
      agentId: "risk-auditor",
      limit: 20,
    }).find(item => item.toolId === "risk.artifact.verify");
    assert.ok(reviewerInvocation, "Risk must execute the registered verifier tool.");
    assert.equal(reviewerInvocation.status, "succeeded");
    assert.equal(receipt.targetTaskId, targetTask.taskId);
    assert.equal(receipt.reviewerTaskId, reviewTask.taskId);
    assert.equal(receipt.reviewerInvocationId, reviewerInvocation.invocationId);
    assert.equal(receipt.reviewerOutputHash, reviewerInvocation.outputHash);
    return { reviewTask, result, receipt, reviewerInvocation };
  }

  const inventory = await api("/models/inspect", "POST", {});
  assert.equal(inventory.connected, true);
  assert.equal(inventory.modelCount, 1);
  assert.equal(inventory.models[0].modelName, MODEL_NAME);
  for (const agentId of ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"]) {
    const assignment = await api("/models/assign", "POST", { agentId, modelName: MODEL_NAME, assignedByAgentId: "commander" });
    assert.equal(assignment.modelAvailable, true);
  }

  const mission = await api("/missions", "POST", {
    objective: "Run a traceable finance-only integration mission covering official-source retrieval, hypothetical arithmetic, independent risk verification and staging review.",
    createdByAgentId: "commander",
    priority: 3,
  });
  const dataTask = await api("/missions/" + mission.missionId + "/tasks", "POST", {
    agentId: "data-scout", requestedByAgentId: "commander", taskType: "finance_research",
    objective: "Find an allowlisted official-domain finance publication, retrieve its readable page and label the result without asserting current policy values.",
  });
  const dataResult = await api("/agents/data-scout/run-next", "POST", {});
  assert.equal(dataResult.status, "completed", "Data Scout execution failed: " + JSON.stringify(dataResult));
  assert.equal(dataResult.taskId, dataTask.taskId);
  assert.ok(dataResult.outputHash.startsWith("sha256:"));
  const officialFactId = dataResult.artifact.evidenceFactIds.find(factId =>
    companion.core.listEvidence(mission.missionId).some(item => item.factId === factId && item.sourceLocation === OFFICIAL_URL && item.claim.startsWith("Official-source page retrieved:"))
  );
  assert.ok(officialFactId, "Data Scout must record the original official-source retrieval as a distinct fact");
  assert.equal(webSearchCalls.length, 1);
  assert.equal(sourceFetchCalls.length, 1);
  const dataScoutRisk = await runRiskReview(
    dataTask,
    "Independently verify Data Scout's exact official-source capture, retrieval metadata and evidence lineage before downstream finance analysis.",
  );
  assert.equal(companion.core.getMission(mission.missionId).tasks.find(task => task.taskId === dataTask.taskId).verificationStatus, "passed");

  const quantTask = await api("/missions/" + mission.missionId + "/tasks", "POST", {
    agentId: "quant-strategist", requestedByAgentId: "commander", taskType: "finance_calculation",
    objective: "Calculate the hypothetical percentage change from 100 to 105 using the deterministic calculation tool and retain the linked source record as provenance only.",
  });
  const quantResult = await api("/agents/quant-strategist/run-next", "POST", {});
  assert.equal(quantResult.status, "completed");
  assert.equal(quantResult.taskId, quantTask.taskId);
  assert.equal(quantResult.artifact.toolResults[0].toolId, "quant.decimal.calculate");
  const calculationId = quantResult.artifact.calculationIds[0];
  assert.ok(calculationId);
  const calculation = companion.core.listQuantCalculations(mission.missionId).find(item => item.calcId === calculationId);
  assert.equal(calculation.result.percentChange, 5);
  assert.match(calculation.inputHash, /^sha256:/);
  assert.match(calculation.resultHash, /^sha256:/);
  assert.equal(quantResult.artifact.evidenceFactIds.includes(officialFactId), true);

  const riskTask = await api("/missions/" + mission.missionId + "/tasks", "POST", {
    agentId: "risk-auditor", requestedByAgentId: "commander", taskType: "risk_review",
    objective: "Independently verify the Quant task artifact, evidence references and deterministic calculation.",
    input: { targetTaskId: quantTask.taskId },
  });
  const riskResult = await api("/agents/risk-auditor/run-next", "POST", {});
  assert.equal(riskResult.status, "completed");
  assert.equal(riskResult.taskId, riskTask.taskId);
  const riskCheck = riskResult.artifact.toolResults[0].result;
  assert.equal(riskCheck.checks.taskCompleted, true);
  assert.equal(riskCheck.checks.artifactHashMatchesTask, true);
  assert.equal(riskCheck.checks.evidenceLinksExist, true);
  assert.equal(riskCheck.checks.calculationHashesMatch, true);
  assert.equal(riskCheck.checks.independentRecalculationsPass, true);
  assert.equal(companion.core.getMission(mission.missionId).tasks.find(task => task.taskId === quantTask.taskId).verificationStatus, "passed");

  // Restart the complete local companion around the same SQLite file after a
  // real Data Scout -> Quant -> independent Risk execution. The test keeps the
  // synthetic source boundary explicit; it proves durable ledger recovery,
  // not operating-system process supervision or publisher claim truth.
  const quantRiskReceiptBeforeRestart = companion.core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: quantTask.taskId,
  })[0];
  assert.ok(quantRiskReceiptBeforeRestart);
  assert.equal(quantRiskReceiptBeforeRestart.passed, true);
  const quantRiskInvocationBeforeRestart = companion.core.listToolInvocations({
    taskId: riskTask.taskId,
    agentId: "risk-auditor",
    limit: 50,
  }).find(item => item.invocationId === quantRiskReceiptBeforeRestart.reviewerInvocationId);
  assert.ok(quantRiskInvocationBeforeRestart, "Risk receipt must bind the persisted verifier invocation before restart");
  const sourceEvidenceBeforeRestart = companion.core.listEvidence(mission.missionId).find(item => item.factId === officialFactId);
  const quantArtifactBeforeRestart = companion.core.listArtifacts(mission.missionId).find(item => item.taskId === quantTask.taskId);
  const riskArtifactBeforeRestart = companion.core.listArtifacts(mission.missionId).find(item => item.taskId === riskTask.taskId);
  const calculationBeforeRestart = companion.core.listQuantCalculations(mission.missionId).find(item => item.calcId === calculationId);
  assert.ok(sourceEvidenceBeforeRestart);
  assert.ok(quantArtifactBeforeRestart);
  assert.ok(riskArtifactBeforeRestart);
  assert.ok(calculationBeforeRestart);

  await companion.close();
  companion = createLocalAgentOsServer(companionOptions);
  bound = await companion.start(0);
  base = "http://127.0.0.1:" + bound.port;

  const recoveredMission = companion.core.getMission(mission.missionId);
  assert.ok(recoveredMission);
  const recoveredDataTask = recoveredMission.tasks.find(item => item.taskId === dataTask.taskId);
  const recoveredQuantTask = recoveredMission.tasks.find(item => item.taskId === quantTask.taskId);
  const recoveredRiskTask = recoveredMission.tasks.find(item => item.taskId === riskTask.taskId);
  assert.equal(recoveredDataTask.status, "completed");
  assert.equal(recoveredQuantTask.status, "completed");
  assert.equal(recoveredQuantTask.verificationStatus, "passed");
  assert.equal(recoveredRiskTask.status, "completed");

  const sourceEvidenceAfterRestart = companion.core.listEvidence(mission.missionId).find(item => item.factId === officialFactId);
  const quantArtifactAfterRestart = companion.core.listArtifacts(mission.missionId).find(item => item.taskId === quantTask.taskId);
  const riskArtifactAfterRestart = companion.core.listArtifacts(mission.missionId).find(item => item.taskId === riskTask.taskId);
  const calculationAfterRestart = companion.core.listQuantCalculations(mission.missionId).find(item => item.calcId === calculationId);
  const quantRiskReceiptAfterRestart = companion.core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: quantTask.taskId,
  })[0];
  const quantRiskInvocationAfterRestart = companion.core.listToolInvocations({
    taskId: riskTask.taskId,
    agentId: "risk-auditor",
    limit: 50,
  }).find(item => item.invocationId === quantRiskReceiptBeforeRestart.reviewerInvocationId);

  const normalizeDynamicFreshnessAge = (evidence) => ({
    ...evidence,
    freshness: evidence.freshness
      ? { ...evidence.freshness, ageSeconds: "<elapsed-time>" }
      : evidence.freshness,
  });
  assert.deepEqual(
    normalizeDynamicFreshnessAge(sourceEvidenceAfterRestart),
    normalizeDynamicFreshnessAge(sourceEvidenceBeforeRestart),
  );
  assert.equal(sourceEvidenceAfterRestart.freshness.status, "fresh");
  assert.equal(sourceEvidenceAfterRestart.freshness.expiresAt, sourceEvidenceBeforeRestart.freshness.expiresAt);
  assert.ok(sourceEvidenceAfterRestart.freshness.ageSeconds >= 0);
  assert.deepEqual(quantArtifactAfterRestart, quantArtifactBeforeRestart);
  assert.deepEqual(riskArtifactAfterRestart, riskArtifactBeforeRestart);
  assert.deepEqual(calculationAfterRestart, calculationBeforeRestart);
  assert.deepEqual(quantRiskReceiptAfterRestart, quantRiskReceiptBeforeRestart);
  assert.deepEqual(quantRiskInvocationAfterRestart, quantRiskInvocationBeforeRestart);
  assert.equal(quantRiskReceiptAfterRestart.targetTaskId, quantTask.taskId);
  assert.equal(quantRiskReceiptAfterRestart.targetArtifactId, quantArtifactAfterRestart.artifactId);
  assert.equal(quantRiskReceiptAfterRestart.targetArtifactHash, quantArtifactAfterRestart.contentHash);
  assert.equal(quantRiskReceiptAfterRestart.reviewerTaskId, riskTask.taskId);
  assert.equal(quantRiskReceiptAfterRestart.reviewerInvocationId, quantRiskInvocationAfterRestart.invocationId);
  assert.match(quantRiskInvocationAfterRestart.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(quantRiskReceiptAfterRestart.reviewerOutputHash, quantRiskInvocationAfterRestart.outputHash);
  assert.equal(calculationAfterRestart.result.percentChange, 5);

  const uxNewsQuery = "Recent official financial policy publications and Indian market developments";
  const uxTask = await api("/missions/" + mission.missionId + "/tasks", "POST", {
    agentId: "ux-intelligence", requestedByAgentId: "commander", taskType: "news_research",
    objective: "Produce a finance-news research brief from the exact owner-approved query, delegating source capture and independent Risk review before consumption.",
    input: { query: uxNewsQuery },
  });

  const firstUxPass = await api("/agents/ux-intelligence/run-next", "POST", {});
  assert.equal(firstUxPass.status, "waiting_for_children",
    "UX Intelligence must yield after delegating Data Scout research: " + JSON.stringify(firstUxPass));
  assert.equal(firstUxPass.taskId, uxTask.taskId);
  const firstUxChildren = companion.core.listChildTasks(uxTask.taskId, "ux-intelligence");
  const uxDataScoutChild = firstUxChildren.find(item => item.agentId === "data-scout" && item.taskType === "finance_research");
  assert.ok(uxDataScoutChild, "UX Intelligence must delegate one exact Data Scout research child.");
  assert.equal(uxDataScoutChild.status, "queued");
  assert.equal(firstUxChildren.some(item => item.agentId === "risk-auditor"), false,
    "Risk review must not be assigned before the Data Scout child completes.");

  const uxDataScoutResult = await api("/agents/data-scout/run-next", "POST", {});
  assert.equal(uxDataScoutResult.status, "completed",
    "Delegated Data Scout execution failed: " + JSON.stringify(uxDataScoutResult));
  assert.equal(uxDataScoutResult.taskId, uxDataScoutChild.taskId);
  assert.ok(uxDataScoutResult.artifact.evidenceFactIds.length >= 1);
  assert.equal(companion.core.getTask(uxDataScoutChild.taskId).verificationStatus, "pending");
  assert.equal(companion.core.getTask(uxTask.taskId).status, "queued",
    "Completing the first child must resume the staged UX parent.");

  const secondUxPass = await api("/agents/ux-intelligence/run-next", "POST", {});
  assert.equal(secondUxPass.status, "waiting_for_children",
    "UX Intelligence must yield again while the exact Risk sibling reviews the completed Data Scout child.");
  const stagedChildren = companion.core.listChildTasks(uxTask.taskId, "ux-intelligence");
  const uxRiskChild = stagedChildren.find(item => item.agentId === "risk-auditor" && item.taskType === "risk_review");
  assert.ok(uxRiskChild, "UX Intelligence must assign the exact sibling Risk Auditor review.");
  assert.equal(uxRiskChild.parentTaskId, uxTask.taskId);
  assert.equal(uxRiskChild.status, "queued");
  assert.equal(companion.core.getTask(uxDataScoutChild.taskId).verificationStatus, "pending");

  const uxRiskResult = await api("/agents/risk-auditor/run-next", "POST", {});
  assert.equal(uxRiskResult.status, "completed",
    "Delegated Risk Auditor review failed: " + JSON.stringify(uxRiskResult));
  assert.equal(uxRiskResult.taskId, uxRiskChild.taskId);
  const uxDataScoutReceipt = companion.core.listTaskVerificationReceipts({
    missionId: mission.missionId, taskId: uxDataScoutChild.taskId,
  })[0];
  assert.ok(uxDataScoutReceipt?.passed, "Data Scout child must have an exact passing Risk receipt.");
  assert.equal(uxDataScoutReceipt.reviewerTaskId, uxRiskChild.taskId);
  const completedChildren = companion.core.listChildTasks(uxTask.taskId, "ux-intelligence");
  assert.deepEqual(
    completedChildren.find(item => item.taskId === uxRiskChild.taskId).reviewedTargetTaskIds,
    [uxDataScoutChild.taskId],
  );
  assert.equal(companion.core.getTask(uxTask.taskId).status, "queued",
    "The UX parent resumes only after the exact Risk child completes and its receipt is persisted.");

  const uxResult = await api("/agents/ux-intelligence/run-next", "POST", {});
  assert.equal(uxResult.status, "completed", "UX Intelligence run failed: " + JSON.stringify(uxResult));
  assert.equal(uxResult.taskId, uxTask.taskId);
  const verifiedBriefTools = uxResult.artifact.toolResults.filter(item =>
    item.toolId === "ux.news.consume_verified_scout");
  assert.equal(verifiedBriefTools.length, 1);
  assert.equal(uxResult.artifact.toolResults.some(item => item.toolId === "news.source.triage"), false);
  const verifiedBrief = verifiedBriefTools[0];
  assert.equal(verifiedBrief.result.status, "ready");
  assert.equal(verifiedBrief.result.dataScoutTaskId, uxDataScoutChild.taskId);
  assert.equal(verifiedBrief.result.riskVerificationId, uxDataScoutReceipt.verificationId);
  assert.equal(verifiedBrief.result.claimTruthStatus, "not_assessed");
  assert.equal(verifiedBrief.result.publisherAuthenticityStatus, "not_authenticated");
  assert.equal(verifiedBrief.result.sourceIndependenceStatus, "not_assessed");
  assert.ok(verifiedBrief.result.sourceCount >= 1);
  assert.deepEqual(
    [...verifiedBrief.evidenceFactIds].sort(),
    [...uxDataScoutResult.artifact.evidenceFactIds].sort(),
    "UX must consume the exact Data Scout evidence set rather than introduce its own news sources.",
  );
  assert.ok(uxResult.artifact.evidenceFactIds.length >= 1);

  const uxObservationTask = await api("/missions/" + mission.missionId + "/tasks", "POST", {
    agentId: "ux-intelligence", requestedByAgentId: "commander", taskType: "ux_audit",
    objective: "Review an owner-supplied mobile UX observation for the first-party finance news workflow.",
    input: {
      observations: [{
        observationId: "finance-news-mobile-action",
        route: "/finance-news",
        area: "mobile_layout",
        description: "The primary action is clipped at a 320px viewport.",
        severity: "high",
        viewport: "320x640",
        reproductionSteps: "Open Finance & News at 320px width and inspect the action panel.",
      }],
    },
  });
  const uxObservationResult = await api("/agents/ux-intelligence/run-next", "POST", {});
  assert.equal(uxObservationResult.status, "completed", "UX observation task failed: " + JSON.stringify(uxObservationResult));
  assert.equal(uxObservationResult.taskId, uxObservationTask.taskId);
  assert.equal(uxObservationResult.artifact.toolResults[0].toolId, "ux.observation.review");
  assert.equal(uxObservationResult.artifact.toolResults[0].result.status, "triaged");
  assert.equal(uxObservationResult.artifact.toolResults[0].result.observations[0].status, "needs_reproduction");
  assert.equal(uxObservationResult.artifact.toolResults[0].result.telemetryAccessed, false);
  assert.equal(uxObservationResult.artifact.toolResults[0].result.liveSiteInspected, false);
  const uxObservationFact = companion.core.listEvidence(mission.missionId).find(item =>
    item.recordedByAgentId === "ux-intelligence"
      && item.sourceLocation === "user-supplied://ux-observation/finance-news-mobile-action"
  );
  assert.ok(uxObservationFact, "UX observation should be persisted as source-owned user_feedback evidence");
  assert.equal(uxObservationFact.domain, "user_feedback");

  const beforeUxRiskMission = companion.core.getMission(mission.missionId);
  const beforeUxRisk = buildCommanderMissionReadiness(beforeUxRiskMission, {
    artifacts: companion.core.listArtifacts(mission.missionId),
    evidence: companion.core.listEvidence(mission.missionId, 200),
    verificationReceipts: companion.core.listTaskVerificationReceipts({ missionId: mission.missionId, limit: 100 }),
    toolInvocations: beforeUxRiskMission.tasks
      .filter(task => task.agentId === "risk-auditor")
      .flatMap(task => companion.core.listToolInvocations({ taskId: task.taskId, limit: 100 })),
  });
  assert.equal(beforeUxRisk.status, "awaiting_independent_risk_review");
  assert.equal(beforeUxRisk.unverifiedCompletedDeliverableCount, 2);
  assert.deepEqual(
    [...beforeUxRisk.verifiedDeliverableTaskIds].sort(),
    [dataTask.taskId, uxDataScoutChild.taskId, quantTask.taskId].sort(),
    "The original Data Scout, delegated Data Scout and Quant deliverables have exact passing Risk receipts before UX review.",
  );
  const unverifiedUxTaskIds = beforeUxRiskMission.tasks
    .filter(task => task.agentId !== "risk-auditor" && task.status === "completed" && task.verificationStatus !== "passed")
    .map(task => task.taskId);
  assert.deepEqual(
    [...unverifiedUxTaskIds].sort(),
    [uxTask.taskId, uxObservationTask.taskId].sort(),
    "Completed UX deliverables must not be Commander-ready until each has its own Risk review.",
  );

  const uxNewsRisk = await runRiskReview(
    uxTask,
    "Independently verify UX Intelligence's exact news-capture task, source URL allowlist, publication/event/retrieval dates and tool-invocation lineage. Do not claim publisher or factual truth.",
  );
  const uxObservationRisk = await runRiskReview(
    uxObservationTask,
    "Independently verify UX Intelligence's owner-supplied UX observation artifact, persisted evidence references and exact execution receipt. Do not infer live-site conformance.",
  );

  const completedMission = companion.core.getMission(mission.missionId);
  const finalReadiness = buildCommanderMissionReadiness(completedMission, {
    artifacts: companion.core.listArtifacts(mission.missionId),
    evidence: companion.core.listEvidence(mission.missionId, 200),
    verificationReceipts: companion.core.listTaskVerificationReceipts({ missionId: mission.missionId, limit: 100 }),
    toolInvocations: completedMission.tasks
      .filter(task => task.agentId === "risk-auditor")
      .flatMap(task => companion.core.listToolInvocations({ taskId: task.taskId, limit: 100 })),
  });
  assert.equal(finalReadiness.status, "ready_for_commander_review");
  assert.equal(finalReadiness.readyForCommanderReview, true);
  assert.equal(finalReadiness.deliverableCount, 5);
  assert.equal(finalReadiness.verifiedDeliverableCount, 5);
  assert.equal(finalReadiness.unverifiedCompletedDeliverableCount, 0);
  assert.equal(finalReadiness.completedRiskReviewTaskCount, 5);
  assert.deepEqual(
    [...finalReadiness.verifiedDeliverableTaskIds].sort(),
    [dataTask.taskId, uxDataScoutChild.taskId, quantTask.taskId, uxTask.taskId, uxObservationTask.taskId].sort(),
  );
  assert.equal(finalReadiness.missionCompletionChanged, false);
  assert.equal(completedMission.status, "running",
    "Commander readiness is read-only; no mission is auto-closed by the workforce integration.");

  const debate = await api("/round-table/debate", "POST", {
    missionId: mission.missionId,
    proposal: {
      title: "Keep source provenance and hypothetical calculation reproducible",
      content: "The proposal uses one allowlisted official-domain retrieval record as provenance and one deterministic hypothetical 100-to-105 percentage-change calculation. It does not assert that the fixture contains a current RBI policy rate, a market quote, a forecast or a trading recommendation. Risk verification passed for the stored Quant artifact. Approval requested for staging review only.",
      factIds: [officialFactId],
      calcIds: [calculationId],
    },
  });
  assert.equal(debate.status, "approved_for_staging");
  assert.equal(debate.finalDecision.approvalScope, "staging_only");
  assert.equal(debate.finalDecision.criticalRiskVetoes.length, 0);
  assert.equal(debate.roundsUsed, 2);
  assert.equal(debate.transcript.rounds.length, 2);

  const learning = await api("/learning/run", "POST", { requestedByAgentId: "commander" });
  assert.equal(learning.status, "completed");
  assert.equal(learning.candidateCount, 1);
  const candidate = learning.candidates[0];
  assert.equal(candidate.status, "candidate");
  assert.equal(candidate.riskStatus, "passed");
  assert.equal(companion.core.listMemory("quant-strategist").some(item => item.memoryType === "validated_rule"), false);
  const approved = await api("/learning/rules/" + candidate.ruleId + "/approve", "POST", {});
  assert.equal(approved.status, "approved");
  assert.equal(companion.core.listMemory("quant-strategist").some(item =>
    item.memoryType === "validated_rule" && item.title === candidate.title
  ), true);

  const snapshot = await api("/snapshot");
  assert.equal(snapshot.worker.enabled, false, "automatic task execution must stay disabled during this test");
  assert.equal(snapshot.learning.approvedRules, 1);
  assert.ok(ollamaCalls.length >= 20, "the local Ollama HTTP gateway must receive independent model calls across all workflow phases");
  assert.equal(ollamaCalls.every(call => call.model === MODEL_NAME && call.stream === false), true);
  assert.deepEqual(
    [...new Set(roleModelCalls)].sort(),
    ["commander", "data-scout", "evolution-agent", "quant-strategist", "risk-auditor", "ux-intelligence"].sort(),
    "The integration workflow must exercise all six canonical roles through their own model-backed responsibilities.",
  );
});
