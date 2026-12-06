import { validateTaskInputs } from "./runtime-contract.mjs";
import { BROWSER_AGENT_TOOL_REGISTRY } from "./tool-manifest.mjs";

const BASE_EXECUTION_PERMISSIONS = Object.freeze(["tasks.execute", "tools.execute"]);

function permissionsOf(agent) {
  return new Set(Array.isArray(agent?.permissions)
    ? agent.permissions.filter((value) => typeof value === "string")
    : []);
}

/**
 * Validate a specialist's authority and commissioned task tool at the point
 * work is assigned or execution context is released.
 *
 * This is a local governance check, not an authentication boundary against a
 * user who controls the browser profile or its IndexedDB storage.
 */
export function assertAgentTaskAuthorization(agent, agentId, taskType, taskInput) {
  if (!agent || agent.agentId !== agentId) {
    throw new Error("The target agent identity is not registered for this task.");
  }
  if (agent.status === "paused") {
    throw new Error("Paused agents cannot receive or execute tasks.");
  }

  const permissions = permissionsOf(agent);
  for (const permission of BASE_EXECUTION_PERMISSIONS) {
    if (!permissions.has(permission)) {
      throw new Error("Agent " + agentId + " is missing required execution permission: " + permission + ".");
    }
  }

  const validated = validateTaskInputs(agentId, taskInput, taskType);
  const tool = BROWSER_AGENT_TOOL_REGISTRY.find((item) =>
    item.toolId === validated.toolId
      && item.agentIds.includes(agentId)
      && item.taskTypes.includes(taskType)
  );
  if (!tool || tool.status !== "enabled" || tool.executable !== true) {
    throw new Error("No enabled executable tool is commissioned for " + agentId + " / " + taskType + ".");
  }
  if (!permissions.has(tool.permission)) {
    throw new Error("Agent " + agentId + " is missing tool permission: " + tool.permission + ".");
  }
  if ((tool.toolId === "public-web-search" || tool.toolId === "news-source-triage")
    && !permissions.has("evidence.create")) {
    throw new Error("Agent " + agentId + " is missing required evidence permission: evidence.create.");
  }

  return Object.freeze({ toolId: tool.toolId, permission: tool.permission });
}

export function assertAgentPermission(agent, agentId, permission) {
  if (!agent || agent.agentId !== agentId) {
    throw new Error("The agent identity is not registered for this operation.");
  }
  if (agent.status === "paused") {
    throw new Error("Paused agents cannot execute operations.");
  }
  if (!permissionsOf(agent).has(permission)) {
    throw new Error("Agent " + agentId + " is missing required permission: " + permission + ".");
  }
  return true;
}
