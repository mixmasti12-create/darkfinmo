import test from "node:test";
import assert from "node:assert/strict";
import {
  assertAgentModelAssignment,
  assertModelProviderRoute,
  MODEL_ROUTING_POLICY_VERSION,
} from "../shared/agent-model-routing-contract.mjs";

test("the shared routing policy registers Node, Browser Agent OS and Entity Core local routes", () => {
  const routes = [
    ["node-agent-os", "node-agent-os.local-model-centre", "local_ollama", "node-local"],
    ["node-agent-os", "node-agent-os.local-model-centre", "local_llama_cpp", "node-local"],
    ["browser-agent-os", "browser-webgpu", "browser_webllm", "browser"],
    ["entity-core", "browser-webgpu", "browser-local", "browser"],
    ["entity-core", "local-agent-os-companion", "local-companion", "paired-local-device"],
    ["entity-core", "local-agent-os-companion", "local_agent_os", "paired-local-device"],
  ];
  assert.equal(MODEL_ROUTING_POLICY_VERSION, 1);
  for (const [sourceRuntime, providerId, providerKind, executionLocation] of routes) {
    const route = assertModelProviderRoute({
      sourceRuntime, providerId, providerKind, executionLocation,
      cloudFallbackEnabled: false,
    });
    assert.equal(route.policyVersion, 1);
    assert.equal(route.cloudFallbackEnabled, false);
    assert.equal(route.executionLocation, executionLocation);
  }
});

test("the shared routing policy rejects implicit, hosted, mismatched and unknown provider routes", () => {
  const valid = {
    sourceRuntime: "node-agent-os",
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    executionLocation: "node-local",
    cloudFallbackEnabled: false,
  };
  assert.throws(() => assertModelProviderRoute({ ...valid, cloudFallbackEnabled: true }), { code: "cloud_fallback_forbidden" });
  assert.throws(() => assertModelProviderRoute({ ...valid, cloudFallbackEnabled: undefined }), { code: "cloud_fallback_forbidden" });
  assert.throws(() => assertModelProviderRoute({ ...valid, providerId: "hosted-model-api" }), { code: "model_route_not_permitted" });
  assert.throws(() => assertModelProviderRoute({ ...valid, providerKind: "remote_openai" }), { code: "model_route_not_permitted" });
  assert.throws(() => assertModelProviderRoute({ ...valid, executionLocation: "remote-cloud" }), { code: "model_route_not_permitted" });
  assert.throws(() => assertModelProviderRoute({ ...valid, sourceRuntime: "unregistered-runtime" }), { code: "unsupported_model_runtime" });
  assert.throws(() => assertModelProviderRoute({ ...valid, sourceRuntime: "constructor" }), { code: "unsupported_model_runtime" });
  assert.throws(() => assertModelProviderRoute({ ...valid, sourceRuntime: "__proto__" }), { code: "unsupported_model_runtime" });
});

test("Node Agent OS accepts only the assigned model present in the installed local inventory", () => {
  const assignment = { agentId: "data-scout", modelName: "qwen2.5:0.5b", modelAvailable: true };
  const route = assertAgentModelAssignment({
    agentId: "data-scout",
    assignment,
    assignmentAvailable: assignment.modelAvailable,
    availableModelNames: ["qwen2.5:0.5b", "smollm2:360m"],
  });
  assert.deepEqual(route, {
    policyVersion: 1,
    agentId: "data-scout",
    modelName: "qwen2.5:0.5b",
    assignmentAvailable: true,
  });
});

test("Browser Agent OS accepts only the approved loaded model assigned to the same agent", () => {
  const assignment = { agentId: "quant-strategist", modelName: "Llama-3.2-1B-Instruct-q4f16_1-MLC" };
  const route = assertAgentModelAssignment({
    agentId: "quant-strategist",
    assignment,
    assignmentAvailable: true,
    availableModelNames: [
      "Llama-3.2-1B-Instruct-q4f16_1-MLC",
      "SmolLM2-360M-Instruct-q4f32_1-MLC",
    ],
    activeModelName: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
  });
  assert.equal(route.modelName, assignment.modelName);
});

test("model assignment checks fail closed for missing, cross-agent, uninstalled and stale assignments", () => {
  const base = {
    agentId: "data-scout",
    assignment: { agentId: "data-scout", modelName: "qwen2.5:0.5b" },
    assignmentAvailable: true,
    availableModelNames: ["qwen2.5:0.5b"],
  };
  assert.throws(() => assertAgentModelAssignment({ ...base, assignment: null }), { code: "model_unavailable" });
  assert.throws(() => assertAgentModelAssignment({ ...base, assignment: { ...base.assignment, agentId: "quant-strategist" } }), { code: "model_assignment_mismatch" });
  assert.throws(() => assertAgentModelAssignment({ ...base, assignmentAvailable: false }), { code: "model_unavailable" });
  assert.throws(() => assertAgentModelAssignment({ ...base, availableModelNames: [] }), { code: "model_unavailable" });
  assert.throws(() => assertAgentModelAssignment({ ...base, activeModelName: "smollm2:360m" }), { code: "model_assignment_changed" });
  assert.throws(() => assertAgentModelAssignment({ ...base, availableModelNames: "qwen2.5:0.5b" }), { code: "model_inventory_unverified" });
});
