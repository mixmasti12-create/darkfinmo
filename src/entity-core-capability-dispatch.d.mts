import type {
  EntityCoreAgentId,
  UniversalEntityExecutionPlan,
  UniversalEntityExecutor,
  UniversalEntityExecutorInput,
} from "./entity-core-orchestrator.mjs";
import type { EntityCoreCapability } from "./entity-core-capabilities";
import type { SharedAgentToolContract } from "../shared/agent-tool-contract.mjs";

export interface EntityCoreCapabilityDispatchInput {
  route: string;
  capabilityId: string;
  /** Original user query used only for capability-specific planning. */
  query?: string;
  selectedAgentIds?: EntityCoreAgentId[];
}

export interface EntityCoreCapabilityTaskOutcome {
  status?: string;
  summary?: string | null;
  evidenceMemoryIds?: string[];
  sourceProvenanceStatus?: "passed";
  quantitativeReviewMaterial?: unknown;
  quantitativeSynthesis?: unknown;
  financeReportUxReview?: unknown;
}

export type EntityCoreCapabilityHandler = (
  input: UniversalEntityExecutorInput,
) => void | Promise<void>;

export interface EntityCoreCapabilityExecutorOptions {
  executorId: string;
  capabilityId: string;
  executeCapability: EntityCoreCapabilityHandler;
  readOutcome: (input: UniversalEntityExecutorInput) => EntityCoreCapabilityTaskOutcome | null | undefined | Promise<EntityCoreCapabilityTaskOutcome | null | undefined>;
}

export function isEntityCoreInstrumentResearchRequest(value: unknown): boolean;

export function getEntityCoreCapabilityExecutorId(capabilityId: string, route: string): string;

export function getEntityCoreToolContracts(
  capabilities: readonly EntityCoreCapability[],
  registeredExecutorIds: readonly string[],
): readonly SharedAgentToolContract[];

export function createEntityCoreCapabilityDispatchPlan(
  input: EntityCoreCapabilityDispatchInput,
  now?: Date,
): UniversalEntityExecutionPlan;

export interface EntityCoreFinanceNewsChildDispatchPlans {
  parentPlan: UniversalEntityExecutionPlan;
  dataScoutPlan: UniversalEntityExecutionPlan;
  riskAuditorPlan: UniversalEntityExecutionPlan;
  agentDispatchPlan: UniversalEntityExecutionPlan;
}

export function createEntityCoreFinanceNewsChildDispatchPlans(
  parentPlan: UniversalEntityExecutionPlan,
): EntityCoreFinanceNewsChildDispatchPlans | null;

export function createEntityCoreCapabilityExecutor(
  options: EntityCoreCapabilityExecutorOptions,
): UniversalEntityExecutor;

export function createEntityCoreCapabilityExecutors(options: {
  /** Fallback only for capabilities without an extracted dedicated implementation. */
  executeCapability: EntityCoreCapabilityHandler;
  /** Optional independent implementations, keyed by their registered executor ID. */
  handlers?: Record<string, EntityCoreCapabilityHandler>;
  readOutcome: (input: UniversalEntityExecutorInput) => EntityCoreCapabilityTaskOutcome | null | undefined | Promise<EntityCoreCapabilityTaskOutcome | null | undefined>;
}): Record<string, UniversalEntityExecutor>;
