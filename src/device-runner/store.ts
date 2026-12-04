import { authConfigured, neonClient } from "../auth-client";
import { assertAuthenticatedUserId, readAuthenticatedUserId } from "../account-session-guard.mjs";
import {
  normalizeDeviceRunnerCheckpoint,
  normalizeDeviceRunnerTask,
  normalizeDeviceRunnerTaskRequest,
} from "./contract.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TASK_COLUMNS = [
  "task_id", "user_id", "device_id", "idempotency_key", "task_type", "objective",
  "input_json", "status", "approved_by_user_id", "approved_at", "attempt_count",
  "max_attempts", "lease_expires_at", "checkpoint_sequence", "progress", "stage",
  "result_json", "failure_code", "created_at", "updated_at", "expires_at",
  "started_at", "finished_at",
].join(",");

export type DeviceRunnerStatus = "active" | "revoked";
export type DeviceRunnerTaskStatus =
  | "queued" | "claimed" | "running" | "paused"
  | "completed" | "failed" | "cancelled";
export type DeviceRunnerEventType =
  | "device_registered" | "device_seen" | "device_revoked"
  | "queued" | "claimed" | "running" | "checkpoint" | "paused"
  | "completed" | "failed" | "cancelled";

export interface DeviceRunnerDeviceRecord {
  device_id: string;
  user_id: string;
  device_name: string;
  platform: "android";
  app_version: string;
  status: DeviceRunnerStatus;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
  revoked_at: string | null;
}

export interface DeviceRunnerTaskRecord {
  task_id: string;
  user_id: string;
  device_id: string;
  idempotency_key: string;
  task_type: string;
  objective: string;
  input_json: Record<string, unknown>;
  status: DeviceRunnerTaskStatus;
  approved_by_user_id: string;
  approved_at: string;
  attempt_count: number;
  max_attempts: number;
  lease_expires_at: string | null;
  checkpoint_sequence: number;
  progress: number;
  stage: string;
  result_json: Record<string, unknown> | null;
  failure_code: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface DeviceRunnerEventRecord {
  event_id: string;
  task_id: string | null;
  user_id: string;
  device_id: string;
  event_type: DeviceRunnerEventType;
  details_json: Record<string, unknown>;
  created_at: string;
}

export interface RegisterDeviceRunnerInput {
  deviceId: string;
  deviceName: string;
  appVersion: string;
}

export interface DeviceRunnerDeviceRegistration {
  deviceId: string;
  deviceToken: string;
  status: "active";
  createdAt: string;
  lastSeenAt: string;
}

export interface EnqueueDeviceRunnerTaskInput {
  deviceId: string;
  taskType: string;
  objective: string;
  input?: Record<string, unknown>;
}

async function authenticatedClient() {
  if (!authConfigured || !neonClient) {
    throw new Error("Account storage is not configured on this deployment.");
  }
  const session = await neonClient.auth.getSession();
  if (session.error || !session.data?.session) {
    throw new Error("Sign in to pair a device or manage its tasks.");
  }
  const userId = await readAuthenticatedUserId(neonClient);
  await assertAuthenticatedUserId(neonClient, userId);
  return { client: neonClient, userId };
}

function messageFrom(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.slice(0, 240);
  }
  return fallback;
}

function requireUuid(value: string, field: string) {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new Error(field + " must be a valid UUID.");
  }
  return value;
}

function requireDeviceToken(value: string) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) {
    throw new Error("A valid Android device token from secure storage is required.");
  }
  return value;
}

async function callDeviceRunnerRpc<T>(
  name: string,
  args: Record<string, unknown>,
  fallback: string,
): Promise<T> {
  const { client, userId } = await authenticatedClient();
  const response = await client.rpc(name, args);
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, fallback));
  return response.data as T;
}

export function createDeviceRunnerDeviceId() {
  return crypto.randomUUID();
}

export async function registerDeviceRunnerDevice(input: RegisterDeviceRunnerInput): Promise<DeviceRunnerDeviceRegistration> {
  const deviceId = requireUuid(input.deviceId, "Device ID");
  const result = await callDeviceRunnerRpc<Record<string, unknown>>(
    "register_device_runner_device",
    {
      p_device_id: deviceId,
      p_device_name: input.deviceName,
      p_app_version: input.appVersion,
    },
    "This Android device could not be paired.",
  );
  if (!result || result.deviceId !== deviceId || result.status !== "active") {
    throw new Error("DarkFinMo did not confirm this device pairing.");
  }
  const deviceToken = typeof result.deviceToken === "string" ? result.deviceToken : "";
  requireDeviceToken(deviceToken);
  return result as unknown as DeviceRunnerDeviceRegistration;
}

export async function revokeDeviceRunnerDevice(deviceId: string): Promise<boolean> {
  requireUuid(deviceId, "Device ID");
  return callDeviceRunnerRpc<boolean>(
    "revoke_device_runner_device",
    { p_device_id: deviceId },
    "The paired device could not be revoked.",
  );
}

export async function listDeviceRunnerDevices(limit = 10): Promise<DeviceRunnerDeviceRecord[]> {
  const { client, userId } = await authenticatedClient();
  const response = await client.from("device_runner_devices")
    .select("device_id,user_id,device_name,platform,app_version,status,last_seen_at,created_at,updated_at,revoked_at")
    .order("updated_at", { ascending: false })
    .limit(Math.max(1, Math.min(30, Math.floor(limit))));
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, "Paired devices could not be loaded."));
  const rows = (response.data ?? []) as DeviceRunnerDeviceRecord[];
  if (rows.some(row => row.user_id !== userId)) {
    throw new Error("A paired-device record outside this account was returned. Nothing was displayed.");
  }
  return rows;
}

export async function enqueueDeviceRunnerTask(
  input: EnqueueDeviceRunnerTaskInput,
  idempotencyKey = crypto.randomUUID(),
) {
  const deviceId = requireUuid(input.deviceId, "Device ID");
  if (!UUID.test(idempotencyKey)) throw new Error("The device task idempotency key is invalid.");
  const normalized = normalizeDeviceRunnerTaskRequest({
    taskType: input.taskType,
    objective: input.objective,
    input: input.input ?? {},
  });
  return callDeviceRunnerRpc<Record<string, unknown>>(
    "enqueue_device_runner_task",
    {
      p_device_id: deviceId,
      p_idempotency_key: idempotencyKey,
      p_task_type: normalized.taskType,
      p_objective: normalized.objective,
      p_input_json: normalized.input,
    },
    "The task could not be sent to the paired device.",
  );
}

export async function claimDeviceRunnerTask(deviceId: string, deviceToken: string) {
  requireUuid(deviceId, "Device ID");
  requireDeviceToken(deviceToken);
  const claimed = await callDeviceRunnerRpc<unknown>(
    "claim_device_runner_task",
    { p_device_id: deviceId, p_device_token: deviceToken },
    "The paired device could not claim a task.",
  );
  if (claimed === null) return null;
  return normalizeDeviceRunnerTask(claimed);
}

export async function startDeviceRunnerTask(
  taskId: string,
  deviceId: string,
  leaseToken: string,
  deviceToken: string,
): Promise<boolean> {
  requireUuid(taskId, "Task ID");
  requireUuid(deviceId, "Device ID");
  requireUuid(leaseToken, "Lease token");
  requireDeviceToken(deviceToken);
  return callDeviceRunnerRpc<boolean>(
    "start_device_runner_task",
    { p_device_id: deviceId, p_task_id: taskId, p_lease_token: leaseToken, p_device_token: deviceToken },
    "The claimed task could not be started.",
  );
}

export async function checkpointDeviceRunnerTask(
  task: { taskId: string; accountId: string; deviceId: string; createdAt: string; expiresAt: string },
  leaseToken: string,
  deviceToken: string,
  checkpoint: { sequence: number; progress: number; stage: string; data?: Record<string, unknown> },
): Promise<boolean> {
  requireUuid(task.taskId, "Task ID");
  requireUuid(task.accountId, "Account ID");
  requireUuid(task.deviceId, "Device ID");
  requireUuid(leaseToken, "Lease token");
  requireDeviceToken(deviceToken);
  const normalized = normalizeDeviceRunnerCheckpoint({
    taskId: task.taskId,
    accountId: task.accountId,
    deviceId: task.deviceId,
    sequence: checkpoint.sequence,
    progress: checkpoint.progress,
    stage: checkpoint.stage,
    savedAt: new Date().toISOString(),
    data: checkpoint.data ?? {},
  }, task);
  return callDeviceRunnerRpc<boolean>(
    "checkpoint_device_runner_task",
    {
      p_device_id: task.deviceId,
      p_task_id: task.taskId,
      p_lease_token: leaseToken,
      p_device_token: deviceToken,
      p_sequence: normalized.sequence,
      p_progress: normalized.progress,
      p_stage: normalized.stage,
      p_data_json: normalized.data,
    },
    "The task checkpoint could not be saved.",
  );
}

export async function completeDeviceRunnerTask(
  taskId: string,
  deviceId: string,
  leaseToken: string,
  deviceToken: string,
  result: Record<string, unknown>,
): Promise<boolean> {
  requireUuid(taskId, "Task ID");
  requireUuid(deviceId, "Device ID");
  requireUuid(leaseToken, "Lease token");
  requireDeviceToken(deviceToken);
  return callDeviceRunnerRpc<boolean>(
    "complete_device_runner_task",
    { p_device_id: deviceId, p_task_id: taskId, p_lease_token: leaseToken, p_device_token: deviceToken, p_result_json: result },
    "The device task result could not be saved.",
  );
}

export async function releaseDeviceRunnerTask(
  taskId: string,
  deviceId: string,
  leaseToken: string,
  deviceToken: string,
  failureCode?: "device_interrupted" | "task_error" | "lease_expired" | "output_invalid",
): Promise<boolean> {
  requireUuid(taskId, "Task ID");
  requireUuid(deviceId, "Device ID");
  requireUuid(leaseToken, "Lease token");
  requireDeviceToken(deviceToken);
  return callDeviceRunnerRpc<boolean>(
    "release_device_runner_task",
    {
      p_device_id: deviceId,
      p_task_id: taskId,
      p_lease_token: leaseToken,
      p_device_token: deviceToken,
      p_failure_code: failureCode ?? null,
    },
    "The device task could not be paused or released.",
  );
}

export async function resumeDeviceRunnerTask(taskId: string, deviceId: string): Promise<boolean> {
  requireUuid(taskId, "Task ID");
  requireUuid(deviceId, "Device ID");
  return callDeviceRunnerRpc<boolean>(
    "resume_device_runner_task",
    { p_device_id: deviceId, p_task_id: taskId },
    "The paused device task could not be resumed.",
  );
}

export async function cancelDeviceRunnerTask(taskId: string): Promise<boolean> {
  requireUuid(taskId, "Task ID");
  return callDeviceRunnerRpc<boolean>(
    "cancel_device_runner_task",
    { p_task_id: taskId },
    "The device task could not be cancelled.",
  );
}

export async function listDeviceRunnerTasks(deviceId: string, limit = 30): Promise<DeviceRunnerTaskRecord[]> {
  requireUuid(deviceId, "Device ID");
  const { client, userId } = await authenticatedClient();
  const response = await client.from("device_runner_tasks")
    .select(TASK_COLUMNS)
    .eq("device_id", deviceId)
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(100, Math.floor(limit))));
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, "Device tasks could not be loaded."));
  const rows = (response.data ?? []) as unknown as DeviceRunnerTaskRecord[];
  if (rows.some(row => row.user_id !== userId || row.device_id !== deviceId)) {
    throw new Error("A device task outside this account or device was returned. Nothing was displayed.");
  }
  return rows;
}

export async function listDeviceRunnerEvents(deviceId: string, limit = 50): Promise<DeviceRunnerEventRecord[]> {
  requireUuid(deviceId, "Device ID");
  const { client, userId } = await authenticatedClient();
  const response = await client.from("device_runner_events")
    .select("event_id,task_id,user_id,device_id,event_type,details_json,created_at")
    .eq("device_id", deviceId)
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(150, Math.floor(limit))));
  await assertAuthenticatedUserId(client, userId);
  if (response.error) throw new Error(messageFrom(response.error, "Device activity could not be loaded."));
  const rows = (response.data ?? []) as DeviceRunnerEventRecord[];
  if (rows.some(row => row.user_id !== userId || row.device_id !== deviceId)) {
    throw new Error("A device event outside this account or device was returned. Nothing was displayed.");
  }
  return rows;
}
