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
  assert.match(core, /agentStore\.put\(/);
  assert.match(core, /const status = prior && \["registered", "active", "paused"\]\.includes\(String\(prior\.status\)\)/);
  assert.match(core, /createdAt: typeof prior\?\.createdAt === "string" \? prior\.createdAt : timestamp/);
  assert.doesNotMatch(core, /agentStore\.add\(/, "Agent upsert must preserve the existing identity record");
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
  assert.match(core, /Round Table reasoning is scheduled for Phase 5/);
  assert.match(core, /executionMode: "manual-user-triggered"/);
  assert.match(core, /page_runtime_required/);
  assert.doesNotMatch(core, /Browser Model Centre is scheduled for Phase 2/);
  assert.match(mission, /Run next task/);
  assert.match(mission, /Commander mission plan/);
  assert.match(mission, /Round Table reasoning unlocks in Phase 5/);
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


test("Phase 3 creates five private workspaces with versioned role instructions and least-privilege active permissions", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 3/);
  assert.match(core, /workspaces: \{ keyPath: "agentId"/);
  assert.match(core, /workspaceEntries: \{ keyPath: "entryId"/);
  assert.match(core, /visibility: "private"/);
  for (const agentId of ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]) {
    assert.ok(core.includes('agentId: "' + agentId + '"'), "Missing Phase 3 profile " + agentId);
  }
  for (const key of ["workspaceName:", "objective:", "operatingInstructions:", "memoryPolicy:", "promptVersion:"]) {
    assert.ok(core.includes(key), "Missing role profile field " + key);
  }
  assert.match(core, /plannedPermissions:/);
  assert.match(core, /Canonical role instructions and permissions migrate while user-selected status and timestamps survive/);
  assert.match(core, /const oldMemories = memoryStore\.getAll\(\)/);
  assert.match(core, /pre-workspace-memory/);
  assert.match(core, /confidence: typeof value\.confidence === "number" \? value\.confidence : 0\.5/);
  assert.match(mission, /Agent Workspaces/);
  assert.match(mission, /Operating instructions/);
  assert.match(mission, /Private memory policy/);
  assert.match(mission, /Open workspace/);
});

test("private memory APIs require one agent identity and prevent cross-agent references", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /Private memory access requires one registered agent identity/);
  assert.match(core, /Private memory search requires one registered agent identity/);
  assert.match(core, /Private memory requests must specify one agentId/);
  assert.match(core, /Private memory search must specify one agentId/);
  assert.match(core, /item\.agentId === agentId/);
  assert.match(core, /task\.agentId !== agentId/);
  assert.match(core, /evidence IDs from the browser Agent OS ledger/);
  assert.match(core, /visibility: "private"/);
  assert.match(core, /route === "\/memory\/search"/);
  assert.match(mission, /\/memory\/search\?agentId=/);
  assert.match(mission, /\/memory\?agentId=/);
  assert.match(mission, /Private memory response did not match the selected agent/);
  assert.match(mission, /Save private memory/);
});

test("Phase 3 workspaces persist private entries and separate curated skills from non-executable tools", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /async listWorkspaces\(/);
  assert.match(core, /async getWorkspace\(/);
  assert.match(core, /async createWorkspaceEntry\(/);
  assert.match(core, /route\.match\(new RegExp\(/);
  assert.match(core, /workspaces\/entries/);
  assert.match(core, /route === "\/workspaces\/entries"/);
  assert.match(core, /route === "\/skills"/);
  assert.match(core, /route === "\/tools"/);
  assert.match(core, /BROWSER_AGENT_SKILLS = Object\.freeze/);
  assert.match(core, /BROWSER_AGENT_TOOL_REGISTRY = Object\.freeze/);
  assert.match(core, /executable: true/);
  assert.match(core, /status: "enabled"/);
  assert.match(core, /executionPhase: 4/);
  assert.match(core, /runtimeStatus: "commissioned_browser_local"/);
  assert.ok(core.includes('if (method === "GET" && route === "/runtime/tools") return { tools: await this.listTools() };'));
  assert.match(mission, /Save workspace entry/);
  assert.match(mission, /Registered skills/);
  assert.match(mission, /Tool catalogue/);
  assert.match(mission, /executable: \{String\(tool\.executable\)\}/);
  assert.ok(core.includes("...tool, executable: false, runtimeStatus: \"not_commissioned\""));
  assert.doesNotMatch(mission, /tools\.map\(tool =>.*execute|onExecuteTool/);
});

test("workspace persistence requests strict durability where supported and keeps execution disabled", async () => {
  const [core, mission, css] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
    read("src/mission-control.css"),
  ]);
  assert.match(core, /durability: "strict"/);
  assert.match(core, /catch \{\s*tx = this\.db\(\)\.transaction\(stores, "readwrite"\);/);
  assert.match(core, /executionEnabled: false/);
  assert.ok(core.includes("...tool, executable: false, runtimeStatus: \"not_commissioned\""));
  assert.match(core, /page_runtime_required/);
  assert.match(core, /runtimeStatus: "commissioned_browser_local"/);
  assert.match(mission, /Run next task/);
  assert.match(mission, /Round Table reasoning unlocks in Phase 5/);
  assert.match(mission, /Automatic task execution, tool invocation and background scheduling remain disabled/);
  assert.match(css, /\.mc-workspace-grid/);
  assert.match(css, /@media\(max-width:760px\)/);
});
