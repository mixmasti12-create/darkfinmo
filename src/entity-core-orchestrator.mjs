/**
 * Universal Entity Core task orchestration contract.
 *
 * This module is intentionally provider- and storage-neutral. It defines the
 * one task envelope and a fail-closed step runner that can be backed by the
 * browser, hosted runtime or Android companion without changing the contract.
 * It does not perform network requests or grant permissions itself.
 */

export const ENTITY_CORE_AGENT_IDS = Object.freeze([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);

const AGENT_SET = new Set(ENTITY_CORE_AGENT_IDS);
const TERMINAL_TASK_STATES = new Set(["completed", "failed", "cancelled"]);
const IDLE_TASK_STATES = new Set(["planned", "waiting_for_input", "waiting_for_approval", "blocked"]);
const STEP_STATES = new Set(["pending", "running", "completed", "blocked", "failed", "skipped"]);

function cleanText(value, field, max = 4000) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) throw new Error(field + " must contain 1 to " + max + " characters.");
  return result;
}

function defaultId(prefix) {
  const random = globalThis.crypto?.randomUUID?.();
  if (random) return prefix + "_" + random;
  defaultId.counter = (defaultId.counter ?? 0) + 1;
  return prefix + "_" + Date.now().toString(36) + "_" + defaultId.counter.toString(36);
}

function agentForStep(step, plan) {
  if (AGENT_SET.has(step.agentId)) return step.agentId;
  const text = [step.stepId, step.instruction, step.expectedOutcome, plan.capabilityId, plan.route]
    .filter(Boolean).join(" ").toLowerCase();
  if (/risk|audit|verify|validation|veto|corroborat|source quality/.test(text)) return "risk-auditor";
  if (/quant|calculat|scenario|forecast|instrument|metric|statistic|compare/.test(text)) return "quant-strategist";
  if (/ux|accessibility|interface|experience|usability/.test(text)) return "ux-intelligence";
  if (/research|search|source|document|filing|evidence|extract|retrieve|github|render/.test(text)) return "data-scout";
  return "commander";
}

function normalizeExecutionBudget(value, stepCount) {
  if (value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Execution budget must be an object.");
  const allowed = new Set(["maxActiveMs", "maxTotalStepAttempts", "maxConcurrentSteps"]);
  const unknown = Object.keys(value).filter((key) => !allowed.has(key));
  if (unknown.length) throw new Error("Execution budget contains unsupported limits: " + unknown.join(", ") + ".");
  const { maxActiveMs, maxTotalStepAttempts, maxConcurrentSteps } = value;
  if (!Number.isSafeInteger(maxActiveMs) || maxActiveMs < 1_000 || maxActiveMs > 900_000) {
    throw new RangeError("Execution budget maxActiveMs must be between 1000 and 900000.");
  }
  if (!Number.isSafeInteger(maxTotalStepAttempts) || maxTotalStepAttempts < stepCount || maxTotalStepAttempts > 48) {
    throw new RangeError("Execution budget maxTotalStepAttempts must cover every planned step and not exceed 48.");
  }
  if (!Number.isSafeInteger(maxConcurrentSteps) || maxConcurrentSteps < 1 || maxConcurrentSteps > 4) {
    throw new RangeError("Execution budget maxConcurrentSteps must be between one and four.");
  }
  return { maxActiveMs, maxTotalStepAttempts, maxConcurrentSteps };
}

function validatePersistedExecutionBudget(value, stepCount) {
  if (value === undefined || value === null) return null;
  const normalized = normalizeExecutionBudget({
    maxActiveMs: value.maxActiveMs,
    maxTotalStepAttempts: value.maxTotalStepAttempts,
    maxConcurrentSteps: value.maxConcurrentSteps,
  }, stepCount);
  if (!Number.isFinite(value.activeTimeMs) || value.activeTimeMs < 0 || value.activeTimeMs > normalized.maxActiveMs
    || !Number.isSafeInteger(value.totalStepAttempts) || value.totalStepAttempts < 0
    || value.totalStepAttempts > normalized.maxTotalStepAttempts) {
    throw new Error("Persisted execution budget consumption is invalid.");
  }
  return { ...normalized, activeTimeMs: value.activeTimeMs, totalStepAttempts: value.totalStepAttempts };
}

function validatePlan(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) throw new Error("The planner did not return a valid execution plan.");
  if (plan.version !== 1 || typeof plan.route !== "string" || !plan.route.trim()) throw new Error("Execution plan version or route is invalid.");
  if (typeof plan.capabilityId !== "string" || !plan.capabilityId.trim()) throw new Error("Execution plan capability is missing.");
  if (!["user-action", "commander-human-review", "local-model-opt-in"].includes(plan.approvalGate)) {
    throw new Error("Execution plan approval gate is invalid.");
  }
  if (!Array.isArray(plan.steps) || plan.steps.length < 1 || plan.steps.length > 12) {
    throw new Error("Execution plan must contain between one and twelve steps.");
  }
  const executionBudget = normalizeExecutionBudget(plan.executionBudget, plan.steps.length);
  if (executionBudget) plan.executionBudget = executionBudget;
  const ids = new Map();
  for (const [index, step] of plan.steps.entries()) {
    if (!step || typeof step !== "object" || Array.isArray(step)) throw new Error("Execution step " + (index + 1) + " is invalid.");
    const stepId = cleanText(step.stepId, "Step ID", 100);
    cleanText(step.instruction, "Step instruction", 600);
    cleanText(step.expectedOutcome, "Expected outcome", 400);
    if (ids.has(stepId)) throw new Error("Execution plan contains a duplicate step ID: " + stepId + ".");
    ids.set(stepId, index);
  }
  for (const [index, step] of plan.steps.entries()) {
    const dependencies = step.dependsOn === undefined
      ? (index === 0 ? [] : [plan.steps[index - 1].stepId])
      : step.dependsOn;
    if (!Array.isArray(dependencies) || dependencies.length > plan.steps.length) {
      throw new Error("Execution dependencies must be an array containing no more than twelve step IDs.");
    }
    const seenDependencies = new Set();
    for (const dependency of dependencies) {
      const dependencyId = cleanText(dependency, "Dependency step ID", 100);
      if (seenDependencies.has(dependencyId)) {
        throw new Error("Execution step " + step.stepId + " contains a duplicate dependency: " + dependencyId + ".");
      }
      seenDependencies.add(dependencyId);
      if (!ids.has(dependencyId)) {
        throw new Error("Execution step " + step.stepId + " references an unknown dependency: " + dependencyId + ".");
      }
      if (dependencyId === step.stepId) {
        throw new Error("Execution step " + step.stepId + " cannot depend on itself.");
      }
      if (ids.get(dependencyId) >= index) {
        throw new Error("Execution dependency " + dependencyId + " must precede dependent step " + step.stepId + ".");
      }
    }
  }
}

export function createUniversalEntityTask(input, options = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Task input must be an object.");
  const query = cleanText(input.query, "User request");
  const plan = input.executionPlan;
  validatePlan(plan);
  const now = options.now ?? (() => new Date());
  const makeId = options.makeId ?? defaultId;
  const createdAt = now().toISOString();
  const steps = plan.steps.map((step, index) => {
    const agentId = agentForStep(step, plan);
    return {
      stepId: step.stepId,
      instruction: step.instruction,
      expectedOutcome: step.expectedOutcome,
      agentId,
      executorId: typeof step.executorId === "string" && step.executorId.trim()
        ? cleanText(step.executorId, "Executor ID", 120)
        : agentId,
      // Omitted dependencies preserve legacy sequential plans. An explicit
      // array defines the task graph, including independent specialist lanes.
      dependsOn: step.dependsOn === undefined
        ? (index === 0 ? [] : [plan.steps[index - 1].stepId])
        : [...step.dependsOn],
      status: "pending",
      attempt: 0,
      startedAt: null,
      completedAt: null,
      output: null,
      error: null,
    };
  });
  const assignedAgentIds = [...new Set(steps.map((step) => step.agentId))];
  const requestedAgentIds = Array.isArray(plan.selectedAgentIds) ? [...new Set(plan.selectedAgentIds)] : [];
  if (requestedAgentIds.some((agentId) => !AGENT_SET.has(agentId))) {
    throw new Error("Execution plan contains an unknown selected agent.");
  }
  const selectedAgentIds = requestedAgentIds.length ? requestedAgentIds : assignedAgentIds;
  const agentIds = ["commander", ...selectedAgentIds.filter((agentId) => agentId !== "commander")];
  return {
    schemaVersion: 1,
    taskId: input.taskId ? cleanText(input.taskId, "Task ID", 120) : makeId("entity-task"),
    traceId: input.traceId ? cleanText(input.traceId, "Trace ID", 120) : makeId("entity-trace"),
    executionRunId: input.executionRunId == null ? null : cleanText(input.executionRunId, "Execution run ID", 180),
    conversationId: input.conversationId == null ? null : cleanText(input.conversationId, "Conversation ID", 160),
    ownerId: input.ownerId == null ? null : cleanText(input.ownerId, "Account owner ID", 160),
    objective: query,
    route: plan.route,
    capabilityId: plan.capabilityId,
    approvalGate: plan.approvalGate,
    planVersion: plan.version,
    status: "planned",
    executionBudget: plan.executionBudget
      ? { ...plan.executionBudget, activeTimeMs: 0, totalStepAttempts: 0 }
      : undefined,
    eventSequence: input.initialEventSequence === undefined
      ? 0
      : Number.isInteger(input.initialEventSequence) && input.initialEventSequence >= 0
        ? input.initialEventSequence
        : (() => { throw new Error("Initial event sequence must be a non-negative integer."); })(),
    selectedAgentIds: agentIds,
    steps,
    evidenceRefs: [],
    result: null,
    error: null,
    createdAt,
    updatedAt: createdAt,
    completedAt: null,
  };
}

function eventFor(task, type, summary, options, details = {}) {
  const now = options.now ?? (() => new Date());
  const makeId = options.makeId ?? defaultId;
  return {
    eventId: makeId("entity-event"),
    taskId: task.taskId,
    traceId: task.traceId,
    sequence: details.sequence,
    type,
    status: task.status,
    occurredAt: now().toISOString(),
    summary: cleanText(summary, "Event summary", 500),
    stepId: details.stepId ?? null,
    agentId: details.agentId ?? null,
    toolId: details.toolId ?? null,
    evidenceRefs: Array.isArray(details.evidenceRefs) ? details.evidenceRefs.filter((item) => typeof item === "string").slice(0, 40) : [],
  };
}

/**
 * A single orchestration boundary for chat, website workers and Android.
 * Executors are explicitly registered by step.executorId (or agentId).
 * Missing executors and denied permissions stop the task; they never produce
 * a synthetic successful result.
 */
export function createUniversalEntityOrchestrator(options = {}) {
  if (typeof options.planner !== "function") throw new Error("Universal orchestrator requires a planner.");
  const now = options.now ?? (() => new Date());
  const makeId = options.makeId ?? defaultId;
  const executors = new Map(Object.entries(options.executors ?? {}));
  const maxConcurrentSteps = options.maxConcurrentSteps ?? 4;
  if (!Number.isInteger(maxConcurrentSteps) || maxConcurrentSteps < 1 || maxConcurrentSteps > 4) {
    throw new Error("maxConcurrentSteps must be an integer between one and four.");
  }
  // Tool execution is denied unless the caller supplies the Core permission check.
  const authorize = options.authorize ?? (() => false);
  const onEvent = options.onEvent ?? (() => undefined);
  const baseOptions = { now, makeId };

  function publish(task, type, summary, details = {}, sequence = 0) {
    const event = eventFor(task, type, summary, baseOptions, { ...details, sequence });
    try { onEvent(event); } catch { /* Telemetry consumers cannot break task execution. */ }
    return event;
  }

  function plan(request) {
    const executionPlan = options.planner(request);
    validatePlan(executionPlan);
    const task = createUniversalEntityTask({
      query: request.query,
      taskId: request.taskId,
      traceId: request.traceId,
      executionRunId: request.executionRunId,
      initialEventSequence: request.initialEventSequence,
      conversationId: request.conversationId,
      ownerId: request.ownerId,
      executionPlan,
    }, baseOptions);
    task.eventSequence = (Number.isInteger(task.eventSequence) ? task.eventSequence : 0) + 1;
    const event = publish(task, "task_planned", "Universal Entity Core planned the request.", {}, task.eventSequence);
    return { task, executionPlan, events: [event] };
  }

  // Concurrent callers can race while both still hold the same planned envelope.
  // Share one in-flight execution per stable task/trace identity so the executor
  // graph, checkpoints and side effects are only started once in this runtime.
  const inFlightExecutions = new Map();

  function taskKey(taskInput) {
    if (!taskInput || typeof taskInput !== "object" || Array.isArray(taskInput)) {
      throw new Error("Universal orchestrator requires a planned task envelope.");
    }
    const taskId = cleanText(taskInput.taskId, "Task ID", 120);
    const traceId = cleanText(taskInput.traceId, "Trace ID", 120);
    return taskId + String.fromCharCode(0) + traceId;
  }

  function execute(taskInput, context = {}) {
    let key;
    try {
      key = taskKey(taskInput);
    } catch (error) {
      return Promise.reject(error);
    }
    const existing = inFlightExecutions.get(key);
    if (existing) return existing.promise.then((result) => structuredClone(result));

    const controller = new AbortController();
    const persistedBudget = taskInput.executionBudget
      ? validatePersistedExecutionBudget(taskInput.executionBudget, taskInput.steps?.length ?? 0)
      : null;
    const remainingActiveMs = persistedBudget
      ? Math.max(0, persistedBudget.maxActiveMs - persistedBudget.activeTimeMs)
      : null;
    const active = { controller, promise: null, budgetExceeded: false, budgetTimer: null };
    if (persistedBudget) {
      if (remainingActiveMs === 0) {
        active.budgetExceeded = true;
        controller.abort("Entity Core execution active-time budget exhausted.");
      } else {
        active.budgetTimer = setTimeout(() => {
          active.budgetExceeded = true;
          controller.abort("Entity Core execution active-time budget exhausted.");
        }, remainingActiveMs);
      }
    }
    const executionContext = {
      ...context,
      signal: controller.signal,
      executionBudgetExceeded: () => active.budgetExceeded,
    };
    const execution = executeOnce(taskInput, executionContext).then((result) => structuredClone(result));
    const tracked = execution.finally(() => {
      if (active.budgetTimer) clearTimeout(active.budgetTimer);
      if (inFlightExecutions.get(key) === active) inFlightExecutions.delete(key);
    });
    active.promise = tracked;
    inFlightExecutions.set(key, active);
    return tracked.then((result) => structuredClone(result));
  }

  async function executeOnce(taskInput, context = {}) {
    if (!taskInput || typeof taskInput !== "object" || !Array.isArray(taskInput.steps)) {
      throw new Error("Universal orchestrator requires a planned task envelope.");
    }
    if (TERMINAL_TASK_STATES.has(taskInput.status)) throw new Error("A terminal task cannot be executed again.");
    if (taskInput.status === "running") throw new Error("A running task cannot be claimed a second time.");
    if (taskInput.status === "waiting_for_approval"
      && taskInput.steps.every((step) => step.status === "completed")) {
      throw new Error("The completed handoff is waiting for an external approval outcome; attach an approved continuation step before resuming.");
    }
    let task = structuredClone(taskInput);
    if (task.executionBudget) {
      task.executionBudget = validatePersistedExecutionBudget(task.executionBudget, task.steps.length);
    }
    const outputs = task.steps
      .filter((step) => step.status === "completed" && step.output && typeof step.output === "object")
      .map((step) => ({ stepId: step.stepId, agentId: step.agentId, output: step.output }));
    const events = [];
    let sequence = Number.isInteger(task.eventSequence) ? task.eventSequence : 0;
    const addEvent = (type, summary, details = {}) => {
      sequence += 1;
      task.eventSequence = sequence;
      events.push(publish(task, type, summary, details, sequence));
    };
    const signal = context.signal && typeof context.signal.aborted === "boolean" ? context.signal : null;
    let activeSegmentStartedAt = null;
    const consumeExecutionBudget = (forceExhausted = false) => {
      if (!task.executionBudget || activeSegmentStartedAt === null) return;
      const elapsed = Math.max(0, now().getTime() - activeSegmentStartedAt);
      task.executionBudget.activeTimeMs = forceExhausted
        ? task.executionBudget.maxActiveMs
        : Math.min(task.executionBudget.maxActiveMs, task.executionBudget.activeTimeMs + elapsed);
      activeSegmentStartedAt = null;
    };
    const cancellationReason = () => {
      const reason = signal?.reason;
      return typeof reason === "string" && reason.trim()
        ? reason.trim().slice(0, 500)
        : "Task cancelled by the owner.";
    };
    const finishCancellation = () => {
      const budgetExceeded = typeof context.executionBudgetExceeded === "function"
        && context.executionBudgetExceeded() === true;
      consumeExecutionBudget(budgetExceeded);
      for (const step of task.steps) {
        if (step.status === "running" && budgetExceeded) {
          step.status = "failed";
          step.error = "Execution active-time budget exhausted.";
        } else if (step.status === "pending" || step.status === "blocked") {
          step.status = "skipped";
          step.error = budgetExceeded
            ? "Execution budget exhausted before this step could execute."
            : "Task cancelled before this step executed.";
        }
      }
      task.status = budgetExceeded ? "failed" : "cancelled";
      task.error = budgetExceeded ? "Execution active-time budget exhausted." : cancellationReason();
      task.updatedAt = now().toISOString();
      if (!budgetExceeded) task.cancelledAt = task.updatedAt;
      addEvent(budgetExceeded ? "task_failed" : "task_cancelled", task.error);
      return { task, events, outputs, status: task.status };
    };

    if (signal?.aborted) return finishCancellation();

    if (task.approvalGate === "commander-human-review" && context.approvalGranted !== true) {
      task.status = "waiting_for_approval";
      task.updatedAt = now().toISOString();
      addEvent("approval_required", "Task is waiting for explicit human approval.");
      return { task, events, outputs: [], status: task.status };
    }
    if (task.approvalGate === "local-model-opt-in" && context.modelReady !== true) {
      task.status = "waiting_for_input";
      task.updatedAt = now().toISOString();
      addEvent("model_required", "Task is waiting for an explicitly enabled compatible model.");
      return { task, events, outputs: [], status: task.status };
    }

    if (task.executionBudget && task.executionBudget.activeTimeMs >= task.executionBudget.maxActiveMs) {
      if (typeof context.executionBudgetExceeded === "function") return finishCancellation();
      task.status = "failed";
      task.error = "Execution active-time budget exhausted.";
      task.updatedAt = now().toISOString();
      addEvent("task_failed", task.error);
      return { task, events, outputs, status: task.status };
    }
    activeSegmentStartedAt = task.executionBudget ? now().getTime() : null;
    task.status = "running";
    task.updatedAt = now().toISOString();
    addEvent("task_started", "Universal task execution started.");
    const dependencyIdsFor = (step) => Array.isArray(step.dependsOn)
      ? step.dependsOn
      : (() => {
          const index = task.steps.findIndex((item) => item.stepId === step.stepId);
          return index <= 0 ? [] : [task.steps[index - 1].stepId];
        })();

    while (task.status === "running") {
      const unfinished = task.steps.filter((step) => step.status !== "completed" && step.status !== "skipped");
      if (unfinished.length === 0) break;

      // Propagate a blocked or skipped dependency before considering new work.
      const dependencyBlocked = unfinished.find((step) => dependencyIdsFor(step).some((dependencyId) => {
        const dependency = task.steps.find((item) => item.stepId === dependencyId);
        return !dependency || ["failed", "skipped"].includes(dependency.status);
      }));
      if (dependencyBlocked) {
        const unmet = dependencyIdsFor(dependencyBlocked).filter((dependencyId) => {
          const dependency = task.steps.find((item) => item.stepId === dependencyId);
          return !dependency || dependency.status !== "completed";
        });
        dependencyBlocked.status = "blocked";
        dependencyBlocked.error = "Dependencies did not complete: " + unmet.join(", ");
        task.status = "blocked";
        task.error = dependencyBlocked.error;
        task.updatedAt = now().toISOString();
        addEvent("step_blocked", "Step was blocked by an incomplete dependency.", {
          stepId: dependencyBlocked.stepId, agentId: dependencyBlocked.agentId,
        });
        break;
      }

      const ready = unfinished.filter((step) =>
        ["pending", "blocked"].includes(step.status) &&
        dependencyIdsFor(step).every((dependencyId) =>
          task.steps.some((prior) => prior.stepId === dependencyId && prior.status === "completed")
        )
      );
      if (ready.length === 0) {
        task.status = "blocked";
        task.error = "No pending step is ready; the task graph cannot make further progress.";
        task.updatedAt = now().toISOString();
        addEvent("task_blocked", "Task has no executable dependency-ready step.");
        break;
      }

      const remainingAttempts = task.executionBudget
        ? task.executionBudget.maxTotalStepAttempts - task.executionBudget.totalStepAttempts
        : maxConcurrentSteps;
      if (remainingAttempts <= 0) {
        for (const step of unfinished) {
          if (step.status === "pending" || step.status === "blocked") {
            step.status = "skipped";
            step.error = "Execution attempt budget exhausted before this step could execute.";
          }
        }
        task.status = "failed";
        task.error = "Execution total-step-attempt budget exhausted.";
        task.updatedAt = now().toISOString();
        consumeExecutionBudget();
        addEvent("task_failed", task.error);
        break;
      }
      const concurrencyLimit = Math.min(
        maxConcurrentSteps,
        task.executionBudget?.maxConcurrentSteps ?? maxConcurrentSteps,
        remainingAttempts,
      );
      const batch = ready.slice(0, concurrencyLimit);
      // Preflight every step in the next wave before invoking any executor.
      // A missing adapter or denied permission therefore cannot leave a
      // partially-started wave of sibling operations.
      const preflight = await Promise.all(batch.map(async (step) => {
        const executor = executors.get(step.executorId) ?? executors.get(step.agentId);
        if (typeof executor !== "function") {
          return { step, executor: null, reason: "executor_unavailable" };
        }
        let permitted = false;
        try {
          permitted = await authorize({ task: structuredClone(task), step: structuredClone(step), context });
        } catch {
          permitted = false;
        }
        return { step, executor, reason: permitted === true ? null : "permission_denied" };
      }));
      if (signal?.aborted) {
        finishCancellation();
        break;
      }
      const rejected = preflight.filter((item) => item.reason !== null);
      if (rejected.length) {
        task.status = "blocked";
        task.error = rejected.map((item) => item.reason === "executor_unavailable"
          ? "No executor is registered for " + item.step.executorId + "."
          : "The required permission was not granted for " + item.step.stepId + ".").join(" ");
        task.updatedAt = now().toISOString();
        for (const item of rejected) {
          item.step.status = "blocked";
          item.step.error = item.reason === "executor_unavailable"
            ? "No executor is registered for " + item.step.executorId + "."
            : "The required permission was not granted.";
          addEvent(item.reason, item.reason === "executor_unavailable"
            ? "No real executor is registered; task was not marked complete."
            : "Permission check denied this step.", {
            stepId: item.step.stepId, agentId: item.step.agentId, toolId: item.step.executorId,
          });
        }
        break;
      }

      if (task.executionBudget) task.executionBudget.totalStepAttempts += preflight.length;
      for (const item of preflight) {
        item.step.status = "running";
        item.step.attempt += 1;
        item.step.startedAt = now().toISOString();
        item.step.error = null;
        task.updatedAt = item.step.startedAt;
        addEvent("step_started", "Assigned agent started its task step.", {
          stepId: item.step.stepId, agentId: item.step.agentId, toolId: item.step.executorId,
        });
      }

      const waveOutputs = await Promise.all(preflight.map(async (item) => {
        try {
          const output = await item.executor({
            task: structuredClone(task),
            step: structuredClone(item.step),
            context,
            signal: signal ?? undefined,
            priorOutputs: outputs.slice(),
          });
          if (!output || typeof output !== "object" || Array.isArray(output)) {
            throw new Error("Executor returned no structured result.");
          }
          return { step: item.step, output, error: null };
        } catch (error) {
          return {
            step: item.step,
            output: null,
            error: error instanceof Error ? error.message.slice(0, 500) : "Executor failed.",
          };
        }
      }));

      // A budget-triggered executor may resolve with a normal-looking value after
      // it receives abort. Reject that late result before committing outputs,
      // evidence refs or a completed step into the task ledger.
      if (signal?.aborted
        && typeof context.executionBudgetExceeded === "function"
        && context.executionBudgetExceeded() === true) {
        finishCancellation();
        break;
      }

      const dispositions = [];
      const failures = [];
      for (const item of waveOutputs) {
        const { step, output, error } = item;
        if (error) {
          step.status = "failed";
          step.error = error;
          task.updatedAt = now().toISOString();
          failures.push({ step, error });
          addEvent("step_failed", "Agent step failed; dependent work will not start.", {
            stepId: step.stepId, agentId: step.agentId, toolId: step.executorId,
          });
          continue;
        }

        step.status = "completed";
        step.output = output;
        step.error = null;
        step.completedAt = now().toISOString();
        if (Array.isArray(output.evidenceRefs)) {
          task.evidenceRefs = [...new Set([...(task.evidenceRefs ?? []), ...output.evidenceRefs.filter((item) => typeof item === "string")])].slice(0, 100);
        }
        outputs.push({ stepId: step.stepId, agentId: step.agentId, output });
        task.updatedAt = step.completedAt;
        addEvent("step_completed", "Assigned executor completed its task step.", {
          stepId: step.stepId, agentId: step.agentId, toolId: step.executorId,
          evidenceRefs: Array.isArray(output.evidenceRefs) ? output.evidenceRefs : [],
        });

        const requestedDisposition = output.taskDisposition;
        const dispositionMap = {
          "waiting-for-input": "waiting_for_input",
          "waiting-for-approval": "waiting_for_approval",
          delegated: "waiting_for_approval",
          blocked: "blocked",
          failed: "failed",
          completed: "completed",
        };
        const mapped = typeof requestedDisposition === "string" ? dispositionMap[requestedDisposition] : null;
        if (mapped && mapped !== "completed") {
          task.error = typeof output.error === "string" ? output.error.slice(0, 500) : null;
          if (mapped === "waiting_for_input" || mapped === "blocked") {
            step.status = "blocked";
            step.error = task.error ?? (typeof output.summary === "string" ? output.summary : "Additional input or permission is required.");
          } else if (mapped === "failed") {
            step.status = "failed";
            step.error = task.error ?? "The capability executor reported failure.";
          }
          dispositions.push({ step, mapped, summary: typeof output.summary === "string"
            ? output.summary
            : "The capability handler returned a non-terminal task state." });
        }
      }

      if (signal?.aborted) {
        finishCancellation();
        break;
      }
      if (failures.length) {
        task.status = "failed";
        task.error = failures[0].error;
        task.updatedAt = now().toISOString();
        addEvent("task_failed", "At least one concurrently executed step failed; dependent work was stopped.", {
          stepId: failures[0].step.stepId, agentId: failures[0].step.agentId,
          toolId: failures[0].step.executorId,
        });
        break;
      }
      if (dispositions.length) {
        const priority = { failed: 0, blocked: 1, waiting_for_input: 2, waiting_for_approval: 3 };
        dispositions.sort((a, b) => priority[a.mapped] - priority[b.mapped]);
        const selected = dispositions[0];
        task.status = selected.mapped;
        task.updatedAt = now().toISOString();
        const dispositionEvent = selected.mapped === "failed" ? "task_failed"
          : selected.mapped === "blocked" ? "task_blocked" : "task_waiting";
        addEvent(dispositionEvent, selected.summary, {
          stepId: selected.step.stepId, agentId: selected.step.agentId, toolId: selected.step.executorId,
        });
        break;
      }
    }

    if (signal?.aborted && task.status !== "cancelled") finishCancellation();

    consumeExecutionBudget();
    if (task.status === "running" && task.steps.every((step) => step.status === "completed")) {
      task.status = "completed";
      task.completedAt = now().toISOString();
      task.updatedAt = task.completedAt;
      task.result = { outputs: task.steps.map((step) => ({
        stepId: step.stepId, agentId: step.agentId, output: step.output,
      })) };
      addEvent("task_completed", "All planned steps completed with structured executor results.");
    } else if (task.status === "running") {
      task.status = "blocked";
      task.error = "Execution stopped before every planned step completed.";
      task.updatedAt = now().toISOString();
      addEvent("task_blocked", "Task did not reach completion.");
    }
    return { task, events, outputs, status: task.status };
  }

  async function resume(task, context = {}) {
    if (!task || !["planned", "blocked", "waiting_for_input", "waiting_for_approval"].includes(task.status)) {
      throw new Error("Only planned, blocked or waiting tasks can be resumed.");
    }
    return execute(task, context);
  }

  function cancel(taskInput, reason = "Task cancelled by the user.") {
    if (!taskInput || typeof taskInput !== "object" || !Array.isArray(taskInput.steps)) {
      throw new Error("Universal orchestrator requires a planned task envelope.");
    }
    if (TERMINAL_TASK_STATES.has(taskInput.status)) throw new Error("A terminal task cannot be cancelled again.");
    if (taskInput.status === "running") {
      throw new Error("Use cancelActive() to request cooperative cancellation of an in-flight task.");
    }
    const task = structuredClone(taskInput);
    const events = [];
    let sequence = Number.isInteger(task.eventSequence) ? task.eventSequence : 1;
    for (const step of task.steps) {
      if (step.status === "pending" || step.status === "blocked") {
        step.status = "skipped";
        step.error = "Task cancelled before this step executed.";
      }
    }
    task.status = "cancelled";
    task.error = cleanText(reason, "Cancellation reason", 500);
    task.cancelledAt = now().toISOString();
    task.updatedAt = task.cancelledAt;
    sequence += 1;
    task.eventSequence = sequence;
    events.push(publish(task, "task_cancelled", task.error, {}, sequence));
    return { task, events, outputs: [], status: task.status };
  }

  async function cancelActive(taskInput, reason = "Task cancelled by the owner from Entity Core.") {
    const key = taskKey(taskInput);
    const active = inFlightExecutions.get(key);
    if (!active) throw new Error("No active execution exists for this task and trace.");
    const cancellationReason = cleanText(reason, "Cancellation reason", 500);
    if (!active.controller.signal.aborted) active.controller.abort(cancellationReason);
    return active.promise.then((result) => structuredClone(result));
  }

  function registerExecutor(executorId, executor) {
    const key = cleanText(executorId, "Executor ID", 120);
    if (typeof executor !== "function") throw new Error("Executor must be a function.");
    executors.set(key, executor);
    return key;
  }

  function unregisterExecutor(executorId) {
    return executors.delete(cleanText(executorId, "Executor ID", 120));
  }

  function getExecutorIds() {
    return [...executors.keys()].sort();
  }

  return Object.freeze({ plan, execute, resume, cancel, cancelActive, registerExecutor, unregisterExecutor, getExecutorIds });
}
