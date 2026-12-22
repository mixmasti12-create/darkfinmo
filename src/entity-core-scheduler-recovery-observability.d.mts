import type {
  EntityCoreScheduledWorkEnvelope,
  EntityCoreSchedulerLease,
  EntityCoreSchedulerState,
} from "./entity-core-scheduler-simulator.d.mts";

export type EntityCoreSchedulerRecoveryAction =
  | "terminal_unchanged"
  | "deadline_expired"
  | "held_scheduler_stopped"
  | "held_scheduler_paused"
  | "held_not_before"
  | "ready_for_normal_claim"
  | "held_task_paused"
  | "held_blocked"
  | "lease_still_active"
  | "attempt_limit_reached"
  | "eligible_for_fenced_reclaim"
  | "eligible_for_checkpoint_resume"
  | "requires_invocation_reconciliation";

export interface EntityCoreSchedulerRecoveryCandidate extends EntityCoreScheduledWorkEnvelope {
  status: EntityCoreSchedulerState;
  schedulerVersion: number;
  eventSequence: number;
  attempts: number;
  fencingToken: number;
  controlEpoch: number;
  lease: EntityCoreSchedulerLease | null;
  checkpointRef: string | null;
  checkpointDigest: string | null;
}

export interface EntityCoreSchedulerControlState {
  controlEpoch: number;
  paused: boolean;
  stopped: boolean;
}

export interface EntityCoreSchedulerRecoveryItem {
  taskId: string;
  status: EntityCoreSchedulerState;
  action: EntityCoreSchedulerRecoveryAction;
  reasonCode: EntityCoreSchedulerRecoveryAction;
  expectedSchedulerVersion: number;
  observedFencingToken: number;
  checkpointVersion: number;
  mustIncrementFencingToken: boolean;
  requiresFreshPermissionCheck: boolean;
  requiresInvocationReconciliation: boolean;
}

export interface EntityCoreSchedulerRecoveryPlan {
  schema: "entity-core.scheduler-recovery-assessment.v1";
  ownerScopeBound: true;
  assessedAt: string;
  controlEpoch: number;
  schedulerPaused: boolean;
  schedulerStopped: boolean;
  candidateCount: number;
  counts: Readonly<Record<EntityCoreSchedulerRecoveryAction, number>>;
  items: readonly EntityCoreSchedulerRecoveryItem[];
  mutationsPerformed: false;
}

export interface EntityCoreSchedulerRecoveryPlanInput {
  ownerId: string;
  now: string;
  controlState: EntityCoreSchedulerControlState;
  records: readonly EntityCoreSchedulerRecoveryCandidate[];
}

export type EntityCoreSchedulerObservationEventType =
  | "task_enqueued" | "task_claimed" | "task_started" | "task_checkpointed"
  | "task_requeued" | "task_completed" | "task_failed" | "task_blocked"
  | "task_cancelled" | "task_expired" | "lease_expired" | "stale_write_rejected"
  | "permission_denied" | "budget_exceeded" | "risk_review_passed"
  | "risk_review_failed" | "recovery_started" | "recovery_requeued"
  | "recovery_blocked" | "stop_requested" | "stop_acknowledged"
  | "queue_wait" | "checkpoint_write" | "recovery_duration"
  | "cancellation_latency" | "stop_latency" | "lease_duration" | "budget_usage";

export type EntityCoreSchedulerBudgetKind =
  | "wall_time_ms" | "tool_invocations" | "network_bytes" | "input_bytes"
  | "output_bytes" | "model_tokens" | "storage_bytes" | "cpu_ms"
  | "memory_bytes" | "concurrency_slots";

export interface EntityCoreSchedulerObservationEvent {
  schema: "entity-core.scheduler-observability.v1";
  eventId: string;
  occurredAt: string;
  eventType: EntityCoreSchedulerObservationEventType;
  durationMs?: number;
  budgetKind?: EntityCoreSchedulerBudgetKind;
  usedUnits?: number;
  limitUnits?: number;
  priority?: number;
  agentId?: "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence" | "evolution-agent";
  executionSurface?: "entity_core_web" | "agent_os_cloud" | "android_device" | "local_agent_os";
  result?: "requeued" | "blocked" | "deferred" | "restored" | "failed";
}

export interface EntityCoreSchedulerDurationStats {
  sampleCount: number;
  minMs: number | null;
  maxMs: number | null;
  meanMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
}

export interface EntityCoreSchedulerBudgetUtilization {
  sampleCount: number;
  meanPercent: number;
  maxPercent: number;
  overBudgetCount: number;
}

export interface EntityCoreSchedulerObservationSummary {
  schema: "entity-core.scheduler-observability.v1";
  eventCount: number;
  countsByType: Readonly<Record<EntityCoreSchedulerObservationEventType, number>>;
  durationStats: Readonly<Partial<Record<
    "queue_wait" | "checkpoint_write" | "recovery_duration"
    | "cancellation_latency" | "stop_latency" | "lease_duration",
    EntityCoreSchedulerDurationStats
  >>>;
  queueWaitByPriority: Readonly<Record<string, EntityCoreSchedulerDurationStats>>;
  budgetUtilizationByKind: Readonly<Partial<Record<
    EntityCoreSchedulerBudgetKind,
    EntityCoreSchedulerBudgetUtilization
  >>>;
  observationWindow: Readonly<{ startedAt: string | null; endedAt: string | null }>;
  privacy: "allowlisted_aggregate_only_no_owner_or_task_identifiers";
  durableTelemetryConfigured: false;
}

export declare const ENTITY_CORE_SCHEDULER_RECOVERY_SCHEMA:
  "entity-core.scheduler-recovery-assessment.v1";
export declare const ENTITY_CORE_SCHEDULER_OBSERVABILITY_SCHEMA:
  "entity-core.scheduler-observability.v1";
export declare const ENTITY_CORE_SCHEDULER_RECOVERY_ACTIONS:
  readonly EntityCoreSchedulerRecoveryAction[];
export declare const ENTITY_CORE_SCHEDULER_OBSERVATION_EVENT_TYPES:
  readonly EntityCoreSchedulerObservationEventType[];

export declare class EntityCoreSchedulerRecoveryError extends Error {
  code: string;
  constructor(code: string, message: string);
}

export declare function buildEntityCoreSchedulerRecoveryPlan(
  input: EntityCoreSchedulerRecoveryPlanInput,
): Readonly<EntityCoreSchedulerRecoveryPlan>;

export declare function summarizeEntityCoreSchedulerObservations(
  events: readonly EntityCoreSchedulerObservationEvent[],
): Readonly<EntityCoreSchedulerObservationSummary>;
