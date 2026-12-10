import {
  normalizeEntityCoreTaskDraft,
  normalizeEntityCoreTaskRecord,
  normalizeEntityCoreTaskEvent,
  normalizeEntityCoreTaskCheckpoint,
} from "./entity-core-task-contract.mjs";
import { createModelEvidenceProjection, groupModelEvidenceByCohort, normalizeModelTaskComplexity } from "../agent-os/model-evidence-contract.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Only employee outputs with a registered independent Risk Auditor review
 * may contribute to Entity Core's task-specific model evidence. Risk Auditor
 * is the verifier, never a producer cohort; Evolution remains advisory-only.
 */
const ENTITY_CORE_MODEL_EVIDENCE_REVIEW_SCOPE_AGENTS = Object.freeze({
  "source-provenance": "data-scout",
  "quantitative-output-integrity": "quant-strategist",
  "experience-report-integrity": "ux-intelligence",
  "commander-output-integrity": "commander",
  "public-research-output-integrity": "commander",
  "connected-system-report-integrity": "commander",
});

function unavailable(reason) {
  return Object.freeze({ status: "unavailable", reason });
}

function resultObject(value, field) {
  const item = Array.isArray(value) ? value[0] : value;
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new Error("The canonical task ledger returned an invalid " + field + " record.");
  }
  return item;
}

function isMissingFunction(error) {
  const item = error && typeof error === "object" ? error : {};
  const code = typeof item.code === "string" ? item.code : "";
  const message = typeof item.message === "string" ? item.message : String(error ?? "");
  return code === "PGRST202" || code === "42883"
    || /could not find the function|function .* does not exist|schema cache/i.test(message);
}

function errorMessage(error, fallback) {
  if (error && typeof error === "object" && typeof error.message === "string" && error.message.trim()) {
    return error.message.replace(/[\r\n\u0000-\u001f]/g, " ").slice(0, 240);
  }
  return fallback;
}

export function createEntityCoreTaskLedgerAdapter(options = {}) {
  const client = options.client;
  const getSession = options.getSession ?? (() => client?.auth?.getSession?.());
  const rpc = options.rpc ?? ((name, args) => client?.rpc?.(name, args));
  const makeId = options.makeId ?? (() => globalThis.crypto?.randomUUID?.());
  const listModelInvocations = typeof options.listModelInvocations === "function"
    ? options.listModelInvocations : async () => [];
  const listTaskVerifications = typeof options.listTaskVerifications === "function"
    ? options.listTaskVerifications : async () => [];
  const listTaskToolInvocations = typeof options.listTaskToolInvocations === "function"
    ? options.listTaskToolInvocations : async () => [];

  if (typeof getSession !== "function" || typeof rpc !== "function" || typeof makeId !== "function") {
    throw new Error("The canonical task ledger adapter requires session, RPC and UUID providers.");
  }

  async function authenticatedAccount() {
    const response = await getSession();
    if (response?.error) throw new Error(errorMessage(response.error, "The account session could not be verified."));
    const session = response?.data?.session;
    const user = response?.data?.user;
    if (!session || !user || typeof user.id !== "string" || !UUID.test(user.id)) return null;
    return user.id.toLowerCase();
  }

  async function invoke(name, args, expectedAccountId) {
    const before = await authenticatedAccount();
    if (!before) return unavailable("signed_out");
    if (expectedAccountId && before !== expectedAccountId) {
      throw new Error("The active account changed before the canonical task operation.");
    }
    const response = await rpc(name, args);
    const after = await authenticatedAccount();
    if (!after || after !== before) {
      throw new Error("The active account changed during the canonical task operation. Refresh account state before retrying.");
    }
    if (response?.error) {
      if (isMissingFunction(response.error)) return unavailable("migration_not_installed");
      throw new Error(errorMessage(response.error, "The canonical task operation failed."));
    }
    return { status: "ok", data: response?.data, accountId: before };
  }

  async function createTask(input) {
    const expectedAccountId = input?.accountId ?? undefined;
    if (expectedAccountId !== undefined && (typeof expectedAccountId !== "string" || !UUID.test(expectedAccountId))) {
      throw new TypeError("accountId must be a UUID.");
    }
    const draft = normalizeEntityCoreTaskDraft({
      ...input,
      idempotencyKey: input?.idempotencyKey ?? makeId(),
    });
    const response = await invoke("create_entity_core_task", {
      p_client_task_id: draft.clientTaskId,
      p_trace_id: draft.traceId,
      p_conversation_id: draft.conversationId,
      p_source_surface: draft.sourceSurface,
      p_capability_id: draft.capabilityId,
      p_objective: draft.objective,
      p_assigned_agent_ids: draft.assignedAgentIds,
      p_plan_json: draft.plan,
      p_idempotency_key: draft.idempotencyKey,
      p_execution_policy: draft.executionPolicy,
      p_complexity: draft.complexity,
    }, expectedAccountId);
    if (response.status !== "ok") return response;

    const value = resultObject(response.data, "task");
    if (typeof value.taskId !== "string" || !UUID.test(value.taskId)
      || !Number.isSafeInteger(value.version) || !Number.isSafeInteger(value.eventSequence)
      || typeof value.status !== "string" || typeof value.createdAt !== "string") {
      throw new Error("The canonical task ledger did not confirm a valid task identity and version.");
    }
    const task = normalizeEntityCoreTaskRecord({
      taskId: value.taskId,
      clientTaskId: draft.clientTaskId,
      traceId: draft.traceId,
      conversationId: draft.conversationId,
      sourceSurface: draft.sourceSurface,
      capabilityId: draft.capabilityId,
      objective: draft.objective,
      status: value.status,
      version: value.version,
      eventSequence: value.eventSequence,
      executionPolicy: draft.executionPolicy,
      complexity: value.complexity ?? draft.complexity,
      assignedAgentIds: draft.assignedAgentIds,
      summary: null,
      createdAt: value.createdAt,
      updatedAt: value.createdAt,
    });
    return Object.freeze({
      status: "linked",
      task,
      duplicate: value.duplicate === true,
      accountId: response.accountId,
    });
  }

  async function getTask(taskIdInput) {
    if (typeof taskIdInput !== "string" || !UUID.test(taskIdInput)) {
      throw new TypeError("taskId must be a UUID.");
    }
    const response = await invoke("get_entity_core_task", { p_task_id: taskIdInput });
    if (response.status !== "ok") return response;
    const value = resultObject(response.data, "task");
    if ((value.taskId ?? value.task_id) !== taskIdInput) {
      throw new Error("The canonical task ledger returned a mismatched task identity.");
    }
    return Object.freeze({
      status: "listed",
      task: normalizeEntityCoreTaskRecord(value),
      accountId: response.accountId,
    });
  }

  async function listTaskModelEvidence(input = {}) {
    const taskId = input?.taskId;
    if (typeof taskId !== "string" || !UUID.test(taskId)) throw new TypeError("taskId must be a UUID.");
    const requestedByAgentId = input.requestedByAgentId ?? "commander";
    if (!["commander", "risk-auditor"].includes(requestedByAgentId)) {
      throw new TypeError("Task evidence may only be reviewed from the Commander or Risk Auditor role.");
    }

    const taskResult = await getTask(taskId);
    if (taskResult.status !== "listed") return taskResult;
    const task = taskResult.task;
    const taskIds = [...new Set([task.taskId, task.clientTaskId])];
    const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(200, input.limit)) : 100;
    const invocationRows = [];
    for (const linkedTaskId of taskIds) {
      const rows = await listModelInvocations({ taskId: linkedTaskId, limit });
      if (Array.isArray(rows)) invocationRows.push(...rows);
    }

    // The canonical task RPC is account-scoped, but browser inference history is
    // a separate local store. Re-check the authenticated owner after that read.
    const currentAccount = await authenticatedAccount();
    if (!currentAccount || currentAccount !== taskResult.accountId) {
      throw new Error("The active account changed while reading Entity Core task evidence.");
    }

    const terminalTask = ["completed", "failed", "cancelled", "expired"].includes(task.status);
    const allowedAgents = new Set(task.assignedAgentIds ?? []);
    const seenInvocationIds = new Set();
    const records = [];
    let rejectedInvocationCount = 0;

    for (const invocation of invocationRows) {
      const invocationId = typeof invocation?.invocationId === "string" ? invocation.invocationId : "";
      if (!invocationId || seenInvocationIds.has(invocationId)) continue;
      seenInvocationIds.add(invocationId);

      const linkedToTask = invocation.taskId === task.taskId || invocation.taskId === task.clientTaskId;
      if (!terminalTask || !linkedToTask || !allowedAgents.has(invocation.agentId)) {
        rejectedInvocationCount += 1;
        continue;
      }

      try {
        records.push(createModelEvidenceProjection({
          sourceRuntime: "entity-core",
          task: {
            taskId: task.taskId,
            capabilityId: task.capabilityId,
            assignedAgentIds: [...allowedAgents],
            status: task.status,
            complexity: task.complexity,
          },
          invocation: {
            invocationId,
            sourceRuntime: "entity-core",
            sourceTaskId: task.taskId,
            ...(typeof invocation.stepId === "string" ? { sourceStepId: invocation.stepId } : {}),
            ...(typeof invocation.executionRunId === "string" ? { sourceRunId: invocation.executionRunId } : {}),
            agentId: invocation.agentId,
            providerId: invocation.providerId,
            providerKind: invocation.providerKind,
            modelId: invocation.modelId,
            status: invocation.status,
            durationMs: invocation.durationMs,
            recordedAt: invocation.recordedAt,
          },
        }));
      } catch {
        rejectedInvocationCount += 1;
      }
    }

    const now = input.now instanceof Date || typeof input.now === "string" || typeof input.now === "number"
      ? input.now : new Date();
    const maxAgeDays = input.maxAgeDays === undefined ? undefined : Number(input.maxAgeDays);
    const cohorts = groupModelEvidenceByCohort(records, {
      now,
      ...(maxAgeDays === undefined ? {} : { maxAgeDays }),
    });
    const eligibleRecordCount = cohorts.reduce((total, cohort) => total + cohort.records.length, 0);
    const complexity = normalizeModelTaskComplexity(task.complexity);

    return Object.freeze({
      status: "evidence",
      sourceRuntime: "entity-core",
      requestedByAgentId,
      taskId: task.taskId,
      clientTaskId: task.clientTaskId,
      agentIds: [...allowedAgents],
      capabilityId: task.capabilityId,
      taskStatus: task.status,
      complexity,
      recordCount: records.length,
      eligibleRecordCount,
      rejectedInvocationCount,
      records,
      cohorts,
      cohortStatus: !terminalTask
        ? "awaiting_terminal_task"
        : complexity === "unclassified"
          ? "unclassified"
          : eligibleRecordCount > 0
            ? "available"
            : "insufficient_recent_evidence",
      accountId: taskResult.accountId,
    });
  }

  /**
   * Aggregate only Entity Core-owned task evidence whose exact source step was
   * independently passed by Risk Auditor in the same execution run. This
   * deliberately excludes unreviewed invocations and never imports another
   * runtime's benchmark or invocation history.
   */
  async function listTaskModelEvidenceCohort(input = {}) {
    const agentId = input.agentId;
    const capabilityId = input.capabilityId;
    const complexity = normalizeModelTaskComplexity(input.complexity);
    const providerId = input.providerId ?? "browser-webgpu";
    const providerKind = input.providerKind ?? "browser_webllm";
    const requestedByAgentId = input.requestedByAgentId ?? "commander";
    if (!["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(agentId)) {
      throw new TypeError("Entity Core task-evidence cohorts require an eligible canonical agent role.");
    }
    if (typeof capabilityId !== "string" || !/^[a-z0-9][a-z0-9._:-]{1,119}$/i.test(capabilityId)) {
      throw new TypeError("Entity Core capabilityId is invalid.");
    }
    if (!["routine", "standard", "complex", "unclassified"].includes(complexity)) {
      throw new TypeError("Entity Core task-evidence complexity is invalid.");
    }
    if (providerId !== "browser-webgpu" || providerKind !== "browser_webllm") {
      throw new TypeError("Entity Core v4 evidence currently supports only its own browser WebLLM invocation ledger.");
    }
    if (!["commander", "risk-auditor"].includes(requestedByAgentId)) {
      throw new TypeError("Task evidence may only be reviewed from the Commander or Risk Auditor role.");
    }
    const maxAgeDays = input.maxAgeDays ?? 30;
    if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > 30) {
      throw new RangeError("Entity Core v4 evidence freshness must be from 1 to 30 days.");
    }
    const taskLimit = Number.isInteger(input.taskLimit) ? Math.max(1, Math.min(100, input.taskLimit)) : 100;
    const now = input.now instanceof Date || typeof input.now === "string" || typeof input.now === "number"
      ? input.now : new Date();
    const listed = await listTasks(taskLimit);
    if (listed.status !== "listed") return listed;
    const records = [];
    const nowTimestamp = new Date(now).getTime();
    if (!Number.isFinite(nowTimestamp)) throw new TypeError("Entity Core task-evidence reference time must be valid.");
    let scannedTaskCount = 0;
    let verificationRejectedCount = 0;
    let matchingTerminalTaskCount = 0;
    for (const task of listed.tasks ?? []) {
      scannedTaskCount += 1;
      if (task.capabilityId !== capabilityId || !(task.assignedAgentIds ?? []).includes(agentId)
        || task.complexity !== complexity
        || !["completed", "failed", "cancelled", "expired"].includes(task.status)) continue;
      matchingTerminalTaskCount += 1;
      const evidence = await listTaskModelEvidence({
        taskId: task.taskId,
        requestedByAgentId,
        limit: 100,
        maxAgeDays,
        now,
      });
      if (evidence.status !== "evidence" || evidence.accountId !== listed.accountId) continue;
      const verificationTaskIds = [...new Set([task.taskId, task.clientTaskId])];
      const verifications = [];
      const invocationRows = [];
      const toolInvocationRows = [];
      for (const verificationTaskId of verificationTaskIds) {
        const rows = await listModelInvocations({ taskId: verificationTaskId, limit: 500 });
        if (Array.isArray(rows)) invocationRows.push(...rows);
        const toolRows = await listTaskToolInvocations({ taskId: verificationTaskId, limit: 1_000 });
        if (Array.isArray(toolRows)) toolInvocationRows.push(...toolRows);
      }
      const invocationsById = new Map(evidence.records.map((item) => [item.invocationId, null]));
      for (const row of invocationRows) {
        if (row && typeof row.invocationId === "string" && invocationsById.has(row.invocationId)) {
          invocationsById.set(row.invocationId, row);
        }
      }
      const toolInvocationsById = new Map(toolInvocationRows
        .filter((row) => row && typeof row.invocationId === "string")
        .map((row) => [row.invocationId, row]));
      for (const verificationTaskId of verificationTaskIds) {
        const rows = await listTaskVerifications({ taskId: verificationTaskId, limit: 500 });
        if (Array.isArray(rows)) verifications.push(...rows);
      }
      const verifiedAccount = await authenticatedAccount();
      if (!verifiedAccount || verifiedAccount !== listed.accountId) {
        throw new Error("The active account changed while building Entity Core v4 task evidence.");
      }
      const seenVerificationIds = new Set();
      for (const record of evidence.records) {
        const sourceRunId = record.sourceRunId;
        const sourceStepId = record.sourceStepId;
        const sourceInvocation = invocationsById.get(record.invocationId);
        const matchingReview = verifications.find((review) => {
          if (!review) return false;
          const reviewedTool = toolInvocationsById.get(review.reviewedToolInvocationId);
          const reviewerTool = toolInvocationsById.get(review.reviewerToolInvocationId);
          if (review.reviewerAgentId !== "risk-auditor"
            || review.reviewedAgentId !== agentId
            || review.verificationStatus !== "passed"
            || review.claimsIndependentlyVerified !== false
            || review.executionRunId !== sourceRunId
            || review.traceId !== task.traceId
            || !sourceStepId || review.reviewedStepId !== sourceStepId
            || review.reviewedInvocationId !== record.invocationId
            || !sourceInvocation || sourceInvocation.accountId !== listed.accountId
            || review.reviewedModelOutputHash !== sourceInvocation.outputHash
            || !/^sha256:[a-f0-9]{64}$/.test(review.reviewedOutputHash ?? "")
            || !/^sha256:[a-f0-9]{64}$/.test(review.reviewOutputHash ?? "")
            || review.accountId !== listed.accountId
            || !review.reviewedToolInvocationId || !review.reviewerToolInvocationId || !review.reviewerStepId
            || !reviewerTool || reviewerTool.taskId !== review.taskId
            || reviewerTool.traceId !== review.traceId
            || reviewerTool.executionRunId !== review.executionRunId
            || reviewerTool.stepId !== review.reviewerStepId
            || reviewerTool.agentId !== "risk-auditor"
            || reviewerTool.status !== "succeeded"
            || reviewerTool.resultDisposition !== "completed"
            || reviewerTool.accountId !== listed.accountId
            || reviewerTool.outputHash !== review.reviewerToolOutputHash
            || !reviewedTool || reviewedTool.taskId !== review.taskId
            || reviewedTool.traceId !== review.traceId
            || reviewedTool.executionRunId !== review.executionRunId
            || reviewedTool.stepId !== review.reviewedStepId
            || reviewedTool.agentId !== review.reviewedAgentId
            || reviewedTool.status !== "succeeded"
            || reviewedTool.resultDisposition !== "completed"
            || reviewedTool.accountId !== listed.accountId
            || !review.reviewedToolOutputHash
            || reviewedTool.outputHash !== review.reviewedToolOutputHash
            || typeof review.recordedAtUtc !== "string"
            || !Number.isFinite(Date.parse(review.recordedAtUtc))
            || Date.parse(review.recordedAtUtc) > nowTimestamp
            || nowTimestamp - Date.parse(review.recordedAtUtc) > maxAgeDays * 86_400_000
            || ![task.taskId, task.clientTaskId].includes(review.taskId)
            || (review.taskId !== task.taskId && review.taskId !== task.clientTaskId)) return false;
          return ENTITY_CORE_MODEL_EVIDENCE_REVIEW_SCOPE_AGENTS[review.reviewScope] === agentId;
        });
        if (!sourceRunId || !sourceStepId || !sourceInvocation?.outputHash || !matchingReview) {
          verificationRejectedCount += 1;
          continue;
        }
        const identity = listed.accountId + "\u0000" + record.invocationId;
        if (seenVerificationIds.has(identity)) continue;
        seenVerificationIds.add(identity);
        if (record.agentId === agentId && record.providerId === providerId
          && record.providerKind === providerKind
          && record.taskProfileId === "entity-core-capability:" + capabilityId
          && record.complexity === complexity) records.push(record);
      }
      if (records.length >= 500) break;
    }
    const cohorts = groupModelEvidenceByCohort(records, { now, maxAgeDays });
    const eligibleRecords = cohorts.flatMap((cohort) => cohort.records);
    return Object.freeze({
      status: "evidence",
      sourceRuntime: "entity-core",
      agentId,
      capabilityId,
      taskProfileId: "entity-core-capability:" + capabilityId,
      complexity,
      providerId,
      providerKind,
      accountId: listed.accountId,
      scannedTaskCount,
      terminalTaskCount: matchingTerminalTaskCount,
      verifiedInvocationCount: records.length,
      distinctTaskCount: new Set(eligibleRecords.map((record) => record.sourceTaskId)).size,
      recordCount: records.length,
      eligibleRecordCount: eligibleRecords.length,
      verificationRejectedCount,
      records: eligibleRecords,
      cohorts,
      verificationBoundary: "same-run Risk Auditor review required",
      evidenceWindowDays: maxAgeDays,
    });
  }

  async function listTasks(limit = 30, cursor = null) {
    const boundedLimit = Number.isInteger(limit) ? Math.max(1, Math.min(100, limit)) : 30;
    if (cursor !== null && (!cursor || typeof cursor !== "object"
      || typeof cursor.createdAt !== "string" || typeof cursor.taskId !== "string" || !UUID.test(cursor.taskId))) {
      throw new TypeError("The canonical task pagination cursor is invalid.");
    }
    const response = await invoke("list_entity_core_tasks", {
      p_limit: boundedLimit,
      p_before_created_at: cursor?.createdAt ?? null,
      p_before_task_id: cursor?.taskId ?? null,
    });
    if (response.status !== "ok") return response;
    if (!Array.isArray(response.data)) throw new Error("The canonical ledger returned an invalid task list.");
    return Object.freeze({
      status: "listed",
      tasks: response.data.map((row) => normalizeEntityCoreTaskRecord(row)),
      accountId: response.accountId,
    });
  }

  async function listEvents(taskId, afterSequence = 0, limit = 100) {
    if (typeof taskId !== "string" || !UUID.test(taskId)) throw new TypeError("taskId must be a UUID.");
    const response = await invoke("list_entity_core_task_events", {
      p_task_id: taskId,
      p_after_sequence: Number.isSafeInteger(afterSequence) ? Math.max(0, afterSequence) : 0,
      p_limit: Number.isInteger(limit) ? Math.max(1, Math.min(200, limit)) : 100,
    });
    if (response.status !== "ok") return response;
    if (!Array.isArray(response.data)) throw new Error("The canonical ledger returned an invalid task event list.");
    return Object.freeze({
      status: "listed",
      events: response.data.map((row) => normalizeEntityCoreTaskEvent(row)),
      accountId: response.accountId,
    });
  }

  async function listCheckpoints(taskId, afterSequence = 0, limit = 100) {
    if (typeof taskId !== "string" || !UUID.test(taskId)) throw new TypeError("taskId must be a UUID.");
    const response = await invoke("list_entity_core_task_checkpoints", {
      p_task_id: taskId,
      p_after_sequence: Number.isSafeInteger(afterSequence) ? Math.max(0, afterSequence) : 0,
      p_limit: Number.isInteger(limit) ? Math.max(1, Math.min(200, limit)) : 100,
    });
    if (response.status !== "ok") return response;
    if (!Array.isArray(response.data)) throw new Error("The canonical ledger returned an invalid task checkpoint list.");
    return Object.freeze({
      status: "listed",
      checkpoints: response.data.map((row) => normalizeEntityCoreTaskCheckpoint(row)),
      accountId: response.accountId,
    });
  }


  /**
   * Reads one owner-scoped, read-only recovery bundle from the canonical ledger.
   * It does not include browser-local workspaces, private memory or original files,
   * and it never claims an execution lease or resumes the task.
   */
  async function readRecoveryBundle(taskId, options = {}) {
    if (typeof taskId !== "string" || !UUID.test(taskId)) {
      throw new TypeError("taskId must be a UUID.");
    }
    const expectedAccountId = options.accountId ?? undefined;
    if (expectedAccountId !== undefined && (typeof expectedAccountId !== "string" || !UUID.test(expectedAccountId))) {
      throw new TypeError("accountId must be a UUID.");
    }
    const eventLimit = Number.isInteger(options.eventLimit)
      ? Math.max(1, Math.min(200, options.eventLimit)) : 100;
    const checkpointLimit = Number.isInteger(options.checkpointLimit)
      ? Math.max(1, Math.min(200, options.checkpointLimit)) : 100;

    const taskResult = await getTask(taskId);
    if (taskResult.status !== "listed") return taskResult;
    const accountId = taskResult.accountId;
    if (expectedAccountId && accountId !== expectedAccountId.toLowerCase()) {
      throw new Error("The active account changed before the recovery bundle could be read.");
    }

    const eventResult = await listEvents(taskId, 0, eventLimit);
    if (eventResult.status !== "listed") return eventResult;
    if (eventResult.accountId !== accountId) {
      throw new Error("The active account changed while reading canonical task events.");
    }

    const checkpointResult = await listCheckpoints(taskId, 0, checkpointLimit);
    if (checkpointResult.status !== "listed") return checkpointResult;
    if (checkpointResult.accountId !== accountId) {
      throw new Error("The active account changed while reading canonical task checkpoints.");
    }

    const currentAccount = await authenticatedAccount();
    if (!currentAccount || currentAccount !== accountId) {
      throw new Error("The active account changed before the recovery bundle was finalized.");
    }

    const terminal = ["completed", "failed", "cancelled", "expired"].includes(taskResult.task.status);
    return Object.freeze({
      status: "recovery_bundle",
      task: taskResult.task,
      events: Object.freeze(eventResult.events.slice()),
      checkpoints: Object.freeze(checkpointResult.checkpoints.slice()),
      accountId,
      eventsMayBeTruncated: eventResult.events.length >= eventLimit,
      checkpointsMayBeTruncated: checkpointResult.checkpoints.length >= checkpointLimit,
      resumeDisposition: terminal ? "terminal_review_only" : "owner_review_required",
      resumeRequiresExplicitOwnerAction: true,
      automaticExecutionStarted: false,
      executionClaimAcquired: false,
      privateWorkspaceIncluded: false,
      privateMemoryIncluded: false,
      attachmentsIncluded: false,
      limitations: Object.freeze([
        "This bundle contains only the canonical account-owned task record, event history and bounded checkpoints.",
        "Browser-local agent workspaces, private memory, local model state, original attachments and file bytes are not included.",
        "Reading a bundle does not claim an execution lease, restore a local workspace, or resume task execution.",
        "A terminal task is review-only; a non-terminal task still requires explicit owner review before any separately authorized resume.",
      ]),
    });
  }

  async function recordEvent(input) {
    const taskId = input?.taskId;
    if (typeof taskId !== "string" || !UUID.test(taskId)) throw new TypeError("taskId must be a UUID.");
    const idempotencyKey = input.idempotencyKey ?? makeId();
    if (typeof idempotencyKey !== "string" || !UUID.test(idempotencyKey)) throw new TypeError("idempotencyKey must be a UUID.");
    const claimantId = input.claimantId;
    const claimGeneration = input.claimGeneration;
    if (typeof claimantId !== "string" || !UUID.test(claimantId)) throw new TypeError("claimantId must be a UUID.");
    if (!Number.isSafeInteger(claimGeneration) || claimGeneration < 1) throw new TypeError("claimGeneration must be a positive integer.");
    const response = await invoke("record_entity_core_task_event", {
      p_task_id: taskId,
      p_expected_version: input.expectedVersion,
      p_idempotency_key: idempotencyKey,
      p_event_type: input.eventType,
      p_status: input.status ?? null,
      p_summary: input.summary ?? null,
      p_details_json: input.details ?? {},
      p_source_surface: input.sourceSurface ?? "entity_core_web",
      p_actor_type: input.actorType ?? "system",
      p_actor_id: input.actorId ?? null,
      p_claimant_id: claimantId,
      p_claim_generation: claimGeneration,
    }, input.accountId);
    if (response.status !== "ok") return response;
    const value = resultObject(response.data, "task event");
    if (value.taskId !== taskId || !Number.isSafeInteger(value.version)
      || !Number.isSafeInteger(value.sequence) || typeof value.status !== "string") {
      throw new Error("The canonical task ledger returned an invalid event acknowledgement.");
    }
    return Object.freeze({
      status: "recorded",
      taskId,
      version: value.version,
      sequence: value.sequence,
      taskStatus: value.status,
      duplicate: value.duplicate === true,
      accountId: response.accountId,
    });
  }

  async function saveCheckpoint(input) {
    const taskId = input?.taskId;
    if (typeof taskId !== "string" || !UUID.test(taskId)) throw new TypeError("taskId must be a UUID.");
    const idempotencyKey = input.idempotencyKey ?? makeId();
    if (typeof idempotencyKey !== "string" || !UUID.test(idempotencyKey)) throw new TypeError("idempotencyKey must be a UUID.");
    const claimantId = input.claimantId;
    const claimGeneration = input.claimGeneration;
    if (typeof claimantId !== "string" || !UUID.test(claimantId)) throw new TypeError("claimantId must be a UUID.");
    if (!Number.isSafeInteger(claimGeneration) || claimGeneration < 1) throw new TypeError("claimGeneration must be a positive integer.");
    const response = await invoke("save_entity_core_task_checkpoint", {
      p_task_id: taskId,
      p_expected_version: input.expectedVersion,
      p_idempotency_key: idempotencyKey,
      p_agent_id: input.agentId,
      p_step_id: input.stepId,
      p_phase: input.phase,
      p_progress: input.progress,
      p_state_json: input.state ?? {},
      p_source_surface: input.sourceSurface ?? "entity_core_web",
      p_source_sequence: input.sourceSequence ?? null,
      p_claimant_id: claimantId,
      p_claim_generation: claimGeneration,
    }, input.accountId);
    if (response.status !== "ok") return response;
    const value = resultObject(response.data, "task checkpoint");
    if (value.taskId !== taskId || !Number.isSafeInteger(value.version)
      || !Number.isSafeInteger(value.sequence) || !Number.isSafeInteger(value.eventSequence)) {
      throw new Error("The canonical task ledger returned an invalid checkpoint acknowledgement.");
    }
    return Object.freeze({
      status: "saved",
      taskId,
      version: value.version,
      sequence: value.sequence,
      eventSequence: value.eventSequence,
      duplicate: value.duplicate === true,
      accountId: response.accountId,
    });
  }


  async function claimExecution(input) {
    const taskId = input?.taskId;
    const claimantId = input?.claimantId;
    if (typeof taskId !== "string" || !UUID.test(taskId)) throw new TypeError("taskId must be a UUID.");
    if (typeof claimantId !== "string" || !UUID.test(claimantId)) throw new TypeError("claimantId must be a UUID.");
    const leaseSeconds = Number.isInteger(input.leaseSeconds) ? input.leaseSeconds : 90;
    if (leaseSeconds < 30 || leaseSeconds > 180) throw new RangeError("leaseSeconds must be between 30 and 180.");
    const sourceSurface = input.sourceSurface ?? "entity_core_web";
    if (!["entity_core_web", "android_device", "local_agent_os", "agent_os_cloud"].includes(sourceSurface)) {
      throw new TypeError("sourceSurface is not supported for an Entity Core execution claim.");
    }
    const response = await invoke("claim_entity_core_task_execution", {
      p_task_id: taskId,
      p_claimant_id: claimantId,
      p_lease_seconds: leaseSeconds,
      p_source_surface: sourceSurface,
    }, input.accountId);
    if (response.status !== "ok") return response;
    const value = resultObject(response.data, "execution claim");
    if (value.taskId !== taskId || typeof value.acquired !== "boolean") {
      throw new Error("The canonical task ledger returned an invalid execution-claim acknowledgement.");
    }
    if (!value.acquired) {
      return Object.freeze({
        status: "denied",
        reason: value.reason === "already_claimed" ? "already_claimed" : "not_runnable",
        taskId,
        accountId: response.accountId,
      });
    }
    if (value.claimantId !== claimantId || !Number.isSafeInteger(value.generation)
      || value.generation < 1 || !Number.isSafeInteger(value.version)
      || typeof value.leaseExpiresAt !== "string" || value.status !== "running") {
      throw new Error("The canonical task ledger did not confirm a valid execution claim.");
    }
    return Object.freeze({
      status: "claimed",
      taskId,
      claimantId,
      generation: value.generation,
      leaseExpiresAt: value.leaseExpiresAt,
      version: value.version,
      taskStatus: value.status,
      accountId: response.accountId,
    });
  }

  async function renewExecutionClaim(input) {
    const taskId = input?.taskId;
    const claimantId = input?.claimantId;
    const generation = input?.generation;
    if (typeof taskId !== "string" || !UUID.test(taskId)) throw new TypeError("taskId must be a UUID.");
    if (typeof claimantId !== "string" || !UUID.test(claimantId)) throw new TypeError("claimantId must be a UUID.");
    if (!Number.isSafeInteger(generation) || generation < 1) throw new TypeError("generation must be a positive integer.");
    const leaseSeconds = Number.isInteger(input.leaseSeconds) ? input.leaseSeconds : 90;
    if (leaseSeconds < 30 || leaseSeconds > 180) throw new RangeError("leaseSeconds must be between 30 and 180.");
    const response = await invoke("renew_entity_core_task_execution_claim", {
      p_task_id: taskId,
      p_claimant_id: claimantId,
      p_generation: generation,
      p_lease_seconds: leaseSeconds,
    }, input.accountId);
    if (response.status !== "ok") return response;
    const value = resultObject(response.data, "execution lease renewal");
    if (value.taskId !== taskId || value.generation !== generation || typeof value.renewed !== "boolean") {
      throw new Error("The canonical task ledger returned an invalid lease-renewal acknowledgement.");
    }
    return Object.freeze({
      status: value.renewed ? "renewed" : "lost",
      taskId,
      generation,
      leaseExpiresAt: typeof value.leaseExpiresAt === "string" ? value.leaseExpiresAt : null,
      accountId: response.accountId,
    });
  }

  async function releaseExecutionClaim(input) {
    const taskId = input?.taskId;
    const claimantId = input?.claimantId;
    const generation = input?.generation;
    if (typeof taskId !== "string" || !UUID.test(taskId)) throw new TypeError("taskId must be a UUID.");
    if (typeof claimantId !== "string" || !UUID.test(claimantId)) throw new TypeError("claimantId must be a UUID.");
    if (!Number.isSafeInteger(generation) || generation < 1) throw new TypeError("generation must be a positive integer.");
    const response = await invoke("release_entity_core_task_execution_claim", {
      p_task_id: taskId,
      p_claimant_id: claimantId,
      p_generation: generation,
    }, input.accountId);
    if (response.status !== "ok") return response;
    const value = resultObject(response.data, "execution lease release");
    if (value.taskId !== taskId || value.generation !== generation || typeof value.released !== "boolean") {
      throw new Error("The canonical task ledger returned an invalid lease-release acknowledgement.");
    }
    return Object.freeze({
      status: "released",
      released: value.released,
      taskId,
      generation,
      accountId: response.accountId,
    });
  }

  return Object.freeze({
    createTask, getTask, listTasks, listTaskModelEvidence, listTaskModelEvidenceCohort, listEvents, listCheckpoints, recordEvent, saveCheckpoint, readRecoveryBundle,
    claimExecution, renewExecutionClaim, releaseExecutionClaim,
  });
}
