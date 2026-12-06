export interface AuthorizedAgentTool {
  toolId: string;
  permission: string;
}
export function assertAgentTaskAuthorization(
  agent: Record<string, unknown> | null | undefined,
  agentId: string,
  taskType: string,
  taskInput: Record<string, unknown>,
): AuthorizedAgentTool;
export function assertAgentPermission(
  agent: Record<string, unknown> | null | undefined,
  agentId: string,
  permission: string,
): true;
