import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";

function chunksOf(result) {
  const outputs = Array.isArray(result) ? result : [result];
  return outputs.flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
}

async function buildBrowserBundle(input, name) {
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
        output: { format: name === "DarkFinMoAcceptanceRuntime" ? "es" : "iife", name },
      },
    },
  });
  const chunks = chunksOf(result);
  assert.equal(chunks.length, 1, name + " must build to one self-contained browser chunk.");
  assert.ok(chunks[0].code.length > 1000, name + " bundle must not be empty.");
  return chunks[0].code;
}

const [workerSource, runtimeSource] = await Promise.all([
  buildBrowserBundle("src/browser-agent-os/worker.ts", "DarkFinMoAcceptanceWorker"),
  buildBrowserBundle(".qa/browser-agent-runtime-entry.ts", "DarkFinMoAcceptanceRuntime"),
]);
assert.match(workerSource, /BrowserAgentOSCore/);
assert.match(runtimeSource, /planMissionWithCommander/);
assert.match(runtimeSource, /runBrowserLearningReview/);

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
        const blob = new Blob([source], { type: "text/javascript" });
        super(URL.createObjectURL(blob), options);
      }
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      writable: true,
      value: AcceptanceWorker,
    });
  }, { source: workerSource });

  const acceptanceUrl = baseUrl + "/__darkfinmo-browser-six-role-acceptance__";
  await page.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset=\"utf-8\"><title>DarkFinMo Browser Agent OS six-role acceptance</title></head><body><main id=\"acceptance-root\"></main></body></html>",
  }));
  await page.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const result = await page.evaluate(async ({ modelId }) => {
    const runtime = window.__darkfinmoAcceptanceRuntime;
    if (!runtime) throw new Error("The production Browser Agent OS runtime bundle was not exposed.");
    const client = new runtime.BrowserAgentOSClient();
    const calls = [];
    let activeClaim = null;
    let currentEvidenceFactId = null;
    let currentCalculationId = null;
    const modelRoleCalls = [];
    const taskIds = {};

    const api = async (path, method = "GET", body) => {
      calls.push({ path, method });
      const result = await client.request(path, method, body);
      if (path === "/runtime/claim-next" && result.status === "claimed") activeClaim = result;
      if (path === "/runtime/evidence" && method === "POST") currentEvidenceFactId = result.factId;
      if (path === "/runtime/calculations" && method === "POST") currentCalculationId = result.calcId;
      return result;
    };

    const sharedOutput = {
      openQuestions: [],
      requestReview: false,
      reviewReason: "",
      delegations: [],
    };
    const modelKernel = {
      getStatus: () => ({ loaded: true, modelId }),
      generate: async (messages) => {
        const systemPrompt = String(messages?.[0]?.content ?? "");

        if (systemPrompt.includes("You are Commander, the finance-only mission coordinator.")) {
          modelRoleCalls.push("commander");
          return {
            content: JSON.stringify({
              tasks: [
                { agentId: "data-scout", taskType: "finance_research", objective: "Capture a user-supplied official issuer source.", requiredInput: "An allowlisted HTTPS source capture with separate publication, event and retrieval dates." },
                { agentId: "quant-strategist", taskType: "finance_calculation", objective: "Calculate a deterministic hypothetical change.", requiredInput: "Explicit numeric values, operation and units." },
                { agentId: "ux-intelligence", taskType: "ux_audit", objective: "Review a first-party mobile UX observation.", requiredInput: "A bounded user-supplied observation and reproduction notes." },
                { agentId: "ux-intelligence", taskType: "news_research", objective: "Triage a user-supplied finance news capture.", requiredInput: "Publisher, title, claim, excerpt, URL and separate dates." },
              ],
            }),
            promptTokens: 80,
            generatedTokens: 120,
            inferenceTimeMs: 1,
          };
        }

        if (systemPrompt.includes("You are Commander preparing the accountable mission post-mortem.")) {
          modelRoleCalls.push("commander");
          return {
            content: JSON.stringify({
              summary: "Four finance deliverables completed and each received a separate Risk integrity review.",
              diagnosticThemes: ["Keep research, quantitative work and UX/news outputs separately attributable."],
            }),
            promptTokens: 80,
            generatedTokens: 45,
            inferenceTimeMs: 1,
          };
        }

        if (systemPrompt.includes("You are Evolution Agent, the independent meta-improvement analyst for DarkFinMo.")) {
          modelRoleCalls.push("evolution-agent");
          return {
            content: JSON.stringify({
              summary: "The synthetic mission supports a narrow provenance-preservation lesson; no recurring real-world failure is claimed.",
              candidates: [{
                title: "Keep publication and event dates distinct in news triage",
                ruleText: "Preserve publisher, publication date, event date and retrieval time as separate fields; do not infer event time from publication metadata.",
                agentIds: ["ux-intelligence"],
                sourceReferences: [{ type: "task", id: taskIds.uxNews }],
              }],
              researchFollowups: [],
            }),
            promptTokens: 110,
            generatedTokens: 105,
            inferenceTimeMs: 1,
          };
        }

        if (systemPrompt.includes("You are Risk Auditor reviewing a proposed private agent doctrine rule.")) {
          modelRoleCalls.push("risk-auditor");
          return {
            content: JSON.stringify({
              passed: true,
              explanation: "The narrow provenance rule is supported by the exact completed UX news-triage task and does not claim publisher truth.",
              objections: [],
            }),
            promptTokens: 90,
            generatedTokens: 45,
            inferenceTimeMs: 1,
          };
        }

        if (!activeClaim?.task || !activeClaim?.agentId) {
          throw new Error("A Browser specialist inference was started without an active task claim.");
        }

        const agentId = activeClaim.agentId;
        const task = activeClaim.task;
        modelRoleCalls.push(agentId);
        if (agentId === "risk-auditor") {
          const targetTaskId = task.input?.targetTaskId;
          if (!Object.values(taskIds).includes(targetTaskId)) {
            throw new Error("Risk Auditor received a target outside the six-role Browser acceptance mission.");
          }
          return {
            content: JSON.stringify({
              ...sharedOutput,
              summary: "Reviewed one exact specialist artifact and its task-owned integrity records.",
              findings: ["The persisted verifier must recompute hashes and calculation results."],
              limitations: ["A passing integrity review does not establish source claim truth or publisher authenticity."],
              confidence: 0.8,
              evidenceFactIds: [],
              calculationIds: [],
            }),
            promptTokens: 24,
            generatedTokens: 22,
            inferenceTimeMs: 1,
          };
        }

        let output;
        if (agentId === "data-scout") {
          output = {
            summary: "Captured one synthetic official-domain finance excerpt with source provenance.",
            findings: ["One test-only source record was stored under the Data Scout task."],
            limitations: ["The synthetic source is not a real filing or verified market fact."],
            confidence: 0.55,
            evidenceFactIds: currentEvidenceFactId ? [currentEvidenceFactId] : [],
            calculationIds: [],
          };
        } else if (agentId === "quant-strategist") {
          output = {
            summary: "The hypothetical 100-to-105 input produces a deterministic 5% change.",
            findings: ["The percentage-change result is reproducible from the stored inputs."],
            limitations: ["The calculation is arithmetic only, not a market forecast or recommendation."],
            confidence: 0.75,
            evidenceFactIds: [],
            calculationIds: currentCalculationId ? [currentCalculationId] : [],
          };
        } else if (agentId === "ux-intelligence" && task.taskType === "news_research") {
          output = {
            summary: "Triaged one synthetic financial-news capture and kept its dates distinct.",
            findings: ["Publisher, publication date, event date and retrieval time remain separate fields."],
            limitations: ["No independent corroboration, publisher authentication or claim-truth review was performed."],
            confidence: 0.6,
            evidenceFactIds: currentEvidenceFactId ? [currentEvidenceFactId] : [],
            calculationIds: [],
          };
        } else if (agentId === "ux-intelligence" && task.taskType === "ux_audit") {
          output = {
            summary: "Reviewed a synthetic first-party mobile UX observation.",
            findings: ["The supplied observation describes a layout issue at 320px."],
            limitations: ["No live DOM, telemetry or customer records were accessed."],
            confidence: 0.7,
            evidenceFactIds: [],
            calculationIds: [],
          };
        } else {
          throw new Error("Unexpected Browser specialist task: " + agentId + "/" + task.taskType);
        }

        return {
          content: JSON.stringify({ ...sharedOutput, ...output }),
          promptTokens: 40,
          generatedTokens: 55,
          inferenceTimeMs: 1,
        };
      },
    };

    const health = await api("/health");
    if (health.status !== "ok" || health.mode !== "browser_local") {
      throw new Error("Browser Agent OS worker did not initialize its local IndexedDB core.");
    }
    await runtime.activateSyntheticKernelAttestation(modelId);
    await api("/models/register", "POST", { modelName: modelId });
    for (const agentId of ["commander", "data-scout", "quant-strategist", "ux-intelligence", "risk-auditor"]) {
      await api("/models/assign", "POST", { agentId, modelName: modelId });
    }

    const mission = await api("/missions", "POST", {
      objective: "Synthetic Browser Agent OS finance mission covering official-source capture, deterministic arithmetic, first-party UX review, financial-news triage and independent Risk review.",
      scope: "finance_only",
      priority: 3,
    });
    const plan = await runtime.planMissionWithCommander(api, modelKernel, mission.missionId);
    if (plan.tasks.length !== 4
      || !plan.tasks.some((item) => item.agentId === "ux-intelligence" && item.taskType === "news_research")
      || !plan.tasks.some((item) => item.agentId === "ux-intelligence" && item.taskType === "ux_audit")) {
      throw new Error("Commander did not return the bounded four-lane plan including both UX deliverables.");
    }
    const missionBeforeAssignments = (await api("/missions?limit=120")).missions
      .find((item) => item.missionId === mission.missionId);
    if (missionBeforeAssignments?.tasks?.length !== 0) {
      throw new Error("Commander's plan preview must not silently create specialist tasks.");
    }

    const retrievedAt = new Date().toISOString();
    const specs = [
      {
        key: "dataScout",
        agentId: "data-scout",
        taskType: "finance_research",
        objective: "Capture one synthetic user-supplied official-source excerpt and preserve source metadata.",
        input: { sources: [{
          sourceName: "Synthetic official finance capture",
          publicationDate: "2026-12-09",
          eventDate: "2026-12-08",
          claim: "Synthetic acceptance fixture: Example Holdings Ltd is described as reporting revenue for FY2026; this is not a real issuer claim.",
          sourceLocation: "https://www.sec.gov/Archives/edgar/data/0000000000/darkfinmo-synthetic-acceptance.htm",
          retrievedAtUtc: retrievedAt,
          ttlSeconds: 3600,
          content: "Example Holdings Ltd reported revenue of INR 125 crore for FY2026. This is a synthetic acceptance fixture only and not an issuer filing or a real financial statement.",
        }] },
      },
      {
        key: "quant",
        agentId: "quant-strategist",
        taskType: "finance_calculation",
        objective: "Calculate a hypothetical percentage change from explicit numeric inputs.",
        input: { calculation: { operation: "percent_change", fromValue: 100, toValue: 105 } },
      },
      {
        key: "uxAudit",
        agentId: "ux-intelligence",
        taskType: "ux_audit",
        objective: "Review a user-supplied synthetic 320px mobile UX observation.",
        input: { uxObservations: [{
          observationId: "browser-six-role-mobile-action",
          area: "mobile_layout",
          observation: "At 320px the risk-summary value is pushed below the primary action.",
          severity: "medium",
          viewport: "320x640",
          reproduction: "Open the Finance & News panel at 320px and inspect the risk summary.",
        }] },
      },
      {
        key: "uxNews",
        agentId: "ux-intelligence",
        taskType: "news_research",
        objective: "Triage one synthetic financial-news capture without claiming independent corroboration.",
        input: { newsArticles: [{
          publisher: "Reuters",
          title: "Synthetic DarkFinMo news-triage fixture",
          claim: "Synthetic acceptance fixture only; not a real-world event or market claim.",
          sourceLocation: "https://www.reuters.com/world/asia-pacific/darkfinmo-browser-acceptance-fixture/",
          excerpt: "Synthetic text used only to validate provenance capture, distinct dates and Risk review.",
          publicationDate: "2026-12-09",
          eventDate: "2026-12-08",
          retrievedAtUtc: retrievedAt,
          ttlSeconds: 3600,
        }] },
      },
    ];

    const taskPath = "/missions/" + encodeURIComponent(mission.missionId) + "/tasks";
    for (const spec of specs) {
      const task = await api(taskPath, "POST", {
        agentId: spec.agentId,
        requestedByAgentId: "commander",
        taskType: spec.taskType,
        complexity: "standard",
        objective: spec.objective,
        input: spec.input,
        priority: 3,
      });
      taskIds[spec.key] = task.taskId;
    }

    const queuedMission = (await api("/missions?limit=120")).missions
      .find((item) => item.missionId === mission.missionId);
    const assignedTaskIds = specs.map((spec) => taskIds[spec.key]);
    if (assignedTaskIds.some((taskId) => typeof taskId !== "string")
      || new Set(assignedTaskIds).size !== 4
      || queuedMission?.tasks?.length !== 4
      || !specs.every((spec) => queuedMission.tasks.some((item) =>
        item.taskId === taskIds[spec.key] && item.agentId === spec.agentId && item.taskType === spec.taskType
          && item.status === "queued"
      ))) {
      throw new Error("Commander must persist four distinct exact specialist assignments before execution: "
        + JSON.stringify({ assignedTaskIds, queuedTasks: queuedMission?.tasks?.map((item) => ({
          taskId: item.taskId, agentId: item.agentId, taskType: item.taskType, status: item.status,
        })) }));
    }
    const deliverableIds = [taskIds.dataScout, taskIds.quant, taskIds.uxAudit, taskIds.uxNews];
    for (const spec of specs) {
      const run = await runtime.runBrowserAgentTask(
        api, modelKernel, spec.agentId, undefined, mission.missionId, async () => null,
        { taskId: taskIds[spec.key] },
      );
      if (run.status !== "completed" || !run.taskId || !run.runId || run.workspaceSaved !== true) {
        throw new Error(spec.agentId + "/" + spec.taskType + " did not complete with private workspace writeback: " + JSON.stringify(run));
      }
      if (run.taskId !== taskIds[spec.key]) {
        throw new Error("Browser specialist executed a task other than the exact assigned task.");
      }
    }

    const reviewerTasks = [];
    for (const targetTaskId of deliverableIds) {
      const reviewTask = await api(taskPath, "POST", {
        agentId: "risk-auditor",
        requestedByAgentId: "commander",
        taskType: "risk_review",
        complexity: "standard",
        objective: "Independently verify one exact completed Browser specialist artifact, its task/run lineage and linked source or calculation records.",
        input: { targetTaskId },
        priority: 3,
      });
      reviewerTasks.push(reviewTask);
      const result = await runtime.runBrowserAgentTask(
        api, modelKernel, "risk-auditor", undefined, mission.missionId, async () => null,
        { taskId: reviewTask.taskId },
      );
      if (result.status !== "completed" || result.verification?.passed !== true || result.workspaceSaved !== true) {
        throw new Error("Risk Auditor did not pass the exact task review for " + targetTaskId + ": " + JSON.stringify(result));
      }
      if (result.taskId !== reviewTask.taskId) {
        throw new Error("Risk Auditor executed a different review task than the one just assigned.");
      }
    }

    const missionData = await api("/missions?limit=120");
    const finalMission = missionData.missions.find((item) => item.missionId === mission.missionId);
    const tasks = finalMission?.tasks ?? [];
    const artifacts = (await api("/artifacts?missionId=" + encodeURIComponent(mission.missionId) + "&limit=100")).artifacts;
    const runs = (await api("/runs?limit=200")).runs.filter((item) => item.missionId === mission.missionId);
    const verifications = (await api("/verifications?missionId=" + encodeURIComponent(mission.missionId) + "&limit=100")).verifications;
    const toolInvocations = (await api("/tool-invocations?limit=250")).invocations.filter((item) => item.missionId === mission.missionId);
    const modelInvocations = (await api("/models/invocations?missionId=" + encodeURIComponent(mission.missionId) + "&limit=100")).invocations;
    const missionTaskIds = new Set(tasks.map((item) => item.taskId));
    const checkpoints = (await api("/checkpoints?limit=250")).checkpoints.filter((item) => missionTaskIds.has(item.taskId));
    const vetoes = (await api("/risk-vetoes?missionId=" + encodeURIComponent(mission.missionId))).vetoes;

    if (tasks.length !== 8 || tasks.some((task) => task.status !== "completed")) {
      throw new Error("All four deliverables and four independent Risk review tasks must complete: " + JSON.stringify(tasks.map((item) => [item.agentId, item.taskType, item.status])));
    }
    if (artifacts.length !== 8 || runs.length !== 8 || checkpoints.length !== 8 || toolInvocations.length !== 8) {
      throw new Error("Expected eight task artifacts, runs, checkpoints and registered tool invocations for the four specialist/Risk pairs: "
        + JSON.stringify({
          tasks: tasks.map((item) => ({ taskId: item.taskId, agentId: item.agentId, taskType: item.taskType, status: item.status })),
          artifactCount: artifacts.length,
          runCount: runs.length,
          checkpointCount: checkpoints.length,
          toolInvocationCount: toolInvocations.length,
          deliverableIds,
          reviewerTaskIds: reviewerTasks.map((item) => item.taskId),
        }));
    }
    if (verifications.length !== 4 || verifications.some((item) => item.passed !== true)) {
      throw new Error("Each completed specialist deliverable must have its own passing Risk verification.");
    }
    if (modelInvocations.length !== 9) {
      throw new Error("Expected one Commander plan invocation plus eight task-correlated specialist/Risk model invocations; found " + modelInvocations.length);
    }

    const taskById = new Map(tasks.map((task) => [task.taskId, task]));
    const runByTask = new Map(runs.map((run) => [run.taskId, run]));
    const planInvocations = modelInvocations.filter((item) =>
      item.agentId === "commander" && item.promptTemplateId === "browser-agent-os.commander-plan.v1"
    );
    if (planInvocations.length !== 1 || planInvocations[0].status !== "succeeded"
      || planInvocations[0].taskId !== null || planInvocations[0].taskRunId !== null) {
      throw new Error("Commander's draft planning inference must be persisted separately from task execution.");
    }

    const allTaskRunLinksMatch = tasks.every((task) => {
      const run = runByTask.get(task.taskId);
      return Boolean(run && run.missionId === mission.missionId && run.agentId === task.agentId
        && run.status === "completed" && run.finishedAt === task.completedAt);
    });
    const allModelRunLinksMatch = modelInvocations.filter((item) => item.taskId !== null).every((item) => {
      const run = runByTask.get(item.taskId);
      return Boolean(run && item.missionId === mission.missionId && item.agentId === run.agentId
        && item.taskRunId === run.runId && item.status === "succeeded");
    });
    const receiptChecks = verifications.map((receipt) => {
      const targetTask = taskById.get(receipt.taskId);
      const reviewerTask = taskById.get(receipt.reviewerTaskId);
      const targetRun = runs.find((item) => item.runId === receipt.targetRunId);
      const reviewerRun = runs.find((item) => item.runId === receipt.reviewerRunId);
      const targetArtifact = artifacts.find((item) => item.artifactId === receipt.targetArtifactId);
      const reviewerArtifact = artifacts.find((item) => item.taskId === receipt.reviewerTaskId);
      const invocation = toolInvocations.find((item) => item.invocationId === receipt.reviewerInvocationId);
      return Boolean(targetTask && reviewerTask && targetRun && reviewerRun && targetArtifact && reviewerArtifact && invocation
        && deliverableIds.includes(targetTask.taskId)
        && targetTask.status === "completed" && targetTask.verificationStatus === "passed"
        && reviewerTask.agentId === "risk-auditor" && reviewerTask.taskType === "risk_review"
        && reviewerTask.status === "completed" && reviewerTask.input?.targetTaskId === targetTask.taskId
        && targetRun.taskId === targetTask.taskId && targetRun.agentId === targetTask.agentId
        && targetRun.missionId === mission.missionId && targetRun.status === "completed"
        && targetRun.finishedAt === targetTask.completedAt
        && reviewerRun.taskId === reviewerTask.taskId && reviewerRun.agentId === "risk-auditor"
        && reviewerRun.missionId === mission.missionId && reviewerRun.status === "completed"
        && targetArtifact.taskId === targetTask.taskId && targetArtifact.missionId === mission.missionId
        && targetArtifact.contentHash === receipt.targetArtifactHash
        && targetArtifact.contentHash === targetTask.outputHash
        && reviewerArtifact.contentHash === reviewerTask.outputHash
        && receipt.reviewerAgentId === "risk-auditor" && receipt.reviewerToolId === "evidence-validator"
        && receipt.passed === true && receipt.critical === false
        && typeof receipt.reviewerInputHash === "string" && typeof receipt.reviewerOutputHash === "string"
        && invocation.toolId === "evidence-validator" && invocation.status === "succeeded"
        && invocation.agentId === "risk-auditor" && invocation.taskId === reviewerTask.taskId
        && invocation.runId === reviewerRun.runId && invocation.missionId === mission.missionId
        && invocation.inputHash === receipt.reviewerInputHash
        && invocation.outputHash === receipt.reviewerOutputHash
        && receipt.reviewerRunId === reviewerRun.runId);
    });
    if (!allTaskRunLinksMatch || !allModelRunLinksMatch || receiptChecks.length !== 4 || receiptChecks.some((value) => !value)) {
      throw new Error("A Browser task, model invocation, target artifact, reviewer invocation or independent Risk receipt lost exact mission/task/run lineage.");
    }
    if (vetoes.some((item) => item.critical === true && item.status === "open")) {
      throw new Error("The synthetic all-pass mission unexpectedly created an open critical veto.");
    }

    const claimProjection = await api(
      "/evidence/claim-candidates?missionId=" + encodeURIComponent(mission.missionId)
        + "&sourceTaskId=" + encodeURIComponent(taskIds.dataScout),
    );
    const claimCandidates = claimProjection.candidates ?? [];
    if (claimProjection.readiness !== "risk_passed_unverified_claims_available"
      || claimCandidates.length !== 1
      || claimCandidates[0].sourceTaskId !== taskIds.dataScout
      || claimCandidates[0].claimTruthStatus !== "not_assessed"
      || claimCandidates[0].sourceIndependenceStatus !== "not_assessed") {
      throw new Error("Browser owner review did not receive one exact Risk-reviewed, still-unverified source claim: "
        + JSON.stringify({ readiness: claimProjection.readiness, candidates: claimCandidates }));
    }
    const candidate = claimCandidates[0];
    const firstOwnerDecision = await api("/evidence/claim-dispositions", "POST", {
      missionId: mission.missionId,
      sourceTaskId: taskIds.dataScout,
      candidateId: candidate.candidateId,
      disposition: "more_evidence_required",
      rationale: "The acceptance fixture is explicitly synthetic and has no authentic issuer filing to confirm the statement.",
      requestId: "browser-owner-acceptance-0001",
      expectedPreviousDispositionId: null,
    });
    const replayedOwnerDecision = await api("/evidence/claim-dispositions", "POST", {
      missionId: mission.missionId,
      sourceTaskId: taskIds.dataScout,
      candidateId: candidate.candidateId,
      disposition: "more_evidence_required",
      rationale: "The acceptance fixture is explicitly synthetic and has no authentic issuer filing to confirm the statement.",
      requestId: "browser-owner-acceptance-0001",
      expectedPreviousDispositionId: null,
    });
    if (replayedOwnerDecision.replayed !== true
      || replayedOwnerDecision.dispositionId !== firstOwnerDecision.dispositionId) {
      throw new Error("Browser owner disposition idempotency replay did not return the original record.");
    }
    let staleDecisionRejected = false;
    try {
      await api("/evidence/claim-dispositions", "POST", {
        missionId: mission.missionId,
        sourceTaskId: taskIds.dataScout,
        candidateId: candidate.candidateId,
        disposition: "rejected_after_review",
        rationale: "This stale revision is intentionally rejected by the acceptance test.",
        requestId: "browser-owner-acceptance-0002",
        expectedPreviousDispositionId: null,
      });
    } catch (error) {
      staleDecisionRejected = /expected previous owner disposition/i.test(String(error?.message ?? error));
    }
    if (!staleDecisionRejected) throw new Error("Browser owner review did not reject a stale optimistic revision.");
    const secondOwnerDecision = await api("/evidence/claim-dispositions", "POST", {
      missionId: mission.missionId,
      sourceTaskId: taskIds.dataScout,
      candidateId: candidate.candidateId,
      disposition: "rejected_after_review",
      rationale: "The candidate is a synthetic test statement and is not acceptable as real issuer evidence.",
      requestId: "browser-owner-acceptance-0003",
      expectedPreviousDispositionId: firstOwnerDecision.dispositionId,
    });
    const claimHistory = await api(
      "/evidence/claim-dispositions?missionId=" + encodeURIComponent(mission.missionId)
        + "&sourceTaskId=" + encodeURIComponent(taskIds.dataScout)
        + "&candidateId=" + encodeURIComponent(candidate.candidateId),
    );
    const ownerDispositions = claimHistory.dispositions ?? [];
    if (ownerDispositions.length !== 2
      || ownerDispositions[0].dispositionId !== firstOwnerDecision.dispositionId
      || ownerDispositions[1].dispositionId !== secondOwnerDecision.dispositionId
      || ownerDispositions[1].supersedesDispositionId !== firstOwnerDecision.dispositionId
      || ownerDispositions[1].revision !== 2
      || ownerDispositions.some((item) => item.claimTruthStatus !== "not_assessed"
        || item.sourceIndependenceStatus !== "not_assessed"
        || item.automatedVerification !== "not_performed"
        || item.quantitativeApproval !== "not_approved"
        || item.reviewAuthority !== "browser_local_owner_action")) {
      throw new Error("Browser owner disposition history lost append-only revisions or unverified claim boundaries: "
        + JSON.stringify(ownerDispositions));
    }

    const [commanderWorkspace, scoutWorkspace, quantWorkspace, uxWorkspace, riskWorkspace] = await Promise.all([
      api("/workspaces/commander"),
      api("/workspaces/data-scout"),
      api("/workspaces/quant-strategist"),
      api("/workspaces/ux-intelligence"),
      api("/workspaces/risk-auditor"),
    ]);
    const ownTaskResult = (workspace, agentId, expectedIds) => expectedIds.every((taskId) =>
      workspace.entries.some((entry) => entry.agentId === agentId && entry.visibility === "private"
        && entry.entryType === "task_result" && entry.sourceTaskId === taskId && entry.createdByAgentId === agentId)
    );
    if (!commanderWorkspace.entries.some((entry) => entry.agentId === "commander" && entry.entryType === "plan" && entry.visibility === "private")
      || !ownTaskResult(scoutWorkspace, "data-scout", [taskIds.dataScout])
      || !ownTaskResult(quantWorkspace, "quant-strategist", [taskIds.quant])
      || !ownTaskResult(uxWorkspace, "ux-intelligence", [taskIds.uxAudit, taskIds.uxNews])
      || !ownTaskResult(riskWorkspace, "risk-auditor", reviewerTasks.map((item) => item.taskId))) {
      throw new Error("Each Browser employee must retain its own private plan or exact task-linked results.");
    }

    const learning = await runtime.runBrowserLearningReview(api, modelKernel, mission.missionId, () => {}, {});
    if (learning.review.status !== "completed" || learning.rules.length !== 1
      || learning.rules[0].status !== "candidate" || learning.rules[0].riskStatus !== "passed"
      || learning.evolutionMemorySaved !== true || learning.modelWeightsChanged !== false) {
      throw new Error("Evolution's governed learning review did not persist one inactive Risk-reviewed candidate and its own private memory.");
    }
    const evolutionMemory = (await api("/memory?agentId=evolution-agent&limit=20")).memories;
    if (!evolutionMemory.some((item) => item.missionId === mission.missionId && item.source === "evolution-agent-governed-review")) {
      throw new Error("Evolution's governed review did not persist its mission-linked private lesson.");
    }

    const workerStatus = await api("/worker/status");
    if (workerStatus.enabled !== false || workerStatus.automaticExecution !== false) {
      throw new Error("The Browser all-role acceptance must leave automatic execution disabled.");
    }
    if (["completed", "cancelled"].includes(String(finalMission.status))) {
      throw new Error("Read-only verification and learning must not auto-close the finance mission.");
    }

    const expectedRoles = ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"];
    if (!expectedRoles.every((agentId) => modelRoleCalls.includes(agentId))) {
      throw new Error("The Browser integration did not exercise each canonical role through its own model responsibility: " + JSON.stringify(modelRoleCalls));
    }

    await client.dispose();
    return {
      missionId: mission.missionId,
      plannedTaskTypes: plan.tasks.map((item) => [item.agentId, item.taskType]),
      taskCount: tasks.length,
      verifiedDeliverableCount: verifications.length,
      completedRiskReviewCount: reviewerTasks.length,
      modelInvocationCount: modelInvocations.length,
      commanderPlanInvocation: planInvocations[0].runId,
      evolutionReviewId: learning.review.reviewId,
      evolutionCandidateId: learning.rules[0].ruleId,
      evolutionMemorySaved: learning.evolutionMemorySaved,
      ownerDispositionCount: ownerDispositions.length,
      ownerDispositionRevision: secondOwnerDecision.revision,
      allSixRoleCallsObserved: expectedRoles.every((agentId) => modelRoleCalls.includes(agentId)),
      workerDisabled: workerStatus.enabled === false,
      missionRemainsOpen: finalMission.status === "running",
      modelRoleCalls,
    };
  }, { modelId });

  // Re-open the real Mission Control UI in the same browser profile used by the
  // synthetic six-role runtime above. The UI must read the exact local claim
  // ledger, append a new owner revision, and restore it after a full page reload.
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.locator('#sidebar .nav button[data-page="mission-control"]').click();
  await page.locator("#missionControlMount .mission-control").waitFor({ state: "visible" });
  const missionRow = page.locator(".mc-mission-row").filter({
    hasText: "Synthetic Browser Agent OS finance mission covering official-source capture",
  });
  await missionRow.waitFor({ state: "visible" });
  await missionRow.click();
  const ownerReview = page.locator(".mc-owner-review");
  await ownerReview.getByRole("heading", { name: "Owner review · Data Scout claims", exact: true })
    .waitFor({ state: "visible" });
  const claimOption = ownerReview.locator(".mc-owner-claim-option").first();
  await claimOption.waitFor({ state: "visible" });
  await claimOption.click();
  await ownerReview.locator(".mc-owner-history").getByText("Owner decision history · 2 revision(s)", { exact: true })
    .waitFor({ state: "visible" });
  await ownerReview.locator("select").selectOption("supported_after_review");
  await ownerReview.locator("textarea").fill(
    "Reviewed the synthetic claim in Mission Control; its source is not independently verified.",
  );
  await ownerReview.getByRole("button", { name: "Record owner disposition", exact: true }).click();
  await page.getByText(/Local browser owner disposition saved\./).waitFor({ state: "visible" });
  await ownerReview.locator(".mc-owner-history").getByText(
    "Owner decision history · 3 revision(s)", { exact: true },
  ).waitFor({ state: "visible" });
  await ownerReview.locator(".mc-owner-history").getByText(
    /Revision 3 · supported after review/i,
  ).waitFor({ state: "visible" });

  // Reload the whole app: the third decision and all prior revisions must be
  // recovered from this browser profile's persistent Browser Agent OS ledger.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('#sidebar .nav button[data-page="mission-control"]').click();
  await page.locator("#missionControlMount .mission-control").waitFor({ state: "visible" });
  const restoredMissionRow = page.locator(".mc-mission-row").filter({
    hasText: "Synthetic Browser Agent OS finance mission covering official-source capture",
  });
  await restoredMissionRow.waitFor({ state: "visible" });
  await restoredMissionRow.click();
  const restoredOwnerReview = page.locator(".mc-owner-review");
  await restoredOwnerReview.locator(".mc-owner-history").getByText(
    "Owner decision history · 3 revision(s)", { exact: true },
  ).waitFor({ state: "visible" });
  await restoredOwnerReview.locator(".mc-owner-history").getByText(
    /Revision 3 · supported after review/i,
  ).waitFor({ state: "visible" });
  assert.deepEqual(pageErrors, [], "The Mission Control owner-review click-through must not emit uncaught browser errors.");

  result.ownerDispositionUiRevision = 3;
  result.ownerDispositionUiReloaded = true;
  assert.equal(result.taskCount, 8);
  assert.equal(result.verifiedDeliverableCount, 4);
  assert.equal(result.completedRiskReviewCount, 4);
  assert.equal(result.modelInvocationCount, 9);
  assert.equal(result.allSixRoleCallsObserved, true);
  assert.equal(result.evolutionMemorySaved, true);
  assert.equal(result.ownerDispositionCount, 2);
  assert.equal(result.ownerDispositionRevision, 2);
  assert.equal(result.ownerDispositionUiRevision, 3);
  assert.equal(result.ownerDispositionUiReloaded, true);
  assert.equal(result.workerDisabled, true);
  assert.equal(result.missionRemainsOpen, true);
  assert.deepEqual(pageErrors, []);
  console.log(JSON.stringify({ browserAgentOsSixRoleMission: result }, null, 2));
} finally {
  await browser.close();
}
