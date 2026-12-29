/**
 * Universal Entity Core agent adapters.
 *
 * This layer is deliberately separate from the Finance-only persistent Agent OS.
 * It provides role-scoped executors for the universal task orchestrator while
 * delegating persistence, permissions, skills, workspaces and model access to
 * explicit host adapters. It has no implicit tool access or permissive fallback.
 */

export const ENTITY_CORE_AGENT_IDS = Object.freeze([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);

const PROFILE_ROWS = [
  {
    agentId: "commander",
    displayName: "Commander",
    role: "coordination-and-synthesis",
    objective: "Coordinate task execution, resolve dependencies and synthesize verified specialist outputs.",
    permissions: ["entity.task.coordinate", "entity.task.synthesize", "entity.workspace.read", "entity.workspace.write"],
    autonomy: "Coordinates only through registered task executors; does not bypass permission gates.",
  },
  {
    agentId: "data-scout",
    displayName: "Data Scout",
    role: "research-and-evidence",
    objective: "Find, retrieve and organize relevant public or user-supplied evidence with provenance and timestamps.",
    permissions: ["entity.research.read", "entity.document.read", "entity.evidence.record", "entity.workspace.read", "entity.workspace.write"],
    autonomy: "Uses only explicitly registered research and document adapters.",
  },
  {
    agentId: "quant-strategist",
    displayName: "Quant Strategist",
    role: "quantitative-analysis",
    objective: "Produce reproducible calculations, statistical analysis and clearly labelled scenarios from supplied evidence.",
    permissions: ["entity.analysis.calculate", "entity.scenario.model", "entity.workspace.read", "entity.workspace.write"],
    autonomy: "Separates deterministic calculations from uncertain forecasts; cannot execute trades.",
  },
  {
    agentId: "risk-auditor",
    displayName: "Risk Auditor",
    role: "independent-verification",
    objective: "Independently verify evidence, calculations, assumptions, uncertainty and policy boundaries.",
    permissions: ["entity.evidence.review", "entity.risk.veto", "entity.workspace.read", "entity.workspace.write"],
    autonomy: "May block unsupported work; cannot silently override another agent or a human decision.",
  },
  {
    agentId: "ux-intelligence",
    displayName: "UX Intelligence",
    role: "experience-and-communication-review",
    objective: "Review usability, accessibility, clarity and user-facing communication against supplied evidence.",
    permissions: ["entity.experience.review", "entity.workspace.read", "entity.workspace.write"],
    autonomy: "Reviews supplied product and experience evidence; does not modify production interfaces.",
  },
  {
    agentId: "evolution-agent",
    displayName: "Evolution Agent",
    role: "bounded-meta-improvement",
    objective: "Identify recurring failures and propose measurable, reversible improvements for human review.",
    permissions: ["entity.improvement.propose", "entity.agent.evaluate", "entity.workspace.read", "entity.workspace.write"],
    autonomy: "Advisory only; cannot modify its own code, change permissions, deploy or alter model weights.",
  },
];

export const ENTITY_CORE_AGENT_PROFILES = Object.freeze(Object.fromEntries(
  PROFILE_ROWS.map((profile) => [profile.agentId, Object.freeze({
    ...profile,
    permissions: Object.freeze([...profile.permissions]),
  })]),
));

const MAX_MEMORY_ITEMS = 16;
const MAX_MEMORY_ENTRY_CHARS = 1_200;
const MAX_SKILLS = 20;
const MAX_OUTPUT_BYTES = 32_000;
const MAX_CHECKPOINT_BYTES = 40_000;

function cleanText(value, field, max = 2_000) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!cleaned || cleaned.length > max) {
    throw new Error(field + " must contain 1 to " + max + " characters.");
  }
  return cleaned;
}

function cloneJson(value, field, maxBytes) {
  let encoded;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw new Error(field + " must be serialisable JSON.");
  }
  if (typeof encoded !== "string" || new TextEncoder().encode(encoded).length > maxBytes) {
    throw new Error(field + " exceeds the runtime size limit.");
  }
  try {
    return JSON.parse(encoded);
  } catch {
    throw new Error(field + " must be valid JSON.");
  }
}

function cloneJsonObject(value, field, maxBytes) {
  const result = cloneJson(value, field, maxBytes);
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error(field + " must be a structured object.");
  }
  return result;
}

/**
 * Keep the handler-facing task envelope bounded without duplicating completed
 * step outputs. Those outputs are supplied separately through priorOutputs,
 * which has its own explicit size limit. The canonical task and authorization
 * checks continue to use the full source-owned task.
 */
function createAgentTaskEnvelope(task) {
  const steps = Array.isArray(task.steps)
    ? task.steps.map((step) => {
        if (!step || typeof step !== "object" || Array.isArray(step)) return step;
        return { ...step, output: null };
      })
    : task.steps;
  return cloneJsonObject({
    ...task,
    ...(Array.isArray(task.steps) ? { steps } : {}),
  }, "Agent task", 12_000);
}

function requireAgentId(value) {
  if (typeof value !== "string" || !ENTITY_CORE_AGENT_IDS.includes(value)) {
    throw new Error("Unknown Entity Core agent identity.");
  }
  return value;
}

function normalizeMemoryEntry(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Agent memory entries must be structured objects.");
  }
  const entry = {
    title: cleanText(value.title, "Memory title", 160),
    content: cleanText(value.content, "Memory content", MAX_MEMORY_ENTRY_CHARS),
    source: cleanText(value.source ?? "agent-reflection", "Memory source", 120),
    evidenceRefs: Array.isArray(value.evidenceRefs)
      ? value.evidenceRefs.length > 20
        ? (() => { throw new Error("Memory entries may reference no more than twenty evidence records."); })()
        : [...new Set(value.evidenceRefs.map((item) => cleanText(item, "Memory evidence reference", 180)))]
      : [],
  };
  return entry;
}

function normalizeMemoryItems(value, limit) {
  if (!Array.isArray(value) || value.length > limit) {
    throw new Error("Private memory adapter returned an invalid number of records.");
  }
  return value.map((item, index) => cloneJsonObject(item, "Private memory record " + (index + 1), 4_000));
}

function normalizeWorkspaceArtifact(value, index) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Agent workspace artifact " + (index + 1) + " must be a structured object.");
  }
  const title = cleanText(value.title, "Workspace artifact title", 120);
  const content = cleanText(value.content, "Workspace artifact content", 800);
  const rawRefs = value.evidenceRefs === undefined ? [] : value.evidenceRefs;
  if (!Array.isArray(rawRefs) || rawRefs.length > 6) {
    throw new Error("Workspace artifacts may reference no more than six evidence records.");
  }
  const evidenceRefs = [...new Set(rawRefs.map((item) => cleanText(item, "Workspace evidence reference", 180)))];
  return { title, content, evidenceRefs };
}

function normalizeSkills(value) {
  if (!Array.isArray(value) || value.length > MAX_SKILLS) {
    throw new Error("Agent skills adapter returned an invalid skill list.");
  }
  return value.map((item, index) => cloneJsonObject(item, "Agent skill " + (index + 1), 4_000));
}

function createAgentScopedModelCentre(modelCentre, { agentId, task, step, context, authorizeModelInvocation }) {
  if (!modelCentre || typeof modelCentre !== "object"
    || typeof modelCentre.generate !== "function") return modelCentre ?? null;

  const selectedProviderId = typeof modelCentre.defaultProviderId === "string"
    && modelCentre.defaultProviderId.trim() ? modelCentre.defaultProviderId.trim() : null;
  const fixedIdentity = {
    system: "entity-core",
    sourceRuntime: "entity-core",
    agentId,
    sourceTaskId: cleanText(task.taskId, "Model invocation task ID", 120),
    sourceStepId: cleanText(step.stepId, "Model invocation step ID", 100),
    ...(typeof context?.entityCoreCanonicalAccountId === "string" && context.entityCoreCanonicalAccountId.trim()
      ? { sourceAccountId: cleanText(context.entityCoreCanonicalAccountId, "Model invocation account ID", 80) }
      : {}),
  };

  async function assertModelInvocationAuthorized() {
    if (typeof authorizeModelInvocation !== "function"
      || await authorizeModelInvocation() !== true) {
      throw new Error("The Core permission check denied " + agentId + " Model Centre inference.");
    }
  }

  function bindInvocationOptions(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new TypeError("Agent Model Centre options must be an object.");
    }
    const executionRunId = task.executionRunId;
    if (typeof executionRunId !== "string" || !executionRunId.trim()) {
      throw new Error("Agent model inference requires an execution-run identity for auditable provenance.");
    }
    const expected = {
      ...fixedIdentity,
      sourceExecutionRunId: cleanText(executionRunId, "Model invocation execution-run ID", 180),
    };
    if (input.sourceAccountId !== undefined
      && input.sourceAccountId !== expected.sourceAccountId) {
      throw new Error("Agent model invocation account identity must come from the authenticated task context.");
    }
    for (const [key, value] of Object.entries(expected)) {
      if (input[key] !== undefined && input[key] !== null && input[key] !== value) {
        throw new Error("Agent model invocation cannot override its immutable " + key + " binding.");
      }
    }
    if (selectedProviderId && input.providerId !== undefined && input.providerId !== selectedProviderId) {
      throw new Error("Agent model invocation cannot override the explicitly selected Model Centre provider.");
    }
    return {
      ...input,
      ...expected,
      ...(selectedProviderId ? { providerId: selectedProviderId } : {}),
    };
  }

  const scoped = {
    ...(selectedProviderId ? { defaultProviderId: selectedProviderId } : {}),
    ...(typeof modelCentre.getStatus === "function"
      ? {
          getStatus: () => selectedProviderId && typeof modelCentre.getProviderStatus === "function"
            ? modelCentre.getProviderStatus(selectedProviderId)
            : modelCentre.getStatus(),
        }
      : {}),
    generate: async (messages, inputOptions = {}) => {
      const boundOptions = bindInvocationOptions(inputOptions);
      await assertModelInvocationAuthorized();
      return modelCentre.generate(messages, boundOptions);
    },
    ...(typeof modelCentre.generateStreaming === "function"
      ? {
          generateStreaming: async (messages, inputOptions = {}, onPartialText) => {
            const boundOptions = bindInvocationOptions(inputOptions);
            await assertModelInvocationAuthorized();
            return modelCentre.generateStreaming(messages, boundOptions, onPartialText);
          },
        }
      : {}),
  };
  return Object.freeze(scoped);
}

export function createEntityCoreAgentRuntime(options = {}) {
  const handlers = new Map(Object.entries(options.handlers ?? {}));
  for (const [agentId, handler] of handlers) {
    requireAgentId(agentId);
    if (typeof handler !== "function") {
      throw new Error("Agent handler for " + agentId + " must be a function.");
    }
  }

  if (!options.memory || typeof options.memory.read !== "function" || typeof options.memory.append !== "function") {
    throw new Error("Universal Agent Runtime requires isolated private-memory read and append adapters.");
  }
  if (!options.checkpoints || typeof options.checkpoints.load !== "function" || typeof options.checkpoints.save !== "function") {
    throw new Error("Universal Agent Runtime requires checkpoint load and save adapters.");
  }
  if (typeof options.authorize !== "function") {
    throw new Error("Universal Agent Runtime requires an explicit permission authorizer.");
  }

  const now = options.now ?? (() => new Date());
  const maxMemoryItems = Number.isInteger(options.maxMemoryItems)
    ? Math.max(1, Math.min(MAX_MEMORY_ITEMS, options.maxMemoryItems))
    : 6;
  const getAgentStatus = options.getAgentStatus ?? (() => "active");
  const loadSkills = options.loadSkills ?? (async () => []);
  const createWorkspace = options.createWorkspace ?? (async () => ({}));
  const workspaces = options.workspaces ?? null;
  if (workspaces && (typeof workspaces.load !== "function" || typeof workspaces.append !== "function")) {
    throw new Error("Universal Agent Runtime requires valid workspace load and append adapters.");
  }

  async function permitted(request) {
    try {
      return await options.authorize(request) === true;
    } catch {
      return false;
    }
  }

  async function authorizeStep({ task, step, context = {} } = {}) {
    const agentId = step?.agentId;
    if (typeof agentId !== "string" || !ENTITY_CORE_AGENT_IDS.includes(agentId)
      || step?.executorId !== "entity-core-agent:" + agentId) return false;
    const profile = ENTITY_CORE_AGENT_PROFILES[agentId];
    if (!handlers.has(agentId) || await getAgentStatus(agentId) !== "active") return false;
    return permitted({
      operation: "agent.execute",
      agentId,
      permissionKeys: [...profile.permissions],
      task,
      step,
      context,
    });
  }

  function makeExecutor(agentId) {
    const profile = ENTITY_CORE_AGENT_PROFILES[agentId];
    const expectedExecutorId = "entity-core-agent:" + agentId;
    const handler = handlers.get(agentId);
    if (!handler) return null;

    return async function executeAgentStep(input = {}) {
      const task = input.task;
      const step = input.step;
      const context = input.context ?? {};
      if (!task || typeof task.taskId !== "string" || typeof task.traceId !== "string") {
        throw new Error("Agent executor requires a task ID and trace ID.");
      }
      if (!step || step.agentId !== agentId || step.executorId !== expectedExecutorId) {
        throw new Error("Agent executor refused a task step outside its registered identity.");
      }
      if (await getAgentStatus(agentId) !== "active") {
        throw new Error("Paused or unregistered agents cannot execute tasks.");
      }
      const allowed = await permitted({
        operation: "agent.execute",
        agentId,
        permissionKeys: [...profile.permissions],
        task,
        step,
        context,
      });
      if (!allowed) throw new Error("The Core permission check denied " + agentId + " execution.");

      const memoryAllowed = await permitted({
        operation: "memory.read",
        agentId,
        permissionKeys: ["entity.memory.read"],
        task,
        step,
        context,
      });
      if (!memoryAllowed) throw new Error("Private memory access was not authorized for " + agentId + ".");

      const accountId = typeof context.entityCoreCanonicalAccountId === "string"
        ? context.entityCoreCanonicalAccountId : null;
      const checkpointLookup = {
        agentId,
        taskId: task.taskId,
        traceId: task.traceId,
        executionRunId: task.executionRunId ?? null,
        stepId: step.stepId,
        ...(accountId ? { accountId } : {}),
      };
      let resumeCheckpoint = null;
      // A state-only checkpoint cannot distinguish a resumable start from a completed side-effecting step.
      if (typeof options.checkpoints.loadRecord === "function") {
        const checkpointRecord = await options.checkpoints.loadRecord(checkpointLookup);
        if (checkpointRecord != null) {
          const recordAccountId = checkpointRecord.accountId ?? null;
          if (checkpointRecord.agentId !== agentId
            || checkpointRecord.taskId !== task.taskId
            || checkpointRecord.traceId !== task.traceId
            || checkpointRecord.stepId !== step.stepId
            || (checkpointRecord.executionRunId ?? null) !== (task.executionRunId ?? null)
            || recordAccountId !== accountId) {
            throw new Error("Completed agent checkpoint identity does not match the requested agent step.");
          }
          if (!["started", "completed", "failed"].includes(checkpointRecord.phase)) {
            throw new Error("Agent checkpoint phase is invalid and cannot be resumed.");
          }
          const checkpointState = cloneJsonObject(
            checkpointRecord.state,
            "Agent resume checkpoint record",
            MAX_CHECKPOINT_BYTES,
          );
          if (checkpointRecord.phase === "completed") {
            if (typeof task.executionRunId !== "string" || !task.executionRunId.trim()) {
              throw new Error("Completed agent checkpoint replay requires an explicit execution-run identity.");
            }
            if (!Number.isInteger(checkpointRecord.attempt) || checkpointRecord.attempt < 1
              || !Number.isInteger(checkpointState.attempt) || checkpointState.attempt < 1
              || checkpointRecord.attempt !== checkpointState.attempt
              || checkpointState.executorId !== expectedExecutorId) {
              throw new Error("Completed agent checkpoint metadata is invalid and cannot be replayed.");
            }
            const completedOutput = cloneJson(
              checkpointState.output,
              "Agent completed checkpoint output",
              MAX_OUTPUT_BYTES,
            );
            if (!completedOutput || typeof completedOutput !== "object" || Array.isArray(completedOutput)
              || completedOutput.agentId !== agentId) {
              throw new Error("Completed agent checkpoint output is missing or belongs to another agent.");
            }
            if (workspaces) {
              const workspaceReplayAllowed = await permitted({
                operation: "workspace.read",
                agentId,
                permissionKeys: ["entity.workspace.read"],
                task,
                step,
                context,
              });
              if (!workspaceReplayAllowed) {
                throw new Error("The Core permission check denied " + agentId + " task workspace access.");
              }
            }
            return completedOutput;
          }
          resumeCheckpoint = checkpointState;
        }
      } else {
        resumeCheckpoint = await options.checkpoints.load(checkpointLookup);
      }

      const privateMemory = normalizeMemoryItems(await options.memory.read({
        agentId,
        taskId: task.taskId,
        objective: task.objective,
        limit: maxMemoryItems,
        accountId,
      }), maxMemoryItems);
      const skills = normalizeSkills(await loadSkills({
        agentId,
        taskId: task.taskId,
        capabilityId: task.capabilityId,
      }));
      let workspace;
      if (workspaces) {
        const workspaceReadAllowed = await permitted({
          operation: "workspace.read",
          agentId,
          permissionKeys: ["entity.workspace.read"],
          task,
          step,
          context,
        });
        if (!workspaceReadAllowed) {
          throw new Error("The Core permission check denied " + agentId + " task workspace access.");
        }
        workspace = cloneJsonObject(await workspaces.load({
          agentId,
          taskId: task.taskId,
          traceId: task.traceId,
          ...(accountId ? { accountId } : {}),
        }), "Agent workspace", 20_000);
      } else {
        workspace = cloneJsonObject(await createWorkspace({
          agentId,
          taskId: task.taskId,
          traceId: task.traceId,
        }), "Agent workspace", 20_000);
      }

      const attempt = Number.isInteger(step.attempt) && step.attempt > 0 ? step.attempt : 1;
      await options.checkpoints.save({
        agentId,
        taskId: task.taskId,
        traceId: task.traceId,
        executionRunId: task.executionRunId ?? null,
        ...(accountId ? { accountId } : {}),
        stepId: step.stepId,
        phase: "started",
        recordedAt: now().toISOString(),
        state: { attempt, executorId: expectedExecutorId },
      });

      try {
        const rawOutput = await handler({
          identity: cloneJson(profile, "Agent identity", 4_000),
          task: createAgentTaskEnvelope(task),
          step: cloneJsonObject(step, "Agent step", 4_000),
          context,
          priorOutputs: cloneJson(input.priorOutputs ?? [], "Prior task outputs", 20_000),
          privateMemory,
          resumeCheckpoint: resumeCheckpoint == null
            ? null
            : cloneJsonObject(resumeCheckpoint, "Agent resume checkpoint", MAX_CHECKPOINT_BYTES),
          skills,
          workspace,
          modelCentre: createAgentScopedModelCentre(options.modelCentre, {
            agentId, task, step, context,
            authorizeModelInvocation: async () => {
              const cancellationRequested = () => context?.signal?.aborted === true;
              if (cancellationRequested() || await getAgentStatus(agentId) !== "active") return false;
              const authorized = await permitted({
                operation: "agent.execute",
                agentId,
                permissionKeys: [...profile.permissions],
                task,
                step,
                context,
              });
              // Permission adapters may be asynchronous. Recheck cancellation
              // and role state after they settle, immediately before the model
              // provider is invoked, so a signal/role change during that await
              // cannot authorize a stale inference.
              return authorized === true
                && !cancellationRequested()
                && await getAgentStatus(agentId) === "active";
            },
          }),
        });
        const output = cloneJson(rawOutput, "Agent output", MAX_OUTPUT_BYTES);
        if (!output || typeof output !== "object" || Array.isArray(output)) {
          throw new Error("Agent handler must return one structured result object.");
        }

        const memoryEntries = output.memoryEntries === undefined ? [] : output.memoryEntries;
        if (!Array.isArray(memoryEntries) || memoryEntries.length > 6) {
          throw new Error("Agent memory proposals must contain no more than six entries.");
        }
        delete output.memoryEntries;

        const workspaceEntries = output.workspaceEntries === undefined ? [] : output.workspaceEntries;
        if (!Array.isArray(workspaceEntries) || workspaceEntries.length > 3) {
          throw new Error("Agent workspace proposals must contain no more than three additional artifacts per task step.");
        }
        delete output.workspaceEntries;
        const normalizedWorkspaceEntries = workspaceEntries.map(normalizeWorkspaceArtifact);
        if (typeof output.summary === "string" && output.summary.trim()) {
          normalizedWorkspaceEntries.unshift(normalizeWorkspaceArtifact({
            title: "Step result: " + String(step.stepId).slice(0, 100),
            content: output.summary.slice(0, 800),
            evidenceRefs: Array.isArray(output.evidenceRefs) ? output.evidenceRefs.slice(0, 6) : [],
          }, 0));
        }

        let memoryWriteStatus = "not-requested";
        if (memoryEntries.length) {
          const writeAllowed = await permitted({
            operation: "memory.write",
            agentId,
            permissionKeys: ["entity.memory.write"],
            task,
            step,
            context,
          });
          if (!writeAllowed) {
            memoryWriteStatus = "denied";
          } else {
            const entries = memoryEntries.map(normalizeMemoryEntry);
            try {
              await options.memory.append({
                agentId,
                taskId: task.taskId,
                traceId: task.traceId,
                entries,
                accountId,
              });
              memoryWriteStatus = "saved";
            } catch (memoryError) {
              memoryWriteStatus = "failed";
              output.memoryWriteError = memoryError instanceof Error
                ? memoryError.message.slice(0, 300)
                : "Private memory persistence failed.";
            }
          }
        }

        let workspaceWriteStatus = "not-configured";
        if (workspaces) {
          const workspaceWriteAllowed = await permitted({
            operation: "workspace.write",
            agentId,
            permissionKeys: ["entity.workspace.write"],
            task,
            step,
            context,
          });
          if (!workspaceWriteAllowed) {
            workspaceWriteStatus = "denied";
          } else if (normalizedWorkspaceEntries.length) {
            try {
              await workspaces.append({
                agentId,
                taskId: task.taskId,
                traceId: task.traceId,
                stepId: step.stepId,
                entries: normalizedWorkspaceEntries,
                ...(accountId ? { accountId } : {}),
              });
              workspaceWriteStatus = "saved";
            } catch (workspaceError) {
              workspaceWriteStatus = "failed";
              output.workspaceWriteError = workspaceError instanceof Error
                ? workspaceError.message.slice(0, 300)
                : "Task-local workspace persistence failed.";
            }
          } else {
            workspaceWriteStatus = "not-requested";
          }
        }

        output.agentId = agentId;
        output.memoryWriteStatus = memoryWriteStatus;
        output.workspaceWriteStatus = workspaceWriteStatus;
        await options.checkpoints.save({
          agentId,
          taskId: task.taskId,
          traceId: task.traceId,
          executionRunId: task.executionRunId ?? null,
          ...(accountId ? { accountId } : {}),
          stepId: step.stepId,
          phase: "completed",
          recordedAt: now().toISOString(),
          state: {
            attempt,
            executorId: expectedExecutorId,
            output: cloneJson(output, "Agent checkpoint output", MAX_CHECKPOINT_BYTES),
          },
        });
        return output;
      } catch (error) {
        try {
          await options.checkpoints.save({
            agentId,
            taskId: task.taskId,
            traceId: task.traceId,
            executionRunId: task.executionRunId ?? null,
            ...(accountId ? { accountId } : {}),
            stepId: step.stepId,
            phase: "failed",
            recordedAt: now().toISOString(),
            state: {
              attempt,
              executorId: expectedExecutorId,
              error: error instanceof Error ? error.message.slice(0, 500) : "Agent execution failed.",
            },
          });
        } catch {
          // Preserve the original execution failure if checkpoint storage is unavailable.
        }
        throw error;
      }
    };
  }

  const executors = Object.fromEntries(ENTITY_CORE_AGENT_IDS
    .map((agentId) => [agentId, makeExecutor(agentId)])
    .filter(([, executor]) => typeof executor === "function")
    .map(([agentId, executor]) => ["entity-core-agent:" + agentId, executor]));

  return Object.freeze({
    listAgents() {
      return ENTITY_CORE_AGENT_IDS.map((agentId) => cloneJson(ENTITY_CORE_AGENT_PROFILES[agentId], "Agent profile", 4_000));
    },
    getAgentProfile(agentId) {
      const id = requireAgentId(agentId);
      return cloneJson(ENTITY_CORE_AGENT_PROFILES[id], "Agent profile", 4_000);
    },
    authorizeStep,
    getExecutors() {
      return { ...executors };
    },
    getExecutorIds() {
      return Object.keys(executors).sort();
    },
  });
}
