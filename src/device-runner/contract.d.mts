export type DeviceRunnerTaskType =
  | "research"
  | "repository_inspection"
  | "code_review"
  | "document_processing"
  | "data_processing"
  | "patch_proposal";

export type DeviceRunnerTaskState =
  | "queued"
  | "claimed"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export interface DeviceRunnerTaskRequest {
  taskType: DeviceRunnerTaskType;
  objective: string;
  input: Record<string, unknown>;
}

export interface DeviceRunnerTask {
  readonly protocolVersion: 1;
  readonly taskId: string;
  readonly accountId: string;
  readonly deviceId: string;
  readonly taskType: DeviceRunnerTaskType;
  readonly objective: string;
  readonly input: Record<string, unknown>;
  readonly status: "claimed";
  readonly approval: Readonly<{
    status: "approved";
    approvedByAccountId: string;
    approvedAt: string;
  }>;
  readonly lease: Readonly<{
    ownerDeviceId: string;
    expiresAt: string;
    token: string;
  }>;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly attempt: number;
  readonly executionPolicy: Readonly<{
    shell: false;
    arbitraryCodeExecution: false;
    repositoryWrite: false;
    deployment: false;
    credentialAccess: false;
    brokerExecution: false;
    outputOnly: boolean;
  }>;
  readonly capability: Readonly<{
    label: string;
    execution: "local" | "read_only" | "proposal_only";
    backgroundResumable: boolean;
  }>;
}

export interface DeviceRunnerCheckpoint {
  readonly protocolVersion: 1;
  readonly taskId: string;
  readonly accountId: string;
  readonly deviceId: string;
  readonly sequence: number;
  readonly progress: number;
  readonly stage: string;
  readonly savedAt: string;
  readonly data: Record<string, unknown>;
}

export declare const DEVICE_RUNNER_PROTOCOL_VERSION: 1;
export declare const DEVICE_RUNNER_TASK_DEFINITIONS: Readonly<Record<
  DeviceRunnerTaskType,
  Readonly<{
    label: string;
    execution: "local" | "read_only" | "proposal_only";
    backgroundResumable: boolean;
  }>
>>;
export declare const DEVICE_RUNNER_TASK_STATES: readonly DeviceRunnerTaskState[];
export declare const DEVICE_RUNNER_TERMINAL_STATES: readonly ("completed" | "failed" | "cancelled")[];
export declare const DEVICE_RUNNER_MAX_INPUT_BYTES: number;
export declare const DEVICE_RUNNER_MAX_CHECKPOINT_BYTES: number;
export declare const DEVICE_RUNNER_MAX_ATTEMPTS: 3;

export declare function normalizeDeviceRunnerTaskRequest(input: unknown): Readonly<DeviceRunnerTaskRequest>;
export declare function normalizeDeviceRunnerTask(
  input: unknown,
  options?: { now?: number },
): DeviceRunnerTask;
export declare function normalizeDeviceRunnerCheckpoint(
  input: unknown,
  task: Pick<DeviceRunnerTask, "taskId" | "accountId" | "deviceId" | "createdAt" | "expiresAt">,
): DeviceRunnerCheckpoint;
export declare function canTransitionDeviceRunnerTask(
  from: DeviceRunnerTaskState,
  to: DeviceRunnerTaskState,
): boolean;
export declare function assertDeviceRunnerTaskTransition(
  from: DeviceRunnerTaskState,
  to: DeviceRunnerTaskState,
): Readonly<{ from: DeviceRunnerTaskState; to: DeviceRunnerTaskState }>;
