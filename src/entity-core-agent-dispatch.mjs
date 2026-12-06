import { ENTITY_CORE_AGENT_IDS, createEntityCoreAgentRuntime } from "./entity-core-agent-runtime.mjs";
import { createEntityCoreAgentStateAdapters } from "./entity-core-agent-state-adapters.mjs";

const AGENT_EXECUTOR_PREFIX = "entity-core-agent:";

function requireText(value, field, max = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new Error(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}

/**
 * Wraps the chat's already-authorized capability executors in the universal
 * per-agent runtime. The runtime gets role-scoped memory, checkpoints,
 * capability skill descriptors, and a lazy adapter for the user-loaded browser
 * model. Each planned role also receives a bounded workspace isolated by agent
 * and task, backed by the existing browser-local Entity Core state. It stores
 * concise step artifacts and evidence references, not filesystem paths or files.
 */
export function createEntityCoreAgentCapabilityExecutors(options = {}) {
  const plan = options.executionPlan;
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
    throw new Error("Agent dispatch requires an explicit capability execution plan.");
  }
  const capabilityId = requireText(plan.capabilityId, "Capability ID");
  if (!Array.isArray(plan.steps) || plan.steps.length < 1 || plan.steps.length > 12) {
    throw new Error("Agent dispatch plan must contain between one and twelve steps.");
  }
  const capabilityExecutors = options.capabilityExecutors;
  if (!capabilityExecutors || typeof capabilityExecutors !== "object" || Array.isArray(capabilityExecutors)) {
    throw new Error("Agent dispatch requires the registered capability executor map.");
  }
  if (typeof options.loadState !== "function" || typeof options.saveState !== "function") {
    throw new Error("Agent dispatch requires the shared Entity Core state adapters.");
  }
  if (typeof options.authorize !== "function") {
    throw new Error("Agent dispatch requires an explicit Core permission authorizer.");
  }

  const bindings = new Map();
  const executorOwners = new Map();
  for (const [index, step] of plan.steps.entries()) {
    if (!step || typeof step !== "object" || Array.isArray(step)) {
      throw new Error("Agent dispatch step " + (index + 1) + " is invalid.");
    }
    const stepId = requireText(step.stepId, "Step ID", 100);
    const agentId = requireText(step.agentId, "Agent ID", 80);
    const executorId = requireText(step.executorId, "Capability executor ID", 120);
    if (!ENTITY_CORE_AGENT_IDS.includes(agentId)) {
      throw new Error("Agent dispatch references an unknown specialist role: " + agentId + ".");
    }
    if (bindings.has(stepId)) throw new Error("Agent dispatch contains a duplicate step ID: " + stepId + ".");
    if (typeof capabilityExecutors[executorId] !== "function") {
      throw new Error("No registered capability executor is available for " + executorId + ".");
    }
    const previousOwner = executorOwners.get(executorId);
    if (previousOwner && previousOwner !== agentId) {
      throw new Error("A capability executor cannot be assigned to multiple specialist identities.");
    }
    executorOwners.set(executorId, agentId);
    bindings.set(stepId, Object.freeze({ stepId, agentId, executorId }));
  }

  const stateAdapters = createEntityCoreAgentStateAdapters({
    loadState: options.loadState,
    saveState: options.saveState,
    ...(typeof options.now === "function" ? { now: options.now } : {}),
  });

  const activeAgentIds = [...new Set([...bindings.values()].map((binding) => binding.agentId))];
  const handlers = Object.fromEntries(activeAgentIds.map((agentId) => [agentId, async (input = {}) => {
    const binding = bindings.get(input.step?.stepId);
    const requestedExecutorId = input.context?.entityCoreCapabilityExecutorId;
    if (!binding
      || binding.agentId !== agentId
      || input.task?.capabilityId !== capabilityId
      || input.step?.agentId !== agentId
      || input.step?.executorId !== AGENT_EXECUTOR_PREFIX + agentId
      || requestedExecutorId !== binding.executorId) {
      throw new Error("Agent runtime refused a capability step outside its immutable dispatch binding.");
    }

    const capabilityExecutor = capabilityExecutors[binding.executorId];
    const context = input.context ?? {};
    const {
      entityCoreCapabilityExecutorId: _internalBinding,
      ...userContext
    } = context;
    const task = input.task;
    const step = input.step;
    const priorOutputs = Array.isArray(input.priorOutputs) ? input.priorOutputs : [];
    const invocation = await stateAdapters.toolInvocations.start({
      agentId,
      taskId: task.taskId,
      traceId: task.traceId,
      executionRunId: task.executionRunId,
      stepId: binding.stepId,
      toolId: binding.executorId,
      executorId: AGENT_EXECUTOR_PREFIX + agentId,
      permissionKeys: Array.isArray(input.identity?.permissions) ? [...input.identity.permissions] : [],
      attempt: Number.isInteger(step.attempt) && step.attempt > 0 ? step.attempt : 1,
      payload: {
        task,
        step: { ...step, agentId, executorId: binding.executorId },
        context: userContext,
        priorOutputs,
      },
    });
    try {
      const output = await capabilityExecutor({
        task,
        step: { ...step, agentId, executorId: binding.executorId },
        context: {
          ...userContext,
          entityAgent: {
            agentId,
            identity: input.identity,
            privateMemory: input.privateMemory,
            resumeCheckpoint: input.resumeCheckpoint,
            resumeCheckpointRef: input.resumeCheckpointRef ?? null,
            skills: input.skills,
            workspace: input.workspace,
            modelCentre: input.modelCentre,
          },
        },
        priorOutputs,
      });
      if (!output || typeof output !== "object" || Array.isArray(output)) {
        throw new Error("Entity Core capability executor returned no structured result.");
      }
      await stateAdapters.toolInvocations.finish({
        invocationId: invocation.invocationId,
        agentId,
        taskId: task.taskId,
        traceId: task.traceId,
        executionRunId: task.executionRunId,
        status: "succeeded",
        output,
      });
      return {
        ...output,
        agentToolInvocationRef: {
          runtime: "entity-core",
          kind: "tool-invocation",
          id: invocation.invocationId,
        },
      };
    } catch (error) {
      try {
        await stateAdapters.toolInvocations.finish({
          invocationId: invocation.invocationId,
          agentId,
          taskId: task.taskId,
          traceId: task.traceId,
          executionRunId: task.executionRunId,
          status: "failed",
          errorCode: "capability_executor_failed",
        });
      } catch {
        // Preserve the capability failure; an unfinished source record remains visibly incomplete.
      }
      throw error;
    }
  }]));

  const runtime = createEntityCoreAgentRuntime({
    handlers,
    memory: stateAdapters.memory,
    checkpoints: stateAdapters.checkpoints,
    workspaces: stateAdapters.workspaces,
    authorize: options.authorize,
    ...(typeof options.loadSkills === "function" ? { loadSkills: options.loadSkills } : {}),
    ...(options.modelCentre !== undefined ? { modelCentre: options.modelCentre } : {}),
    ...(typeof options.getAgentStatus === "function" ? { getAgentStatus: options.getAgentStatus } : {}),
    ...(typeof options.now === "function" ? { now: options.now } : {}),
  });
  const roleExecutors = runtime.getExecutors();
  const executors = {};

  for (const binding of bindings.values()) {
    if (executors[binding.executorId]) continue;
    executors[binding.executorId] = async (input = {}) => {
      const requested = bindings.get(input.step?.stepId);
      if (!requested
        || requested.agentId !== binding.agentId
        || requested.executorId !== binding.executorId
        || input.task?.capabilityId !== capabilityId
        || input.step?.agentId !== binding.agentId
        || input.step?.executorId !== binding.executorId) {
        throw new Error("Capability dispatch refused a task step outside its planned specialist binding.");
      }
      const roleExecutor = roleExecutors[AGENT_EXECUTOR_PREFIX + binding.agentId];
      if (typeof roleExecutor !== "function") {
        throw new Error("The planned specialist role has no active universal agent executor.");
      }
      return roleExecutor({
        ...input,
        step: { ...input.step, executorId: AGENT_EXECUTOR_PREFIX + binding.agentId },
        context: {
          ...(input.context ?? {}),
          entityCoreCapabilityExecutorId: binding.executorId,
        },
      });
    };
  }

  return Object.freeze({
    executors: Object.freeze(executors),
    runtime,
    getAgentIds: () => [...activeAgentIds],
    getExecutorIds: () => Object.keys(executors).sort(),
  });
}
