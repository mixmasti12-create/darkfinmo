import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";

function chunksOf(result) {
  const outputs = Array.isArray(result) ? result : [result];
  return outputs.flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
}

async function buildBrowserBundle(input, name, format) {
  const result = await viteBuild({
    configFile: false,
    logLevel: "error",
    root: process.cwd(),
    build: {
      write: false,
      minify: false,
      target: "es2022",
      rollupOptions: {
        input: resolve(process.cwd(), input),
        output: { format, name },
      },
    },
  });
  const entryChunk = chunksOf(result).find((chunk) => chunk.isEntry);
  assert.ok(entryChunk, name + " must produce a browser entry chunk.");
  assert.ok(entryChunk.code.length > 1000, name + " entry bundle must not be empty.");
  return entryChunk.code;
}

const [workerSource, runtimeSource] = await Promise.all([
  buildBrowserBundle("src/browser-agent-os/worker.ts", "DarkFinMoQuantSensitivityWorker", "iife"),
  buildBrowserBundle(".qa/browser-agent-quant-sensitivity-entry.ts", "DarkFinMoQuantSensitivityRuntime", "es"),
]);

assert.match(workerSource, /BrowserAgentOSCore/, "The Worker bundle must contain the production IndexedDB core.");
assert.match(runtimeSource, /runBrowserAgentTask/, "The runtime bundle must contain the production specialist executor.");

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  isMobile: false,
  deviceScaleFactor: 1,
});
const page = await context.newPage();
page.setDefaultTimeout(25_000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  await context.addInitScript(({ source }) => {
    const NativeWorker = globalThis.Worker;
    class AcceptanceWorker extends NativeWorker {
      constructor(_url, options) {
        const blobUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        super(blobUrl, options);
      }
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      writable: true,
      value: AcceptanceWorker,
    });
  }, { source: workerSource });

  const acceptanceUrl = baseUrl + "/__darkfinmo-browser-quant-sensitivity-reload__";
  await page.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset=\"utf-8\"><title>Browser Quant sensitivity recovery acceptance</title></head><body><main id=\"acceptance-root\"></main></body></html>",
  }));
  const response = await page.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Chromium must load the isolated same-origin acceptance page.");
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const seeded = await page.evaluate(async ({ modelId }) => {
    const bundle = window.__darkfinmoBrowserQuantSensitivity;
    if (!bundle) throw new Error("The source-bound Quant acceptance runtime was not installed.");
    const client = new bundle.BrowserAgentOSClient();
    const api = (path, method = "GET", body = {}) => client.request(path, method, body);
    await client.health();

    const mission = await api("/missions", "POST", {
      objective: "Synthetic Browser Agent OS source-bound Quant sensitivity and reload recovery acceptance.",
      scope: "finance_only",
      priority: 2,
    });
    if (!mission?.missionId) throw new Error("The isolated Browser Agent OS mission was not created.");

    await bundle.activateSyntheticKernelAttestation(modelId);
    await api("/models/register", "POST", { modelName: modelId });
    for (const agentId of ["data-scout", "quant-strategist", "risk-auditor"]) {
      await api("/models/assign", "POST", { agentId, modelName: modelId });
    }

    const retrievedAtUtc = new Date().toISOString();
    const sourceClaim = "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.";
    const dataScoutTask = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      objective: "Persist one synthetic issuer excerpt with a comparable financial metric for source-bound sensitivity testing.",
      priority: 3,
      input: {
        sources: [{
          sourceName: "Synthetic issuer filing fixture (test-only; not an RBI publication)",
          publicationDate: "2026-12-07",
          eventDate: "2026-12-07",
          claim: sourceClaim,
          sourceLocation: "https://rbi.org.in/SyntheticAcceptanceFixture",
          content: sourceClaim,
          retrievedAtUtc,
          ttlSeconds: 3600,
        }],
      },
    });
    if (!dataScoutTask?.taskId) throw new Error("The Data Scout source-capture task was not queued.");

    const modelKernel = {
      getStatus: () => ({ loaded: true, modelId }),
      generate: async (messages) => {
        const prompt = String(messages?.[1]?.content ?? "");
        const payloadStart = prompt.indexOf("\n");
        const payload = payloadStart >= 0 ? JSON.parse(prompt.slice(payloadStart + 1)) : {};
        const localTool = payload.localTool && typeof payload.localTool === "object" ? payload.localTool : {};
        const evidenceFactIds = Array.isArray(localTool.evidenceFactIds)
          ? localTool.evidenceFactIds.filter((id) => typeof id === "string")
          : [];
        const calculationIds = Array.isArray(localTool.calculationIds)
          ? localTool.calculationIds.filter((id) => typeof id === "string")
          : [];
        return {
          content: JSON.stringify({
            summary: "Completed a bounded synthetic finance task using only the persisted local tool result.",
            findings: ["The model response references only evidence and calculation IDs supplied by the local tool."],
            limitations: ["Synthetic acceptance fixture only; no issuer page was fetched and no claim truth or source independence was assessed."],
            openQuestions: [],
            confidence: 0.9,
            evidenceFactIds,
            calculationIds,
            requestReview: false,
            reviewReason: "",
            delegations: [],
          }),
          promptTokens: 20,
          generatedTokens: 30,
          inferenceTimeMs: 1,
        };
      },
    };
    const runTask = (agentId, taskId) => bundle.runBrowserAgentTask(
      api,
      modelKernel,
      agentId,
      undefined,
      mission.missionId,
      undefined,
      { taskId },
    );

    const dataScoutRun = await runTask("data-scout", dataScoutTask.taskId);
    if (dataScoutRun.status !== "completed") {
      throw new Error("Data Scout did not complete the source capture: " + JSON.stringify(dataScoutRun));
    }

    const sourceRiskTask = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "risk-auditor",
      requestedByAgentId: "commander",
      taskType: "risk_review",
      objective: "Independently verify the completed synthetic Data Scout source task before it can supply a Quant base value.",
      priority: 3,
      input: { targetTaskId: dataScoutTask.taskId },
    });
    const sourceRiskRun = await runTask("risk-auditor", sourceRiskTask.taskId);
    if (sourceRiskRun.status !== "completed" || sourceRiskRun.verification?.passed !== true) {
      throw new Error("Risk Auditor did not pass the source evidence integrity review: " + JSON.stringify(sourceRiskRun));
    }

    const projection = await api(
      "/quant-source-candidates?missionId=" + encodeURIComponent(mission.missionId)
        + "&sourceTaskId=" + encodeURIComponent(dataScoutTask.taskId),
    );
    if (projection.readiness !== "risk_passed_unverified_candidates_available"
      || !Array.isArray(projection.candidates) || projection.candidates.length !== 1) {
      throw new Error("The Risk-passed source candidate was not exposed by the persistent Browser Agent OS ledger: " + JSON.stringify(projection));
    }
    const candidate = projection.candidates[0];
    if (candidate.normalizedValue !== 1_200_000_000
      || candidate.claimTruthStatus !== "not_assessed"
      || candidate.sourceIndependenceStatus !== "not_assessed") {
      throw new Error("The candidate value or its unassessed truth/independence boundary changed.");
    }

    const quantTask = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "quant-strategist",
      requestedByAgentId: "commander",
      taskType: "finance_calculation",
      objective: "Calculate bull, base and stress sensitivities from the exact Risk-reviewed source candidate without accepting a caller-supplied base value.",
      priority: 3,
      input: {
        calculation: {
          operation: "scenario_sensitivity",
          bullChangePercent: 25,
          baseChangePercent: 0,
          stressChangePercent: -20,
        },
        sourceBinding: {
          sourceTaskId: dataScoutTask.taskId,
          candidateId: candidate.candidateId,
          sourceFactId: candidate.sourceFactId,
        },
      },
    });
    const quantRun = await runTask("quant-strategist", quantTask.taskId);
    if (quantRun.status !== "completed") {
      throw new Error("Source-bound Quant sensitivity did not complete: " + JSON.stringify(quantRun));
    }

    const calculations = await api("/calculations?missionId=" + encodeURIComponent(mission.missionId));
    const calculation = calculations.calculations.find((item) => item.taskId === quantTask.taskId);
    if (!calculation
      || calculation.operation !== "scenario_sensitivity"
      || calculation.inputs?.baseValue !== candidate.normalizedValue
      || calculation.inputs?.sourceBinding?.candidateId !== candidate.candidateId
      || calculation.inputs?.sourceCandidateSnapshot?.sourceFactId !== candidate.sourceFactId
      || !calculation.inputHash || !calculation.resultHash) {
      throw new Error("The persisted sensitivity did not retain its exact source-derived input snapshot and hashes.");
    }
    const scenarios = calculation.result?.scenarios;
    if (!Array.isArray(scenarios) || scenarios.length !== 3
      || scenarios[0].value !== 1_500_000_000
      || scenarios[1].value !== 1_200_000_000
      || scenarios[2].value !== 960_000_000) {
      throw new Error("The persisted bull/base/stress calculation values do not match deterministic recomputation: " + JSON.stringify(calculation.result));
    }

    const quantRiskTask = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "risk-auditor",
      requestedByAgentId: "commander",
      taskType: "risk_review",
      objective: "Independently verify the source-bound Quant sensitivity, calculation hashes and source-candidate lineage after page reload.",
      priority: 3,
      input: { targetTaskId: quantTask.taskId },
    });
    const beforeReload = (await api("/missions?limit=120")).missions
      .find((item) => item.missionId === mission.missionId);
    if (!beforeReload
      || beforeReload.tasks.find((item) => item.taskId === quantTask.taskId)?.status !== "completed"
      || beforeReload.tasks.find((item) => item.taskId === quantTask.taskId)?.verificationStatus !== "pending"
      || beforeReload.tasks.find((item) => item.taskId === quantRiskTask.taskId)?.status !== "queued") {
      throw new Error("The source-bound calculation and its separate queued Risk review were not ready for reload recovery.");
    }

    await client.dispose();
    return {
      missionId: mission.missionId,
      dataScoutTaskId: dataScoutTask.taskId,
      sourceRiskTaskId: sourceRiskTask.taskId,
      quantTaskId: quantTask.taskId,
      quantRiskTaskId: quantRiskTask.taskId,
      candidateId: candidate.candidateId,
      sourceFactId: candidate.sourceFactId,
      calculationId: calculation.calcId,
      baseValue: calculation.inputs.baseValue,
      scenarioValues: scenarios.map((item) => item.value),
    };
  }, { modelId });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const riskAfterReload = await page.evaluate(async ({ modelId, saved }) => {
    const bundle = window.__darkfinmoBrowserQuantSensitivity;
    if (!bundle) throw new Error("The Browser Agent OS acceptance bundle did not reload.");
    const client = new bundle.BrowserAgentOSClient();
    const api = (path, method = "GET", body = {}) => client.request(path, method, body);
    await client.health();

    const mission = (await api("/missions?limit=120")).missions
      .find((item) => item.missionId === saved.missionId);
    if (!mission) throw new Error("The finance mission disappeared after a page reload.");
    const quantTask = mission.tasks.find((item) => item.taskId === saved.quantTaskId);
    const riskTask = mission.tasks.find((item) => item.taskId === saved.quantRiskTaskId);
    if (quantTask?.status !== "completed" || quantTask?.verificationStatus !== "pending"
      || riskTask?.status !== "queued") {
      throw new Error("The completed Quant task or its separate queued Risk task did not survive reload.");
    }

    const calculations = await api("/calculations?missionId=" + encodeURIComponent(saved.missionId));
    const calculation = calculations.calculations.find((item) => item.calcId === saved.calculationId);
    if (!calculation || calculation.inputs?.baseValue !== saved.baseValue
      || calculation.inputs?.sourceBinding?.candidateId !== saved.candidateId
      || calculation.inputs?.sourceCandidateSnapshot?.sourceFactId !== saved.sourceFactId
      || !calculation.inputHash || !calculation.resultHash) {
      throw new Error("The source-derived calculation snapshot or integrity hashes were not restored after reload.");
    }

    const projection = await api(
      "/quant-source-candidates?missionId=" + encodeURIComponent(saved.missionId)
        + "&sourceTaskId=" + encodeURIComponent(saved.dataScoutTaskId),
    );
    if (projection.readiness !== "risk_passed_unverified_candidates_available"
      || !projection.candidates?.some((item) => item.candidateId === saved.candidateId
        && item.sourceFactId === saved.sourceFactId)) {
      throw new Error("The exact Risk-reviewed source candidate could not be re-resolved after reload.");
    }

    const modelKernel = {
      getStatus: () => ({ loaded: true, modelId }),
      generate: async (messages) => {
        const prompt = String(messages?.[1]?.content ?? "");
        const payloadStart = prompt.indexOf("\n");
        const payload = payloadStart >= 0 ? JSON.parse(prompt.slice(payloadStart + 1)) : {};
        const localTool = payload.localTool && typeof payload.localTool === "object" ? payload.localTool : {};
        const evidenceFactIds = Array.isArray(localTool.evidenceFactIds)
          ? localTool.evidenceFactIds.filter((id) => typeof id === "string")
          : [];
        const calculationIds = Array.isArray(localTool.calculationIds)
          ? localTool.calculationIds.filter((id) => typeof id === "string")
          : [];
        return {
          content: JSON.stringify({
            summary: "Risk Auditor independently reviewed the restored source-bound Quant artifact and its linked records.",
            findings: ["The exact task artifact, source evidence and deterministic sensitivity calculation were checked."],
            limitations: ["The underlying synthetic source claim remains unverified; no forecast or investment recommendation is produced."],
            openQuestions: [],
            confidence: 0.9,
            evidenceFactIds,
            calculationIds,
            requestReview: false,
            reviewReason: "",
            delegations: [],
          }),
          promptTokens: 20,
          generatedTokens: 30,
          inferenceTimeMs: 1,
        };
      },
    };
    const result = await bundle.runBrowserAgentTask(
      api,
      modelKernel,
      "risk-auditor",
      undefined,
      saved.missionId,
      undefined,
      { taskId: saved.quantRiskTaskId },
    );
    if (result.status !== "completed" || result.verification?.passed !== true) {
      throw new Error("Risk Auditor could not verify the restored Quant task after reload: " + JSON.stringify(result));
    }
    const checks = result.verification.checks ?? {};
    for (const key of [
      "taskCompleted",
      "targetRunBound",
      "targetArtifactRunBound",
      "artifactExists",
      "artifactHashMatchesTask",
      "evidenceLinksExist",
      "evidenceFresh",
      "calculationLinksExist",
      "calculationHashesMatch",
      "independentRecalculationsPass",
      "sourceCandidateLineagePass",
      "outputRequirementsPass",
    ]) {
      if (checks[key] !== true) {
        throw new Error("Post-reload Risk verification did not pass " + key + ": " + JSON.stringify(checks));
      }
    }
    const verifications = await api("/verifications?missionId=" + encodeURIComponent(saved.missionId));
    const receipt = verifications.verifications.find((item) =>
      item.taskId === saved.quantTaskId && item.reviewerTaskId === saved.quantRiskTaskId);
    if (!receipt || receipt.passed !== true || receipt.critical !== false) {
      throw new Error("The exact source-bound Quant task did not receive a persisted invocation-bound Risk receipt.");
    }

    await client.dispose();
    return {
      riskReviewTaskId: result.taskId,
      verificationId: result.verification.verificationId,
      passed: result.verification.passed,
      checks,
      receiptReviewerInvocationId: receipt.reviewerInvocationId,
    };
  }, { modelId, saved: seeded });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const restoredRiskOutput = await page.evaluate(async ({ saved, risk }) => {
    const bundle = window.__darkfinmoBrowserQuantSensitivity;
    if (!bundle) throw new Error("The Browser Agent OS acceptance bundle did not restore for final receipt inspection.");
    const client = new bundle.BrowserAgentOSClient();
    await client.health();
    const api = (path) => client.request(path);
    const [missionData, artifactData, verificationData, calculationData] = await Promise.all([
      api("/missions?limit=120"),
      api("/artifacts?missionId=" + encodeURIComponent(saved.missionId)),
      api("/verifications?missionId=" + encodeURIComponent(saved.missionId)),
      api("/calculations?missionId=" + encodeURIComponent(saved.missionId)),
    ]);
    const mission = missionData.missions.find((item) => item.missionId === saved.missionId);
    const quantTask = mission?.tasks.find((item) => item.taskId === saved.quantTaskId);
    const reviewerTask = mission?.tasks.find((item) => item.taskId === saved.quantRiskTaskId);
    const reviewerArtifact = artifactData.artifacts.find((item) =>
      item.taskId === saved.quantRiskTaskId && item.artifactType === "risk_verification_result");
    const receipt = verificationData.verifications.find((item) =>
      item.taskId === saved.quantTaskId && item.reviewerTaskId === saved.quantRiskTaskId);
    const calculation = calculationData.calculations.find((item) => item.calcId === saved.calculationId);
    if (quantTask?.verificationStatus !== "passed"
      || reviewerTask?.status !== "completed"
      || !reviewerArtifact?.content || reviewerArtifact.content.passed !== true
      || reviewerArtifact.content.targetTaskId !== saved.quantTaskId
      || reviewerArtifact.content.checks?.sourceCandidateLineagePass !== true
      || !receipt || receipt.passed !== true
      || !calculation || calculation.inputs?.sourceBinding?.candidateId !== saved.candidateId) {
      throw new Error("The Risk review result, exact target receipt or source-bound calculation did not persist across the second reload.");
    }
    await client.dispose();
    return {
      quantVerificationStatus: quantTask.verificationStatus,
      riskTaskStatus: reviewerTask.status,
      riskArtifactId: reviewerArtifact.artifactId,
      verificationId: receipt.verificationId,
      lineagePassed: reviewerArtifact.content.checks.sourceCandidateLineagePass,
      calculationId: calculation.calcId,
      firstRiskRunPassed: risk.passed,
    };
  }, { saved: seeded, risk: riskAfterReload });

  assert.equal(riskAfterReload.passed, true);
  assert.equal(restoredRiskOutput.quantVerificationStatus, "passed");
  assert.equal(restoredRiskOutput.riskTaskStatus, "completed");
  assert.equal(restoredRiskOutput.lineagePassed, true);
  assert.deepEqual(pageErrors, [], "The acceptance pages must not raise uncaught browser errors.");

  console.log(JSON.stringify({
    ok: true,
    acceptance: "Browser IndexedDB source-candidate -> source Risk receipt -> source-bound Quant sensitivity -> page reload -> independent Risk verification -> second reload receipt recovery",
    fixtureBoundary: "Synthetic issuer excerpt only. This verifies application-level integrity and persistence, not source truth or independent corroboration.",
    seeded,
    riskAfterReload,
    restoredRiskOutput,
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
