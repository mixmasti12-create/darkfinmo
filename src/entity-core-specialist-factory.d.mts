export type EntityCoreSpecialistRetirementReason = "completed" | "failed" | "cancelled" | "expired";

export interface EntityCoreSpecialistTemplate {
  templateId: string;
  templateVersion: number;
  displayName: string;
  specialty: string;
  skillIds: readonly string[];
  capabilityIds: readonly string[];
  permissionCeiling: readonly string[];
  dataBoundary: string;
  maxToolInvocations: number;
  maxWallTimeMs: number;
  maxOutputBytes: number;
  maxLifetimeMs: number;
  supervisorAgentId: "commander";
  requiredReviewerAgentId: "risk-auditor";
  executionBindingRequired: true;
  permissionGrantStatus: "not-granted";
}

export interface EntityCoreTaskBinding {
  taskId: string;
  traceId: string;
  executionRunId: string;
}

export interface EntityCoreTaskScopedSpecialist {
  schemaVersion: 1;
  specialistId: string;
  identityKind: "task-scoped-specialist";
  templateId: string;
  templateVersion: number;
  displayName: string;
  specialty: string;
  taskBinding: EntityCoreTaskBinding;
  objective: string;
  scope: string;
  skillIds: string[];
  capabilityIds: string[];
  permissionCeiling: string[];
  supervisorAgentId: "commander";
  requiredReviewerAgentId: "risk-auditor";
  resourceLimits: {
    maxToolInvocations: number;
    maxWallTimeMs: number;
    maxOutputBytes: number;
    maxLifetimeMs: number;
  };
  dataBoundary: string;
  memoryPolicy: {
    scope: "task-ephemeral";
    namespace: string;
    crossEmployeeAccess: false;
    persistAfterExpiry: false;
    shareWithCanonicalEmployees: false;
  };
  workspacePolicy: {
    scope: "task-ephemeral";
    namespace: string;
    crossEmployeeAccess: false;
    persistAfterExpiry: false;
    shareWithCanonicalEmployees: false;
  };
  permissionPolicy: {
    permissionGrantStatus: "not-granted";
    authorizeEveryToolInvocation: true;
    canGrantPermissions: false;
  };
  executionBinding: {
    status: "awaiting-host-runtime-binding";
    enabled: false;
    toolContractIds: [];
  };
  publicationPolicy: {
    requiredReviewerAgentId: "risk-auditor";
    reviewRequiredBeforePublication: true;
    selfApprovalAllowed: false;
  };
  delegationPolicy: {
    canSpawnSpecialists: false;
    canGrantPermissions: false;
    canExpandScope: false;
    canChangeObjective: false;
    maxDepth: 0;
  };
  lifecycle: {
    status: "created";
    createdAt: string;
    expiresAt: string;
    erasePrivateDataOnTaskTerminal: true;
  };
}

export interface EntityCoreSpecialistFactoryOptions {
  listRegisteredSkillIds: () => Promise<string[]> | string[];
  listRegisteredCapabilityIds: () => Promise<string[]> | string[];
  reserveSpecialist: (input: {
    specialist: EntityCoreTaskScopedSpecialist;
    taskId: string;
    traceId: string;
    maxActiveSpecialistsPerTask: number;
    atomicPerTaskLimitRequired: true;
  }) => Promise<{ accepted: true; persisted: true; activeCount: number } | { accepted: false; persisted: false; activeCount: number }>;
  retireSpecialist: (input: {
    specialistId: string;
    taskBinding: EntityCoreTaskBinding;
    reason: EntityCoreSpecialistRetirementReason;
    purgePrivateMemory: true;
    purgePrivateWorkspace: true;
    requirePurgeConfirmation: true;
  }) => Promise<{ retired: boolean; privateMemoryPurged: boolean; privateWorkspacePurged: boolean }>;
  now?: () => Date;
  makeId?: (prefix: "entity-specialist") => string;
}

export const ENTITY_CORE_SPECIALIST_FACTORY_LIMITS: Readonly<{
  maxActiveSpecialistsPerTask: 3;
  maxLifetimeMs: number;
  maxObjectiveChars: number;
  maxScopeChars: number;
}>;
export const ENTITY_CORE_SPECIALIST_TEMPLATE_IDS: readonly string[];
export function listEntityCoreSpecialistTemplates(): EntityCoreSpecialistTemplate[];
export function validateEntityCoreTaskScopedSpecialist(value: unknown): value is EntityCoreTaskScopedSpecialist;
export function createEntityCoreSpecialistFactory(options: EntityCoreSpecialistFactoryOptions): {
  listTemplates: typeof listEntityCoreSpecialistTemplates;
  create(input: {
    templateId: string;
    taskBinding: EntityCoreTaskBinding;
    objective: string;
    scope: string;
    skillIds?: string[];
    capabilityIds?: string[];
    limits?: Partial<EntityCoreTaskScopedSpecialist["resourceLimits"]>;
  }): Promise<EntityCoreTaskScopedSpecialist>;
  retire(input: { specialistId: string; reason: EntityCoreSpecialistRetirementReason }): Promise<{
    specialistId: string;
    retired: true;
    alreadyRetired: boolean;
    reason?: EntityCoreSpecialistRetirementReason;
  }>;
  getActiveCount(taskId: string): number;
};
