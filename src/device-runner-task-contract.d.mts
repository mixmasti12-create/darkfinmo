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
