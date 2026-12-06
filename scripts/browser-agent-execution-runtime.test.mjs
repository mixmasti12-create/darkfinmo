import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  planMissionWithCommander,
  runBrowserAgentTask,
} from "../src/browser-agent-os/execution-runtime.ts";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Page runtime uses the injected shared Model Centre and does not create another model or worker", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  assert.match(runtime, /RuntimeModelKernel/);
  assert.match(runtime, /modelKernel\.generate/);
  assert.doesNotMatch(runtime, /CreateWebWorkerMLCEngine|new Worker|WebLLMEngine/);
  assert.doesNotMatch(runtime, /\bfetch\s*\(|XMLHttpRequest|WebSocket/);
  assert.match(runtime, /modelAssignment\.modelName !== status\.modelId/);
});

test("Each specialist uses only its fixed task tool and explicit local inputs", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const contract = await read("src/browser-agent-os/runtime-contract.mjs");
  for (const route of ["/runtime/evidence", "/runtime/calculations", "/runtime/invocations", "/runtime/checkpoint", "/runtime/complete"]) {
    assert.ok(runtime.includes(route), "Missing runtime persistence route " + route);
  }
  assert.match(runtime, /user_supplied_local_import/);
  assert.match(runtime, /networkRequests: 0/);
  assert.match(runtime, /calculateFinance/);
  assert.match(runtime, /uxObservations/);
  assert.match(runtime, /task.taskType === "ux_audit"/);
  assert.match(runtime, /sourceBoundary: "user_supplied_first_party_ux_observations_only"/);
  assert.match(runtime, /reviewLimits: \{ browserDomInspected: false, telemetryQueried: false, customerRecordsAccessed: false \}/);
  assert.match(contract, /exactly one completed task ID/);
  assert.match(runtime, /browserDomInspected: false/);
  assert.doesNotMatch(runtime, /\bfetch\s*\(|https:\/\/api\./i);
});

test("Risk Auditor delegates the integrity decision to the independent persistent verifier", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(runtime, /\/runtime\/verify-task/);
  assert.match(runtime, /reviewerAgentId: "risk-auditor"/);
  assert.match(core, /Only Risk Auditor may verify another agent's completed artifact/);
  assert.match(core, /artifactHashMatchesTask/);
  assert.match(core, /independentRecalculationsPass/);
  assert.match(core, /tx\.objectStore\("riskVetoes"\)\.add\(veto\)/);
  assert.match(core, /critical: true, status: "open"/);
});

test("Commander previews a draft and cannot bypass an open critical veto", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  assert.match(runtime, /planMissionWithCommander/);
  assert.match(runtime, /\/risk-vetoes\?missionId=/);
  assert.match(runtime, /open critical Risk Auditor veto exists/);
  assert.match(runtime, /No specialist task was created automatically/);
  const commander = runtime.slice(runtime.indexOf("export async function planMissionWithCommander"));
  assert.ok(!commander.includes("/tasks"), "Commander may preview but cannot queue specialist tasks automatically.");
});

test("Commander records every explicit planning inference as a distinct invocation attempt", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  assert.ok(runtime.includes("const planAttemptId = globalThis.crypto?.randomUUID?.();"));
  assert.ok(runtime.includes('const planIdempotencyKey = "commander-plan:" + missionId + ":" + planAttemptId;'));
  assert.match(runtime, /idempotencyKey: planIdempotencyKey/);
  assert.match(runtime, /\/runtime\/model-invocations/);
  assert.match(runtime, /outputHash: await sha256Text\(response\.content\)/);
});

test("Specialist execution is one-task-per-click; no background worker is started", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(runtime, /\/runtime\/claim-next/);
  assert.match(runtime, /maxTokens: 260/);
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
  assert.match(runtime, /missionId: missionId \?\? null/);
  assert.match(core, /claimNextTask\(agentIdInput: string, missionIdInput\?: string \| null\)/);
  assert.match(core, /item\.missionId === missionId/);
  assert.match(mission, /task\.missionId === selectedMissionId/);
  assert.match(mission, /value="ux_audit">UX review/);
  assert.match(mission, /value="news_research">News research/);
  assert.match(mission, /uxObservations/);
});

test("UX Intelligence preserves each source while adding unverified event and duplicate candidates", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const identity = await read("src/browser-agent-os/news-event-identity.mjs");
  const missionControl = await read("src/mission-control.tsx");
  assert.match(runtime, /buildNewsEventGroups\(articles\)/);
  assert.match(runtime, /eventIdentity\.sourceAssignments\[index\]/);
  assert.match(runtime, /publicationDate: record\.publicationDate/);
  assert.match(runtime, /eventDate: record\.eventDate/);
  assert.match(runtime, /retrievedAtUtc: record\.retrievedAtUtc/);
  assert.match(runtime, /relatedEventCandidates: eventIdentity\.relatedCandidates/);
  assert.match(runtime, /independentCorroborationPerformed: false/);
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
  assert.match(runtime, /latestCheckpoint\?: JsonObject \| null/);
  assert.match(runtime, /restoreToolFromCheckpoint\(claim\.latestCheckpoint, agentId, task, activeContext, selectedToolId\)/);
  assert.match(runtime, /value\.taskId !== task\.taskId/);
  assert.match(runtime, /value\.agentId !== agentId/);
  assert.match(runtime, /value\.checkpointName !== "after-" \+ expectedToolId/);
  assert.match(runtime, /actualHash !== value\.stateHash/);
  assert.match(runtime, /context\.evidence\.map\(\(item\) => String\(item\.factId\)\)/);
  assert.match(runtime, /context\.calculations\.map\(\(item\) => String\(item\.calcId\)\)/);
  assert.match(runtime, /Reused a validated checkpoint/);
  assert.match(runtime, /verificationTargetTaskId: tool\.verificationTargetTaskId \?\? null/);
  assert.match(core, /const latestCheckpoint = checkpoints[\s\S]*?result = \{ status: "claimed", agentId, task: updatedTask, runId, leaseUntil, latestCheckpoint \}/);
  assert.match(core, /Expired user-triggered task lease was recovered and returned to the queue/);
});

test("Quant Strategist calculation retries use one task-scoped idempotency key and reject changed content", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(runtime, /idempotencyKey: task\.taskId \+ ":calculation:result"/);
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
  assert.match(runtime, /latestCheckpoint\?: JsonObject \| null/);
  assert.match(runtime, /restoreToolFromCheckpoint\(claim\.latestCheckpoint, agentId, task, activeContext, selectedToolId\)/);
  assert.match(runtime, /value\.taskId !== task\.taskId/);
  assert.match(runtime, /value\.agentId !== agentId/);
  assert.match(runtime, /value\.checkpointName !== "after-" \+ expectedToolId/);
  assert.match(runtime, /actualHash !== value\.stateHash/);
  assert.match(runtime, /context\.evidence\.map\(\(item\) => String\(item\.factId\)\)/);
  assert.match(runtime, /context\.calculations\.map\(\(item\) => String\(item\.calcId\)\)/);
  assert.match(runtime, /Reused a validated checkpoint/);
  assert.match(runtime, /verificationTargetTaskId: tool\.verificationTargetTaskId \?\? null/);
  assert.match(core, /const latestCheckpoint = checkpoints\s*\.filter/);
  assert.match(core, /Expired user-triggered task lease was recovered and returned to the queue/);
});

test("Quant calculation retries are task-idempotent and reject changed calculation content", async () => {
  const [runtime, core] = await Promise.all([
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
  ]);
  assert.match(runtime, /idempotencyKey: task\.taskId \+ ":calculation:result"/);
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
  assert.match(helper, /new Set<keyof typeof STORES>\(\["tasks", "runs", \.\.\.additionalStores\]\)/);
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
  assert.match(runtime, /runId, idempotencyKey: task\.taskId \+ ":source:"/);
  assert.match(runtime, /runId,\s*idempotencyKey: task\.taskId \+ ":news:"/);
  assert.match(runtime, /runId,\s*operation: calculation\.operation/);
  assert.match(runtime, /executeLocalTool\(api, agentId, task, runId, activeContext\)/);
});



test("specialist model assignment is refreshed after local tool work and before browser inference", async () => {
  const initialModel = "browser-model-a";
  const replacementModel = "browser-model-b";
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
      permissions: ["tasks.execute", "tools.execute", "finance.research.readonly"],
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
  const initialModel = "browser-model-a";
  const assignmentReads = [];
  let generateCalls = 0;
  const apiCalls = [];
  const api = async (path) => {
    apiCalls.push(path);
    if (path === "/models/assignments") {
      const modelName = assignmentReads.length === 0 ? initialModel : "browser-model-b";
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
  assert.deepEqual(assignmentReads, [initialModel, "browser-model-b"]);
  assert.equal(generateCalls, 0);
  assert.equal(apiCalls.some((path) => path === "/runtime/model-invocations"), false);
});
