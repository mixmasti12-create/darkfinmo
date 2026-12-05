export const ENTITY_CORE_TASK_STATUS: readonly string[];
export const ENTITY_CORE_TASK_SURFACES: readonly string[];
export const ENTITY_CORE_AGENT_IDS: readonly string[];
export const ENTITY_CORE_TASK_EVENT_TYPES: readonly string[];
export const ENTITY_CORE_TASK_MAX_PLAN_BYTES: number;
export const ENTITY_CORE_TASK_MAX_EVENT_BYTES: number;
export const ENTITY_CORE_TASK_MAX_CHECKPOINT_BYTES: number;

export export interface EntityCoreTaskDraftInput {
  accountId?: string;
  clientTaskId: string;
  traceId: string;
  conversationId?: string | null;
  sourceSurface: "entity_core_web" | "agent_os_cloud" | "android_device" | "local_agent_os";
  capabilityId: string;
  objective: string;
  idempotencyKey: string;
  executionPolicy?: "foreground_user_initiated" | "manual_only";
  assignedAgentIds: readonly string[];
  plan?: Record<string, unknown> | null;
}
export interface EntityCoreTaskDraft extends Omit<EntityCoreTaskDraftInput, "assignedAgentIds" | "plan" | "conversationId"> {
  conversationId: string | null;
  executionPolicy: "foreground_user_initiated" | "manual_only";
  assignedAgentIds: string[];
  plan: Record<string, unknown> | null;
}
export interface EntityCoreTaskEvent {
  eventId: string;
  taskId: string;
  sequence: number;
  eventType: string;
  fromStatus: string | null;
  status: string | null;
  sourceSurface: string;
  actorType: "user" | "agent" | "worker" | "device" | "system";
  actorId: string | null;
  summary: string | null;
  details: Record<string, unknown>;
  occurredAt: string;
}
export interface EntityCoreTaskCheckpoint {
  taskId: string;
  sequence: number;
  agentId: string;
  stepId: string;
  phase: "started" | "progress" | "completed" | "waiting" | "failed";
  progress: number;
  state: Record<string, unknown>;
  recordedAt: string;
}
export interface EntityCoreTaskRecord {
  taskId: string;
  clientTaskId: string;
  traceId: string;
  conversationId: string | null;
  sourceSurface: string;
  capabilityId: string;
  objective: string;
  status: string;
  version: number;
  eventSequence: number;
  executionPolicy: string;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface EntityCoreTaskEvent {
  eventId: string;
  taskId: string;
  sequence: number;
  eventType: string;
  fromStatus: string | null;
  status: string | null;
  sourceSurface: string;
  actorType: "user" | "agent" | "worker" | "device" | "system";
  actorId: string | null;
  summary: string | null;
  details: Record<string, unknown>;
  occurredAt: string;
}
export interface EntityCoreTaskCheckpoint {
  taskId: string;
  sequence: number;
  agentId: string;
  stepId: string;
  phase: "started" | "progress" | "completed" | "waiting" | "failed";
  progress: number;
  state: Record<string, unknown>;
  recordedAt: string;
}
export function normalizeEntityCoreTaskDraft(input: EntityCoreTaskDraftInput): EntityCoreTaskDraft;
export function normalizeEntityCoreTaskRecord(input: Record<string, unknown>): EntityCoreTaskRecord;
export function normalizeEntityCoreTaskEvent(input: Record<string, unknown>): EntityCoreTaskEvent;
export function normalizeEntityCoreTaskCheckpoint(input: Record<string, unknown>): EntityCoreTaskCheckpoint;
export function validateEntityCoreTaskTransition(fromStatus: string, toStatus: string): true;
export function isEntityCoreTaskTransitionAllowed(fromStatus: string, toStatus: string): boolean;
export function normalizeEntityCoreTaskEvent(input: Record<string, unknown>): EntityCoreTaskEvent;
export function normalizeEntityCoreTaskCheckpoint(input: Record<string, unknown>): EntityCoreTaskCheckpoint;
