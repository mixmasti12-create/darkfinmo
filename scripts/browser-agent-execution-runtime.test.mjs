import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  planMissionWithCommander,
  runBrowserAgentTask,
  assertQueuedTaskInferenceAuthorization,
  revalidateQueuedBrowserAgentRoleInference,
} from "../src/browser-agent-os/execution-runtime.ts";
import { resolveBrowserAgentTool } from "../src/browser-agent-os/tool-manifest.mjs";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Page runtime uses the injected shared Model Centre and does not create another model or worker", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.doesNotMatch(runtime, /CreateWebWorkerMLCEngine|new Worker|WebLLMEngine/);
  assert.doesNotMatch(runtime, /\bfetch\s*\(|XMLHttpRequest|WebSocket/);
  assert.match(runtime, /\/runtime\/verify-task/);
});

test("Each specialist uses only its fixed task tool and explicit local inputs", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const contract = await read("src/browser-agent-os/runtime-contract.mjs");
  for (const route of ["/runtime/evidence", "/runtime/calculations", "/runtime/invocations", "/runtime/checkpoint", "/runtime/complete"]) {
    assert.ok(runtime.includes(route), "Missing runtime persistence route " + route);
  }
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(contract, /exactly one completed task ID/);
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.doesNotMatch(runtime, /\bfetch\s*\(|https:\/\/api\./i);
  assert.match(runtime, /resolveBusinessCapabilityTaskAssignment/);
  assert.match(runtime, /business capability mapping is missing or mismatched/);
});

test("Risk Auditor delegates the integrity decision to the independent persistent verifier", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(core, /Only Risk Auditor may verify another agent's completed artifact/);
  assert.match(core, /targetRunCandidates/);
  assert.match(core, /item\.finishedAt === targetTask\.completedAt/);
  assert.match(core, /targetArtifacts\.length !== 1/);
  assert.match(core, /targetRunBound/);
  assert.match(core, /targetArtifactRunBound/);
  assert.match(core, /reviewerTaskId, reviewerRunId/);
  assert.match(core, /reviewerToolId, reviewerInvocationId, reviewerInputHash, reviewerOutputHash/);
  assert.match(core, /invocationId: reviewerInvocationId/);
  assert.match(core, /inputHash: reviewerInputHash, outputHash: reviewerOutputHash/);
  assert.match(core, /artifactHashMatchesTask/);
  assert.match(core, /independentRecalculationsPass/);
  assert.match(core, /tx\.objectStore\("riskVetoes"\)\.add\(veto\)/);
  assert.match(core, /critical: true, status: "open"/);
});

test("Commander previews a draft and cannot bypass an open critical veto", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  assert.match(runtime, /\/runtime\/verify-task/);
  const commander = runtime.slice(runtime.indexOf("export async function planMissionWithCommander"));
  assert.ok(!commander.includes("/tasks"), "Commander may preview but cannot queue specialist tasks automatically.");
});

test("Commander may plan UX Intelligence news triage as a separate bounded research deliverable", async () => {
  const missionId = "mission-commander-news-plan";
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const calls = [];
  const api = async (path, method = "GET", body) => {
    calls.push({ path, method, body });
    if (path === "/models/assignments") {
      return { assignments: [{ agentId: "commander", modelName: modelId }] };
    }
    if (path === "/agents") {
      return { agents: [{ agentId: "commander", status: "active", permissions: ["tasks.assign", "tasks.review"] }] };
    }
    if (path === "/missions?limit=120") {
      return { missions: [{ missionId, objective: "Review issuer facts, calculations, UX and relevant financial news.", tasks: [] }] };
    }
    if (path === "/risk-vetoes?missionId=" + missionId) return { vetoes: [] };
    if (path === "/runtime/model-invocations" || path === "/workspaces/entries") return { saved: true };
    throw new Error("Unexpected Commander planning route: " + path);
  };
  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId }),
    generate: async (_messages, _options, authorize) => {
      await authorize?.();
      const result = {
        content: JSON.stringify({ tasks: [
          { agentId: "data-scout", taskType: "finance_research", objective: "Capture a permitted official issuer source.", requiredInput: "User-supplied HTTPS source capture." },
          { agentId: "quant-strategist", taskType: "finance_calculation", objective: "Calculate a deterministic issuer ratio.", requiredInput: "Explicit numeric inputs and units." },
          { agentId: "ux-intelligence", taskType: "ux_audit", objective: "Review a user-supplied mobile UX observation.", requiredInput: "A bounded first-party observation." },
          { agentId: "ux-intelligence", taskType: "news_research", objective: "Triage a user-supplied financial-news capture.", requiredInput: "Publisher, title, excerpt, URL and separate dates." },
        ] }),
      };
      await authorize?.();
      return result;
    },
  };

  const plan = await planMissionWithCommander(api, modelKernel, missionId);
  assert.deepEqual(plan.tasks.map((item) => [item.agentId, item.taskType]), [
    ["data-scout", "finance_research"],
    ["quant-strategist", "finance_calculation"],
    ["ux-intelligence", "ux_audit"],
    ["ux-intelligence", "news_research"],
  ]);
  assert.equal(plan.missionId, missionId);
  assert.match(plan.note, /No specialist task was created automatically/);
  assert.equal(calls.filter((item) => item.path === "/runtime/model-invocations").length, 1);
  assert.equal(calls.filter((item) => item.path === "/workspaces/entries").length, 1);
  assert.equal(calls.some((item) => item.path.endsWith("/tasks")), false,
    "A draft plan must never queue specialist work.");
});

test("Commander records every explicit planning inference as a distinct invocation attempt", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  assert.ok(runtime.includes("const planAttemptId = globalThis.crypto?.randomUUID?.();"));
  assert.ok(runtime.includes('const planIdempotencyKey = "commander-plan:" + missionId + ":" + planAttemptId;'));
  assert.match(runtime, /\/runtime\/verify-task/);
});

test("Specialist execution is one-task-per-click; no background worker is started", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(core, /User-triggered agent run started/);
  assert.match(core, /automaticExecution: false/);
  assert.match(core, /Browser Agent OS automatic execution is disabled/);
});


test("Agent task claims are scoped to the selected mission", async () => {
  const [runtime, core, mission] = await Promise.all([
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(core, /claimNextTask\([\s\S]*claimOptions: \{ taskId\?: string \| null; autoDispatchOnly\?: boolean \}/);
  assert.match(core, /String\(item\.taskId \?\? ""\) === requestedTaskId/);
  assert.match(core, /autoDispatchOnly[\s\S]*?autoDispatch === true/);
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(core, /An exact task claim requires a valid task ID/);
  assert.match(core, /Automatic task claims require an exact task ID/);
  assert.match(mission, /task\.missionId === selectedMissionId/);
  assert.match(mission, /value="ux_audit">UX review/);
  assert.match(mission, /value="news_research">News research/);
  assert.match(mission, /uxObservations/);
});

test("automatic execution sends an exact task ID and requires explicit autoDispatch approval", async () => {
  const missionId = "auto-claim-mission";
  const taskId = "auto-approved-task";
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const calls = [];
  const mission = {
    missionId,
    scope: "finance_only",
    intakeSource: "commander-created",
    tasks: [{
      taskId,
      missionId,
      agentId: "data-scout",
      taskType: "finance_research",
      status: "queued",
      input: { autoDispatch: true },
    }],
  };
  const api = async (path, method = "GET", body) => {
    calls.push({ path, method, body });
    if (path === "/models/assignments") return { assignments: [{ agentId: "data-scout", modelName: modelId }] };
    if (path === "/missions?limit=200") return { missions: [mission] };
    if (path === "/runtime/claim-next") return { status: "idle", agentId: "data-scout" };
    throw new Error("Unexpected API route: " + path);
  };
  const kernel = { getStatus: () => ({ loaded: true, modelId }) };
  const result = await runBrowserAgentTask(
    api, kernel, "data-scout", undefined, missionId, undefined,
    { taskId, autoDispatchOnly: true },
  );
  assert.equal(result.status, "idle");
  const claim = calls.find((call) => call.path === "/runtime/claim-next");
  assert.deepEqual(claim?.body, {
    agentId: "data-scout",
    missionId,
    taskId,
    autoDispatchOnly: true,
  });

  calls.length = 0;
  const rejected = await runBrowserAgentTask(
    api, kernel, "data-scout", undefined, missionId, undefined,
    { autoDispatchOnly: true },
  );
  assert.equal(rejected.status, "blocked");
  assert.match(rejected.error, /exact task selected/);
  assert.equal(calls.some((call) => call.path === "/runtime/claim-next"), false,
    "Automatic execution must not fall back to a broad mission claim.");
});

test("UX Intelligence preserves each source while adding unverified event and duplicate candidates", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const identity = await read("src/browser-agent-os/news-event-identity.mjs");
  const missionControl = await read("src/mission-control.tsx");
  assert.match(runtime, /\/runtime\/verify-task/);
  const newsStart = runtime.indexOf("const eventIdentity = buildNewsEventGroups(articles);");
  const evidenceContent = runtime.indexOf("content: [", newsStart);
  const identityContext = runtime.indexOf('"Event identity candidate: "', evidenceContent);
  const sourceExcerpt = runtime.indexOf('"Publisher excerpt: " + excerpt', evidenceContent);
  assert.ok(newsStart >= 0 && evidenceContent > newsStart && identityContext < sourceExcerpt,
    "Event identity context must precede the excerpt so Risk Auditor receives it in the bounded preview.");
  assert.match(identity, /related-candidate-not-merged/);
  assert.match(identity, /unverified-grouping-candidate/);
  assert.match(missionControl, /News event identity/);
  assert.match(missionControl, /claimTextDiffers/);
  assert.match(missionControl, /Related headline candidates — not merged/);
});

test("an expired specialist task resumes only from a verified checkpoint for the same task, agent, tool and evidence", async () => {
  const [runtime, core] = await Promise.all([
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
  ]);
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(core, /const latestCheckpoint = checkpoints[\s\S]*?result = \{ status: "claimed", agentId, task: updatedTask, runId, leaseUntil, latestCheckpoint \}/);
  assert.match(core, /Expired user-triggered task lease was recovered and returned to the queue/);
});

test("Quant Strategist calculation retries use one task-scoped idempotency key and reject changed content", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(core, /existing\.inputHash !== inputHash/);
  assert.match(core, /existing\.resultHash !== resultHash/);
  assert.match(core, /existing\.operation !== operation \|\| existing\.formula !== formula/);
  assert.match(core, /Calculation idempotency key was already used for different calculation content/);
});

test("expired specialist tasks reuse only hash-validated checkpoints with in-mission evidence references", async () => {
  const [runtime, core] = await Promise.all([
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
  ]);
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(core, /const latestCheckpoint = checkpoints\s*\.filter/);
  assert.match(core, /Expired user-triggered task lease was recovered and returned to the queue/);
});

test("Quant calculation retries are task-idempotent and reject changed calculation content", async () => {
  const [runtime, core] = await Promise.all([
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
  ]);
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(core, /existing\.inputHash !== inputHash/);
  assert.match(core, /existing\.resultHash !== resultHash/);
  assert.match(core, /existing\.operation !== operation \|\| existing\.formula !== formula/);
  assert.match(core, /Calculation idempotency key was already used for different calculation content/);
});

test("all specialist ledger writes are atomically fenced by the exact active run in IndexedDB", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const helperStart = core.indexOf("private async writeForActiveRun(");
  const helperEnd = core.indexOf("\n  async listAgents", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = core.slice(helperStart, helperEnd);
  assert.match(helper, /new Set<keyof typeof STORES>\(\["agents", "tasks", "runs", \.\.\.additionalStores\]\)/);
  assert.match(helper, /tx\.objectStore\("agents"\)\.get\(agentId\)/);
  assert.match(helper, /agentReady/);
  assert.match(helper, /assertAgentTaskAuthorization\(agent, agentId, String\(task\.taskType\)/);
  assert.match(helper, /tx\.objectStore\("tasks"\)\.get\(taskId\)/);
  assert.match(helper, /tx\.objectStore\("runs"\)\.get\(runId\)/);
  assert.match(helper, /task\.status !== "running"/);
  assert.match(helper, /run\.runId !== runId/);
  assert.match(helper, /run\.taskId !== taskId/);
  assert.match(helper, /run\.agentId !== agentId/);
  assert.match(helper, /run\.status !== "running"/);
  assert.match(helper, /operation\(tx, task, run, fail\)/);

  const methods = [
    "saveCheckpoint", "recordToolInvocation", "recordEvidence", "recordCalculation",
    "completeTask", "blockTaskForReview", "failTask", "verifyTask",
  ];
  for (const name of methods) {
    const start = core.indexOf("async " + name + "(");
    const end = core.indexOf("\n  async ", start + 5);
    assert.ok(start >= 0 && end > start, "Missing " + name);
    assert.match(core.slice(start, end), /writeForActiveRun\(/, name + " must commit through the active-run transaction guard");
  }
  assert.match(runtime, /\/runtime\/verify-task/);
});



test("Browser Agent OS revalidates active tool permission immediately before local execution", async () => {
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const task = {
    taskId: "task-permission-revoked-before-tool",
    missionId: "mission-permission-revoked-before-tool",
    parentTaskId: null,
    requestedByAgentId: "commander",
    agentId: "data-scout",
    taskType: "finance_research",
    objective: "Record the supplied public finance source with provenance.",
    status: "running",
    input: {
      sources: [{
        sourceName: "Owner-supplied source capture",
        publicationDate: "2026-12-06",
        eventDate: "2026-12-06",
        claim: "A supplied test source is available for provenance recording.",
        sourceLocation: "https://issuer.example/filings/test",
        retrievedAtUtc: "2026-12-07T00:00:00.000Z",
        content: "Synthetic source excerpt for the permission-revocation regression.",
      }],
    },
  };
  const context = {
    agent: {
      agentId: "data-scout",
      displayName: "Data Scout",
      status: "active",
      permissions: ["tasks.execute", "tools.execute", "finance.research.readonly", "evidence.create"],
      operatingInstructions: "Preserve source provenance and identify unsupported claims.",
    },
    mission: {
      missionId: task.missionId,
      objective: "Record the supplied public finance source with provenance.",
      status: "running",
      scope: "finance_only",
      priority: 3,
    },
    task,
    privateMemories: [],
    evidence: [],
    calculations: [],
    priorArtifacts: [],
    delegatedChildren: [],
    inboxMessages: [],
    allowedTools: [{
      toolId: "public-web-search",
      permission: "finance.research.readonly",
      executable: true,
      status: "enabled",
    }],
    modelAssignment: { agentId: "data-scout", modelName: modelId },
  };
  const contextReads = [];
  const evidenceWrites = [];
  const invocationWrites = [];
  const failureWrites = [];
  let modelCalls = 0;
  const api = async (path, method = "GET", body) => {
    if (path === "/models/assignments") {
      return { assignments: [{ agentId: "data-scout", modelName: modelId }] };
    }
    if (path === "/missions?limit=200") {
      return { missions: [{
        missionId: task.missionId,
        scope: "finance_only",
        intakeSource: "commander-created",
        tasks: [{ ...task, status: "queued" }],
      }] };
    }
    if (path === "/runtime/claim-next") {
      return { status: "claimed", agentId: "data-scout", task, runId: "run-permission-revoked", latestCheckpoint: null };
    }
    if (path.startsWith("/runtime/context?")) {
      contextReads.push(path);
      if (contextReads.length === 2) {
        // Mirrors BrowserAgentOSCore.getTaskContext after the persisted tool
        // permission has been revoked between initial context load and execution.
        throw new Error("Agent data-scout is missing tool permission: finance.research.readonly.");
      }
      return context;
    }
    if (path === "/runtime/evidence") {
      evidenceWrites.push(body);
      return { factId: "unexpected-evidence-write" };
    }
    if (path === "/runtime/invocations") {
      invocationWrites.push(body);
      return { saved: true };
    }
    if (path === "/runtime/fail") {
      failureWrites.push(body);
      return { saved: true };
    }
    throw new Error("Unexpected Browser Agent OS API route: " + path);
  };
  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId }),
    generate: async () => {
      modelCalls += 1;
      return { content: JSON.stringify({
        summary: "The supplied source capture was recorded.",
        findings: [],
        limitations: [],
        openQuestions: [],
        confidence: 0.5,
        evidenceFactIds: [],
        calculationIds: [],
        requestReview: false,
        reviewReason: "",
        delegations: [],
      }) };
    },
  };

  const result = await runBrowserAgentTask(api, modelKernel, "data-scout", undefined, task.missionId);
  assert.equal(result.status, "failed");
  assert.match(result.error, /missing tool permission: finance\.research\.readonly/i);
  assert.equal(contextReads.length, 2, "execution must reload the persisted role/task context before using a tool");
  assert.equal(evidenceWrites.length, 0, "the revoked tool must not write source evidence");
  assert.equal(modelCalls, 0, "model inference must not start after tool authorization fails");
  assert.equal(invocationWrites.length, 1);
  assert.equal(invocationWrites[0].status, "failed", "the denied attempt remains auditable");
  assert.equal(failureWrites.length, 1, "the claimed task is terminally failed rather than reported as completed");
});


test("every executable Browser BCL work unit fails closed when paused or its exact tool permission is revoked", async () => {
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const cases = [
    {
      agentId: "data-scout",
      taskType: "finance_research",
      toolId: "public-web-search",
      permission: "finance.research.readonly",
      extraPermissions: ["evidence.create"],
      input: { sources: [{ sourceName: "Owner supplied source", publicationDate: "2026-12-06", eventDate: "2026-12-06", claim: "A supplied filing excerpt is available.", sourceLocation: "https://issuer.example/filings/test", retrievedAtUtc: "2026-12-07T00:00:00.000Z", content: "Bounded test excerpt." }] },
    },
    {
      agentId: "quant-strategist",
      taskType: "finance_calculation",
      toolId: "finance-calculator",
      permission: "finance.calculate",
      extraPermissions: [],
      input: { calculation: { operation: "percent_change", fromValue: 100, toValue: 105 } },
    },
    {
      agentId: "risk-auditor",
      taskType: "risk_review",
      toolId: "evidence-validator",
      permission: "audit.verify",
      extraPermissions: [],
      input: { targetTaskId: "completed-target-task" },
    },
    {
      agentId: "ux-intelligence",
      taskType: "ux_audit",
      toolId: "ux-experience-review",
      permission: "ux.review.readonly",
      extraPermissions: [],
      input: { uxObservations: [{ observationId: "ux-observation-1", observation: "The supplied mobile label wraps below its value.", severity: "medium" }] },
    },
    {
      agentId: "ux-intelligence",
      taskType: "news_research",
      toolId: "news-source-triage",
      permission: "news.intelligence.readonly",
      extraPermissions: ["evidence.create"],
      input: { requestType: "public_news_search", query: "RBI policy announcement", limit: 2, autoDispatch: false },
    },
  ];

  for (const workUnit of cases) {
    for (const failureMode of ["permission-revoked", "agent-paused"]) {
      const taskId = "task-" + workUnit.agentId + "-" + workUnit.taskType + "-" + failureMode;
      const missionId = "mission-" + workUnit.agentId + "-" + workUnit.taskType + "-" + failureMode;
      const runId = "run-" + workUnit.agentId + "-" + workUnit.taskType + "-" + failureMode;
      const task = {
        taskId,
        missionId,
        parentTaskId: null,
        requestedByAgentId: "commander",
        agentId: workUnit.agentId,
        taskType: workUnit.taskType,
        objective: "Exercise the exact Browser Agent OS business work-unit authorization boundary.",
        status: "running",
        input: workUnit.input,
      };
      const permissions = ["tasks.execute", "tools.execute", workUnit.permission, ...workUnit.extraPermissions];
      const initialContext = {
        agent: {
          agentId: workUnit.agentId,
          displayName: workUnit.agentId,
          status: "active",
          permissions,
          operatingInstructions: "Use only the assigned local tool and preserve evidence limitations.",
        },
        mission: { missionId, objective: "Exercise one registered Browser Agent OS work unit.", status: "running", scope: "finance_only", priority: 3 },
        task,
        privateMemories: [],
        evidence: [],
        calculations: [],
        priorArtifacts: [],
        delegatedChildren: [],
        inboxMessages: [],
        allowedTools: [{ toolId: workUnit.toolId, permission: workUnit.permission, executable: true, status: "enabled" }],
        modelAssignment: { agentId: workUnit.agentId, modelName: modelId },
      };
      const executionContext = {
        ...initialContext,
        agent: {
          ...initialContext.agent,
          status: failureMode === "agent-paused" ? "paused" : "active",
          permissions: failureMode === "permission-revoked"
            ? permissions.filter((permission) => permission !== workUnit.permission)
            : permissions,
        },
      };
      const invocationWrites = [];
      const failureWrites = [];
      const forbiddenSideEffects = [];
      let contextReads = 0;
      let modelCalls = 0;

      const api = async (path, method = "GET", body) => {
        if (path === "/models/assignments") {
          return { assignments: [{ agentId: workUnit.agentId, modelName: modelId }] };
        }
        if (path === "/missions?limit=200") {
          return { missions: [{
            missionId,
            scope: "finance_only",
            intakeSource: "commander-created",
            tasks: [{ ...task, status: "queued" }],
          }] };
        }
        if (path === "/runtime/claim-next") {
          return { status: "claimed", agentId: workUnit.agentId, task, runId, latestCheckpoint: null };
        }
        if (path.startsWith("/runtime/context?")) {
          contextReads += 1;
          return contextReads === 1 ? initialContext : executionContext;
        }
        if (path === "/runtime/invocations" && method === "POST") {
          invocationWrites.push({ ...body });
          return { saved: true };
        }
        if (path === "/runtime/fail" && method === "POST") {
          failureWrites.push({ ...body });
          return { saved: true };
        }
        if ([
          "/runtime/evidence",
          "/runtime/calculations",
          "/runtime/verify-task",
          "/runtime/checkpoint",
          "/runtime/complete",
          "/runtime/model-invocations",
        ].includes(path)) {
          forbiddenSideEffects.push({ path, method, body });
          return { saved: true };
        }
        throw new Error("Unexpected Browser Agent OS API route: " + method + " " + path);
      };
      const modelKernel = {
        getStatus: () => ({ loaded: true, modelId }),
        generate: async () => {
          modelCalls += 1;
          return { content: JSON.stringify({
            summary: "This result must not be produced after authorization is lost.",
            findings: [],
            limitations: [],
            openQuestions: [],
            confidence: 0.5,
            evidenceFactIds: [],
            calculationIds: [],
            requestReview: false,
            reviewReason: "",
            delegations: [],
          }) };
        },
      };

      const result = await runBrowserAgentTask(api, modelKernel, workUnit.agentId, undefined, missionId);
      const label = workUnit.agentId + "/" + workUnit.taskType + "/" + failureMode;
      assert.equal(result.status, "failed", label + " must not complete after authorization is lost.");
      assert.equal(result.taskId, taskId);
      assert.equal(result.runId, runId);
      if (failureMode === "permission-revoked") {
        assert.match(result.error, /tool permission was revoked or its tool was disabled/i, label);
      } else {
        assert.match(result.error, /active task or assigned agent changed/i, label);
      }
      assert.equal(contextReads, 2, label + " must reload the persisted execution context at the tool boundary.");
      assert.equal(forbiddenSideEffects.length, 0, label + " must not write evidence, calculations, verification, checkpoints or completion.");
      assert.equal(modelCalls, 0, label + " must not invoke the local model.");
      assert.equal(invocationWrites.length, 1, label + " must retain one auditable failed tool invocation.");
      assert.equal(invocationWrites[0].agentId, workUnit.agentId);
      assert.equal(invocationWrites[0].taskId, taskId);
      assert.equal(invocationWrites[0].runId, runId);
      assert.equal(invocationWrites[0].toolId, workUnit.toolId);
      assert.equal(invocationWrites[0].status, "failed");
      assert.equal(failureWrites.length, 1, label + " must persist the task failure rather than success.");
      assert.equal(failureWrites[0].agentId, workUnit.agentId);
      assert.equal(failureWrites[0].taskId, taskId);
      assert.equal(failureWrites[0].runId, runId);
    }
  }
});

test("specialist model assignment is refreshed after local tool work and before browser inference", async () => {
  const initialModel = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const replacementModel = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const assignmentReads = [];
  const apiCalls = [];
  let generateCalls = 0;
  const task = {
    taskId: "task-model-race",
    missionId: "mission-model-race",
    parentTaskId: null,
    requestedByAgentId: "commander",
    agentId: "data-scout",
    taskType: "finance_research",
    objective: "Review the supplied issuer disclosure.",
    status: "running",
    input: {
      sources: [{
        sourceName: "Issuer filing capture",
        publicationDate: "2026-12-06",
        eventDate: "2026-12-06",
        claim: "The issuer published its quarterly filing.",
        sourceLocation: "https://issuer.example/investors/filing",
        retrievedAtUtc: "2026-12-07T00:00:00.000Z",
        content: "User-supplied excerpt from the issuer's quarterly filing.",
      }],
    },
  };
  const context = {
    agent: {
      agentId: "data-scout",
      displayName: "Data Scout",
      status: "active",
      permissions: ["tasks.execute", "tools.execute", "finance.research.readonly", "evidence.create"],
      operatingInstructions: "Preserve source provenance and identify missing facts.",
    },
    mission: {
      missionId: task.missionId,
      objective: "Review the supplied issuer disclosure.",
      status: "running",
      scope: "finance_only",
      priority: 3,
    },
    task,
    privateMemories: [],
    evidence: [],
    calculations: [],
    priorArtifacts: [],
    delegatedChildren: [],
    inboxMessages: [],
    allowedTools: [{
      toolId: "public-web-search",
      permission: "finance.research.readonly",
      executable: true,
      status: "enabled",
    }],
    modelAssignment: { agentId: "data-scout", modelName: initialModel },
  };
  const api = async (path, method = "GET", body) => {
    apiCalls.push({ path, method, body });
    if (path === "/models/assignments") {
      const next = assignmentReads.length === 0 ? initialModel : replacementModel;
      assignmentReads.push(next);
      return { assignments: [{ agentId: "data-scout", modelName: next }] };
    }
    if (path === "/missions?limit=200") {
      return { missions: [{
        missionId: task.missionId,
        scope: "finance_only",
        intakeSource: "commander-created",
        tasks: [{ ...task }],
      }] };
    }
    if (path === "/runtime/claim-next") {
      return { status: "claimed", agentId: "data-scout", task, runId: "run-model-race", latestCheckpoint: null };
    }
    if (path.startsWith("/runtime/context?")) return context;
    if (path === "/runtime/evidence") {
      return {
        factId: "fact-model-race",
        sourceName: body.sourceName,
        publicationDate: body.publicationDate,
        eventDate: body.eventDate,
        claim: body.claim,
        sourceLocation: body.sourceLocation,
        retrievedAtUtc: body.retrievedAtUtc,
        freshness: "fresh",
        content: body.content,
        verificationStatus: "unverified_search_lead",
      };
    }
    if (path === "/runtime/invocations" || path === "/runtime/checkpoint" || path === "/runtime/fail") {
      return { saved: true };
    }
    throw new Error("Unexpected Browser Agent OS API route: " + path);
  };
  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId: initialModel }),
    generate: async () => {
      generateCalls += 1;
      return { content: JSON.stringify({
        summary: "Reviewed the source capture.",
        findings: [],
        limitations: [],
        openQuestions: [],
        confidence: 0.5,
        evidenceFactIds: ["fact-model-race"],
        calculationIds: [],
        requestReview: false,
        reviewReason: "",
        delegations: [],
      }) };
    },
  };

  const result = await runBrowserAgentTask(api, modelKernel, "data-scout", undefined, task.missionId);
  assert.equal(result.status, "failed");
  assert.match(result.error, /model assignment changed before inference/);
  assert.deepEqual(assignmentReads, [initialModel, replacementModel]);
  assert.equal(apiCalls.filter((call) => call.path === "/runtime/evidence").length, 1,
    "the permitted local source-capture tool should finish before the assignment recheck");
  assert.equal(apiCalls.filter((call) => call.path === "/runtime/invocations").length, 1,
    "the completed local tool invocation remains recorded");
  assert.equal(apiCalls.filter((call) => call.path === "/runtime/checkpoint").length, 1);
  assert.equal(apiCalls.filter((call) => call.path === "/runtime/model-invocations").length, 0);
  assert.equal(apiCalls.filter((call) => call.path === "/runtime/fail").length, 1);
  assert.equal(generateCalls, 0, "no inference may start using the stale assignment");
});

test("Commander refreshes its model assignment immediately before mission-planning inference", async () => {
  const initialModel = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const assignmentReads = [];
  let generateCalls = 0;
  const apiCalls = [];
  const api = async (path) => {
    apiCalls.push(path);
    if (path === "/models/assignments") {
      const modelName = assignmentReads.length === 0 ? initialModel : "SmolLM2-360M-Instruct-q4f32_1-MLC";
      assignmentReads.push(modelName);
      return { assignments: [{ agentId: "commander", modelName }] };
    }
    if (path === "/missions?limit=120") {
      return { missions: [{
        missionId: "mission-commander-race",
        objective: "Prepare a bounded evidence review.",
        tasks: [],
      }] };
    }
    if (path === "/risk-vetoes?missionId=mission-commander-race") return { vetoes: [] };
    throw new Error("Unexpected Commander API route: " + path);
  };
  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId: initialModel }),
    generate: async () => {
      generateCalls += 1;
      return { content: JSON.stringify({ tasks: [] }) };
    },
  };

  await assert.rejects(
    () => planMissionWithCommander(api, modelKernel, "mission-commander-race"),
    /assignment or loaded model changed before planning inference/,
  );
  assert.deepEqual(assignmentReads, [initialModel, "SmolLM2-360M-Instruct-q4f32_1-MLC"]);
  assert.equal(generateCalls, 0);
  assert.equal(apiCalls.some((path) => path === "/runtime/model-invocations"), false);
});


test("source-linked specialist dispatch requires the exact completed Entity Core handoff before claim", async () => {
  const mission = {
    missionId: "mission-from-entity-core",
    scope: "finance_only",
    intakeSource: "entity-core-handoff",
    sourceEntityTaskId: "entity-task-origin",
    sourceCoordinationMessageId: "coord-message-origin",
    tasks: [{
      taskId: "queued-target-task",
      missionId: "mission-from-entity-core",
      agentId: "data-scout",
      status: "queued",
      sourceEntityTaskId: "entity-task-origin",
      sourceCoordinationMessageId: "coord-message-origin",
    }],
  };
  const modelKernel = { getStatus: () => ({ loaded: true, modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }) };
  const acceptedMessage = {
    messageId: "coord-message-origin",
    senderSystem: "entity-core",
    senderId: "entity-core",
    recipientSystem: "agent-os",
    recipientId: "commander",
    messageType: "handoff",
    entityTaskRef: "entity-task-origin",
    missionRef: "mission-from-entity-core",
    status: "completed",
  };
  const calls = [];
  const api = async (path) => {
    calls.push(path);
    if (path === "/models/assignments") {
      return { assignments: [{ agentId: "data-scout", modelName: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }] };
    }
    if (path === "/missions?limit=200") return { missions: [mission] };
    if (path === "/runtime/claim-next") {
      return { status: "idle", agentId: "data-scout", reason: "No queued task remains." };
    }
    throw new Error("Unexpected Agent OS request: " + path);
  };

  const pending = await runBrowserAgentTask(
    api, modelKernel, "data-scout", undefined, mission.missionId,
    async () => ({ ...acceptedMessage, status: "read" }),
  );
  assert.equal(pending.status, "blocked");
  assert.match(pending.error, /exact Entity Core handoff.*not been accepted/i);
  assert.equal(calls.includes("/runtime/claim-next"), false,
    "a pending/read handoff must not claim a target specialist task");

  for (const mismatchedMessage of [
    { ...acceptedMessage, messageId: "different-message" },
    { ...acceptedMessage, entityTaskRef: "different-source-task" },
    { ...acceptedMessage, missionRef: "different-target-mission" },
  ]) {
    calls.length = 0;
    const rejected = await runBrowserAgentTask(
      api, modelKernel, "data-scout", undefined, mission.missionId,
      async () => mismatchedMessage,
    );
    assert.equal(rejected.status, "blocked");
    assert.equal(calls.includes("/runtime/claim-next"), false,
      "message, source-task and mission references must all match before claim");
  }

  calls.length = 0;
  const accepted = await runBrowserAgentTask(
    api, modelKernel, "data-scout", undefined, mission.missionId,
    async () => acceptedMessage,
  );
  assert.equal(accepted.status, "idle");
  assert.equal(calls.includes("/runtime/claim-next"), true,
    "the exact accepted handoff allows the normal target task-claim path");
});

test("Commander-created finance missions remain runnable without a cross-system handoff", async () => {
  const mission = {
    missionId: "commander-created-mission",
    scope: "finance_only",
    intakeSource: "commander-created",
    tasks: [{
      taskId: "ordinary-task",
      missionId: "commander-created-mission",
      agentId: "data-scout",
      status: "queued",
    }],
  };
  const calls = [];
  const api = async (path) => {
    calls.push(path);
    if (path === "/models/assignments") {
      return { assignments: [{ agentId: "data-scout", modelName: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }] };
    }
    if (path === "/missions?limit=200") return { missions: [mission] };
    if (path === "/runtime/claim-next") return { status: "idle", agentId: "data-scout" };
    throw new Error("Unexpected Agent OS request: " + path);
  };
  const result = await runBrowserAgentTask(
    api,
    { getStatus: () => ({ loaded: true, modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }) },
    "data-scout",
    undefined,
    mission.missionId,
    async () => { throw new Error("Commander-created missions must not read the cross-system handoff bus."); },
  );
  assert.equal(result.status, "idle");
  assert.equal(calls.includes("/runtime/claim-next"), true);
});

test("source-linked dispatch fails closed on mismatched mission, message or target task origin", async () => {
  const mission = {
    missionId: "mission-from-entity-core",
    scope: "finance_only",
    intakeSource: "entity-core-handoff",
    sourceEntityTaskId: "entity-task-origin",
    sourceCoordinationMessageId: "coord-message-origin",
    tasks: [{
      taskId: "queued-target-task",
      missionId: "mission-from-entity-core",
      agentId: "data-scout",
      status: "queued",
      sourceEntityTaskId: "other-entity-task",
      sourceCoordinationMessageId: "coord-message-origin",
    }],
  };
  const acceptedMessage = {
    messageId: "coord-message-origin",
    senderSystem: "entity-core",
    senderId: "entity-core",
    recipientSystem: "agent-os",
    recipientId: "commander",
    messageType: "handoff",
    entityTaskRef: "entity-task-origin",
    missionRef: "mission-from-entity-core",
    status: "completed",
  };
  const calls = [];
  const api = async (path) => {
    calls.push(path);
    if (path === "/models/assignments") {
      return { assignments: [{ agentId: "data-scout", modelName: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }] };
    }
    if (path === "/missions?limit=200") return { missions: [mission] };
    throw new Error("Target claim must not be attempted.");
  };
  const result = await runBrowserAgentTask(
    api,
    { getStatus: () => ({ loaded: true, modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }) },
    "data-scout",
    undefined,
    mission.missionId,
    async () => acceptedMessage,
  );
  assert.equal(result.status, "blocked");
  assert.match(result.error, /target specialist task.*Entity Core task origin/i);
  assert.equal(calls.includes("/runtime/claim-next"), false);

  for (const liveStatus of ["queued", "running", "waiting_children"]) {
    const liveMission = {
      ...mission,
      tasks: [{
        ...mission.tasks[0],
        status: liveStatus,
      }],
    };
    const liveApi = async (path) => {
      if (path === "/models/assignments") {
        return { assignments: [{ agentId: "data-scout", modelName: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }] };
      }
      if (path === "/missions?limit=200") return { missions: [liveMission] };
      throw new Error("A mismatched live task must not reach target claim.");
    };
    const blocked = await runBrowserAgentTask(
      liveApi,
      { getStatus: () => ({ loaded: true, modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }) },
      "data-scout",
      undefined,
      liveMission.missionId,
      async () => acceptedMessage,
    );
    assert.equal(blocked.status, "blocked", liveStatus + " target task must retain source lineage");
    assert.match(blocked.error, /Entity Core task origin/i);
  }
});

test("Browser Agent OS runs Data Scout, Quant, UX and independent Risk review through correlated task/run records", async () => {
  const missionId = "mission-browser-acceptance";
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const factId = "fact-browser-scout-1";
  const calculationId = "calc-browser-quant-1";
  const sourceTaskId = "task-browser-scout";
  const tasks = {
    "data-scout": {
      taskId: sourceTaskId,
      missionId,
      parentTaskId: null,
      requestedByAgentId: "commander",
      agentId: "data-scout",
      taskType: "finance_research",
      objective: "Record the supplied issuer filing excerpt with provenance.",
      status: "queued",
      input: {
        sources: [{
          sourceName: "Issuer filing fixture",
          publicationDate: "2026-12-06",
          eventDate: "2026-12-06",
          claim: "A test issuer filing was supplied for source-record acceptance.",
          sourceLocation: "https://issuer.example/filings/q3-test",
          retrievedAtUtc: "2026-12-07T00:00:00.000Z",
          content: "Synthetic test excerpt. This is not a real issuer filing or market statement.",
        }],
      },
    },
    "quant-strategist": {
      taskId: "task-browser-quant",
      missionId,
      parentTaskId: null,
      requestedByAgentId: "commander",
      agentId: "quant-strategist",
      taskType: "finance_calculation",
      objective: "Calculate the percentage change from supplied hypothetical values.",
      status: "queued",
      input: { calculation: { operation: "percent_change", fromValue: 100, toValue: 105 } },
    },
    "ux-intelligence": {
      taskId: "task-browser-ux",
      missionId,
      parentTaskId: null,
      requestedByAgentId: "commander",
      agentId: "ux-intelligence",
      taskType: "ux_audit",
      objective: "Review user-supplied first-party mobile UX observations.",
      status: "queued",
      input: {
        uxObservations: [{
          observationId: "mobile-observation-1",
          area: "Finance report",
          observation: "At 320px, the risk summary label wraps and pushes its value below the fold.",
          severity: "medium",
          viewport: "320px",
          reproduction: "Open Finance report at 320px and scroll to Risk summary.",
        }],
      },
    },
    "risk-auditor": {
      taskId: "task-browser-risk",
      missionId,
      parentTaskId: null,
      requestedByAgentId: "commander",
      agentId: "risk-auditor",
      taskType: "risk_review",
      objective: "Independently verify the completed Data Scout artifact and its evidence links.",
      status: "queued",
      input: { targetTaskId: sourceTaskId },
    },
  };

  const runIds = {
    "data-scout": "run-browser-scout",
    "quant-strategist": "run-browser-quant",
    "ux-intelligence": "run-browser-ux",
    "risk-auditor": "run-browser-risk",
  };
  const evidence = [];
  const calculations = [];
  const artifacts = [];
  const invocations = [];
  const checkpoints = [];
  const modelInvocations = [];
  const verifications = [];
  const memories = [];
  const waitCalls = [];
  const failedTasks = [];
  const taskRecords = Object.values(tasks).map((task) => ({ ...task, status: "queued" }));
  let activeAgentId = null;
  let activeTask = null;
  let modelCalls = 0;

  const api = async (path, method = "GET", body) => {
    if (path === "/models/assignments") {
      return {
        assignments: Object.keys(tasks).map((agentId) => ({ agentId, modelName: modelId })),
      };
    }

    if (path === "/missions?limit=200") {
      return { missions: [{
        missionId,
        scope: "finance_only",
        intakeSource: "commander-created",
        tasks: taskRecords.map((item) => ({ ...item })),
      }] };
    }

    if (path === "/runtime/claim-next") {
      activeAgentId = body.agentId;
      activeTask = tasks[activeAgentId];
      if (!activeTask) throw new Error("Acceptance harness has no task for " + activeAgentId + ".");
      // The real IndexedDB claim transaction changes the persisted task to running.
      activeTask.status = "running";
      return {
        status: "claimed",
        agentId: activeAgentId,
        task: activeTask,
        runId: runIds[activeAgentId],
        latestCheckpoint: null,
      };
    }

    if (path.startsWith("/runtime/context?")) {
      if (!activeAgentId || !activeTask) throw new Error("Context requested without a claimed task.");
      const tool = resolveBrowserAgentTool(activeAgentId, activeTask.taskType);
      return {
        agent: {
          agentId: activeAgentId,
          displayName: ({
            "data-scout": "Data Scout",
            "quant-strategist": "Quant Strategist",
            "risk-auditor": "Risk Auditor",
            "ux-intelligence": "UX Intelligence",
          })[activeAgentId],
          status: "active",
          permissions: ["tasks.execute", "tools.execute", tool.permission, "evidence.create"],
          operatingInstructions: "Use only the assigned local tool and report limitations explicitly.",
        },
        mission: {
          missionId,
          objective: "Exercise a controlled finance-only Browser Agent OS specialist path.",
          status: "running",
          scope: "finance_only",
          priority: 3,
        },
        task: activeTask,
        privateMemories: [],
        evidence: [...evidence],
        calculations: [...calculations],
        priorArtifacts: [...artifacts],
        delegatedChildren: [],
        inboxMessages: [],
        allowedTools: [{
          toolId: tool.toolId,
          permission: tool.permission,
          executable: tool.executable,
          status: tool.status,
        }],
        modelAssignment: { agentId: activeAgentId, modelName: modelId },
      };
    }

    if (path === "/runtime/evidence" && method === "POST") {
      assert.equal(body.agentId, "data-scout");
      assert.equal(body.taskId, sourceTaskId);
      assert.equal(body.runId, runIds["data-scout"]);
      const record = {
        factId: factId,
        missionId,
        taskId: body.taskId,
        sourceName: body.sourceName,
        publicationDate: body.publicationDate,
        eventDate: body.eventDate,
        claim: body.claim,
        sourceLocation: body.sourceLocation,
        retrievedAtUtc: body.retrievedAtUtc,
        freshness: "fresh",
        content: body.content,
        verificationStatus: "unverified_search_lead",
      };
      evidence.push(record);
      return record;
    }

    if (path === "/runtime/calculations" && method === "POST") {
      assert.equal(body.agentId, "quant-strategist");
      assert.equal(body.taskId, tasks["quant-strategist"].taskId);
      assert.equal(body.runId, runIds["quant-strategist"]);
      const record = {
        calcId: calculationId,
        missionId,
        taskId: body.taskId,
        operation: body.operation,
        formula: body.formula,
        inputs: body.inputs,
        result: body.result,
        inputHash: "sha256:" + "a".repeat(64),
        resultHash: "sha256:" + "b".repeat(64),
      };
      calculations.push(record);
      return record;
    }

    if (path === "/runtime/invocations" && method === "POST") {
      invocations.push({ ...body });
      return { saved: true };
    }

    if (path === "/runtime/checkpoint" && method === "POST") {
      checkpoints.push({ ...body });
      return { checkpointId: "checkpoint-" + body.taskId };
    }

    if (path === "/runtime/model-invocations" && method === "POST") {
      modelInvocations.push({ ...body });
      return { saved: true };
    }

    if (path === "/runtime/wait-children" && method === "POST") {
      waitCalls.push({ ...body });
      return { blocked: false, waiting: false };
    }

    if (path === "/runtime/complete" && method === "POST") {
      const task = tasks[body.agentId];
      assert.equal(body.taskId, task.taskId);
      assert.equal(body.runId, runIds[body.agentId]);
      taskRecords.find((item) => item.taskId === body.taskId).status = "completed";
      const artifact = {
        artifactId: "artifact-" + body.taskId,
        missionId,
        taskId: body.taskId,
        agentId: body.agentId,
        contentHash: "sha256:" + "c".repeat(64),
        outputHash: "sha256:" + "c".repeat(64),
        content: body.output,
        summary: body.summary,
      };
      artifacts.push(artifact);
      return { summary: body.summary, artifactId: artifact.artifactId };
    }

    if (path === "/missions?limit=120") {
      return {
        missions: [{
          missionId,
          objective: "Exercise a controlled finance-only Browser Agent OS specialist path.",
          tasks: taskRecords.map((item) => ({ ...item })),
        }],
      };
    }

    if (path === "/runtime/verify-task" && method === "POST") {
      verifications.push({ ...body });
      assert.equal(body.reviewerAgentId, "risk-auditor");
      assert.equal(body.reviewerTaskId, tasks["risk-auditor"].taskId);
      assert.equal(body.reviewerRunId, runIds["risk-auditor"]);
      assert.equal(body.targetTaskId, sourceTaskId);
      return {
        passed: true,
        critical: false,
        verificationId: "verification-browser-risk",
        checks: {
          artifactHashMatchesTask: true,
          evidenceLinksExist: true,
          calculationLinksExist: true,
          calculationHashesMatch: true,
          independentRecalculationsPass: true,
        },
        veto: null,
      };
    }

    if (path === "/memory" && method === "POST") {
      memories.push({ ...body });
      return { saved: true };
    }

    if (path === "/runtime/fail" && method === "POST") {
      failedTasks.push({ ...body });
      return { saved: true };
    }

    throw new Error("Unexpected Browser Agent OS API operation: " + method + " " + path);
  };

  const responses = {
    "data-scout": {
      summary: "Recorded the supplied issuer excerpt with timestamps; the claim remains unverified.",
      findings: ["One user-supplied source record was stored."],
      limitations: ["No network search or independent publisher-claim verification occurred."],
      openQuestions: ["The source claim requires independent corroboration."],
      confidence: 0.55,
      evidenceFactIds: [factId],
      calculationIds: [],
      requestReview: false,
      reviewReason: "",
      delegations: [],
    },
    "quant-strategist": {
      summary: "The supplied hypothetical values produce a deterministic 5% change.",
      findings: ["100 to 105 is a 5% change."],
      limitations: ["This is arithmetic only, not a market forecast."],
      openQuestions: [],
      confidence: 0.9,
      evidenceFactIds: [],
      calculationIds: [calculationId],
      requestReview: false,
      reviewReason: "",
      delegations: [],
    },
    "ux-intelligence": {
      summary: "Reviewed the supplied 320px UX observation without inspecting the browser DOM.",
      findings: ["The supplied report identifies a narrow mobile layout issue."],
      limitations: ["No live DOM, telemetry or customer records were accessed."],
      openQuestions: [],
      confidence: 0.75,
      evidenceFactIds: [],
      calculationIds: [],
      requestReview: false,
      reviewReason: "",
      delegations: [],
    },
    "risk-auditor": {
      summary: "The target artifact and referenced records pass the bounded integrity checks.",
      findings: ["Target task ownership, output hash and evidence links are consistent."],
      limitations: ["This review does not establish the truth of the publisher's claim."],
      openQuestions: ["Factual corroboration remains separate."],
      confidence: 0.85,
      evidenceFactIds: [factId],
      calculationIds: [calculationId],
      requestReview: false,
      reviewReason: "",
      delegations: [],
    },
  };

  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId }),
    generate: async () => {
      modelCalls += 1;
      return {
        content: JSON.stringify(responses[activeAgentId]),
        promptTokens: 120,
        generatedTokens: 64,
        inferenceTimeMs: 35,
      };
    },
  };

  const runs = [];
  for (const agentId of ["data-scout", "quant-strategist", "ux-intelligence", "risk-auditor"]) {
    const result = await runBrowserAgentTask(api, modelKernel, agentId, undefined, missionId);
    runs.push(result);
    assert.equal(result.status, "completed", agentId + " must finish its supported task path: " + (result.error ?? ""));
    assert.equal(result.agentId, agentId);
    assert.equal(result.taskId, tasks[agentId].taskId);
    assert.equal(result.runId, runIds[agentId]);
  }

  assert.equal(modelCalls, 4, "each of the four executable specialists should invoke the injected local model once");
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].factId, factId);
  assert.equal(evidence[0].verificationStatus, "unverified_search_lead");
  assert.equal(calculations.length, 1);
  assert.equal(calculations[0].calcId, calculationId);
  assert.deepEqual(calculations[0].result, { percentChange: 5 });
  assert.equal(invocations.length, 3, "Data Scout, Quant and UX own their local tool invocation records; Risk writes its verification through the verifier transaction");
  assert.deepEqual(invocations.map((item) => [item.agentId, item.taskId, item.runId, item.status]), [
    ["data-scout", sourceTaskId, runIds["data-scout"], "succeeded"],
    ["quant-strategist", tasks["quant-strategist"].taskId, runIds["quant-strategist"], "succeeded"],
    ["ux-intelligence", tasks["ux-intelligence"].taskId, runIds["ux-intelligence"], "succeeded"],
  ]);
  assert.equal(checkpoints.length, 4, "every specialist run must persist a bounded tool checkpoint");
  assert.deepEqual(checkpoints.map((item) => [item.agentId, item.taskId, item.runId]), [
    ["data-scout", sourceTaskId, runIds["data-scout"]],
    ["quant-strategist", tasks["quant-strategist"].taskId, runIds["quant-strategist"]],
    ["ux-intelligence", tasks["ux-intelligence"].taskId, runIds["ux-intelligence"]],
    ["risk-auditor", tasks["risk-auditor"].taskId, runIds["risk-auditor"]],
  ]);
  assert.equal(modelInvocations.length, 4);
  assert.ok(modelInvocations.every((item) => item.status === "succeeded" && item.executionLocation === "browser"));
  assert.deepEqual(modelInvocations.map((item) => [item.agentId, item.taskId, item.taskRunId]), [
    ["data-scout", sourceTaskId, runIds["data-scout"]],
    ["quant-strategist", tasks["quant-strategist"].taskId, runIds["quant-strategist"]],
    ["ux-intelligence", tasks["ux-intelligence"].taskId, runIds["ux-intelligence"]],
    ["risk-auditor", tasks["risk-auditor"].taskId, runIds["risk-auditor"]],
  ]);
  assert.equal(artifacts.length, 3);
  assert.equal(artifacts[0].content.toolId, "public-web-search");
  assert.deepEqual(artifacts[0].content.evidenceFactIds, [factId]);
  assert.equal(artifacts[1].content.toolId, "finance-calculator");
  assert.deepEqual(artifacts[1].content.calculationIds, [calculationId]);
  assert.equal(artifacts[2].content.toolId, "ux-experience-review");
  assert.equal(artifacts[2].content.toolOutput.browserDomInspected, false);
  assert.equal(artifacts[2].content.toolOutput.reviewLimits.telemetryQueried, false);
  assert.equal(artifacts.some((item) => item.agentId === "risk-auditor"), false,
    "Risk review is a distinct verifier transaction, not a worker self-completion artifact");
  assert.equal(verifications.length, 1);
  assert.equal(verifications[0].reviewerAgentId, "risk-auditor");
  assert.equal(verifications[0].targetTaskId, sourceTaskId);
  assert.equal(memories.length, 4);
  assert.deepEqual(memories.map((item) => item.agentId), [
    "data-scout", "quant-strategist", "ux-intelligence", "risk-auditor",
  ]);
  assert.equal(waitCalls.length, 3);
  assert.equal(failedTasks.length, 0);
});


test("approved targeted Data Scout follow-up runs the free public search adapter only after a manual claim", async () => {
  const missionId = "mission-targeted-followup";
  const taskId = "task-targeted-followup";
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const runId = "run-targeted-followup";
  const proposalId = "research-followup-1";
  const proposalHash = "a".repeat(64);
  const task = {
    taskId, missionId, parentTaskId: null, requestedByAgentId: "commander",
    agentId: "data-scout", taskType: "finance_research", status: "queued",
    objective: "Re-search the identified public-source gap.",
    input: {
      requestType: "targeted_research_followup", targetAgentId: "data-scout",
      researchFollowupId: proposalId, proposalHash,
      query: "RBI policy circular official source update",
      reason: "The previously captured source has expired.",
      expectedEvidence: "Find a current official RBI circular or record an explicit no-results outcome.",
      sourceReferences: [{ type: "evidence", id: "fact-stale-1" }],
      autoDispatch: false,
    },
  };
  const mission = {
    missionId, scope: "finance_only", intakeSource: "commander-created",
    objective: "Run an explicitly approved source follow-up.", tasks: [task],
  };
  const context = {
    agent: {
      agentId: "data-scout", displayName: "Data Scout", status: "active",
      permissions: ["tasks.execute", "tools.execute", "finance.research.readonly", "evidence.create"],
      operatingInstructions: "Preserve source provenance and identify gaps.",
    },
    mission: { missionId, objective: mission.objective, status: "running", scope: "finance_only", priority: 3 },
    task,
    privateMemories: [],
    evidence: [{ factId: "fact-stale-1", claim: "An older search lead.", sourceLocation: "https://www.rbi.org.in/", retrievedAtUtc: "2020-01-01T00:00:00.000Z", freshness: "stale" }],
    calculations: [],
    priorArtifacts: [],
    delegatedChildren: [],
    inboxMessages: [],
    allowedTools: [{ toolId: "public-web-search", permission: "finance.research.readonly", executable: true, status: "enabled" }],
    modelAssignment: { agentId: "data-scout", modelName: modelId },
  };
  const apiCalls = [];
  const evidenceWrites = [];
  const timeline = [];
  let validationCalls = 0;
  let searchCalls = 0;
  let pageCaptureCalls = 0;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url === "/api/v1/research/search?q=RBI%20policy%20circular%20official%20source%20update") {
      timeline.push("search");
      searchCalls += 1;
      assert.equal(options?.credentials, "same-origin");
      return {
        ok: true,
        json: async () => ({
          status: "ok",
          query: task.input.query,
          provider: "Free public HTML search",
          searchNode: "search.example.test (HTML)",
          retrievedAt: "2026-12-08T10:30:00.000Z",
          newsOnlyFallback: false,
          warning: "Search excerpts are unverified; inspect original publisher pages.",
          results: [{
            title: "RBI circular update",
            url: "https://www.rbi.org.in/scripts/NotificationUser.aspx",
            snippet: "An unverified excerpt from the search result.",
            engine: "SearXNG",
            publishedDate: "2026-12-07",
            publicationDateStatus: "available",
            retrievedAt: "2026-12-08T10:30:00.000Z",
          }, {
            title: "RBI supplementary notice",
            url: "https://www.rbi.org.in/scripts/SupplementaryNotice.aspx",
            snippet: "A second unverified excerpt whose public page cannot be retrieved.",
            engine: "SearXNG",
            publishedDate: "2026-12-06",
            publicationDateStatus: "available",
            retrievedAt: "2026-12-08T10:30:00.000Z",
          }, {
            title: "Unapproved market commentary",
            url: "https://unapproved.example/research-note",
            snippet: "A third public HTTPS lead outside the approved finance/news publisher allowlist.",
            engine: "SearXNG",
            publishedDate: null,
            publicationDateStatus: "not_provided_or_unverified",
            retrievedAt: "2026-12-08T10:30:00.000Z",
          }],
        }),
      };
    }
    if (url === "/api/v1/research/page") {
      timeline.push("page");
      pageCaptureCalls += 1;
      assert.equal(options?.method, "POST");
      assert.equal(options?.credentials, "same-origin");
      assert.equal(options?.redirect, "error");
      const requestBody = JSON.parse(options.body);
      if (requestBody.url === "https://www.rbi.org.in/scripts/SupplementaryNotice.aspx") {
        return {
          ok: false,
          status: 422,
          json: async () => ({ error: "page_text_unavailable", message: "No readable publisher-page text was available." }),
        };
      }
      assert.deepEqual(requestBody, { url: "https://www.rbi.org.in/scripts/NotificationUser.aspx" });
      return {
        ok: true,
        json: async () => ({
          sourceUrl: "https://www.rbi.org.in/scripts/NotificationUser.aspx",
          finalUrl: "https://www.rbi.org.in/scripts/NotificationUser.aspx",
          canonicalUrl: "https://www.rbi.org.in/scripts/NotificationUser.aspx",
          title: "RBI circular update",
          description: "Official public page metadata.",
          publishedAt: null,
          publisherDeclaredAuthors: ["RBI Research Desk"],
          publisherDeclaredName: "Reserve Bank of India",
          text: "The public page describes an official circular and the scope of the regulatory update. ".repeat(100),
          wordCount: 96,
          contentType: "text/html",
          retrievedAt: "2026-12-08T10:31:00.000Z",
          status: "extracted_unverified_public_page",
          limitation: "Retrieved public HTML; contents remain unverified.",
        }),
      };
    }
    throw new Error("Unexpected same-origin public research route: " + url);
  };
  const api = async (path, method = "GET", body) => {
    apiCalls.push({ path, method, body });
    if (path === "/models/assignments") return { assignments: [{ agentId: "data-scout", modelName: modelId }] };
    if (path === "/missions?limit=200") return { missions: [mission] };
    if (path === "/runtime/claim-next") {
      assert.equal(body.taskId, taskId);
      assert.equal(body.autoDispatchOnly, undefined, "this is a manual foreground task claim");
      task.status = "running";
      return { status: "claimed", agentId: "data-scout", task, runId, latestCheckpoint: null };
    }
    if (path.startsWith("/runtime/context?")) return context;
    if (path === "/learning/research-followups/" + proposalId + "/validate-queued-task?taskId=" + taskId) {
      validationCalls += 1;
      timeline.push("validate");
      return { valid: true, proposalId, taskId, proposalHash, query: task.input.query };
    }
    if (path === "/runtime/evidence") {
      evidenceWrites.push(body);
      return {
        factId: "fact-research-result-" + evidenceWrites.length,
        sourceName: body.sourceName,
        publicationDate: body.publicationDate,
        eventDate: body.eventDate,
        claim: body.claim,
        sourceLocation: body.sourceLocation,
        retrievedAtUtc: body.retrievedAtUtc,
        freshness: "fresh",
        content: body.content,
        verificationStatus: "unverified_search_lead",
      };
    }
    if (path === "/runtime/invocations" || path === "/runtime/checkpoint"
      || path === "/runtime/model-invocations" || path === "/runtime/complete" || path === "/memory") {
      return { saved: true, summary: "Follow-up completed with one unverified page capture and one search-only lead." };
    }
    if (path === "/runtime/wait-children") return { waiting: false, blocked: false };
    throw new Error("Unexpected targeted follow-up API route: " + path);
  };
  const kernel = {
    getStatus: () => ({ loaded: true, modelId }),
    generate: async (messages) => {
      assert.match(messages[1].content, /targetedResearchFollowup/);
      assert.match(messages[1].content, /fact-stale-1/);
      assert.match(messages[1].content, /The public page describes an official circular/,
        "Data Scout's bounded model context must include actual captured page text, not only search snippets");
      return { content: JSON.stringify({
        summary: "Data Scout captured one public page and retained a second result as a search-only lead.",
        findings: ["The captured RBI page text is available for separate Risk review; a second result remains search-only."],
        limitations: ["Captured public page text remains unverified; the supplementary search result page could not be captured."],
        openQuestions: ["Does the original page substantiate the expected evidence?"],
        confidence: 0.35,
        evidenceFactIds: ["fact-research-result-1"],
        calculationIds: [],
        requestReview: false,
        reviewReason: "",
        delegations: [],
      }) };
    },
  };
  try {
    const result = await runBrowserAgentTask(api, kernel, "data-scout", undefined, missionId, undefined, { taskId });
    assert.equal(result.status, "completed");
    assert.equal(validationCalls, 1);
    assert.equal(searchCalls, 1);
    assert.equal(pageCaptureCalls, 2, "the off-allowlist lead must not be sent to the page reader");
    assert.deepEqual(timeline, ["validate", "search", "page", "page"], "stored approval validation must precede search and every bounded page capture");
    assert.equal(evidenceWrites.length, 2, "off-allowlist results are not persisted as finance evidence");
    assert.equal(evidenceWrites[0].sourceLocation, "https://www.rbi.org.in/scripts/NotificationUser.aspx");
    assert.equal(evidenceWrites[0].publicationDate, null,
      "a search-index date must not be promoted to a page publication date when the captured page has no date metadata");
    assert.equal(evidenceWrites[0].eventDate, null, "the tool must not invent an event date");
    assert.match(evidenceWrites[0].content, /Retrieved page canonical URL \(reader-reported; may default to the fetched URL\)/);
    assert.match(evidenceWrites[0].content, /Publisher-declared author metadata \(self-declared, unverified; not authenticated\): RBI Research Desk/);
    assert.match(evidenceWrites[0].content, /Publisher\/site name declared by page \(self-declared, unverified; not authenticated\): Reserve Bank of India/);
    assert.match(evidenceWrites[0].content, /Publisher attribution status: self_declared_unverified/);
    assert.match(evidenceWrites[0].content, /Search-index publication date \(unverified metadata\): 2026-12-07/);
    assert.match(evidenceWrites[0].content, /Retrieved page publication date metadata: not reported/);
    assert.equal(evidenceWrites[0].retrievedAtUtc, "2026-12-08T10:31:00.000Z");
    assert.match(evidenceWrites[0].claim, /^Unverified public-page capture:/);
    assert.match(evidenceWrites[0].content, /Captured public page text \(unverified\)/);
    assert.match(evidenceWrites[0].content, /Search retrieval timestamp: 2026-12-08T10:30:00.000Z/);
    assert.ok(evidenceWrites[0].content.length <= 8_000, "stored page evidence must respect the core ledger content limit");
    assert.equal(evidenceWrites[1].sourceLocation, "https://www.rbi.org.in/scripts/SupplementaryNotice.aspx");
    assert.match(evidenceWrites[1].claim, /^Unverified search lead:/,
      "a failed page capture must preserve the original lead without inventing page text");
    assert.equal(evidenceWrites[1].retrievedAtUtc, "2026-12-08T10:30:00.000Z");
    assert.match(evidenceWrites[1].content, /Page text was not captured/);
    const invocation = apiCalls.find((call) => call.path === "/runtime/invocations");
    assert.equal(invocation.body.toolId, "public-web-search");
    assert.equal(invocation.body.output.retrievalMode, "free_public_search_with_bounded_page_capture");
    assert.equal(invocation.body.output.sourceClaimsVerified, false);
    assert.equal(invocation.body.output.pageCaptureCount, 1);
    assert.equal(invocation.body.output.snippetOnlyCount, 1);
    assert.equal(invocation.body.output.publicPagesCaptured, 1);
    assert.equal(invocation.body.output.pageCaptureFailureReasons[0], "page_text_unavailable");
    assert.equal(invocation.body.output.excludedSourceCount, 1);
    assert.equal(invocation.body.output.excludedSourceLeads[0].reason, "source_not_on_finance_news_allowlist");
    assert.equal(invocation.body.output.excludedSourceLeads[0].sourceUrl, "https://unapproved.example/research-note");
    assert.equal(invocation.body.output.evidence[0].captureStatus, "retrieved_unverified_public_page");
    assert.deepEqual(invocation.body.output.evidence[0].publisherDeclaredAuthors, ["RBI Research Desk"]);
    assert.equal(invocation.body.output.evidence[0].publisherDeclaredName, "Reserve Bank of India");
    assert.equal(invocation.body.output.evidence[0].publisherAttributionStatus, "self_declared_unverified");
    assert.equal(invocation.body.output.evidence[0].pageTextTruncated, true);
    assert.ok(invocation.body.output.evidence[0].pageTextCapturedCharacters < 8_600);
    assert.equal(invocation.body.output.evidence[1].captureStatus, "search_snippet_only");
    assert.equal(invocation.body.output.evidence[1].pageCaptureFailureReason, "page_text_unavailable");
    const claim = apiCalls.find((call) => call.path === "/runtime/claim-next");
    assert.equal(claim.body.autoDispatchOnly, undefined);
    assert.equal(task.input.autoDispatch, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});


test("Browser Quant derives a source-bound sensitivity base from the exact Risk-passed candidate projection", async () => {
  const missionId = "mission-browser-quant-source";
  const sourceTaskId = "task-browser-quant-source-scout";
  const sourceFactId = "fact-browser-quant-source";
  const candidateId = "browser_claim_0123456789abcdefabcd";
  const task = {
    taskId: "task-browser-quant-source-sensitivity",
    missionId,
    parentTaskId: null,
    requestedByAgentId: "commander",
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    objective: "Calculate bull, base and stress sensitivities from the selected Risk-reviewed source candidate.",
    status: "queued",
    input: {
      calculation: {
        operation: "scenario_sensitivity",
        bullChangePercent: 25,
        baseChangePercent: 0,
        stressChangePercent: -20,
      },
      sourceBinding: { sourceTaskId, candidateId, sourceFactId },
    },
  };
  const candidate = {
    candidateId,
    sourceTaskId,
    sourceFactId,
    entityKey: "corporate:acme_holdings_ltd",
    entityLabel: "Acme Holdings Ltd",
    metricKey: "revenue",
    reportingPeriod: "FY2025-26",
    reportingPeriodKey: "FY:2025-2026",
    displayValue: 120,
    normalizedValue: 1_200_000_000,
    displayUnit: "INR crore",
    unitKey: "currency:INR",
    sourceHost: "issuer.example",
    sourceUrl: "https://issuer.example/investors/annual-report",
    retrievedAtUtc: "2026-12-08T10:00:00.000Z",
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    interpretation: "illustrative_sensitivity_not_forecast",
  };
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const tool = resolveBrowserAgentTool("quant-strategist", "finance_calculation");
  const calculationWrites = [];
  const invocations = [];
  const checkpoints = [];
  const modelInvocations = [];
  const completed = [];
  const memories = [];
  let contextReads = 0;
  const api = async (path, method = "GET", body = {}) => {
    if (path === "/models/assignments") {
      return { assignments: [{ agentId: "quant-strategist", modelName: modelId }] };
    }
    if (path === "/missions?limit=200") {
      return { missions: [{
        missionId,
        objective: "Validate Browser Agent OS source-bound Quant sensitivity.",
        scope: "finance_only",
        intakeSource: "commander-created",
        tasks: [{ ...task }],
      }] };
    }
    if (path === "/runtime/claim-next") {
      assert.equal(body.agentId, "quant-strategist");
      assert.equal(body.missionId, missionId);
      task.status = "running";
      return { status: "claimed", agentId: "quant-strategist", task: { ...task }, runId: "run-browser-quant-source", latestCheckpoint: null };
    }
    if (path.startsWith("/runtime/context?")) {
      contextReads += 1;
      return {
        agent: {
          agentId: "quant-strategist",
          displayName: "Quant Strategist",
          status: "active",
          permissions: ["tasks.execute", "tools.execute", tool.permission, "memory.write"],
          operatingInstructions: "Use deterministic finance calculations and preserve source lineage.",
        },
        workspace: { agentId: "quant-strategist", visibility: "private" },
        mission: { missionId, objective: "Validate Browser Agent OS source-bound Quant sensitivity.", status: "running", scope: "finance_only", priority: 3 },
        task: { ...task },
        privateMemories: [],
        evidence: [],
        calculations: [],
        priorArtifacts: [],
        delegatedChildren: [],
        inboxMessages: [],
        allowedTools: [{ toolId: tool.toolId, permission: tool.permission, executable: true, status: "enabled" }],
        modelAssignment: { agentId: "quant-strategist", modelName: modelId },
      };
    }
    if (path === "/quant-source-candidates?missionId=" + missionId + "&sourceTaskId=" + sourceTaskId) {
      return { missionId, sourceTaskId, readiness: "risk_passed_unverified_candidates_available", candidates: [candidate] };
    }
    if (path === "/runtime/calculations" && method === "POST") {
      calculationWrites.push(body);
      return {
        calcId: "calc-browser-source-bound-quant",
        inputHash: "sha256:" + "a".repeat(64),
        resultHash: "sha256:" + "b".repeat(64),
      };
    }
    if (path === "/runtime/invocations" && method === "POST") {
      invocations.push(body);
      return { saved: true };
    }
    if (path === "/runtime/checkpoint" && method === "POST") {
      checkpoints.push(body);
      return { checkpointId: "checkpoint-browser-source-bound-quant" };
    }
    if (path === "/runtime/model-invocations" && method === "POST") {
      modelInvocations.push(body);
      return { saved: true };
    }
    if (path === "/runtime/wait-children" && method === "POST") return { waiting: false, blocked: false };
    if (path === "/runtime/complete" && method === "POST") {
      completed.push(body);
      return { summary: body.summary, artifactId: "artifact-browser-source-bound-quant" };
    }
    if (path === "/memory" && method === "POST") {
      memories.push(body);
      return { saved: true };
    }
    throw new Error("Unexpected source-bound Quant API route: " + method + " " + path);
  };
  const kernel = {
    getStatus: () => ({ loaded: true, modelId }),
    generate: async () => ({
      content: JSON.stringify({
        summary: "Calculated three deterministic sensitivities from the selected unverified source candidate.",
        findings: ["The base value was derived from the exact Risk-passed Data Scout candidate."],
        limitations: ["Candidate truth and source independence remain unassessed; scenarios are not forecasts."],
        openQuestions: [],
        confidence: 0.6,
        evidenceFactIds: [sourceFactId],
        calculationIds: ["calc-browser-source-bound-quant"],
        requestReview: false,
        reviewReason: "",
        delegations: [],
      }),
      promptTokens: 100,
      generatedTokens: 50,
      inferenceTimeMs: 20,
    }),
  };
  const result = await runBrowserAgentTask(api, kernel, "quant-strategist", undefined, missionId);
  assert.equal(result.status, "completed", result.error ?? "");
  assert.equal(contextReads, 2, "task permissions and source context are reloaded at the execution boundary");
  assert.equal(calculationWrites.length, 1);
  assert.equal(calculationWrites[0].inputs.baseValue, 1_200_000_000, "the base is derived from the projection, never supplied by the owner");
  assert.equal(calculationWrites[0].inputs.sourceBinding.candidateId, candidateId);
  assert.equal(calculationWrites[0].inputs.sourceBinding.sourceFactId, sourceFactId);
  assert.equal(invocations[0].output.quantSourceCandidateReview.claimTruthStatus, "not_assessed");
  assert.equal(invocations[0].output.quantSourceCandidateReview.interpretation, "illustrative_sensitivity_not_forecast");
  assert.deepEqual(invocations[0].output.result.scenarios.map(item => item.value), [1_500_000_000, 1_200_000_000, 960_000_000]);
  assert.equal(checkpoints.length, 1);
  assert.deepEqual(checkpoints[0].state.evidenceFactIds, [sourceFactId]);
  assert.equal(modelInvocations.length, 1);
  assert.equal(completed.length, 1);
  assert.deepEqual(completed[0].output.evidenceFactIds, [sourceFactId]);
  assert.equal(memories.length, 1);
});

test("Browser Quant refuses source-bound work when the exact candidate no longer passes Risk review", async () => {
  const missionId = "mission-browser-quant-source-expired";
  const sourceTaskId = "task-browser-quant-source-scout-expired";
  const task = {
    taskId: "task-browser-quant-source-expired",
    missionId,
    parentTaskId: null,
    requestedByAgentId: "commander",
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    objective: "Calculate a bounded sensitivity from a source candidate.",
    status: "queued",
    input: {
      calculation: { operation: "scenario_sensitivity", bullChangePercent: 10, baseChangePercent: 0, stressChangePercent: -10 },
      sourceBinding: { sourceTaskId, candidateId: "browser_claim_expired", sourceFactId: "fact-expired" },
    },
  };
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const tool = resolveBrowserAgentTool("quant-strategist", "finance_calculation");
  const writes = [];
  const failures = [];
  let modelCalls = 0;
  const api = async (path, method = "GET", body = {}) => {
    if (path === "/models/assignments") return { assignments: [{ agentId: "quant-strategist", modelName: modelId }] };
    if (path === "/missions?limit=200") return { missions: [{ missionId, scope: "finance_only", intakeSource: "commander-created", tasks: [task] }] };
    if (path === "/runtime/claim-next") {
      task.status = "running";
      return { status: "claimed", agentId: "quant-strategist", task: { ...task }, runId: "run-expired", latestCheckpoint: null };
    }
    if (path.startsWith("/runtime/context?")) return {
      agent: { agentId: "quant-strategist", displayName: "Quant Strategist", status: "active", permissions: ["tasks.execute", "tools.execute", tool.permission] },
      mission: { missionId, objective: "Validate candidate expiry.", status: "running", scope: "finance_only", priority: 3 },
      task: { ...task }, privateMemories: [], evidence: [], calculations: [], priorArtifacts: [], delegatedChildren: [], inboxMessages: [],
      allowedTools: [{ toolId: tool.toolId, permission: tool.permission, executable: true, status: "enabled" }],
      modelAssignment: { agentId: "quant-strategist", modelName: modelId },
    };
    if (path === "/quant-source-candidates?missionId=" + missionId + "&sourceTaskId=" + sourceTaskId) {
      return { missionId, sourceTaskId, candidates: [], readiness: "exact_invocation_bound_risk_receipt_missing" };
    }
    if (path === "/runtime/invocations" && method === "POST") { writes.push(body); return { saved: true }; }
    if (path === "/runtime/fail" && method === "POST") { failures.push(body); return { saved: true }; }
    throw new Error("Unexpected expired source candidate API route: " + method + " " + path);
  };
  const kernel = {
    getStatus: () => ({ loaded: true, modelId }),
    generate: async () => {
      modelCalls += 1;
      return { content: JSON.stringify({ summary: "Should not run.", confidence: 0.4 }) };
    },
  };
  const result = await runBrowserAgentTask(api, kernel, "quant-strategist", undefined, missionId);
  assert.equal(result.status, "failed");
  assert.match(result.error, /candidate is no longer available/);
  assert.equal(modelCalls, 0, "model inference must not run after source candidate revalidation fails");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].status, "failed", "the denied tool attempt remains auditable");
  assert.equal(failures.length, 1);
});

test("Browser Commander mission planning is bound to its organizational coordination assignment", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  assert.match(runtime, /workUnitType: "mission-planning", agentId: "commander"/);
  assert.match(runtime, /business capability assignment is unavailable/);
});


test("UX Intelligence delegates public news research to Data Scout and waits for its independent Risk review", async () => {
  const [runtime, manifest, capture, verified] = await Promise.all([
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/browser-agent-os/tool-manifest.mjs"),
    read("src/browser-agent-os/news-research-execution.mjs"),
    read("src/browser-agent-os/verified-news-consumption.mjs"),
  ]);
  assert.match(runtime, /executePublicNewsResearch/);
  assert.match(runtime, /consumeVerifiedDataScoutBrief/);
  assert.match(runtime, /awaiting_data_scout/);
  assert.match(runtime, /awaiting_risk_review/);
  assert.match(runtime, /GOVERNED NEWS WORKFLOW/);
  assert.ok(runtime.includes("const publicNewsAutoDispatch = context.task.input?.autoDispatch === true;"));
  assert.ok(runtime.includes("autoDispatch: ${publicNewsAutoDispatch}"));
  assert.ok(runtime.includes("parentInput.autoDispatch !== input.autoDispatch"));
  assert.match(manifest, /Risk-gated public news research/);
  assert.match(capture, /Only Data Scout can execute the Browser Agent OS public-news research tool/);
  assert.match(capture, /isApprovedFinanceOrNewsSourceUrl/);
  assert.match(capture, /eventDate: null/);
  assert.match(capture, /Page capture status:/);
  assert.match(verified, /passing Risk Auditor receipt for the Data Scout child/);
  assert.match(verified, /receipt-bound successful Risk Auditor invocation/);
});


test("Mission Control exposes a manual UX public-news search task composer", async () => {
  const mission = await read("src/mission-control.tsx");
  assert.ok(mission.includes('requestType: "public_news_search"'));
  assert.ok(mission.includes("Public news search query"));
  assert.ok(mission.includes("No API key or automatic worker is used"));
  assert.ok(mission.includes("Latest RBI policy, Indian banking and listed-company developments"));
});

test("Browser task, role and model-assignment authorization is wired into every task-bound inference path", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const kernel = await read("src/browser-model-kernel.ts");
  assert.match(runtime, /async function assertQueuedTaskInferenceAuthorization/);
  assert.match(runtime, /context\.agent\.status === "paused"/);
  assert.match(runtime, /context\.task\.status !== "running"/);
  assert.match(runtime, /currentAssignmentMatches\(context, kernel\)/);
  assert.ok((runtime.match(/async \(\) => assertQueuedTaskInferenceAuthorization/g) ?? []).length >= 3,
    "standard Quant, complex Quant and specialist inference must all refresh exact task authorization inside the queue");
  assert.match(kernel, /await authorize\?\.\(\);[\s\S]*?stream: true/);
  assert.match(kernel, /await authorize\?\.\(\);[\s\S]*?stream: false/);
  const streaming = kernel.slice(kernel.indexOf("  async generateStreaming("), kernel.indexOf("  async generate("));
  const regular = kernel.slice(kernel.indexOf("  async generate("));
  for (const [label, source] of [["streaming", streaming], ["non-streaming", regular]]) {
    const serialized = source.indexOf("return this.serialize(async () =>");
    const firstAuthorization = source.indexOf("await authorize?.();");
    const provider = source.indexOf("this.engine.chat.completions.create");
    const secondAuthorization = source.indexOf("await authorize?.();", firstAuthorization + 1);
    assert.ok(serialized >= 0 && serialized < firstAuthorization,
      label + " authorization must execute inside the shared serialized queue");
    assert.ok(firstAuthorization < provider && provider < secondAuthorization,
      label + " authorization must run both before provider use and after generation settles");
  }
});


test("Browser Agent OS rejects queued task inference when the exact execution run or model assignment changed", async () => {
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const context = {
    agent: { agentId: "data-scout", status: "active", permissions: ["tasks.execute", "tools.execute"] },
    task: {
      taskId: "task-queue-identity", missionId: "mission-queue-identity",
      agentId: "data-scout", taskType: "finance_research", status: "running",
    },
    modelAssignment: { agentId: "data-scout", modelName: modelId },
  };
  const makeApi = (runs) => async (path) => {
    if (path.startsWith("/runtime/context?")) return context;
    if (path === "/runs?agentId=data-scout") return { runs };
    throw new Error("Unexpected queue authorization route: " + path);
  };
  const kernel = { getStatus: () => ({ loaded: true, modelId }) };
  const exactRun = {
    runId: "run-queue-identity", taskId: "task-queue-identity",
    missionId: "mission-queue-identity", agentId: "data-scout", status: "running",
  };
  await assertQueuedTaskInferenceAuthorization(
    makeApi([exactRun]), "data-scout", "task-queue-identity",
    "mission-queue-identity", "run-queue-identity", modelId, kernel,
  );
  await assert.rejects(
    assertQueuedTaskInferenceAuthorization(
      makeApi([{ ...exactRun, runId: "replacement-run" }]),
      "data-scout", "task-queue-identity", "mission-queue-identity",
      "run-queue-identity", modelId, kernel,
    ),
    /exact Browser Agent OS task run is no longer active/,
  );
  await assert.rejects(
    assertQueuedTaskInferenceAuthorization(
      makeApi([exactRun]), "data-scout", "task-queue-identity",
      "mission-queue-identity", "run-queue-identity", "different-model", kernel,
    ),
    /model assignment changed/,
  );
});

test("Browser Agent OS rechecks queued role permissions and keeps Evolution advisory-only", async () => {
  const modelId = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const kernel = { getStatus: () => ({ loaded: true, modelId }) };
  const commanderApi = async (path) => {
    if (path === "/agents") return {
      agents: [{ agentId: "commander", status: "active", permissions: ["tasks.assign", "tasks.review"] }],
    };
    if (path === "/models/assignments") return {
      assignments: [{ agentId: "commander", modelName: modelId }],
    };
    throw new Error("Unexpected Commander authorization route: " + path);
  };
  await revalidateQueuedBrowserAgentRoleInference(
    commanderApi, kernel, "commander", modelId, ["tasks.assign", "tasks.review"],
  );
  await assert.rejects(
    revalidateQueuedBrowserAgentRoleInference(
      async (path) => path === "/agents"
        ? { agents: [{ agentId: "commander", status: "active", permissions: ["tasks.assign"] }] }
        : { assignments: [{ agentId: "commander", modelName: modelId }] },
      kernel, "commander", modelId, ["tasks.assign", "tasks.review"],
    ),
    /lacks the permissions required/,
  );
  let evolutionAssignmentRead = false;
  const evolutionApi = async (path) => {
    if (path === "/agents") return { agents: [{
      agentId: "evolution-agent", status: "active",
      permissions: ["learning.review", "learning.model.invoke"],
    }] };
    if (path === "/models/assignments") evolutionAssignmentRead = true;
    throw new Error("Evolution must not require an ordinary model assignment.");
  };
  await revalidateQueuedBrowserAgentRoleInference(
    evolutionApi, kernel, "evolution-agent", modelId,
    ["learning.review", "learning.model.invoke"], false,
  );
  assert.equal(evolutionAssignmentRead, false);
  await assert.rejects(
    revalidateQueuedBrowserAgentRoleInference(
      async () => ({ agents: [{
        agentId: "evolution-agent", status: "paused",
        permissions: ["learning.review", "learning.model.invoke"],
      }] }),
      kernel, "evolution-agent", modelId,
      ["learning.review", "learning.model.invoke"], false,
    ),
    /inactive or lacks the permissions required/,
  );
});
