import type { EntityState } from "./autonomous-entity-core";
import type {
  TaskHandoffEnvelope,
  EvidenceHandoffEnvelope,
  ModelInvocationEnvelope,
  ExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";

export interface EntityCoreHandoffProjectionInput {
  taskLimit?: number;
  evidenceLimit?: number;
  modelInvocationLimit?: number;
  executionReceiptLimit?: number;
}

export interface EntityCoreHandoffProjection {
  readonly projectionVersion: 1;
  readonly sourceRuntime: "entity-core";
  readonly sourceScope: "browser-local";
  readonly generatedAt: string;
  readonly readOnly: true;
  readonly tasks: readonly TaskHandoffEnvelope[];
  readonly evidence: readonly EvidenceHandoffEnvelope[];
  readonly modelInvocations: readonly ModelInvocationEnvelope[];
  readonly executionReceipts: readonly ExecutionReceiptEnvelope[];
  readonly skipped: Readonly<{
    tasks: readonly { sourceRef: string | null; reasonCode: string }[];
    evidence: readonly { sourceRef: string | null; reasonCode: string }[];
    modelInvocations: readonly { sourceRef: string | null; reasonCode: string }[];
    executionReceipts: readonly { sourceRef: string | null; reasonCode: string }[];
  }>;
  readonly summary: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly metadataCoverage: Readonly<Record<string, string>>;
}

export function createEntityCoreHandoffProjection(options: {
  loadState: () => Promise<EntityState | null>;
  listModelInvocations?: (input: { limit?: number }) => Promise<readonly import("./autonomous-entity-core").EntityModelInvocationRecord[]>;
  now?: () => Date | string | number;
}): Readonly<{
  project(input?: EntityCoreHandoffProjectionInput): Promise<EntityCoreHandoffProjection>;
}>;
