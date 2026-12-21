import type { EntityCoreTaskScopedSpecialist } from "./entity-core-specialist-factory.mjs";
import type {
  UniversalEntityTask,
  UniversalEntityExecutionStep,
  UniversalEntityOrchestrator,
  UniversalEntityExecutor,
  UniversalEntityExecutorInput,
} from "./entity-core-orchestrator.mjs";

export interface EntityCoreSpecialistRuntimeToolContract {
  runtime: "entity-core";
  contractId: string;
  toolId: string;
  capabilityId: string;
  permissionKeys: string[];
  registrationStatus: "enabled" | "session-only" | "registered" | "disabled" | "unavailable";
  executable: boolean;
  inputContractId: string;
  outputContractId: string;
  executorId: string;
  dataBoundary: string;
}

export interface EntityCoreSpecialistRuntimeBindingReceipt {
  persisted: true;
  bindingId: string;
  accountId: string;
  specialistId: string;
  taskId: string;
  traceId: string;
  executionRunId: string;
  toolContractIds: string[];
  validUntil: string;
}

export interface EntityCoreSpecialistPrivateStoreReceipt {
  persisted: true;
  accountId: string;
  specialistId: string;
  taskId: string;
  traceId: string;
  executionRunId: string;
  namespace: string;
}

export interface EntityCoreSpecialistPrivatePurgeReceipt {
  purged: true;
  accountId: string;
  specialistId: string;
  taskId: string;
  traceId: string;
  executionRunId: string;
  namespace: string;
}

export interface EntityCoreSpecialistRuntimeBridgeOptions {
  getAuthenticatedAccountId(): Promise<string> | string;
  tools: {
    listContracts(input: {
      accountId: string;
      specialistId: string;
      capabilityIds: string[];
    }): Promise<EntityCoreSpecialistRuntimeToolContract[]>;
    invoke(input: Record<string, unknown> & { signal: AbortSignal }): Promise<Record<string, unknown>>;
  };
  authorizeToolInvocation(input: {
    accountId: string;
    operation: "specialist.tool.invoke";
    specialistId: string;
    bindingId: string;
    taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
    permissionKeys: string[];
    toolContractId: string;
    task: UniversalEntityTask;
    step: UniversalEntityExecutionStep;
    context: Record<string, unknown>;
  }): Promise<boolean> | boolean;
  plan(input: {
    specialist: EntityCoreTaskScopedSpecialist;
    task: UniversalEntityTask;
    step: UniversalEntityExecutionStep;
    priorOutputs: UniversalEntityExecutorInput["priorOutputs"];
    privateMemory: Array<Record<string, unknown>>;
    workspace: Record<string, unknown>;
    tools: EntityCoreSpecialistRuntimeToolContract[];
    signal: AbortSignal;
  }): Promise<{ summary: string; toolCalls: Array<{ toolContractId: string; input: Record<string, unknown> }> }>;
  synthesize(input: {
    specialist: EntityCoreTaskScopedSpecialist;
    task: UniversalEntityTask;
    step: UniversalEntityExecutionStep;
    plan: { summary: string; toolCalls: Array<{ toolContractId: string; input: Record<string, unknown> }> };
    toolResults: Array<{ toolContractId: string; invocationReceiptId: string; output: Record<string, unknown> }>;
    privateMemory: Array<Record<string, unknown>>;
    workspace: Record<string, unknown>;
    signal: AbortSignal;
  }): Promise<{
    summary: string;
    result: Record<string, unknown>;
    memoryEntries?: Array<Record<string, unknown>>;
    workspaceEntries?: Array<Record<string, unknown>>;
  }>;
  specialists: {
    load(input: { accountId: string; specialistId: string }): Promise<EntityCoreTaskScopedSpecialist>;
    listActive(input: { accountId: string; taskId?: string }): Promise<EntityCoreTaskScopedSpecialist[]>;
    persistBinding(input: {
      accountId: string;
      specialistId: string;
      taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
      toolContractIds: string[];
      validUntil: string;
      requirePerInvocationAuthorization: true;
      requireIndependentRiskReview: true;
      requireTaskEphemeralMemory: true;
      requireTaskEphemeralWorkspace: true;
    }): Promise<EntityCoreSpecialistRuntimeBindingReceipt>;
    reserveToolInvocation(input: {
      accountId: string;
      specialistId: string;
      bindingId: string;
      taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
      toolContractId: string;
      maxToolInvocations: number;
    }): Promise<{
      accepted: boolean;
      persisted: boolean;
      accountId: string;
      specialistId: string;
      bindingId: string;
      invocationCount: number;
    }>;
    recordToolInvocation(input: Record<string, unknown>): Promise<{
      persisted: boolean;
      accountId: string;
      specialistId: string;
      bindingId: string;
      taskId: string;
      traceId: string;
      executionRunId: string;
      toolContractId: string;
      receiptId: string;
      invocationCount: number;
    }>;
    disableBinding(input: {
      accountId: string;
      specialistId: string;
      taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
      requireFutureInvocationRevocation: true;
      requireNoInFlightExecutions: true;
    }): Promise<{
      disabled: boolean;
      noInFlightExecutions: boolean;
      accountId: string;
      specialistId: string;
      taskId: string;
      traceId: string;
      executionRunId: string;
    }>;
    retire(input: {
      accountId: string;
      specialistId: string;
      taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
      reason: "completed" | "failed" | "cancelled" | "expired";
      disableRuntimeBinding: true;
      purgePrivateMemory: true;
      purgePrivateWorkspace: true;
      requirePurgeConfirmation: true;
    }): Promise<{
      retired: boolean;
      bindingDisabled: boolean;
      privateMemoryPurged: boolean;
      privateWorkspacePurged: boolean;
      accountId: string;
      specialistId: string;
      taskId: string;
      traceId: string;
      executionRunId: string;
    }>;
    /**
     * Delete-only local recovery after the original owner session has changed.
     * The adapter must verify an exact terminal task and execution session.
     */
    retireAfterOwnerSwitch(input: {
      accountId: string;
      taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
      executionSessionId: string;
      reason: "completed" | "failed" | "cancelled";
      requireTerminalTask: true;
      requireDifferentAuthenticatedAccount: true;
      requireLocalOnlyCleanup: true;
    }): Promise<{
      retired: true;
      bindingDisabled: true;
      privateMemoryPurged: true;
      privateWorkspacePurged: true;
      accountId: string;
      taskId: string;
      traceId: string;
      executionRunId: string;
      executionSessionId: string;
      specialistIds: string[];
      interruptedReservationCount: number;
    }>;
  };
  memory: {
    read(input: {
      accountId: string;
      specialistId: string;
      taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
      namespace: string;
      limit: number;
    }): Promise<Array<Record<string, unknown>>>;
    append(input: Record<string, unknown>): Promise<EntityCoreSpecialistPrivateStoreReceipt>;
    purge(input: Record<string, unknown>): Promise<EntityCoreSpecialistPrivatePurgeReceipt>;
  };
  workspaces: {
    load(input: {
      accountId: string;
      specialistId: string;
      taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
      namespace: string;
    }): Promise<Record<string, unknown>>;
    append(input: Record<string, unknown>): Promise<EntityCoreSpecialistPrivateStoreReceipt>;
    purge(input: Record<string, unknown>): Promise<EntityCoreSpecialistPrivatePurgeReceipt>;
  };
  riskReview(input: {
    accountId: string;
    reviewerAgentId: "risk-auditor";
    specialistId: string;
    bindingId: string;
    taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
    task: UniversalEntityTask;
    step: UniversalEntityExecutionStep;
    specialist: EntityCoreTaskScopedSpecialist;
    plan: { summary: string; toolCalls: Array<{ toolContractId: string; input: Record<string, unknown> }> };
    toolResults: Array<{ toolContractId: string; invocationReceiptId: string; output: Record<string, unknown> }>;
    toolInvocationReceiptIds: string[];
    deliverable: { summary: string; result: Record<string, unknown> };
    deliverableHash: string;
  }): Promise<{
    persisted: true;
    reviewerAgentId: "risk-auditor";
    passed: boolean;
    status: "passed" | "failed";
    accountId: string;
    taskId: string;
    traceId: string;
    executionRunId: string;
    specialistId: string;
    bindingId: string;
    deliverableHash: string;
    reviewOutputHash: string;
    toolInvocationReceiptIds: string[];
    receiptId: string;
  }>;
  now?: () => Date;
}

export const ENTITY_CORE_SPECIALIST_EXECUTOR_PREFIX: "entity-core-specialist:";

export function createEntityCoreSpecialistRuntimeBridge(
  options: EntityCoreSpecialistRuntimeBridgeOptions,
): {
  register(specialistOrId: EntityCoreTaskScopedSpecialist | string): Promise<{
    specialistId: string;
    executorId: string;
    bindingId: string;
    toolContractIds: string[];
    validUntil: string;
    executor: UniversalEntityExecutor;
  }>;
  registerWithOrchestrator(
    orchestrator: Pick<UniversalEntityOrchestrator, "registerExecutor" | "unregisterExecutor" | "getExecutorIds">,
    specialistOrId: EntityCoreTaskScopedSpecialist | string,
  ): Promise<{
    specialistId: string;
    executorId: string;
    bindingId: string;
    toolContractIds: string[];
    validUntil: string;
    registeredWithOrchestrator: true;
    executor: UniversalEntityExecutor;
  }>;
  retire(specialistId: string, reason: "completed" | "failed" | "cancelled" | "expired"): Promise<{
    specialistId: string;
    retired: true;
    reason: string;
  }>;
  retireForTask(taskId: string, reason: "completed" | "failed" | "cancelled"): Promise<Array<{ specialistId: string; retired: true; reason: string }>>;
  retireForTaskAfterOwnerSwitch(input: {
    accountId: string;
    taskBinding: EntityCoreTaskScopedSpecialist["taskBinding"];
    executionSessionId: string;
    reason: "completed" | "failed" | "cancelled";
  }): Promise<{
    retired: true;
    bindingDisabled: true;
    privateMemoryPurged: true;
    privateWorkspacePurged: true;
    accountId: string;
    taskId: string;
    traceId: string;
    executionRunId: string;
    executionSessionId: string;
    specialistIds: string[];
    interruptedReservationCount: number;
  }>;
  retireExpired(): Promise<Array<{ specialistId: string; retired: true; reason: string }>>;
  getExecutors(): Record<string, UniversalEntityExecutor>;
  getExecutorIds(): string[];
};
