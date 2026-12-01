import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Browser Agent OS declares five independent finance roles and a browser-owned persistent schema", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  for (const agentId of ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]) {
    assert.ok(core.includes('agentId: "' + agentId + '"'), "Missing agent profile " + agentId);
  }
  for (const store of [
    "meta", "agents", "missions", "tasks", "messages", "memories", "evidence",
    "calculations", "artifacts", "runs", "checkpoints", "trace", "skills",
    "doctrine", "debates", "learningReviews", "schedules", "models",
    "assignments", "benchmarks", "invocations",
  ]) {
    assert.match(core, new RegExp("\\b" + store + ": \\{ keyPath:"), "Missing IndexedDB store " + store);
  }
  assert.match(core, /indexedDB\.open\(BROWSER_AGENT_OS_DB_NAME/);
  assert.match(core, /BROWSER_AGENT_OS_DB_NAME = "darkfinmo-agent-os-browser"/);
  assert.match(core, /BROWSER_AGENT_OS_SCOPE = "finance_only"/);
  assert.match(core, /agentStore\.add\(/);
  assert.match(core, /if \(!existing\.result\)/);
  assert.doesNotMatch(core, /agentStore\.put\(/, "Worker restart must not overwrite agent status or creation time");
});

test("Agent Core and worker do not call network APIs, Node services or localhost companions", async () => {
  const [core, worker, client] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/browser-agent-os/worker.ts"),
    read("src/browser-agent-os/client.ts"),
  ]);
  for (const [name, source] of [["core", core], ["worker", worker]]) {
    assert.doesNotMatch(source, /from ["']node:/, name + " must be browser native");
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|WebSocket/, name + " must not connect to external services");
    assert.doesNotMatch(source, /127\.0\.0\.1|localhost:4317|Authorization:\s*["']Bearer/, name + " must not use a local companion");
  }
  assert.match(worker, /new BrowserAgentOSCore\(\)/);
  assert.match(client, /new Worker\(new URL\("\.\/worker\.ts", import\.meta\.url\)/);
  assert.match(client, /postMessage\(\{ id, path, method, body \}\)/);
});

test("Browser Agent OS records Commander-to-agent messages and separate agent memories", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const [mission, client] = await Promise.all([
    read("src/mission-control.tsx"),
    read("src/browser-agent-os/client.ts"),
  ]);
  assert.match(core, /async sendMessage\(/);
  assert.match(core, /async listMessages\(/);
  assert.match(core, /async updateMessageStatus\(/);
  assert.match(core, /async recordMemory\(/);
  assert.match(core, /async listMemory\(/);
  assert.match(core, /recipientAgentId/);
  assert.match(core, /senderAgentId/);
  assert.match(mission, /getBrowserAgentOSClient/);
  assert.match(mission, /sendAgentMessage/);
  assert.match(mission, /markAgentMessageRead/);
  assert.match(mission, /Agent Communication/);
  assert.match(client, /health\(\)/);
});

test("Mission Control is independent from Entity Core and no longer asks for a companion URL or bearer token", async () => {
  const [mission, entityStore] = await Promise.all([
    read("src/mission-control.tsx"),
    read("src/autonomous-entity-store.ts"),
  ]);
  assert.match(mission, /getBrowserAgentOSClient/);
  assert.doesNotMatch(mission, /safeLoopbackOrigin|http:\/\/127\.0\.0\.1:4317|originInput|token\.trim\(\)/);
  assert.doesNotMatch(mission, /autonomous-entity-core|autonomous-entity-store|proposeGoalsWithBrowserModel|proposeHypothesesWithBrowserModel/);
  assert.match(mission, /inspectBrowserRuntime/);
  assert.match(mission, /getBrowserModelKernel/);
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(entityStore, /darkfinmo-entity-memory/);
  assert.match(core, /darkfinmo-agent-os-browser/);
  assert.notEqual("darkfinmo-entity-memory", "darkfinmo-agent-os-browser");
});

test("Browser Model Centre persists one approved model and independent per-agent assignments", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /async registerModel\(/);
  assert.match(core, /SmolLM2-360M-Instruct-q4f16_1-MLC/);
  assert.match(core, /SmolLM2-360M-Instruct-q4f32_1-MLC/);
  assert.match(core, /requiredFeatures: variant\.quantizationLevel === "q4f16_1" \? \["shader-f16"\] : \[\]/);
  assert.match(core, /estimatedVramMb: 580/);
  assert.match(core, /async listModels\(/);
  assert.match(core, /async listAssignments\(/);
  assert.match(core, /async assignModel\(/);
  assert.match(core, /tx\.objectStore\("assignments"\)\.put\(assignment\)/);
  assert.match(core, /Register and load the shared browser model before assigning it to an agent/);
  assert.match(mission, /modelKernel\.load\(capability\.recommendedModelId\)/);
  assert.match(mission, /selfTest\.status !== "ready"/);
  assert.match(mission, /browserCompatibilityNote/);
  assert.match(mission, /recommendedBrowserModelId/);
  assert.match(mission, /modelKernel\.generate\([\s\S]*system: "agent-os"/);
  assert.match(mission, /api\("\/models\/register", "POST"/);
  assert.match(mission, /api\("\/models\/assign", "POST"/);
});

test("Agent execution, Round Table and automatic worker remain explicitly disabled until later commissioning phases", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /agent_runtime_not_commissioned/);
  assert.match(core, /Automatic Agent OS execution is not available/);
  assert.match(core, /Round Table reasoning is scheduled for Phase 4/);
  assert.match(core, /specialist task execution and governed tool adapters are scheduled for Phase 4/);
  assert.doesNotMatch(core, /Browser Model Centre is scheduled for Phase 2/);
  assert.match(mission, /Agent inference unlocks in Phase 4/);
  assert.match(mission, /Round Table reasoning unlocks in Phase 4/);
  assert.match(mission, /Shared Browser Model Centre/);
  assert.match(mission, /Load shared starter model/);
  assert.match(mission, /Entity Core calls/);
  assert.match(mission, /Agent OS calls/);
  assert.match(mission, /assignments/);
  assert.match(mission, /Test Agent OS inference/);
  assert.match(mission, /Assign model to all five agents/);
  assert.match(mission, /system: "agent-os"/);
  assert.doesNotMatch(mission, /Enable automatic execution|Run one tick now/);
});
