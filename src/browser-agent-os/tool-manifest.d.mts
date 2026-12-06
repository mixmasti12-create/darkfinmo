export type BrowserAgentToolContract = Readonly<{
  toolId: string;
  name: string;
  description: string;
  agentIds: readonly string[];
  taskTypes: readonly string[];
  defaultForAgent: boolean;
  permission: string;
  mode: "read_only" | "deterministic";
  scope: string;
  inputContractId: string;
  executionAdapterId: string;
  version: string;
  status: "enabled" | "disabled";
  executable: boolean;
  executionPhase: number;
}>;

export type BrowserAgentSkillToolBinding = {
  skillId: string;
  agentId: string;
  permittedToolIds: readonly string[];
};

export const BROWSER_AGENT_TOOL_REGISTRY_VERSION: string;
export const BROWSER_AGENT_TOOL_REGISTRY: readonly BrowserAgentToolContract[];
export const BROWSER_AGENT_TOOL_CONTRACTS: readonly import("../../shared/agent-tool-contract.mjs").SharedAgentToolContract[];

export function getBrowserAgentToolContracts(agentId: string): readonly import("../../shared/agent-tool-contract.mjs").SharedAgentToolContract[];

export function resolveBrowserAgentTool(
  agentId: string,
  taskType?: string | null,
): BrowserAgentToolContract;

export function assertBrowserAgentSkillToolBindings(
  skills: readonly BrowserAgentSkillToolBinding[],
): true;

export function validateBrowserAgentToolRegistry(): true;
