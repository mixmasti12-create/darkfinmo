import assert from "node:assert/strict";
import test from "node:test";
import {
  getDeviceRunnerAgentForTask,
  normalizeDeviceRunnerResult,
  normalizeEntityCoreTaskLink,
  validateDeviceRunnerEnqueue,
  validateDeviceRunnerTask,
} from "../src/device-runner-task-contract.mjs";

const baseTask = {
  protocolVersion: 1,
  taskId: "9d2f7a6e-2be4-43b9-98d3-c28b21b77f8a",
  taskType: "research",
  objective: "Review the supplied research notes and identify supported findings.",
  input: { context: "User supplied notes. No independent source retrieval is implied." },
  attempt: 1,
};

test("foreground device tasks accept only the six database allowlisted types", () => {
  for (const taskType of [
    "research", "repository_inspection", "code_review",
    "document_processing", "data_processing", "patch_proposal",
  ]) {
    assert.equal(validateDeviceRunnerTask({ ...baseTask, taskType }).taskType, taskType);
  }
  assert.throws(() => validateDeviceRunnerTask({ ...baseTask, taskType: "shell" }), /approved protocol/);
  assert.throws(() => validateDeviceRunnerTask({ ...baseTask, protocolVersion: 2 }), /approved protocol/);
});

test("task input is bounded, JSON-only and rejects credential or execution keys", () => {
  assert.throws(() => validateDeviceRunnerTask({
    ...baseTask, input: { nested: { apiKey: "must-not-pass" } },
  }), /blocked operation or credential/);
  assert.throws(() => validateDeviceRunnerTask({
    ...baseTask, input: { nested: { shell: "must-not-pass" } },
  }), /blocked operation or credential/);
  assert.throws(() => validateDeviceRunnerTask({
    ...baseTask, input: { payload: "x".repeat(8_001) },
  }), /8,000 characters/);
  assert.throws(() => validateDeviceRunnerTask({
    ...baseTask, input: { payload: "x".repeat(12_100) },
  }), /8,000 characters|database limit/);
});

test("enqueue requires a safe explicit objective and bounded JSON context", () => {
  assert.equal(validateDeviceRunnerEnqueue("research", "Review these supplied notes.", { notes: "Source text" }).taskType, "research");
  assert.throws(() => validateDeviceRunnerEnqueue("shell", "Run a command", {}), /approved Android task types/);
  assert.throws(() => validateDeviceRunnerEnqueue("research", "Run shell command to inspect the machine", {}), /blocked execution or trading/);
  assert.throws(() => validateDeviceRunnerEnqueue("research", "Read account secrets", {}), /blocked execution or trading/);
});

test("task types are assigned to bounded specialist roles", () => {
  assert.equal(getDeviceRunnerAgentForTask("research"), "data-scout");
  assert.equal(getDeviceRunnerAgentForTask("data_processing"), "quant-strategist");
  assert.equal(getDeviceRunnerAgentForTask("code_review"), "risk-auditor");
  assert.equal(getDeviceRunnerAgentForTask("patch_proposal"), "commander");
  assert.equal(getDeviceRunnerAgentForTask("unknown"), null);
});

test("result normalization whitelists safe output and marks evidence limitations", () => {
  const task = validateDeviceRunnerTask({
    ...baseTask,
    taskType: "patch_proposal",
    input: { sourceText: "const result = 1; See https://example.com/source", changeRequest: "Improve naming." },
  });
  const result = normalizeDeviceRunnerResult({
    summary: "A proposed naming improvement was prepared.",
    findings: [{ title: "Naming", detail: "The variable name is not descriptive.", evidence: "Source excerpt supplied by the user." }],
    risks: ["The proposal has not been tested."],
    sources: [
      { title: "Supplied source", url: "https://example.com/source", status: "model_claimed_verified" },
      { title: "Invented source", url: "https://fabricated.example/report", status: "verified" },
    ],
    recommendations: ["Review the proposed diff manually."],
    limitations: ["No repository write or test execution was performed."],
    proposedPatch: "A conceptual patch only.",
    api_key: "model output must be ignored",
    shell: "model output must be ignored",
  }, task, { providerId: "browser-webgpu", modelId: "local-test-model" });
  assert.equal(result.proposedPatch, "A conceptual patch only.");
  assert.equal(result.agentId, "commander");
  assert.equal(result.runtimeLocation, "browser");
  assert.equal(result.cloudFallbackUsed, false);
  assert.deepEqual(result.sources, [{
    title: "Supplied source",
    url: "https://example.com/source",
    status: "user_supplied_not_verified",
  }]);
  assert.equal("api_key" in result, false);
  assert.equal("shell" in result, false);
  assert.ok(result.completedAt);
});

test("result text sanitizer preserves ordinary characters and removes control characters only", () => {
  const task = validateDeviceRunnerTask({
    ...baseTask,
    taskType: "patch_proposal",
    input: { sourceText: "const conceptual = true;" },
  });
  const result = normalizeDeviceRunnerResult({
    summary: "A conceptual model result.",
    proposedPatch: "A conceptual patch only.\u0000\u0007",
  }, task);
  assert.equal(result.summary, "A conceptual model result.");
  assert.equal(result.proposedPatch, "A conceptual patch only.");
});

test("non-patch tasks cannot return a proposed diff", () => {
  const task = validateDeviceRunnerTask(baseTask);
  const result = normalizeDeviceRunnerResult({
    summary: "Reviewed supplied notes.",
    proposedPatch: "not applicable",
  }, task);
  assert.equal(result.proposedPatch, "");
});

test("oversized or missing model summaries are rejected", () => {
  const task = validateDeviceRunnerTask(baseTask);
  assert.throws(() => normalizeDeviceRunnerResult({}, task), /summary/);
  assert.throws(() => normalizeDeviceRunnerResult({
    summary: "x".repeat(1_300),
    findings: Array.from({ length: 6 }, () => ({
      title: "t".repeat(120), detail: "x".repeat(480), evidence: "x".repeat(320),
    })),
    risks: Array(6).fill("x".repeat(240)),
    recommendations: Array(6).fill("x".repeat(240)),
    limitations: Array(8).fill("x".repeat(240)),
  }, task), /safe result limit/);
});

test("Android task linking resolves the canonical client task reference without copying private conversation data", () => {
  const link = normalizeEntityCoreTaskLink({
    taskId: "9d2f7a6e-2be4-43b9-98d3-c28b21b77f8a",
    clientTaskId: "entity-chat-task-42",
    conversationId: "conversation-42",
    capabilityId: "general.public-web-research",
    objective: "Research the supplied public filing.",
    status: "running",
    summary: "The Data Scout is collecting public sources.",
    accountId: "must-not-be-copied",
    attachments: [{ fileName: "private.pdf", content: "not copied" }],
  });
  assert.equal(link.canonicalTaskId, "9d2f7a6e-2be4-43b9-98d3-c28b21b77f8a");
  assert.equal(link.entityTaskId, "entity-chat-task-42");
  assert.notEqual(link.entityTaskId, link.canonicalTaskId);
  assert.equal(link.entityConversationId, "conversation-42");
  assert.deepEqual(link.context, {
    entityCoreTask: {
      taskId: "9d2f7a6e-2be4-43b9-98d3-c28b21b77f8a",
      clientTaskId: "entity-chat-task-42",
      capabilityId: "general.public-web-research",
      objective: "Research the supplied public filing.",
      status: "running",
      summary: "The Data Scout is collecting public sources.",
    },
  });
  assert.equal("accountId" in link, false);
  assert.equal("attachments" in link.context, false);
  assert.equal("content" in link.context.entityCoreTask, false);
  assert.ok(!JSON.stringify(link).includes("private.pdf"));
});

test("Android task linking rejects malformed canonical IDs and incomplete parent identity", () => {
  assert.throws(() => normalizeEntityCoreTaskLink({
    taskId: "not-a-uuid", clientTaskId: "client-1", objective: "Review.", status: "planned", capabilityId: "general.review",
  }), /invalid canonical ID/);
  assert.throws(() => normalizeEntityCoreTaskLink({
    taskId: "9d2f7a6e-2be4-43b9-98d3-c28b21b77f8a", clientTaskId: "", objective: "Review.", status: "planned", capabilityId: "general.review",
  }), /invalid client reference/);
  assert.throws(() => normalizeEntityCoreTaskLink({
    taskId: "9d2f7a6e-2be4-43b9-98d3-c28b21b77f8a", clientTaskId: "client-1", objective: "", status: "planned", capabilityId: "general.review",
  }), /missing required link metadata/);
});
