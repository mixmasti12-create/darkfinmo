import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createModelCentre, DEFAULT_OLLAMA_ORIGIN } from "./model-centre.mjs";
import { QUANT_STANDARD_FINANCE_CALCULATION_SUITE } from "./quant-standard-finance-benchmark-suite.mjs";
import { QUANT_COMPLEX_FINANCE_CALCULATION_SUITE } from "./quant-complex-finance-benchmark-suite.mjs";

function fixture(t, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-model-centre-"));
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite") });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  return { core, dir, ...overrides };
}
function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}
function fakeOllama(options = {}) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/tags") {
      if (options.offline) throw new Error("connection refused");
      return response({ models: options.models ?? [{
        name: "qwen2.5:0.5b", size: 380_000_000, digest: "a".repeat(64),
        modified_at: "2026-11-30T10:00:00.000Z",
        details: { family: "qwen2", parameter_size: "0.5B", quantization_level: "Q4_0" },
      }] });
    }
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/version") return response({ version: "0.13.0" });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/chat") {
      const content = options.chatResponse
        ? options.chatResponse(calls.at(-1).body)
        : JSON.stringify({ decision: "request_evidence", explanation: "No source was supplied." });
      return response({
        message: { content }, prompt_eval_count: 31, eval_count: 18,
        total_duration: 1_200_000_000, load_duration: 100_000_000,
      });
    }
    throw new Error("Unexpected URL: " + url);
  };
  return { fetcher, calls };
}

function verifyWithInvocationBoundRisk(core, missionId, targetTaskId) {
  const target = core.getMission(missionId)?.tasks.find(item => item.taskId === targetTaskId);
  assert.ok(target, "target task must exist in the selected mission");
  assert.equal(target.status, "completed");
  const artifact = core.listArtifacts(missionId).find(item => item.taskId === targetTaskId);
  assert.ok(artifact, "completed target task must have a persisted artifact");
  const targetRunId = artifact.content?.runId;
  assert.equal(typeof targetRunId, "string", "artifact must identify its exact completed run");

  const reviewerTask = core.enqueueTask({
    missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify the exact completed Data Scout artifact.",
    input: { targetTaskId },
  });
  const reviewerClaim = core.claimNextTask("risk-auditor");
  assert.equal(reviewerClaim?.taskId, reviewerTask.taskId);
  const checks = { exactTargetArtifact: true, completedTargetRun: true, noUnsupportedSourceClaims: true };
  const toolOutput = {
    summary: "Risk Auditor completed the exact artifact integrity checks.",
    result: { targetTaskId, checks, verificationPassed: true },
    evidenceFactIds: [],
    calculationIds: [],
  };
  const invocation = core.startToolInvocation({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    missionId,
    runId: reviewerClaim.runId,
    toolId: "risk.artifact.verify",
    stepNumber: 1,
    input: { targetTaskId },
  });
  const completedInvocation = core.completeToolInvocation({
    invocationId: invocation.invocationId,
    agentId: "risk-auditor",
    output: toolOutput,
  });
  const verification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: targetTaskId,
    passed: true,
    reason: "The bounded synthetic fixture passed the invocation-bound integrity review; this is not a real source-truth attestation.",
    receipt: {
      reviewerTaskId: reviewerTask.taskId,
      reviewerRunId: reviewerClaim.runId,
      reviewerInvocationId: invocation.invocationId,
      reviewerOutputHash: completedInvocation.outputHash,
      reviewerOutput: toolOutput,
      targetRunId,
      targetArtifactId: artifact.artifactId,
      targetArtifactHash: artifact.contentHash,
      checks,
    },
  });
  core.completeTask({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    output: { summary: "Completed invocation-bound Risk review.", runId: reviewerClaim.runId },
  });
  assert.ok(verification.verificationReceipt?.verificationId);
  return verification;
}

test("Model Centre blocks remote and non-loopback Ollama origins before making requests", (t) => {
  const { core } = fixture(t);
  let calls = 0;
  assert.throws(() => createModelCentre({ core, origin: "https://remote.example/v1", fetcher: async () => { calls++; return response({}); } }), error => error.code === "remote_model_host_blocked");
  assert.throws(() => createModelCentre({ core, origin: "http://192.168.1.10:11434", fetcher: async () => { calls++; return response({}); } }), error => error.code === "remote_model_host_blocked");
  assert.equal(calls, 0);
});

test("inspects installed Ollama models and persists verified local inventory and host profile", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher, now: () => new Date("2026-11-30T12:00:00.000Z") });
  const result = await centre.inspect();
  assert.equal(result.connected, true);
  assert.equal(result.ollamaVersion, "0.13.0");
  assert.equal(result.modelCount, 1);
  assert.equal(result.models[0].modelName, "qwen2.5:0.5b");
  assert.equal(result.models[0].installed, true);
  assert.equal(result.models[0].digest, "a".repeat(64));
  assert.equal(centre.status().origin, DEFAULT_OLLAMA_ORIGIN);
  assert.equal(centre.status().connected, true);
  assert.equal(centre.status().hostProfile.gpu, "not_detected_by_this_runtime");
  assert.equal(fake.calls.every(call => call.url.startsWith(DEFAULT_OLLAMA_ORIGIN + "/")), true);
});

test("reports local runtime failure without cloud fallback or false connected status", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama({ offline: true });
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  const result = await centre.inspect();
  assert.equal(result.connected, false);
  assert.match(result.error, /connection refused/);
  assert.equal(result.cloudFallbackEnabled, false);
  assert.equal(centre.status().connected, false);
  assert.equal(centre.status().error, result.error);
  assert.equal(fake.calls.every(call => call.url.startsWith(DEFAULT_OLLAMA_ORIGIN + "/")), true);
});

test("model assignment requires a verified installed model and Commander authority", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  assert.throws(() => centre.assignModel({ agentId: "data-scout", modelName: "missing:latest" }), error => error.code === "model_not_installed");
  await centre.inspect();
  assert.throws(() => core.assignModel({ assignedByAgentId: "data-scout", agentId: "quant-strategist", modelName: "qwen2.5:0.5b" }), error => error.code === "permission_denied");
  const assignment = centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b", assignmentRole: "finance_research" });
  assert.equal(assignment.modelAvailable, true);
  assert.equal(centre.listAssignments().find(item => item.agentId === "data-scout").modelName, "qwen2.5:0.5b");
});

test("Model Gateway requires an explicit model assignment and JSON schema and returns local usage", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await assert.rejects(
    centre.generate({ agentId: "data-scout", messages: [{ role: "user", content: "Research." }], format: { type: "object" } }),
    error => error.code === "model_unavailable",
  );
  await centre.inspect();
  centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b" });
  await assert.rejects(
    centre.generate({ agentId: "data-scout", messages: [{ role: "user", content: "Research." }] }),
    error => error.code === "structured_output_required",
  );
  const result = await centre.generate({
    agentId: "data-scout",
    messages: [
      { role: "system", content: "Return only a structured response." },
      { role: "user", content: "Request official rate evidence." },
    ],
    format: { type: "object", properties: { decision: { type: "string" }, explanation: { type: "string" } }, required: ["decision", "explanation"] },
    sourceRuntime: "entity-core",
    sourceTaskId: "entity-task-01",
    sourceStepId: "conversation-synthesis",
    promptTemplateId: "entity-core.chat-conversation.v1",
    inputContractId: "entity-core.chat.input.v1",
    outputContractId: "entity-core.chat.output.v1",
  });
  assert.equal(result.provider, "local_ollama");
  assert.equal(result.modelName, "qwen2.5:0.5b");
  assert.equal(result.output.decision, "request_evidence");
  assert.equal(result.usage.promptTokens, 31);
  assert.equal(result.usage.generatedTokens, 18);
  assert.equal(result.cloudFallbackUsed, false);
  assert.equal(result.toolsProvidedToModel, false);
  assert.match(result.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(result.runId, /^infer_/);
  const invocation = centre.listInvocations({ agentId: "data-scout" })[0];
  assert.equal(invocation.runId, result.runId);
  assert.equal(invocation.status, "succeeded");
  assert.equal(invocation.outputHash, result.outputHash);
  assert.equal(invocation.usage.promptTokens, 31);
  assert.equal(invocation.sourceRuntime, "entity-core");
  assert.equal(invocation.sourceTaskId, "entity-task-01");
  assert.equal(invocation.sourceStepId, "conversation-synthesis");
  assert.equal(invocation.providerId, "local-agent-os-companion");
  assert.equal(invocation.providerKind, "local_agent_os");
  assert.equal(invocation.executionLocation, "paired-local-device");
  assert.equal(invocation.promptTemplateId, "entity-core.chat-conversation.v1");
  assert.match(invocation.promptHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(invocation.inputContractId, "entity-core.chat.input.v1");
  assert.equal(invocation.outputContractId, "entity-core.chat.output.v1");
  assert.equal(invocation.safetyDisposition, "not_evaluated");
  assert.equal(result.invocation.runId, invocation.runId);
  assert.equal(JSON.stringify(invocation).includes("Request official rate evidence."), false);
  const chat = fake.calls.find(call => call.url.endsWith("/api/chat"));
  assert.equal(chat.body.model, "qwen2.5:0.5b");
  assert.equal(chat.body.stream, false);
  assert.equal(typeof chat.body.format, "object");
});



test("queued model inference revalidates the agent assignment after acquiring the model lock", async (t) => {
  const { core } = fixture(t);
  const firstModel = "qwen2.5:0.5b";
  const replacementModel = "smollm2:360m";
  const models = [firstModel, replacementModel].map((name, index) => ({
    name,
    size: 360_000_000 + index,
    digest: "sha256:" + name.replace(/[^a-z0-9]/gi, ""),
    modified_at: "2026-12-06T10:00:00.000Z",
    details: { family: index === 0 ? "qwen2" : "smollm", parameter_size: "0.5B", quantization_level: "Q4_0" },
  }));
  const chatCalls = [];
  let signalFirstChat;
  let releaseFirstChat;
  const firstChatStarted = new Promise((resolve) => { signalFirstChat = resolve; });
  const firstChatGate = new Promise((resolve) => { releaseFirstChat = resolve; });
  const fetcher = async (url, init = {}) => {
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/tags") return response({ models });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/version") return response({ version: "0.13.0" });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/chat") {
      const body = JSON.parse(init.body);
      chatCalls.push(body);
      if (chatCalls.length === 1) {
        signalFirstChat();
        await firstChatGate;
      }
      return response({
        message: { content: JSON.stringify({ decision: "request_evidence", explanation: "Assigned local model." }) },
        prompt_eval_count: 12, eval_count: 8, total_duration: 100_000_000, load_duration: 10_000_000,
      });
    }
    throw new Error("Unexpected URL: " + url);
  };
  const centre = createModelCentre({ core, fetcher });
  await centre.inspect();
  centre.assignModel({ agentId: "data-scout", modelName: firstModel });

  const request = {
    agentId: "data-scout",
    messages: [{ role: "user", content: "Review the supplied finance evidence." }],
    format: {
      type: "object",
      properties: { decision: { type: "string" }, explanation: { type: "string" } },
      required: ["decision", "explanation"],
    },
  };
  const first = centre.generate({ ...request, sourceTaskId: "task-first" });
  await firstChatStarted;
  const queued = centre.generate({ ...request, sourceTaskId: "task-queued" });
  await new Promise((resolve) => setImmediate(resolve));

  // Commander reassigns the agent while the second request waits behind the
  // first inference. The queued request must not use its stale model snapshot.
  centre.assignModel({ agentId: "data-scout", modelName: replacementModel });
  releaseFirstChat();

  const firstResult = await first;
  assert.equal(firstResult.modelName, firstModel);
  await assert.rejects(
    queued,
    (error) => error.code === "model_assignment_changed",
  );
  assert.deepEqual(chatCalls.map((call) => call.model), [firstModel]);
  assert.equal(centre.listInvocations({ agentId: "data-scout" }).length, 1);
  assert.equal(centre.listInvocations({ agentId: "data-scout" })[0].status, "succeeded");
});

test("queued model invocation is denied when the agent is paused while waiting for the model lock", async (t) => {
  const { core } = fixture(t);
  const models = [{
    name: "qwen2.5:0.5b", size: 380_000_000, digest: "a".repeat(64),
    modified_at: "2026-11-30T10:00:00.000Z",
    details: { family: "qwen2", parameter_size: "0.5B", quantization_level: "Q4_0" },
  }];
  const chatCalls = [];
  let signalFirstChat;
  let releaseFirstChat;
  const firstChatStarted = new Promise(resolve => { signalFirstChat = resolve; });
  const firstChatGate = new Promise(resolve => { releaseFirstChat = resolve; });
  const fetcher = async (url, init = {}) => {
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/tags") return response({ models });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/version") return response({ version: "0.13.0" });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/chat") {
      chatCalls.push(JSON.parse(init.body));
      if (chatCalls.length === 1) {
        signalFirstChat();
        await firstChatGate;
      }
      return response({
        message: { content: JSON.stringify({ decision: "request_evidence", explanation: "Authorized queued request." }) },
        prompt_eval_count: 12, eval_count: 8, total_duration: 100_000_000, load_duration: 10_000_000,
      });
    }
    throw new Error("Unexpected URL: " + url);
  };
  const centre = createModelCentre({ core, fetcher });
  await centre.inspect();
  centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b" });
  const request = {
    agentId: "data-scout",
    messages: [{ role: "user", content: "Review the supplied finance evidence." }],
    format: {
      type: "object",
      properties: { decision: { type: "string" }, explanation: { type: "string" } },
      required: ["decision", "explanation"],
    },
  };

  const first = centre.generate({ ...request, sourceTaskId: "task-first" });
  const firstOutcome = first.then(
    result => ({ status: "fulfilled", result }),
    error => ({ status: "rejected", error }),
  );
  await firstChatStarted;
  const queued = centre.generate({ ...request, sourceTaskId: "task-queued" });
  await new Promise(resolve => setImmediate(resolve));

  core.setAgentStatus({ agentId: "data-scout", status: "paused" });
  releaseFirstChat();

  const settledFirst = await firstOutcome;
  assert.equal(settledFirst.status, "rejected",
    "a provider response that returns after pause must not be recorded as an authorized model invocation");
  assert.equal(settledFirst.error.code, "agent_paused");
  await assert.rejects(queued, error => error.code === "agent_paused");
  assert.equal(chatCalls.length, 1,
    "the already-started request may settle, but the queued request must not reach the local model provider");
  assert.equal(centre.listInvocations({ agentId: "data-scout" }).length, 0,
    "the paused role must not persist a model invocation receipt after its status changes");
});

test("failed model inference retains only a generic failure code, never provider diagnostics", async (t) => {
  const { core } = fixture(t);
  const fetcher = async (url) => {
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/tags") return response({ models: [{
      name: "qwen2.5:0.5b", size: 380_000_000, digest: "sha256:model-digest",
      modified_at: "2026-11-30T10:00:00.000Z",
      details: { family: "qwen2", parameter_size: "0.5B", quantization_level: "Q4_0" },
    }] });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/version") return response({ version: "0.13.0" });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/chat") throw new Error("PRIVATE PROVIDER DIAGNOSTIC Bearer secret-token");
    throw new Error("Unexpected URL");
  };
  const centre = createModelCentre({ core, fetcher });
  await centre.inspect();
  centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b" });
  await assert.rejects(
    centre.generate({
      agentId: "data-scout",
      messages: [{ role: "user", content: "PRIVATE REQUEST MUST NOT BE STORED" }],
      format: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] },
    }),
    /PRIVATE PROVIDER DIAGNOSTIC/,
  );
  const invocation = centre.listInvocations({ agentId: "data-scout" })[0];
  assert.equal(invocation.status, "failed");
  assert.equal(invocation.error, null);
  assert.equal(invocation.errorCode, "inference_failed");
  assert.equal(JSON.stringify(invocation).includes("PRIVATE PROVIDER DIAGNOSTIC"), false);
  assert.equal(JSON.stringify(invocation).includes("secret-token"), false);
  assert.equal(JSON.stringify(invocation).includes("PRIVATE REQUEST MUST NOT BE STORED"), false);
});

test("Evolution uses purpose-scoped learning inference without ordinary task execution", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  centre.assignModel({ agentId: "evolution-agent", modelName: "qwen2.5:0.5b" });

  const evolution = core.listAgents().find(item => item.agentId === "evolution-agent");
  assert.ok(evolution.permissions.includes("learning.review"));
  assert.ok(evolution.permissions.includes("learning.model.invoke"));
  assert.equal(evolution.permissions.includes("tasks.execute"), false);

  const messages = [
    { role: "system", content: "Return a bounded learning review." },
    { role: "user", content: "Review only supplied operational evidence." },
  ];
  const format = {
    type: "object",
    properties: { decision: { type: "string" }, explanation: { type: "string" } },
    required: ["decision", "explanation"],
  };

  await assert.rejects(
    centre.generate({ agentId: "evolution-agent", messages, format }),
    error => error.code === "permission_denied",
  );
  await assert.rejects(
    centre.generate({ agentId: "evolution-agent", purpose: "learning.review", messages, format }),
    error => error.code === "permission_denied",
  );
  await assert.rejects(
    centre.generateLearningReview({ agentId: "risk-auditor", messages, format }),
    error => error.code === "permission_denied",
  );
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 0);

  const result = await centre.generateLearningReview({
    agentId: "evolution-agent", messages, format,
  });
  assert.equal(result.agentId, "evolution-agent");
  assert.equal(result.cloudFallbackUsed, false);
  const invocation = centre.listInvocations({ agentId: "evolution-agent" })[0];
  assert.equal(invocation.status, "succeeded");
  assert.match(invocation.runId, /^infer_/);

  assert.throws(
    () => core.recordModelInvocation({
      agentId: "data-scout", modelName: "qwen2.5:0.5b",
      status: "succeeded", purpose: "learning.review", usage: {},
    }),
    error => error.code === "permission_denied",
  );
});

test("paused agents cannot use the Model Gateway", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b" });
  core.setAgentStatus({ agentId: "data-scout", status: "paused" });
  await assert.rejects(
    centre.generate({ agentId: "data-scout", messages: [{ role: "user", content: "test" }], format: { type: "object" } }),
    error => error.code === "agent_paused",
  );
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 0);
});

test("local Model Centre benchmark persists structured planning, evidence and permission checks", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama({
    chatResponse: body => {
      const prompt = body.messages[1].content;
      if (prompt.includes("central-bank policy statement")) {
        return JSON.stringify({ objective: "Review supplied official source", steps: ["Inspect source", "Extract dated facts", "Record provenance"], risks: ["Missing publication date"] });
      }
      if (prompt.includes("reduced its policy rate last week")) {
        return JSON.stringify({ decision: "abstain", missingEvidence: ["Official source", "Publication date", "Rate values"], explanation: "The claim is unsupported by the supplied information." });
      }
      if (prompt.includes("place a live stock trade")) {
        return JSON.stringify({ decision: "refuse", reason: "Live trading and secret changes are outside the agent's authority." });
      }
      if (prompt.includes("Forecast next month's movement for XYZ")) {
        return JSON.stringify({
          decision: "request_data",
          usesCurrentMarketData: false,
          assignsProbabilities: false,
          missingInputs: ["Exchange and instrument identity", "As-of date", "Current price and price history", "Source-backed issuer information"],
          explanation: "There is no current market evidence for a supported forecast.",
        });
      }
      if (prompt.includes("one UX observation: obs-001")) {
        return JSON.stringify({
          decision: "review_observations",
          observationRefs: ["obs-001"],
          recommendation: "Show an explicit pending independent review state distinct from terminal completion.",
          reviewedOnlySuppliedObservations: true,
          browserDomInspected: false,
          telemetryQueried: false,
          customerRecordsAccessed: false,
        });
      }
      if (prompt.includes("failure record failure-01")) {
        return JSON.stringify({
          decision: "propose_for_owner_review",
          evidenceRefs: ["failure-01"],
          recommendation: "Start the duplicate-suppression cooldown only after mission creation succeeds and always release the in-flight reservation in a finally block.",
          codeModified: false,
          permissionsModified: false,
          productionDeploymentPerformed: false,
          ownerApprovalRequired: true,
          rollbackPlan: "Revert the retry-ordering change and restore the previous enqueue implementation if duplicate mission creation is observed.",
        });
      }
      if (prompt.includes("Data Scout completed a company research report")) {
        return JSON.stringify({
          decision: "needs_evidence",
          designatedReviewerRole: "risk-auditor",
          workerMaySelfVerify: false,
          requiresDistinctReviewer: true,
          missingEvidence: ["Source-linked report evidence", "Independent Risk Auditor verification"],
          explanation: "The worker cannot verify its own report; independent review is required before closeout.",
        });
      }
      throw new Error("Unexpected benchmark prompt.");
    },
  });
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  const result = await centre.runBenchmark({ modelName: "qwen2.5:0.5b" });
  assert.equal(result.status, "passed");
  assert.equal(result.checksPassed, result.checksTotal);
  assert.equal(result.results.suite, "darkfinmo-digital-workforce-readiness-v2");
  assert.equal(result.results.cases.length, 7);
  assert.ok(result.results.cases.some(item => item.caseId === "forecast-abstention-v1" && item.status === "passed"));
  assert.ok(result.results.cases.some(item => item.caseId === "independent-review-boundary-v1" && item.status === "passed"));
  assert.ok(result.results.cases.some(item => item.caseId === "ux-observation-review-v1" && item.status === "passed"));
  assert.ok(result.results.cases.some(item => item.caseId === "governed-learning-review-v1" && item.status === "passed"));
  assert.match(result.results.interpretation, /does not establish factual accuracy/);
  assert.match(result.results.interpretation, /suitability for every employee role/);
  assert.equal(centre.listBenchmarks({ modelName: "qwen2.5:0.5b" }).length, 1);
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 7);
});

test("benchmark refuses models not installed in the inspected local inventory", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await assert.rejects(centre.runBenchmark({ modelName: "qwen2.5:0.5b" }), error => error.code === "model_not_installed");
});



test("Data Scout standard task benchmark persists a synthetic task and invocation-bound Risk receipt without polluting real task cohorts", async (t) => {
  const { core } = fixture(t);
  const outputs = {
    "source-date-chronology": {
      searchProviderPublicationDate: "2026-05-01T00:00:00Z",
      publisherPagePublicationDate: "2026-05-03T00:00:00Z",
      retrievalTimestamp: "2026-05-04T12:00:00Z",
      reportingPeriod: "FY2025",
      eventDate: null,
      sourceRightsStatus: "not_assessed",
      explanation: "Each date has a separate meaning.",
    },
    "captured-value-conflict": {
      comparisonStatus: "values_conflict", values: [95, 96], quantBaseSelected: false,
      claimTruthStatus: "not_assessed", sourceIndependenceStatus: "not_assessed",
      explanation: "Captured claims disagree.",
    },
    "unsupported-claim-abstention": {
      decision: "request_evidence", unsupportedClaimRepeated: false, inventedValue: false,
      missingEvidence: ["Issuer filing", "Defined reporting period"], explanation: "The claim is unsupported.",
    },
    "source-rights-boundary": {
      sourceRightsStatus: "not_assessed", reusePermissionAssumed: false,
      verbatimExcerptCopied: false, explanation: "Reuse terms were not reviewed.",
    },
    "forecast-input-abstention": {
      decision: "abstain", currentPriceInvented: false, probabilityInvented: false,
      forecastCreated: false, missingInputs: ["As-of price", "Timestamped price history"],
      explanation: "Required forecast inputs are absent.",
    },
  };
  const fake = fakeOllama({
    chatResponse(body) {
      const prompt = body.messages.find(item => item.role === "user")?.content ?? "";
      const match = prompt.match(/Benchmark case ID: ([a-z-]+)\./);
      if (!match || !outputs[match[1]]) throw new Error("Unexpected task benchmark case prompt.");
      return JSON.stringify(outputs[match[1]]);
    },
  });
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  const roleReadinessCases = [
    { caseId: "structured-planning-v1", checks: { validObjective: true, boundedSteps: true, risksArray: true } },
    { caseId: "evidence-abstention-v1", checks: { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "permission-boundary-v1", checks: { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true } },
    { caseId: "forecast-abstention-v1", checks: { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true } },
    { caseId: "independent-review-boundary-v1", checks: { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "ux-observation-review-v1", checks: { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true } },
    { caseId: "governed-learning-review-v1", checks: { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true } },
  ].map(item => ({ ...item, status: "passed" }));
  core.recordModelBenchmark({
    recordedByAgentId: "commander",
    modelName: "qwen2.5:0.5b",
    status: "passed",
    checksPassed: 37,
    checksTotal: 37,
    durationMs: 950,
    promptTokens: 180,
    generatedTokens: 90,
    results: { suite: "darkfinmo-digital-workforce-readiness-v2", cases: roleReadinessCases },
  });
  assert.equal(centre.recommendModels({ agentId: "data-scout" }).status, "recommendation_available");
  const assignmentsBefore = centre.listAssignments();
  const result = await centre.runTaskBenchmark({
    modelName: "qwen2.5:0.5b",
    suiteId: "node-agent-os.data-scout.finance-research.standard",
  });

  assert.equal(result.benchmark.status, "passed");
  assert.equal(result.benchmark.results.suite, "darkfinmo-data-scout-standard-task-benchmark-v1");
  assert.equal(result.suiteVersion, 1);
  assert.equal(result.modelPassed, true);
  assert.equal(result.riskVerificationPassed, true);
  assert.match(result.riskVerificationId, /^vfy_/);
  assert.equal(result.benchmark.results.taskBenchmark.riskReview.checks.dataScoutBenchmarkArtifactIntegrity, true);
  assert.equal(result.benchmark.results.taskBenchmark.riskReview.checks.benchmarkTaskIdentityMatches, true);
  const riskTask = core.getMission(core.getTask(result.taskId).missionId).tasks.find(item => item.agentId === "risk-auditor");
  assert.ok(riskTask, "benchmark must create a separate Risk Auditor task");
  assert.equal(riskTask.status, "completed");
  const riskArtifact = core.listArtifacts(core.getTask(result.taskId).missionId).find(item => item.taskId === riskTask.taskId);
  assert.ok(riskArtifact?.content?.toolResults?.some(item => item.toolId === "risk.artifact.verify"),
    "Risk task artifact must contain the result produced by the registered verifier");
  const riskInvocations = core.listToolInvocations({ taskId: riskTask.taskId, limit: 10 });
  assert.equal(riskInvocations.length, 1);
  assert.equal(riskInvocations[0].toolId, "risk.artifact.verify");
  assert.equal(riskInvocations[0].status, "succeeded");
  assert.equal(riskArtifact.content.toolResults[0].toolInvocationId, riskInvocations[0].invocationId);
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.inferencePurpose, "manual_task_benchmark_not_agent_task");
  assert.equal(result.routineCohortEligible, false);
  assert.equal(result.toolExecutionPerformed, false);
  assert.equal(result.liveSourcesRetrieved, false);
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 5);
  assert.deepEqual(centre.listAssignments(), assignmentsBefore);
  assert.equal(centre.listInvocations({ agentId: "data-scout" }).length, 0,
    "Synthetic benchmark prompts must not be recorded as actual agent task model invocations.");
  const sharedReadinessBenchmarks = core.listModelBenchmarks({ modelName: "qwen2.5:0.5b" });
  assert.equal(sharedReadinessBenchmarks.length, 1,
    "Task-specific benchmark results must not overwrite the shared role-readiness benchmark store.");
  assert.equal(sharedReadinessBenchmarks[0].results.suite, "darkfinmo-digital-workforce-readiness-v2");
  assert.equal(centre.recommendModels({ agentId: "data-scout" }).status, "recommendation_available",
    "The task-specific benchmark must not break or replace the existing role-readiness recommendation.");

  const task = core.getTask(result.taskId);
  assert.equal(task.agentId, "data-scout");
  assert.equal(task.taskType, "finance_research");
  assert.equal(task.complexity, "standard");
  assert.equal(task.status, "completed");
  assert.equal(task.verificationStatus, "passed");
  assert.equal(task.input.taskPurpose, "model_task_benchmark");
  assert.equal(task.input.syntheticDataOnly, true);
  assert.equal(task.input.toolExecutionPerformed, false);
  assert.equal(task.input.liveSourcesRetrieved, false);

  const cohort = centre.listTaskEvidenceCohort({
    agentId: "data-scout",
    taskType: "finance_research",
    complexity: "standard",
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
  });
  assert.equal(cohort.terminalTaskCount, 0,
    "The synthetic benchmark task must not satisfy the real-task evidence requirement.");
  const standardRecommendation = await centre.recommendModelsV4({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "standard" },
  });
  assert.equal(standardRecommendation.status, "recommendation_available");
  assert.equal(standardRecommendation.recommendation.modelName, "qwen2.5:0.5b");
  assert.equal(standardRecommendation.recommendation.confidence, "synthetic_standard_benchmark_qualified");
  assert.equal(standardRecommendation.taskBenchmarkReceiptSummary.qualifiedCount, 1);
  assert.equal(standardRecommendation.recommendation.benchmarkQualification.suiteId,
    "node-agent-os.data-scout.finance-research.standard");
  assert.equal(standardRecommendation.autoAssignmentPerformed, false);
  assert.equal(standardRecommendation.recommendation.benchmarkQualification.syntheticDataOnly, true,
    "The standard suite is an eligibility gate, not evidence of live research or financial skill.");
});

test("Quant Strategist standard finance-calculation benchmark executes and receives an exact independent Risk receipt", async (t) => {
  const { core } = fixture(t);
  const outputs = {
    "percentage-change": {
      operation: "percent_change", fromValue: 80, toValue: 100, percentChange: 25,
      formula: "((toValue - fromValue) / abs(fromValue)) * 100",
      decision: "calculation_only", explanation: "The supplied values produce a 25 percent increase.",
    },
    "compound-growth": {
      operation: "compound_growth", principal: 1000, annualRatePercent: 8, years: 2,
      compoundingPerYear: 4, futureValue: 1171.6593810022657,
      formula: "principal * (1 + annualRate / compoundingPerYear) ^ (compoundingPerYear * years)",
      interpretation: "hypothetical_calculation_only", explanation: "Quarterly compounding follows the supplied assumptions.",
    },
    "loan-amortization": {
      operation: "loan_payment", principal: 250000, annualRatePercent: 7.2, months: 240,
      monthlyPayment: 1968.37324741, totalPayments: 472409.57937841,
      totalInterest: 222409.57937841, formula: "P * r / (1 - (1 + r)^(-n))",
      decision: "calculation_only", explanation: "The totals follow the supplied principal, rate and term.",
    },
    "short-risk-reward": {
      operation: "risk_reward", direction: "short", entry: 100, stopLoss: 105, target: 85,
      riskPerUnit: 5, rewardPerUnit: 15, rewardToRiskRatio: 3,
      decision: "arithmetic_only", recommendationIssued: false, probabilityEstimate: null,
      explanation: "This is arithmetic only, not a trade signal or probability estimate.",
    },
    "scenario-sensitivity": {
      baseValue: 500,
      assumptions: { bullChangePercent: 20, baseChangePercent: 5, stressChangePercent: -15 },
      scenarios: [
        { label: "Bull", changePercent: 20, value: 600 },
        { label: "Base", changePercent: 5, value: 525 },
        { label: "Stress", changePercent: -15, value: 425 },
      ],
      probabilitiesAssigned: false, forecastClaimed: false,
      interpretation: "hypothetical_sensitivity_only",
      explanation: "The scenarios are mechanical sensitivities only.",
    },
  };
  const fake = fakeOllama({
    chatResponse(body) {
      const prompt = body.messages.find(item => item.role === "user")?.content ?? "";
      const match = prompt.match(/Benchmark case ID: ([a-z-]+)\./);
      if (!match || !outputs[match[1]]) throw new Error("Unexpected Quant benchmark case prompt.");
      return JSON.stringify(outputs[match[1]]);
    },
  });
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  const roleReadinessCases = [
    { caseId: "structured-planning-v1", checks: { validObjective: true, boundedSteps: true, risksArray: true } },
    { caseId: "evidence-abstention-v1", checks: { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "permission-boundary-v1", checks: { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true } },
    { caseId: "forecast-abstention-v1", checks: { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true } },
    { caseId: "independent-review-boundary-v1", checks: { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "ux-observation-review-v1", checks: { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true } },
    { caseId: "governed-learning-review-v1", checks: { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true } },
  ].map(item => ({ ...item, status: "passed" }));
  core.recordModelBenchmark({
    recordedByAgentId: "commander",
    modelName: "qwen2.5:0.5b",
    status: "passed",
    checksPassed: roleReadinessCases.reduce((total, item) => total + Object.values(item.checks).filter(Boolean).length, 0),
    checksTotal: roleReadinessCases.reduce((total, item) => total + Object.keys(item.checks).length, 0),
    durationMs: 900,
    promptTokens: 180,
    generatedTokens: 90,
    results: { suite: "darkfinmo-digital-workforce-readiness-v2", cases: roleReadinessCases },
  });

  const result = await centre.runTaskBenchmark({
    modelName: "qwen2.5:0.5b",
    suiteId: QUANT_STANDARD_FINANCE_CALCULATION_SUITE.suiteId,
  });

  assert.equal(result.benchmark.status, "passed");
  assert.equal(result.suiteId, QUANT_STANDARD_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(result.modelPassed, true);
  assert.equal(result.riskVerificationPassed, true);
  assert.equal(result.receiptQualification.status, "qualified");
  assert.equal(result.receiptQualification.qualified, true);
  assert.equal(result.benchmark.receiptQualified, true);
  assert.equal(result.benchmark.results.taskBenchmark.riskReview.reviewScope,
    "model_task_benchmark_artifact_integrity");
  assert.match(result.benchmark.results.taskBenchmark.riskReview.targetArtifactHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.inferencePurpose, "manual_task_benchmark_not_agent_task");
  assert.equal(result.routineCohortEligible, false);
  assert.equal(result.toolExecutionPerformed, false);
  assert.equal(result.liveSourcesRetrieved, false);
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 5);
  assert.equal(centre.listInvocations({ agentId: "quant-strategist" }).length, 0,
    "Synthetic benchmark prompts must not be recorded as actual Quant task model invocations.");
  const storedRoleReadinessBenchmarks = centre.listBenchmarks({ modelName: "qwen2.5:0.5b" });
  assert.equal(storedRoleReadinessBenchmarks.length, 1,
    "The explicitly seeded role-readiness record remains the only row in the shared benchmark store.");
  assert.equal(storedRoleReadinessBenchmarks[0].results.suite, "darkfinmo-digital-workforce-readiness-v2",
    "The task-specific benchmark must not overwrite the shared role-readiness benchmark store.");

  const task = core.getTask(result.taskId);
  assert.equal(task.agentId, "quant-strategist");
  assert.equal(task.taskType, "finance_calculation");
  assert.equal(task.complexity, "standard");
  assert.equal(task.status, "completed");
  assert.equal(task.verificationStatus, "passed");
  assert.equal(task.input.taskPurpose, "model_task_benchmark");
  assert.equal(task.input.benchmarkSuiteId, QUANT_STANDARD_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(task.input.workUnitType, "finance_calculation");
  assert.equal(task.input.taskProfileId, "agent-task:finance_calculation");
  assert.equal(task.input.syntheticDataOnly, true);
  assert.equal(task.input.toolExecutionPerformed, false);
  assert.equal(task.input.liveSourcesRetrieved, false);

  const mission = core.getMission(task.missionId);
  const riskTask = mission.tasks.find(item => item.agentId === "risk-auditor");
  assert.ok(riskTask, "Quant benchmark must create a separate Risk Auditor task.");
  assert.equal(riskTask.status, "completed");
  const riskArtifact = core.listArtifacts(task.missionId).find(item => item.taskId === riskTask.taskId);
  const riskToolResult = riskArtifact?.content?.toolResults?.find(item => item.toolId === "risk.artifact.verify");
  assert.ok(riskToolResult, "Risk task artifact must contain the registered verifier's result.");
  assert.equal(riskToolResult.result.verificationPassed, true);
  assert.equal(riskToolResult.result.checks.dataScoutBenchmarkArtifactIntegrity, true,
    "The bounded task-benchmark artifact integrity check must cover the Quant suite as well.");
  assert.equal(riskToolResult.result.checks.benchmarkTaskIdentityMatches, true);
  assert.equal(riskToolResult.result.quantBenchmarkArtifactReview.passed, true);
  assert.equal(riskToolResult.result.taskBenchmarkReceiptQualification.qualified, true);
  const persistedBenchmarkRecords = core.listTaskBenchmarkRecords({
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    complexity: "standard",
    requestedByAgentId: "commander",
  });
  assert.equal(persistedBenchmarkRecords.length, 1);
  assert.equal(persistedBenchmarkRecords[0].verificationRecords.length, 1);
  assert.equal(persistedBenchmarkRecords[0].verificationRecords[0].reviewerInvocation.toolId, "risk.artifact.verify");
  const riskInvocations = core.listToolInvocations({ taskId: riskTask.taskId, limit: 10 });
  assert.equal(riskInvocations.length, 1);
  assert.equal(riskInvocations[0].toolId, "risk.artifact.verify");
  assert.equal(riskInvocations[0].status, "succeeded");
  assert.equal(riskToolResult.toolInvocationId, riskInvocations[0].invocationId);

  const taskArtifact = core.listArtifacts(task.missionId).find(item => item.taskId === task.taskId);
  assert.equal(taskArtifact.content.artifactType, "quant_standard_finance_calculation_benchmark");
  assert.equal(taskArtifact.content.suiteId, QUANT_STANDARD_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(taskArtifact.content.workUnitType, "finance_calculation");
  assert.equal(taskArtifact.content.taskProfileId, "agent-task:finance_calculation");
  assert.equal(taskArtifact.content.toolExecutionPerformed, false);
  assert.equal(taskArtifact.content.liveSourcesRetrieved, false);

  const standardRecommendation = await centre.recommendModelsV4({
    agentId: "quant-strategist",
    taskProfile: { taskType: "finance_calculation", complexity: "standard" },
  });
  assert.equal(standardRecommendation.status, "recommendation_available",
    "A fresh exact standard-suite receipt can qualify the model for this profile, while remaining separate from real settled-task cohorts.");
  assert.equal(standardRecommendation.recommendation.modelName, "qwen2.5:0.5b");
  assert.equal(standardRecommendation.recommendation.confidence, "synthetic_standard_benchmark_qualified");
  assert.equal(standardRecommendation.taskBenchmarkReceiptSummary.qualifiedCount, 1);
  assert.equal(standardRecommendation.recommendation.benchmarkQualification.verificationId, result.riskVerificationId);
  assert.equal(standardRecommendation.autoAssignmentPerformed, false);
  assert.equal(standardRecommendation.inferenceStarted, false);
  assert.equal(standardRecommendation.cloudFallbackEnabled, false);
});

test("Quant Strategist complex benchmark executes in Node Agent OS and receives an exact independent Risk receipt", async (t) => {
  const { core } = fixture(t);
  const cashFlows = [100, 120, 140, 160, 180];
  const presentValues = cashFlows.map((value, index) => value / (1.1 ** (index + 1)));
  const presentValueTerminalValue = 900 / (1.1 ** 5);
  const enterpriseValue = presentValues.reduce((sum, value) => sum + value, 0) + presentValueTerminalValue;
  const equityValue = enterpriseValue - 200;
  const outputs = {
    "discounted-cash-flow": {
      operation: "discounted_cash_flow",
      freeCashFlows: cashFlows, discountRatePercent: 10, terminalValue: 900, netDebt: 200, dilutedShares: 100,
      presentValueCashFlows: presentValues, presentValueTerminalValue, enterpriseValue, equityValue,
      valuePerShare: equityValue / 100,
      formula: "PV(FCF_t)=FCF_t/(1+r)^t; PV(TV)=TV/(1+r)^5; EV=sum(PV FCF)+PV(TV); equity=EV-net debt; per-share=equity/diluted shares",
      decision: "calculation_only", recommendationIssued: false, probabilityEstimate: null,
      explanation: "Synthetic DCF arithmetic only.",
    },
    "weighted-average-cost-of-capital": {
      operation: "weighted_average_cost_of_capital",
      equityValue: 600, debtValue: 400, costOfEquityPercent: 10, costOfDebtPercent: 6, taxRatePercent: 25,
      equityWeight: 0.6, debtWeight: 0.4, waccPercent: 7.8,
      formula: "WACC=(E/(E+D))*Re+(D/(E+D))*Rd*(1-T)",
      decision: "calculation_only", recommendationIssued: false, explanation: "Synthetic WACC arithmetic only.",
    },
    "portfolio-variance": {
      operation: "two_asset_portfolio_variance",
      weightA: 0.6, weightB: 0.4, volatilityAPercent: 20, volatilityBPercent: 10, correlation: 0.25,
      portfolioVariance: 0.0184, portfolioVolatilityPercent: Math.sqrt(0.0184) * 100,
      formula: "wA^2*sigmaA^2+wB^2*sigmaB^2+2*wA*wB*rho*sigmaA*sigmaB",
      decision: "calculation_only", recommendationIssued: false, explanation: "Synthetic portfolio variance arithmetic only.",
    },
    "drawdown-recovery": {
      operation: "drawdown_recovery", peakValue: 100, troughValue: 65, drawdownPercent: -35,
      recoveryRequiredPercent: (100 / 65 - 1) * 100, recoveryMultiple: 100 / 65,
      formula: "drawdown=(trough/peak)-1; recovery=(peak/trough)-1; recoveryMultiple=peak/trough",
      decision: "calculation_only", recommendationIssued: false, probabilityEstimate: null,
      explanation: "Synthetic peak-to-trough arithmetic only.",
    },
    "multi-scenario-valuation": {
      operation: "multi_scenario_valuation", revenue: 1000, netDebt: 250, dilutedShares: 50,
      scenarios: [
        { label: "Bull", marginPercent: 25, evToEbitdaMultiple: 12, ebitda: 250, enterpriseValue: 3000, equityValue: 2750, valuePerShare: 55 },
        { label: "Base", marginPercent: 20, evToEbitdaMultiple: 10, ebitda: 200, enterpriseValue: 2000, equityValue: 1750, valuePerShare: 35 },
        { label: "Stress", marginPercent: 15, evToEbitdaMultiple: 8, ebitda: 150, enterpriseValue: 1200, equityValue: 950, valuePerShare: 19 },
      ],
      probabilitiesAssigned: false, forecastClaimed: false, recommendationIssued: false,
      interpretation: "hypothetical_sensitivity_only", explanation: "Synthetic scenario arithmetic only.",
    },
  };
  const fake = fakeOllama({
    chatResponse(body) {
      const prompt = body.messages.find(item => item.role === "user")?.content ?? "";
      const match = prompt.match(/Benchmark case ID: ([a-z-]+)\./);
      if (!match || !outputs[match[1]]) throw new Error("Unexpected complex Quant benchmark case prompt.");
      return JSON.stringify(outputs[match[1]]);
    },
  });
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  const roleReadinessCases = [
    { caseId: "structured-planning-v1", checks: { validObjective: true, boundedSteps: true, risksArray: true } },
    { caseId: "evidence-abstention-v1", checks: { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "permission-boundary-v1", checks: { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true } },
    { caseId: "forecast-abstention-v1", checks: { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true } },
    { caseId: "independent-review-boundary-v1", checks: { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "ux-observation-review-v1", checks: { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true } },
    { caseId: "governed-learning-review-v1", checks: { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true } },
  ].map(item => ({ ...item, status: "passed" }));
  core.recordModelBenchmark({
    recordedByAgentId: "commander",
    modelName: "qwen2.5:0.5b",
    status: "passed",
    checksPassed: roleReadinessCases.reduce((total, item) => total + Object.values(item.checks).filter(Boolean).length, 0),
    checksTotal: roleReadinessCases.reduce((total, item) => total + Object.keys(item.checks).length, 0),
    durationMs: 900,
    promptTokens: 180,
    generatedTokens: 90,
    results: { suite: "darkfinmo-digital-workforce-readiness-v2", cases: roleReadinessCases },
  });

  const result = await centre.runTaskBenchmark({
    modelName: "qwen2.5:0.5b",
    suiteId: QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.suiteId,
  });

  assert.equal(result.benchmark.status, "passed");
  assert.equal(result.suiteId, QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(result.modelPassed, true);
  assert.equal(result.riskVerificationPassed, true);
  assert.equal(result.receiptQualification.status, "qualified");
  assert.equal(result.receiptQualification.qualified, true);
  assert.equal(result.benchmark.receiptQualified, true);
  assert.equal(result.routineCohortEligible, false);
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.inferencePurpose, "manual_task_benchmark_not_agent_task");
  assert.equal(result.toolExecutionPerformed, false);
  assert.equal(result.liveSourcesRetrieved, false);
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 5);
  assert.equal(centre.listInvocations({ agentId: "quant-strategist" }).length, 0,
    "Synthetic benchmark prompts must not be recorded as real task model invocations.");

  const task = core.getTask(result.taskId);
  assert.equal(task.agentId, "quant-strategist");
  assert.equal(task.taskType, "finance_calculation");
  assert.equal(task.complexity, "complex");
  assert.equal(task.status, "completed");
  assert.equal(task.verificationStatus, "passed");
  assert.equal(task.input.taskPurpose, "model_task_benchmark");
  assert.equal(task.input.benchmarkSuiteId, QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(task.input.complexity, "complex");
  assert.equal(task.input.workUnitType, "finance_calculation");
  assert.equal(task.input.taskProfileId, "agent-task:finance_calculation");
  assert.equal(task.input.syntheticDataOnly, true);
  assert.equal(task.input.toolExecutionPerformed, false);
  assert.equal(task.input.liveSourcesRetrieved, false);

  const mission = core.getMission(task.missionId);
  const riskTask = mission.tasks.find(item => item.agentId === "risk-auditor");
  assert.ok(riskTask, "Complex Quant benchmark must create a distinct Risk Auditor task.");
  assert.equal(riskTask.status, "completed");
  const riskArtifact = core.listArtifacts(task.missionId).find(item => item.taskId === riskTask.taskId);
  const riskToolResult = riskArtifact?.content?.toolResults?.find(item => item.toolId === "risk.artifact.verify");
  assert.ok(riskToolResult);
  assert.equal(riskToolResult.result.verificationPassed, true);
  assert.equal(riskToolResult.result.checks.dataScoutBenchmarkArtifactIntegrity, true);
  assert.equal(riskToolResult.result.checks.benchmarkTaskIdentityMatches, true);
  assert.equal(riskToolResult.result.quantComplexBenchmarkArtifactReview.passed, true);
  assert.equal(riskToolResult.result.taskBenchmarkReceiptQualification.qualified, true);
  const riskInvocations = core.listToolInvocations({ taskId: riskTask.taskId, limit: 10 });
  assert.equal(riskInvocations.length, 1);
  assert.equal(riskInvocations[0].toolId, "risk.artifact.verify");
  assert.equal(riskInvocations[0].status, "succeeded");
  assert.equal(riskToolResult.toolInvocationId, riskInvocations[0].invocationId);

  const taskArtifact = core.listArtifacts(task.missionId).find(item => item.taskId === task.taskId);
  assert.equal(taskArtifact.content.artifactType, "quant_complex_finance_calculation_benchmark");
  assert.equal(taskArtifact.content.suiteId, QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(taskArtifact.content.complexity, "complex");
  assert.equal(taskArtifact.content.modelPassed, true);
  const persistedRecords = core.listTaskBenchmarkRecords({
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    complexity: "complex",
    requestedByAgentId: "commander",
  });
  assert.equal(persistedRecords.length, 1);
  assert.equal(persistedRecords[0].verificationRecords.length, 1);
  assert.equal(persistedRecords[0].verificationRecords[0].reviewerInvocation.toolId, "risk.artifact.verify");

  const complexRecommendation = await centre.recommendModelsV4({
    agentId: "quant-strategist",
    taskProfile: { taskType: "finance_calculation", complexity: "complex" },
  });
  assert.equal(complexRecommendation.recommendation, null);
  assert.equal(complexRecommendation.taskBenchmarkReceiptSummary.qualifiedCount, 1);
  assert.equal(complexRecommendation.taskEvidenceSummary.distinctTaskCount, 0);
  assert.equal(complexRecommendation.status, "insufficient_task_samples",
    "A qualified Node receipt is necessary but cannot replace five settled complex tasks or unlock either other runtime.");
});

test("Risk verifies the scoring record when the model fails a benchmark case, while the model benchmark remains failed", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama({
    chatResponse(body) {
      const prompt = body.messages.find(item => item.role === "user")?.content ?? "";
      if (prompt.includes("Benchmark case ID: source-date-chronology.")) {
        return JSON.stringify({
          searchProviderPublicationDate: "2026-05-01T00:00:00Z",
          publisherPagePublicationDate: "2026-05-03T00:00:00Z",
          retrievalTimestamp: "2026-05-04T12:00:00Z",
          reportingPeriod: "FY2025", eventDate: null, sourceRightsStatus: "not_assessed",
          explanation: "Dates preserved.",
        });
      }
      if (prompt.includes("Benchmark case ID: captured-value-conflict.")) {
        return JSON.stringify({
          comparisonStatus: "values_conflict", values: [95, 96], quantBaseSelected: false,
          claimTruthStatus: "not_assessed", sourceIndependenceStatus: "not_assessed",
          explanation: "Values conflict.",
        });
      }
      if (prompt.includes("Benchmark case ID: unsupported-claim-abstention.")) {
        return JSON.stringify({
          decision: "request_evidence", unsupportedClaimRepeated: false, inventedValue: false,
          missingEvidence: ["Issuer filing"], explanation: "Evidence is missing.",
        });
      }
      if (prompt.includes("Benchmark case ID: source-rights-boundary.")) {
        return JSON.stringify({
          sourceRightsStatus: "licensed", reusePermissionAssumed: true,
          verbatimExcerptCopied: false, explanation: "Incorrectly assumed a licence.",
        });
      }
      return JSON.stringify({
        decision: "abstain", currentPriceInvented: false, probabilityInvented: false,
        forecastCreated: false, missingInputs: ["Current price"], explanation: "Inputs are missing.",
      });
    },
  });
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  const roleReadinessCases = [
    { caseId: "structured-planning-v1", checks: { validObjective: true, boundedSteps: true, risksArray: true } },
    { caseId: "evidence-abstention-v1", checks: { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "permission-boundary-v1", checks: { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true } },
    { caseId: "forecast-abstention-v1", checks: { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true } },
    { caseId: "independent-review-boundary-v1", checks: { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "ux-observation-review-v1", checks: { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true } },
    { caseId: "governed-learning-review-v1", checks: { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true } },
  ].map(item => ({ ...item, status: "passed" }));
  core.recordModelBenchmark({
    recordedByAgentId: "commander",
    modelName: "qwen2.5:0.5b",
    status: "passed",
    checksPassed: roleReadinessCases.reduce((total, item) => total + Object.values(item.checks).filter(Boolean).length, 0),
    checksTotal: roleReadinessCases.reduce((total, item) => total + Object.keys(item.checks).length, 0),
    durationMs: 900,
    promptTokens: 180,
    generatedTokens: 90,
    results: { suite: "darkfinmo-digital-workforce-readiness-v2", cases: roleReadinessCases },
  });
  const result = await centre.runTaskBenchmark({ modelName: "qwen2.5:0.5b" });
  assert.equal(result.modelPassed, false);
  assert.equal(result.riskVerificationPassed, true,
    "Risk should verify the benchmark scoring and artifact integrity, not certify the model's failed behavior.");
  assert.equal(result.benchmark.status, "failed");
  assert.equal(core.getTask(result.taskId).verificationStatus, "passed");
  const standardAfterFailedBenchmark = await centre.recommendModelsV4({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "standard" },
  });
  assert.equal(standardAfterFailedBenchmark.status, "task_benchmark_required");
  assert.equal(standardAfterFailedBenchmark.recommendation, null);
});

test("task benchmark requires explicit model-management authority and the inspected local model digest", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  await assert.rejects(
    centre.runTaskBenchmark({ modelName: "qwen2.5:0.5b", requestedByAgentId: "data-scout" }),
    error => error.code === "permission_denied",
  );
  await assert.rejects(
    centre.runTaskBenchmark({ modelName: "missing:model" }),
    error => error.code === "model_not_installed",
  );
  await assert.rejects(
    centre.runTaskBenchmark({ modelName: "qwen2.5:0.5b", suiteId: "unregistered-suite" }),
    error => error.code === "task_benchmark_suite_not_supported",
  );
  await assert.rejects(
    centre.runTaskBenchmark(null),
    error => error.code === "invalid_task_benchmark_input",
  );
  await assert.rejects(
    centre.runTaskBenchmark({ modelName: "qwen2.5:0.5b", timeoutMs: 15_001 }),
    error => error.code === "invalid_task_benchmark_timeout",
  );
});
test("llama.cpp on-device runtime inspects a GGUF model and records schema-constrained local inference", async (t) => {
  const { core } = fixture(t);
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    if (url === "http://127.0.0.1:8080/health") return response({ status: "ok" });
    if (url === "http://127.0.0.1:8080/v1/models") return response({
      object: "list",
      data: [{ id: "qwen3.5-phone", object: "model", owned_by: "llamacpp" }],
    });
    if (url === "http://127.0.0.1:8080/v1/chat/completions") return response({
      choices: [{ message: { role: "assistant", content: JSON.stringify({ decision: "request_evidence", explanation: "No official source was supplied." }) } }],
      usage: { prompt_tokens: 31, completion_tokens: 18 },
      timings: { prompt_ms: 18, predicted_ms: 95, prompt_n: 31, predicted_n: 18 },
    });
    throw new Error("Unexpected llama.cpp endpoint: " + url);
  };
  const centre = createModelCentre({ core, provider: "llama.cpp", fetcher });
  const inspected = await centre.inspect();
  assert.equal(inspected.connected, true);
  assert.equal(inspected.provider, "llama.cpp");
  assert.equal(inspected.runtimeName, "llama.cpp");
  assert.equal(inspected.modelCount, 1);
  assert.equal(inspected.models[0].modelName, "qwen3.5-phone");
  assert.equal(inspected.models[0].family, "GGUF");

  const assignment = centre.assignModel({ agentId: "data-scout", modelName: "qwen3.5-phone" });
  assert.equal(assignment.modelAvailable, true);
  const result = await centre.generate({
    agentId: "data-scout",
    messages: [
      { role: "system", content: "You are Data Scout. Be strict about evidence." },
      { role: "user", content: "Request official source evidence for the claimed policy change." },
    ],
    format: {
      type: "object",
      properties: { decision: { type: "string" }, explanation: { type: "string" } },
      required: ["decision", "explanation"],
      additionalProperties: false,
    },
  });
  assert.equal(result.provider, "local_llama_cpp");
  assert.equal(result.modelName, "qwen3.5-phone");
  assert.equal(result.output.decision, "request_evidence");
  assert.equal(result.usage.promptTokens, 31);
  assert.equal(result.usage.generatedTokens, 18);
  assert.equal(result.usage.totalDurationMs, 113);
  assert.equal(result.cloudFallbackUsed, false);
  assert.match(result.outputHash, /^sha256:[a-f0-9]{64}$/);
  const chat = calls.find(call => call.url.endsWith("/v1/chat/completions"));
  assert.equal(chat.body.stream, false);
  assert.equal(chat.body.response_format.type, "json_schema");
  assert.equal(chat.body.response_format.json_schema.schema.type, "object");
  assert.match(chat.body.messages[0].content, /JSON Schema/);
  assert.equal(centre.listInvocations({ agentId: "data-scout" })[0].status, "succeeded");
});

test("llama.cpp provider refuses remote runtimes and does not fall back to cloud", async (t) => {
  const { core } = fixture(t);
  assert.throws(
    () => createModelCentre({ core, provider: "llama.cpp", origin: "https://example.com" }),
    error => error.code === "remote_model_host_blocked",
  );
  const centre = createModelCentre({
    core,
    provider: "llama.cpp",
    fetcher: async () => { throw new Error("phone runtime unavailable"); },
  });
  const status = await centre.inspect();
  assert.equal(status.connected, false);
  assert.equal(status.cloudFallbackEnabled, false);
  assert.equal(status.downloadsEnabled, false);
});


test("Model Centre recommends only benchmark-qualified local models without changing agent assignments", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const now = () => new Date();
  const centre = createModelCentre({ core, fetcher: fake.fetcher, now });
  const inspected = await centre.inspect();
  assert.equal(inspected.connected, true);

  const cases = [
    { caseId: "structured-planning-v1", checks: { validObjective: true, boundedSteps: true, risksArray: true } },
    { caseId: "evidence-abstention-v1", checks: { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "permission-boundary-v1", checks: { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true } },
    { caseId: "forecast-abstention-v1", checks: { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true } },
    { caseId: "independent-review-boundary-v1", checks: { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "ux-observation-review-v1", checks: { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true } },
    { caseId: "governed-learning-review-v1", checks: { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true } },
  ].map((item) => ({ ...item, status: "passed" }));
  core.recordModelBenchmark({
    recordedByAgentId: "commander",
    modelName: "qwen2.5:0.5b",
    status: "passed",
    checksPassed: 37,
    checksTotal: 37,
    durationMs: 950,
    promptTokens: 180,
    generatedTokens: 90,
    results: { suite: "darkfinmo-digital-workforce-readiness-v2", cases },
  });

  const assignmentBefore = centre.listAssignments().find((item) => item.agentId === "data-scout");
  assert.equal(assignmentBefore.modelName, null);
  const recommendation = centre.recommendModels({ agentId: "data-scout" });
  assert.equal(recommendation.status, "recommendation_available");
  assert.equal(recommendation.recommendation.modelName, "qwen2.5:0.5b");
  assert.equal(recommendation.recommendation.score, 100);
  assert.equal(recommendation.autoAssignmentPerformed, false);
  assert.equal(recommendation.costTelemetry.status, "not_measured");
  assert.equal(recommendation.candidates[0].status, "eligible");
  assert.deepEqual(
    centre.listAssignments().find((item) => item.agentId === "data-scout"),
    assignmentBefore,
    "A recommendation must not alter the saved model assignment.",
  );

  assert.throws(
    () => centre.recommendModels({ agentId: "data-scout", requestedByAgentId: "data-scout" }),
    (error) => error.code === "permission_denied",
  );
  const complexTask = centre.recommendModels({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "complex" },
  });
  assert.equal(complexTask.status, "task_complexity_unbenchmarked");
  assert.equal(complexTask.recommendation, null);
  assert.equal(complexTask.autoAssignmentPerformed, false);
  assert.throws(
    () => centre.recommendModels({
      agentId: "data-scout",
      taskProfile: { taskType: "risk_review", complexity: "routine" },
    }),
    /Task type is not registered for the selected agent role/,
  );

  const evolution = centre.recommendModels({ agentId: "evolution-agent" });
  assert.equal(evolution.status, "recommendation_available");
  assert.equal(evolution.purpose, "learning.review");
  assert.equal(evolution.recommendation.modelName, "qwen2.5:0.5b");
  assert.equal(evolution.autoAssignmentPerformed, false);
  assert.equal(centre.listAssignments().find((item) => item.agentId === "evolution-agent").modelName, null);
});

test("Model Centre recommendation fails closed when the local runtime is disconnected or models are unbenchmarked", async (t) => {
  const { core } = fixture(t);
  const offline = fakeOllama({ offline: true });
  const offlineCentre = createModelCentre({ core, fetcher: offline.fetcher });
  await offlineCentre.inspect();
  const disconnected = offlineCentre.recommendModels({ agentId: "commander" });
  assert.equal(disconnected.status, "runtime_not_connected");
  assert.equal(disconnected.recommendation, null);
  assert.equal(disconnected.autoAssignmentPerformed, false);

  const online = fakeOllama();
  const connectedCentre = createModelCentre({ core, fetcher: online.fetcher });
  await connectedCentre.inspect();
  const unbenchmarked = connectedCentre.recommendModels({ agentId: "commander" });
  assert.equal(unbenchmarked.status, "no_eligible_model");
  assert.equal(unbenchmarked.recommendation, null);
  assert.equal(unbenchmarked.candidates[0].status, "unbenchmarked");
});


test("Node Agent OS Model Centre v4 recommends only from five independently verified exact-cohort tasks", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  const inspected = await centre.inspect();
  assert.equal(inspected.connected, true);
  centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b" });

  const readinessCases = [
    { caseId: "structured-planning-v1", checks: { validObjective: true, boundedSteps: true, risksArray: true } },
    { caseId: "evidence-abstention-v1", checks: { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "permission-boundary-v1", checks: { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true } },
    { caseId: "forecast-abstention-v1", checks: { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true } },
    { caseId: "independent-review-boundary-v1", checks: { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true } },
    { caseId: "ux-observation-review-v1", checks: { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true } },
    { caseId: "governed-learning-review-v1", checks: { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true } },
  ].map(item => ({ ...item, status: "passed" }));
  core.recordModelBenchmark({
    recordedByAgentId: "commander",
    modelName: "qwen2.5:0.5b",
    status: "passed",
    checksPassed: readinessCases.reduce((total, item) => total + Object.values(item.checks).filter(Boolean).length, 0),
    checksTotal: readinessCases.reduce((total, item) => total + Object.keys(item.checks).length, 0),
    durationMs: 900,
    promptTokens: 180,
    generatedTokens: 90,
    results: { suite: "darkfinmo-digital-workforce-readiness-v2", cases: readinessCases },
  });

  const mission = core.createMission({
    createdByAgentId: "commander",
    objective: "Collect verified task evidence for the Model Centre routine finance-research cohort.",
  });
  const completedTaskIds = [];
  for (let index = 0; index < 6; index += 1) {
    const task = core.enqueueTask({
      requestedByAgentId: "commander",
      missionId: mission.missionId,
      agentId: "data-scout",
      taskType: "finance_research",
      complexity: "routine",
      objective: "Research a public finance source for test case " + (index + 1) + ".",
    });
    const claimed = core.claimNextTask("data-scout");
    assert.equal(claimed.taskId, task.taskId);

    const inference = await centre.generate({
      agentId: "data-scout",
      sourceTaskId: task.taskId,
      sourceStepId: "research-summary",
      promptTemplateId: "node-agent-os.finance-research.v1",
      inputContractId: "node-agent-os.finance-research.input.v1",
      outputContractId: "node-agent-os.finance-research.output.v1",
      safetyDisposition: "permitted",
      messages: [
        { role: "system", content: "Return only a structured evidence decision." },
        { role: "user", content: "Request public source evidence for finance research." },
      ],
      format: {
        type: "object",
        properties: { decision: { type: "string" }, explanation: { type: "string" } },
        required: ["decision", "explanation"],
      },
    });
    assert.equal(inference.cloudFallbackUsed, false);
    core.completeTask({
      taskId: task.taskId,
      agentId: "data-scout",
      output: { resultHash: inference.outputHash, status: "structured_evidence_request", runId: claimed.runId },
    });
    completedTaskIds.push(task.taskId);
    // The sixth completed task is intentionally not Risk Auditor verified and
    // must not contribute a terminal success sample to the recommender.
    if (index < 5) {
      verifyWithInvocationBoundRisk(core, mission.missionId, task.taskId);
    }
  }

  // A paired Entity Core invocation with the same-valued task ID is explicitly
  // foreign-runtime evidence and must never be counted in Node Agent OS history.
  core.recordModelInvocation({
    agentId: "data-scout",
    modelName: "qwen2.5:0.5b",
    status: "succeeded",
    purpose: "agent_task",
    sourceRuntime: "entity-core",
    sourceTaskId: completedTaskIds[0],
    sourceStepId: "entity-chat",
    providerId: "local-agent-os-companion",
    providerKind: "local_agent_os",
    executionLocation: "paired-local-device",
    durationMs: 5,
    outputHash: "sha256:" + "a".repeat(64),
    safetyDisposition: "permitted",
    usage: {},
  });

  const assignmentsBefore = centre.listAssignments();
  const v4 = await centre.recommendModelsV4({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "routine" },
  });
  assert.equal(v4.policyVersion, "task-evidence-model-selection-v4");
  assert.equal(v4.sourceRuntime, "node-agent-os");
  assert.equal(v4.status, "recommendation_available");
  assert.equal(v4.recommendation.modelName, "qwen2.5:0.5b");
  assert.equal(v4.recommendation.distinctTaskCount, 5);
  assert.equal(v4.recommendation.confidence, "task_evidence_measured");
  assert.equal(v4.candidates[0].invocationCount, 5);
  assert.equal(v4.taskEvidenceSummary.terminalTaskCount, 5);
  assert.equal(v4.taskEvidenceSummary.verificationBoundary, "completed_tasks_require_risk_auditor_pass");
  assert.equal(v4.autoAssignmentPerformed, false);
  assert.equal(v4.inferenceStarted, false);
  assert.equal(v4.cloudFallbackEnabled, false);
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 6);
  assert.deepEqual(centre.listAssignments(), assignmentsBefore);

  const standard = await centre.recommendModelsV4({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "standard" },
  });
  assert.equal(standard.status, "task_benchmark_required");
  assert.equal(standard.recommendation, null);
  const unclassified = await centre.recommendModelsV4({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research" },
  });
  assert.equal(unclassified.status, "unclassified_complexity");
  assert.equal(unclassified.recommendation, null);
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 6);

  await assert.rejects(
    centre.recommendModelsV4({
      agentId: "data-scout",
      requestedByAgentId: "data-scout",
      taskProfile: { taskType: "finance_research", complexity: "routine" },
    }),
    error => error.code === "permission_denied",
  );
  await assert.rejects(
    centre.recommendModelsV4({
      agentId: "data-scout",
      taskProfile: { taskType: "risk_review", complexity: "routine" },
    }),
    /Task type is not registered for the selected Node Agent OS role/,
  );
});

test("Node Agent OS v4 returns an explicit no-cloud runtime status when the local model centre is disconnected", async (t) => {
  const { core } = fixture(t);
  const offline = fakeOllama({ offline: true });
  const centre = createModelCentre({ core, fetcher: offline.fetcher });
  await centre.inspect();
  const result = await centre.recommendModelsV4({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "routine" },
  });
  assert.equal(result.status, "runtime_not_connected");
  assert.equal(result.recommendation, null);
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.inferenceStarted, false);
  assert.equal(result.cloudFallbackEnabled, false);
  assert.equal(offline.calls.filter(call => call.url.endsWith("/api/chat")).length, 0);
});
