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
  warning?: string | null;
  analysis?: string | null;
  evidenceMemoryIds?: string[];
  /** Bounded metadata-only source manifest preserved in the Data Scout tool receipt. */
  sources?: unknown[];
  acceptedSources?: unknown[];
  dataScoutSynthesis?: unknown;
  quantitativeReviewMaterial?: Record<string, unknown> | null;
  modelInvocation?: { invocationId: string; outputHash: string };
  audit?: unknown;
  financeNewsChildReceipt?: unknown;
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

export function normalizeEntityCoreCapabilityOutput(
  outcome: EntityCoreCapabilityTaskOutcome | null | undefined,
  executorId: string,
): Record<string, unknown>;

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
