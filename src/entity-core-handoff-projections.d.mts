import type { EntityState } from "./autonomous-entity-core";
import type {
  TaskHandoffEnvelope,
  EvidenceHandoffEnvelope,
  ModelInvocationEnvelope,
} from "../shared/agent-handoff-contract.mjs";

export interface EntityCoreHandoffProjectionInput {
  taskLimit?: number;
  evidenceLimit?: number;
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
  readonly skipped: Readonly<{
    tasks: readonly { sourceRef: string | null; reasonCode: string }[];
    evidence: readonly { sourceRef: string | null; reasonCode: string }[];
  }>;
  readonly summary: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly metadataCoverage: Readonly<Record<string, string>>;
}

export function createEntityCoreHandoffProjection(options: {
  loadState: () => Promise<EntityState | null>;
  now?: () => Date | string | number;
}): Readonly<{
  project(input?: EntityCoreHandoffProjectionInput): Promise<EntityCoreHandoffProjection>;
}>;
