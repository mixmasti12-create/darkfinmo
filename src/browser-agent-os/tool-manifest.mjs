/**
 * Versioned Browser Agent OS tool contracts.
 *
 * This is the single source of truth for task-to-tool routing, tool ownership,
 * permission, execution location and the input-validation contract identifier.
 * The runtime still performs the per-task input validation and live permission
 * checks before calling the browser-local executor.
 */
import { createSharedAgentToolContractRegistry, validateSharedAgentToolContractRegistry } from "../../shared/agent-tool-contract.mjs";

export const BROWSER_AGENT_TOOL_REGISTRY_VERSION = "1.0.0";

const rows = [
  {
    toolId: "mission-router",
    name: "Mission inspection",
    description: "Inspect only the current finance mission, task states and recorded evidence.",
    agentIds: ["commander"],
    taskTypes: [],
    defaultForAgent: false,
    permission: "tasks.review",
    mode: "read_only",
    scope: "finance_only",
    inputContractId: "browser.mission-inspection.v1",
    executionAdapterId: "browser-agent-core",
    version: "1.0.0",
    status: "enabled",
    executable: true,
    executionPhase: 4,
  },
  {
    toolId: "public-web-search",
    name: "Free public research and source capture",
    description: "For explicitly approved targeted follow-ups, call DarkFinMo's same-origin no-key public web-search endpoint and save bounded unverified HTTPS result leads. Existing tasks may still import user-supplied source excerpts. Original publisher pages are not fetched by this tool.",
    agentIds: ["data-scout"],
    taskTypes: ["finance_research"],
    defaultForAgent: true,
    permission: "finance.research.readonly",
    mode: "read_only",
    scope: "public_finance_search_and_user_supplied_sources",
    inputContractId: "browser.finance-research.v2",
    executionAdapterId: "browser-agent-execution-runtime",
    version: "2.0.0",
    status: "enabled",
    executable: true,
    executionPhase: 4,
  },
  {
    toolId: "finance-calculator",
    name: "Deterministic finance calculator",
    description: "Run allowlisted deterministic calculations using supplied inputs only.",
    agentIds: ["quant-strategist"],
    taskTypes: ["finance_calculation"],
    defaultForAgent: true,
    permission: "finance.calculate",
    mode: "deterministic",
    scope: "finance_only",
    inputContractId: "browser.finance-calculation.v1",
    executionAdapterId: "browser-agent-execution-runtime",
    version: "1.0.0",
    status: "enabled",
    executable: true,
    executionPhase: 4,
  },
  {
    toolId: "evidence-validator",
    name: "Independent evidence and calculation validator",
    description: "Validate another agent's completed artifact hashes, evidence links and deterministic calculation records; issue an open veto on critical integrity failure.",
    agentIds: ["risk-auditor"],
    taskTypes: ["risk_review"],
    defaultForAgent: true,
    permission: "audit.verify",
    mode: "deterministic",
    scope: "finance_only",
    inputContractId: "browser.independent-risk-review.v1",
    executionAdapterId: "browser-agent-execution-runtime",
    version: "1.0.0",
    status: "enabled",
    executable: true,
    executionPhase: 4,
  },
  {
    toolId: "ux-experience-review",
    name: "First-party UX observation review",
    description: "Normalize and review bounded UX observations supplied by the user. No DOM inspection, telemetry query, customer-data access or network request is performed.",
    agentIds: ["ux-intelligence"],
    taskTypes: ["ux_audit"],
    defaultForAgent: false,
    permission: "ux.review.readonly",
    mode: "read_only",
    scope: "user_supplied_ux_observations",
    inputContractId: "browser.ux-observation-review.v1",
    executionAdapterId: "browser-agent-execution-runtime",
    version: "1.0.0",
    status: "enabled",
    executable: true,
    executionPhase: 4,
  },
  {
    toolId: "news-source-triage",
    name: "News source triage",
    description: "Import 1–3 user-supplied public finance/news article captures. Preserve publication, event and retrieval metadata separately; the captures remain unverified.",
    agentIds: ["ux-intelligence"],
    taskTypes: ["news_research"],
    defaultForAgent: false,
    permission: "news.intelligence.readonly",
    mode: "read_only",
    scope: "user_supplied_news_sources",
    inputContractId: "browser.user-supplied-news-triage.v1",
    executionAdapterId: "browser-agent-execution-runtime",
    version: "2.0.0",
    status: "enabled",
    executable: true,
    executionPhase: 4,
  },
  {
    toolId: "ux.news.consume_verified_scout",
    name: "Consume Risk-reviewed Data Scout brief",
    description: "Build a bounded finance-news brief only from the exact Data Scout child task of this UX Intelligence mission after its independent Risk Auditor receipt passes.",
    agentIds: ["ux-intelligence"],
    taskTypes: ["news_research"],
    defaultForAgent: true,
    permission: "news.intelligence.readonly",
    mode: "read_only",
    scope: "exact_risk_reviewed_data_scout_child_only",
    inputContractId: "browser.ux-verified-data-scout-brief.v1",
    executionAdapterId: "browser-agent-execution-runtime",
    version: "1.0.0",
    status: "enabled",
    executable: true,
    executionPhase: 4,
  },
];

export const BROWSER_AGENT_TOOL_REGISTRY = Object.freeze(rows.map((row) => Object.freeze({
  ...row,
  agentIds: Object.freeze([...row.agentIds]),
  taskTypes: Object.freeze([...row.taskTypes]),
})));

export const BROWSER_AGENT_TOOL_CONTRACTS = createSharedAgentToolContractRegistry(
  BROWSER_AGENT_TOOL_REGISTRY.map((tool) => ({
    runtime: "browser-agent-os",
    toolId: tool.toolId,
    version: tool.version,
    name: tool.name,
    description: tool.description,
    ownerAgentIds: tool.agentIds,
    executableAgentIds: tool.status === "enabled" && tool.executable ? tool.agentIds : [],
    permissionKeys: [tool.permission],
    inputContractId: tool.inputContractId,
    outputContractId: "browser-agent-os." + tool.toolId + ".output.v1",
    executorId: tool.executionAdapterId,
    executionMode: tool.mode,
    dataBoundary: tool.scope,
    approvalGate: "user-action",
    evidencePolicy: tool.toolId === "mission-router"
      ? "mission-ledger-read"
      : tool.toolId === "public-web-search"
        ? "source-capture"
        : tool.toolId === "finance-calculator"
          ? "calculation-record"
          : tool.toolId === "evidence-validator"
            ? "independent-audit"
            : tool.toolId === "news-source-triage"
              ? "source-triage"
              : "user-supplied-observation",
    registrationStatus: tool.status === "enabled" ? "enabled" : "disabled",
    executable: tool.status === "enabled" && tool.executable,
  })),
);


export function getBrowserAgentToolContracts(agentId) {
  if (typeof agentId !== "string" || !agentId.trim()) {
    throw new Error("A registered Browser Agent OS identity is required to list owned tool contracts.");
  }
  return Object.freeze(BROWSER_AGENT_TOOL_CONTRACTS.filter((contract) =>
    contract.ownerAgentIds.includes(agentId),
  ));
}

export function resolveBrowserAgentTool(agentId, taskType = null) {
  if (typeof agentId !== "string" || !agentId.trim()) {
    throw new Error("A registered Browser Agent OS identity is required to resolve a tool.");
  }
  if (agentId === "commander") {
    throw new Error("Commander coordinates missions and does not claim specialist execution tasks.");
  }
  const selectedTaskType = taskType === null || taskType === undefined || taskType === ""
    ? null
    : String(taskType);
  const matches = BROWSER_AGENT_TOOL_REGISTRY.filter((tool) =>
    tool.agentIds.includes(agentId)
      && (selectedTaskType === null
        ? tool.defaultForAgent === true
        : tool.taskTypes.includes(selectedTaskType)),
  );
  if (matches.length !== 1) {
    throw new Error(matches.length > 1
      ? "More than one Browser Agent tool contract matches " + agentId + " / " + (selectedTaskType ?? "default") + "."
      : "No enabled Browser Agent tool contract exists for " + agentId + " / " + (selectedTaskType ?? "default") + ".");
  }
  const tool = matches[0];
  if (tool.status !== "enabled" || tool.executable !== true) {
    throw new Error("Browser Agent tool " + tool.toolId + " is not commissioned for execution.");
  }
  return tool;
}

export function assertBrowserAgentSkillToolBindings(skills) {
  if (!Array.isArray(skills)) throw new Error("Browser Agent skills must be an array.");
  const byId = new Map(BROWSER_AGENT_TOOL_REGISTRY.map((tool) => [tool.toolId, tool]));
  const skillIds = new Set();
  for (const skill of skills) {
    if (!skill || typeof skill !== "object" || Array.isArray(skill)
      || typeof skill.skillId !== "string" || !skill.skillId.trim()
      || typeof skill.agentId !== "string" || !skill.agentId.trim()
      || !Array.isArray(skill.permittedToolIds)) {
      throw new Error("Every Browser Agent skill must have an ID, owner and permitted tool list.");
    }
    if (skillIds.has(skill.skillId)) throw new Error("Duplicate Browser Agent skill ID: " + skill.skillId + ".");
    skillIds.add(skill.skillId);
    for (const toolId of skill.permittedToolIds) {
      if (typeof toolId !== "string" || !toolId.trim()) {
        throw new Error("Skill " + skill.skillId + " contains an invalid tool ID.");
      }
      const tool = byId.get(toolId);
      if (!tool) throw new Error("Skill " + skill.skillId + " references unregistered tool " + toolId + ".");
      if (!tool.agentIds.includes(skill.agentId)) {
        throw new Error("Skill " + skill.skillId + " cannot use tool " + toolId + " owned by another agent.");
      }
    }
  }
  return true;
}

export function validateBrowserAgentToolRegistry() {
  const toolIds = new Set();
  const taskBindings = new Set();
  const defaults = new Set();
  for (const tool of BROWSER_AGENT_TOOL_REGISTRY) {
    if (toolIds.has(tool.toolId)) throw new Error("Duplicate Browser Agent tool ID: " + tool.toolId + ".");
    toolIds.add(tool.toolId);
    if (!/^\d+\.\d+\.\d+$/.test(tool.version)) {
      throw new Error("Browser Agent tool " + tool.toolId + " must have a semantic version.");
    }
    if (!tool.inputContractId || !tool.executionAdapterId) {
      throw new Error("Browser Agent tool " + tool.toolId + " must declare an input contract and execution adapter.");
    }
    for (const agentId of tool.agentIds) {
      if (tool.defaultForAgent) {
        if (defaults.has(agentId)) throw new Error("More than one default Browser Agent tool is assigned to " + agentId + ".");
        defaults.add(agentId);
      }
      for (const taskType of tool.taskTypes) {
        const key = agentId + ":" + taskType;
        if (taskBindings.has(key)) throw new Error("Duplicate Browser Agent task-to-tool binding: " + key + ".");
        taskBindings.add(key);
      }
    }
  }
  for (const required of [
    "data-scout:finance_research",
    "quant-strategist:finance_calculation",
    "risk-auditor:risk_review",
    "ux-intelligence:ux_audit",
    "ux-intelligence:news_research",
  ]) {
    if (!taskBindings.has(required)) throw new Error("Missing required Browser Agent tool binding: " + required + ".");
  }
  validateSharedAgentToolContractRegistry(BROWSER_AGENT_TOOL_CONTRACTS);
  return true;
}

validateBrowserAgentToolRegistry();
