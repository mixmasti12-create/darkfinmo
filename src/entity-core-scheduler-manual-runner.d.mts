import type {
  EntityCoreScheduledWorkRecord,
} from "./entity-core-scheduler-simulator.mjs";
import type {
  EntityCoreSchedulerDurableAdapter,
  EntityCoreSchedulerRiskReviewTaskAttestation,
  EntityCoreSchedulerRiskReviewTaskReference,
} from "./entity-core-scheduler-durable-adapter-contract.mjs";
import type {
  EntityCoreSchedulerRiskReviewPayload,
} from "./entity-core-scheduler-risk-review-payload.mjs";
import type {
  EntityCoreSchedulerWorkerIdentityVerifier,
} from "./entity-core-scheduler-worker-identity.mjs";

export declare class EntityCoreSchedulerManualRunnerError extends Error {
  code: string;
  constructor(code: string, message: string);
}

export interface EntityCoreSchedulerManualPermissionDecision {
  allowed: true;
  ownerId: string;
  taskId: string;
  purpose: "read_task_payload" | "execute_task";
  decisionId: string;
  evidenceRef: string;
  checkedAt: string;
  grantedPermissions: readonly string[];
  grantedTools: readonly string[];
}

export interface EntityCoreSchedulerManualExecutionUsage {
  toolInvocations: number;
  networkBytes: number;
  inputBytes: number;
  outputBytes: number;
  modelTokens: number;
}

export interface EntityCoreSchedulerManualExecutionResult {
  deliverableDigest: string;
  evidenceRefs: readonly string[];
  usage: EntityCoreSchedulerManualExecutionUsage;
  riskReviewAttestation?: EntityCoreSchedulerRiskReviewTaskAttestation;
}

export interface EntityCoreSchedulerManualRunnerAuthority {
  decisionId: string;
  evidenceRef: string;
  checkedAt: string;
  grantedPermissions: readonly string[];
  grantedTools: readonly string[];
}

export interface EntityCoreSchedulerManualRunnerInput {
  adapter: EntityCoreSchedulerDurableAdapter;
  /** Signed, short-lived credential issued by the server-owned worker identity authority. */
  workerCredential: string;
  leaseDurationMs?: number;
  now: () => string;
  monotonicNow?: () => number;
  authorize: (request: {
    ownerId: string;
    taskId: string;
    purpose: "read_task_payload" | "execute_task";
    agentId: string;
    capabilityIds: readonly string[];
    permissionCeiling: readonly string[];
    toolAllowlist: readonly string[];
    executionSurface: string;
    privacyClass: string;
    signal: AbortSignal;
  }) => Promise<EntityCoreSchedulerManualPermissionDecision | { allowed: false }>;
  loadPayload: (request: {
    ownerId: string;
    taskId: string;
    payloadDigest: string;
    signal: AbortSignal;
  }) => Promise<{ payload: unknown; payloadDigest: string }>;
  execute: (request: {
    record: Readonly<EntityCoreScheduledWorkRecord>;
    payload: unknown;
    authority: EntityCoreSchedulerManualRunnerAuthority;
    budget: EntityCoreScheduledWorkRecord["budget"];
    signal: AbortSignal;
  }) => Promise<EntityCoreSchedulerManualExecutionResult>;
  riskReview?: (request: {
    ownerId: string;
    taskId: string;
    rootTaskId: string;
    parentTaskId: string | null;
    conversationId: string | null;
    traceId: string;
    agentId: string;
    capabilityIds: readonly string[];
    executionSurface: string;
    privacyClass: string;
    reviewerAgentId: "risk-auditor";
    deliverableDigest: string;
    evidenceRefs: readonly string[];
    reviewPayload: Readonly<EntityCoreSchedulerRiskReviewPayload>;
    reviewPayloadDigest: string;
    signal: AbortSignal;
  }) => Promise<EntityCoreSchedulerRiskReviewTaskReference>;
}

export type EntityCoreSchedulerManualRunnerResult =
  | {
      status: "idle";
      reason: "scheduler_paused" | "scheduler_stopped" | "no_eligible_task";
      controlEpoch: number;
    }
  | {
      status: "completed";
      taskId: string;
      record: Readonly<EntityCoreScheduledWorkRecord>;
      usage: EntityCoreSchedulerManualExecutionUsage & { wallTimeMs: number };
    }
  | {
      status: "blocked" | "failed" | "conflict";
      taskId: string;
      reasonCode: string;
      record?: Readonly<EntityCoreScheduledWorkRecord>;
    };

export interface EntityCoreSchedulerManualRunnerOptions {
  /** Constructed at trusted server startup from the server-owned identity registry and one-use replay store. */
  workerIdentityVerifier: EntityCoreSchedulerWorkerIdentityVerifier;
}

export declare function createEntityCoreSchedulerManualRunner(
  options: EntityCoreSchedulerManualRunnerOptions,
): (input: EntityCoreSchedulerManualRunnerInput) => Promise<EntityCoreSchedulerManualRunnerResult>;
