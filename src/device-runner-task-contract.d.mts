export type DeviceRunnerTaskType =
  | "research"
  | "repository_inspection"
  | "code_review"
  | "document_processing"
  | "data_processing"
  | "patch_proposal";

export interface DeviceRunnerTask {
  readonly protocolVersion: 1;
  readonly taskId: string;
  readonly taskType: DeviceRunnerTaskType;
  readonly objective: string;
  readonly input: Record<string, unknown>;
  readonly attempt: number;
  readonly expiresAt: string;
}

export interface DeviceRunnerEnqueueInput {
  readonly taskType: DeviceRunnerTaskType;
  readonly objective: string;
  readonly input: Record<string, unknown>;
}

export interface DeviceRunnerModelMetadata {
  readonly providerId?: string;
  readonly modelId?: string;
}

export function validateDeviceRunnerEnqueue(
  taskType: unknown,
  objective: unknown,
  input?: Record<string, unknown>,
): DeviceRunnerEnqueueInput;

export function validateDeviceRunnerTask(value: unknown): DeviceRunnerTask;

export function normalizeDeviceRunnerResult(
  value: unknown,
  task: DeviceRunnerTask,
  model?: DeviceRunnerModelMetadata,
): Record<string, unknown>;

export function getDeviceRunnerAgentForTask(
  taskType: string,
): string | null;

export interface EntityCoreTaskLink {
  readonly canonicalTaskId: string;
  readonly entityTaskId: string;
  readonly entityConversationId: string | null;
  readonly context: {
    readonly entityCoreTask: {
      readonly taskId: string;
      readonly clientTaskId: string;
      readonly capabilityId: string;
      readonly objective: string;
      readonly status: string;
      readonly summary?: string;
    };
  };
}
export function normalizeEntityCoreTaskLink(value: {
  taskId?: unknown;
  clientTaskId?: unknown;
  conversationId?: unknown;
  capabilityId?: unknown;
  objective?: unknown;
  status?: unknown;
  summary?: unknown;
}): EntityCoreTaskLink;
