import test from "node:test";
import assert from "node:assert/strict";
import {
  createModelEvidenceCohortKey,
  createModelEvidenceProjection,
  groupModelEvidenceByCohort,
  isModelEvidenceTaskAssignment,
  normalizeModelTaskComplexity,
} from "./model-evidence-contract.mjs";
import { MODEL_SELECTION_POLICY_VERSION } from "./model-selection-policy.mjs";

const NOW = "2026-12-07T12:00:00.000Z";
function project(options = {}) {
  const sourceRuntime = options.sourceRuntime ?? "node-agent-os";
  const task = {
    taskId: "task-1", agentId: "data-scout", taskType: "finance_research",
    status: "completed", complexity: "routine", ...(options.task ?? {}),
  };
  const invocation = {
    invocationId: "invocation-1", sourceRuntime, sourceTaskId: "task-1",
    agentId: "data-scout", providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama", modelId: "qwen2.5:1.5b-instruct-q4_K_M",
    status: "succeeded", durationMs: 425, recordedAt: NOW,
    ...(options.invocation ?? {}),
  };
  return createModelEvidenceProjection({ sourceRuntime, task, invocation });
}

test("projects only allowlisted metadata and excludes private task and prompt content", () => {
  const result = project({
    task: { objective: "private objective", input: { secretLike: "private input" } },
    invocation: { prompt: "private prompt", response: "private response" },
  });
  assert.equal(result.taskProfileId, "agent-task:finance_research");
  assert.equal(result.durationMs, 425);
  assert.equal(result.recordedAt, NOW);
  for (const secret of ["private objective", "private input", "private prompt", "private response"]) {
    assert.equal(JSON.stringify(result).includes(secret), false);
  }
});

test("missing and invalid authoritative complexity remains unclassified", () => {
  assert.equal(normalizeModelTaskComplexity(undefined), "unclassified");
  assert.equal(normalizeModelTaskComplexity("unknown"), "unclassified");
  assert.equal(project({ task: { complexity: undefined }, invocation: { complexity: "complex" } }).complexity, "unclassified");
  assert.equal(createModelEvidenceCohortKey(project({ task: { complexity: "unknown" } })), null);
});

test("Entity Core capability identity has its own profile namespace", () => {
  const entity = project({
    sourceRuntime: "entity-core",
    task: { agentId: undefined, assignedAgentIds: ["data-scout"], taskType: undefined, capabilityId: "equity.company.analysis", complexity: "standard" },
    invocation: { providerId: "browser-webgpu", providerKind: "browser_webllm" },
  });
  assert.equal(entity.taskProfileId, "entity-core-capability:equity.company.analysis");
  assert.notEqual(createModelEvidenceCohortKey(entity), createModelEvidenceCohortKey(project({ task: { complexity: "standard" } })));
});

test("runtime, task, role and task-type mismatches fail closed", () => {
  assert.throws(() => project({ invocation: { sourceRuntime: "entity-core" } }), /source runtime/);
  assert.throws(() => project({ invocation: { sourceTaskId: "other-task" } }), /task reference/);
  assert.throws(() => project({ task: { agentId: "commander" } }), /does not own/);
  assert.throws(() => project({ task: { taskType: "unsupported" } }), /not registered/);
  assert.throws(() => project({ sourceRuntime: "unknown" }), /source runtime/);
});

test("requires a terminal task, settled inference and finite measured duration", () => {
  assert.throws(() => project({ task: { status: "running" } }), /terminal task/);
  assert.throws(() => project({ invocation: { status: "running" } }), /settled/);
  assert.throws(() => project({ invocation: { durationMs: null } }), /finite measured/);
  assert.throws(() => project({ invocation: { durationMs: Number.NaN } }), /finite measured/);
  assert.throws(() => project({ invocation: { recordedAt: "not-a-date" } }), /valid timestamp/);
});

test("fresh cohorts deduplicate exact replay and reject conflicting identity reuse", () => {
  const first = project({ invocation: { invocationId: "same" } });
  const replay = project({ invocation: { invocationId: "same" } });
  const stale = project({ invocation: { invocationId: "stale", recordedAt: "2026-10-01T12:00:00Z" } });
  const future = project({ invocation: { invocationId: "future", recordedAt: "2026-12-08T12:00:00Z" } });
  const conflictA = project({ invocation: { invocationId: "conflict", modelId: "model-a" } });
  const conflictB = project({ invocation: { invocationId: "conflict", modelId: "model-b" } });
  const unclassified = project({ invocation: { invocationId: "unclassified" }, task: { complexity: undefined } });
  const groups = groupModelEvidenceByCohort(
    [first, replay, stale, future, conflictA, conflictB, unclassified],
    { now: NOW, maxAgeDays: 30 },
  );
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].records.map((entry) => entry.invocationId), ["same"]);
});

test("same profile and invocation id in different runtimes never share a cohort", () => {
  const node = project({ invocation: { invocationId: "same" } });
  const browser = project({
    sourceRuntime: "browser-agent-os",
    invocation: { invocationId: "same", providerId: "browser-webgpu", providerKind: "browser_webllm" },
  });
  const groups = groupModelEvidenceByCohort([node, browser], { now: NOW });
  assert.equal(groups.length, 2);
  assert.notEqual(groups[0].cohortKey, groups[1].cohortKey);
});

test("does not modify advisory Model Centre v3", () => {
  assert.equal(MODEL_SELECTION_POLICY_VERSION, "advisory-local-model-selection-v3");
});


test("Browser Agent OS validates its narrower executable task namespace", () => {
  const browserResearch = project({
    sourceRuntime: "browser-agent-os",
    task: { taskType: "finance_research" },
    invocation: { providerId: "browser-webgpu", providerKind: "browser_webllm" },
  });
  assert.equal(browserResearch.taskProfileId, "agent-task:finance_research");
  assert.throws(() => project({
    sourceRuntime: "browser-agent-os",
    task: { taskType: "company_research" },
    invocation: { providerId: "browser-webgpu", providerKind: "browser_webllm" },
  }), /runtime/);
  const browserUx = project({
    sourceRuntime: "browser-agent-os",
    task: { agentId: "ux-intelligence", taskType: "ux_audit" },
    invocation: { agentId: "ux-intelligence", providerId: "browser-webgpu", providerKind: "browser_webllm" },
  });
  assert.equal(browserUx.taskProfileId, "agent-task:ux_audit");
});


test("cohort builder rejects malformed, unsettled and profile-inconsistent projections", () => {
  const valid = project();
  assert.equal(createModelEvidenceCohortKey({ ...valid, status: "running" }), null);
  assert.equal(createModelEvidenceCohortKey({ ...valid, durationMs: -1 }), null);
  assert.equal(createModelEvidenceCohortKey({ ...valid, providerKind: "unknown" }), null);
  assert.equal(createModelEvidenceCohortKey({ ...valid, recordedAt: "not-a-date" }), null);
  assert.equal(createModelEvidenceCohortKey({ ...valid, taskProfileId: "agent-task:unregistered_task" }), null);
  assert.equal(createModelEvidenceCohortKey({ ...valid, invocationId: "" }), null);
});


test("preserves terminal task outcome separately from model invocation outcome", () => {
  assert.equal(project({ task: { status: "failed" } }).taskStatus, "failed");
  assert.equal(project({ task: { status: "expired" } }).taskStatus, "expired");
  assert.equal(createModelEvidenceCohortKey({ ...project(), taskStatus: "running" }), null);
});


test("Node and Browser task-model evidence follows exact Business Capability Layer role ownership", () => {
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "data-scout", "finance_research"), true);
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "data-scout", "news_research"), false);
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "ux-intelligence", "news_research"), true);
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "quant-strategist", "quantitative_review"), true);
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "ux-intelligence", "ux_observation_review"), true);
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "ux-intelligence", "first_party_experience_review"), true);
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "data-scout", "company_research"), false);
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "ux-intelligence", "news_source_triage"), false);
  assert.equal(isModelEvidenceTaskAssignment("node-agent-os", "evolution-agent", "learning-review"), false);
  assert.equal(isModelEvidenceTaskAssignment("browser-agent-os", "data-scout", "finance_research"), true);
  assert.equal(isModelEvidenceTaskAssignment("browser-agent-os", "ux-intelligence", "news_research"), true);
  assert.equal(isModelEvidenceTaskAssignment("browser-agent-os", "evolution-agent", "learning-review"), false);
  assert.equal(isModelEvidenceTaskAssignment("browser-agent-os", "commander", "mission-planning"), false);

  const nodeUxNews = project({
    task: { agentId: "ux-intelligence", taskType: "news_research" },
    invocation: { agentId: "ux-intelligence" },
  });
  assert.equal(nodeUxNews.taskProfileId, "agent-task:news_research");

  const nodeQuantReview = project({
    task: { agentId: "quant-strategist", taskType: "quantitative_review" },
    invocation: { agentId: "quant-strategist" },
  });
  assert.equal(nodeQuantReview.taskProfileId, "agent-task:quantitative_review");

  assert.throws(() => project({
    task: { agentId: "data-scout", taskType: "news_research" },
    invocation: { agentId: "data-scout" },
  }), /accountable task-model-evidence work unit/);
});
