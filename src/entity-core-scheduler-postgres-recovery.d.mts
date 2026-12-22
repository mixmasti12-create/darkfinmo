import type {
  EntityCoreSchedulerDurableAdapter,
} from "./entity-core-scheduler-durable-adapter-contract.mjs";
import type {
  EntityCoreSchedulerRecoveryPlan,
} from "./entity-core-scheduler-recovery-observability.mjs";

export interface EntityCorePostgresSchedulerRecoveryAssessmentOptions {
  adapter: EntityCoreSchedulerDurableAdapter;
  ownerId: string;
  now: string;
  limit?: number;
  afterTaskId?: string | null;
}

/**
 * Assess the authenticated owner's bounded PostgreSQL recovery candidate page.
 * Uses a SERIALIZABLE READ ONLY transaction and exposes no mutation methods.
 */
export declare function assessEntityCorePostgresSchedulerRecovery(
  options: EntityCorePostgresSchedulerRecoveryAssessmentOptions,
): Promise<Readonly<EntityCoreSchedulerRecoveryPlan>>;
