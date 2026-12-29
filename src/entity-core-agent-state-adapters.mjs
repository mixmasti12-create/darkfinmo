import { createEntityCoreSpecialistStateAdapters } from "./entity-core-specialist-state-adapters.mjs";
import {
  appendEntityAgentMemories,
  createInitialEntityState,
  getEntityAgentCheckpoint,
  getEntityAgentWorkspace,
  recordEntityAgentCheckpoint,
  recordEntityAgentWorkspaceArtifacts,
  retrieveEntityAgentMemories,
} from "./autonomous-entity-core.ts";

const MAX_EXECUTION_TOOL_INVOCATIONS = 1_000;
const MAX_EXECUTION_VERIFICATIONS = 500;
const MAX_EXECUTION_CLAIM_DISPOSITIONS = 1_000;
const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COMMANDER_REPORT_REVIEW_CHECK_IDS = new Set([
  "commander_report_present",
  "report_matches_deterministic_rebuild",
  "evidence_references_match_accepted_ledger",
  "accepted_source_urls_present",
  "limitations_and_no_trade_boundary_preserved",
  "ux_review_bound_to_exact_report",
]);
const PUBLIC_RESEARCH_REPORT_REVIEW_CHECK_IDS = new Set([
  "public_research_report_present",
  "public_report_matches_deterministic_rebuild",
  "public_evidence_refs_match_accepted_ledger",
  "public_accepted_source_urls_present",
  "public_source_truth_limits_preserved",
]);
const LOCAL_DOCUMENT_REPORT_REVIEW_CHECK_IDS = new Set([
  "commander_report_present",
  "report_matches_deterministic_rebuild",
  "local_document_manifest_matches_intake",
  "local_document_content_digests_valid",
  "evidence_references_match_local_manifest",
  "privacy_and_untrusted_input_limits_preserved",
]);
const CONNECTOR_REPORT_REVIEW_CHECK_IDS = new Set([
  "commander_report_present",
  "report_matches_deterministic_rebuild",
  "connector_provider_matches_selected_scope",
  "data_scout_manifest_matches_fresh_read",
  "connector_context_digest_matches_fresh_read",
  "accepted_source_links_match_fresh_read",
  "read_only_and_unverified_claims_boundary_preserved",
]);

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function sha256(value, field) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error("Web Crypto is required to persist an Entity Core " + field + " hash.");
  }
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function requiredText(value, field, maximum = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new TypeError(field + " must contain 1 to " + maximum + " characters.");
  }
  return value.trim();
}

function normalizedEvidenceRefs(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item) => typeof item === "string" && item.trim())
    .map((item) => item.trim().slice(0, 180)))].slice(0, 40);
}

function safeErrorCode(error) {
  const candidate = error && typeof error === "object" && typeof error.code === "string"
    ? error.code : "executor_failed";
  return /^[a-z][a-z0-9_]{0,79}$/.test(candidate) ? candidate : "executor_failed";
}


/**
 * Bridges the universal agent runtime to the shared browser Entity Core state.
 * Mutations are serialized so parallel agents cannot lose each other's writes.
 */
export function createEntityCoreAgentStateAdapters(options = {}) {
  if (typeof options.loadState !== "function" || typeof options.saveState !== "function") {
    throw new Error("Entity agent state adapters require loadState and saveState functions.");
  }
  const now = options.now ?? (() => new Date());
  const makeId = options.makeId ?? ((prefix) => prefix + "_" + Math.random().toString(36).slice(2));
  const listModelInvocations = typeof options.listModelInvocations === "function"
    ? options.listModelInvocations : null;
  let writeQueue = Promise.resolve();

  const getCurrentAccountId = typeof options.getCurrentAccountId === "function"
    ? options.getCurrentAccountId : null;

  async function requireSignedInAccount(inputAccountId) {
    const accountId = requiredText(inputAccountId, "Account ID", 80).toLowerCase();
    if (!ACCOUNT_UUID.test(accountId)) throw new TypeError("Owner claim review requires a canonical signed-in account ID.");
    if (!getCurrentAccountId) throw new Error("Owner claim review requires a live authenticated-session account resolver.");
    let activeAccountId = null;
    try { activeAccountId = await getCurrentAccountId(); } catch {
      throw new Error("The current authenticated account could not be verified for owner claim review.");
    }
    if (typeof activeAccountId !== "string" || !ACCOUNT_UUID.test(activeAccountId)
      || activeAccountId.toLowerCase() !== accountId) {
      throw new Error("Owner claim review is available only to the currently signed-in account that owns this Risk verification.");
    }
    return accountId;
  }

  async function resolvePrivateMemoryAccount(inputAccountId) {
    if (inputAccountId !== undefined && inputAccountId !== null) {
      if (!getCurrentAccountId) {
        const accountId = requiredText(inputAccountId, "Account ID", 80).toLowerCase();
        if (!ACCOUNT_UUID.test(accountId)) throw new TypeError("Private memory account ID must be a canonical UUID.");
        return accountId;
      }
      return requireSignedInAccount(inputAccountId);
    }
    if (!getCurrentAccountId) return null;
    let activeAccountId = null;
    try { activeAccountId = await getCurrentAccountId(); } catch {
      throw new Error("The current authenticated account could not be verified for private employee memory.");
    }
    if (activeAccountId === null || activeAccountId === undefined) return null;
    if (typeof activeAccountId !== "string" || !ACCOUNT_UUID.test(activeAccountId)) {
      throw new Error("The active account identity is invalid; private employee memory is unavailable.");
    }
    return activeAccountId.toLowerCase();
  }

  async function projectClaimCandidatesFromState(state, input, accountId) {
    const taskId = requiredText(input.taskId, "Task ID");
    const traceId = requiredText(input.traceId, "Trace ID");
    const executionRunId = requiredText(input.executionRunId, "Execution run ID");
    const verificationId = requiredText(input.verificationId, "Risk verification ID", 200);
    const reviewedOutput = input.reviewedOutput;
    if (!reviewedOutput || typeof reviewedOutput !== "object" || Array.isArray(reviewedOutput)) {
      throw new TypeError("Owner claim review requires the exact structured Data Scout output reviewed by Risk.");
    }

    const verification = (Array.isArray(state.executionVerifications) ? state.executionVerifications : [])
      .find((item) => item.verificationId === verificationId);
    if (!verification
      || verification.taskId !== taskId
      || verification.traceId !== traceId
      || verification.executionRunId !== executionRunId
      || (verification.accountId ?? null) !== accountId
      || verification.reviewerAgentId !== "risk-auditor"
      || verification.reviewedAgentId !== "data-scout"
      || verification.reviewScope !== "source-provenance"
      || verification.verificationStatus !== "passed"
      || verification.claimsIndependentlyVerified !== false
      || typeof verification.reviewedToolInvocationId !== "string"
      || typeof verification.reviewedToolOutputHash !== "string"
      || typeof verification.reviewerToolInvocationId !== "string"
      || typeof verification.reviewerToolOutputHash !== "string"
      || !verification.reviewerStepId) {
      throw new Error("Owner claim review requires the exact passing, account-bound Data Scout source-provenance Risk verification.");
    }

    const task = (Array.isArray(state.tasks) ? state.tasks : []).find((item) => item.taskId === taskId);
    if (!task
      || task.traceId !== traceId
      || task.executionRunId !== executionRunId
      || task.domain !== "finance-news"
      || task.capabilityId !== "finance-news.direct-research"
      || task.canonicalAccountId !== accountId) {
      throw new Error("Owner claim review requires the exact account-bound Finance & News task record.");
    }
    const reviewedOutputHash = await sha256(stableJson(reviewedOutput), "reviewed Data Scout output");
    if (reviewedOutputHash !== verification.reviewedOutputHash) {
      throw new Error("The supplied Data Scout output no longer matches the immutable Risk-reviewed output hash.");
    }
    const receipt = reviewedOutput.entityCoreToolInvocation;
    if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)
      || receipt.invocationId !== verification.reviewedToolInvocationId
      || receipt.outputHash !== verification.reviewedToolOutputHash) {
      throw new Error("The Data Scout output does not carry the exact tool-invocation receipt referenced by Risk.");
    }

    const toolRows = Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [];
    const targetTool = toolRows.find((item) => item.invocationId === verification.reviewedToolInvocationId);
    const riskTool = toolRows.find((item) => item.invocationId === verification.reviewerToolInvocationId);
    const matchesInvocation = (item, agentId, stepId, outputHash) => Boolean(item
      && item.taskId === taskId && item.traceId === traceId && item.executionRunId === executionRunId
      && item.agentId === agentId && item.stepId === stepId && item.accountId === accountId
      && item.status === "succeeded" && item.resultDisposition === "completed"
      && item.outputHash === outputHash && /^sha256:[a-f0-9]{64}$/.test(item.outputHash ?? ""));
    if (!matchesInvocation(targetTool, "data-scout", verification.reviewedStepId, verification.reviewedToolOutputHash)
      || !matchesInvocation(riskTool, "risk-auditor", verification.reviewerStepId, verification.reviewerToolOutputHash)) {
      throw new Error("The exact account-bound Data Scout or Risk Auditor tool invocation is missing, changed, or no longer completed.");
    }

    const synthesis = reviewedOutput.dataScoutSynthesis;
    if (!synthesis || typeof synthesis !== "object" || Array.isArray(synthesis)
      || synthesis.status !== "completed" || !Array.isArray(synthesis.findings)
      || synthesis.findings.length > 5) {
      return { taskId, traceId, executionRunId, verificationId, candidates: [], readiness: "no_completed_source_linked_data_scout_synthesis" };
    }
    const modelInvocation = reviewedOutput.modelInvocation ?? synthesis.modelInvocation;
    if (!modelInvocation || typeof modelInvocation !== "object" || Array.isArray(modelInvocation)
      || modelInvocation.invocationId !== verification.reviewedInvocationId
      || modelInvocation.outputHash !== verification.reviewedModelOutputHash) {
      throw new Error("The Data Scout model invocation does not match the exact model receipt checked by Risk.");
    }

    const sourceRows = Array.isArray(reviewedOutput.sources) ? reviewedOutput.sources : [];
    if (sourceRows.length < 1 || sourceRows.length > 6) {
      return { taskId, traceId, executionRunId, verificationId, candidates: [], readiness: "source_manifest_unavailable" };
    }
    const taskEvidenceIds = new Set(Array.isArray(task.evidenceMemoryIds) ? task.evidenceMemoryIds : []);
    const riskEvidenceIds = new Set(Array.isArray(verification.evidenceRefs) ? verification.evidenceRefs : []);
    const sourceSnapshotFor = async (sourceRef) => {
      const sourceIndex = Number(sourceRef.slice(1)) - 1;
      const source = sourceRows[sourceIndex];
      if (!source || typeof source !== "object" || Array.isArray(source)) {
        throw new Error("A Data Scout finding references a source that is missing from the Risk-reviewed source manifest.");
      }
      let url;
      try { url = new URL(requiredText(source.url, "Source URL", 2_000)); } catch {
        throw new Error("A Data Scout source reference contains a malformed URL.");
      }
      if (url.protocol !== "https:" || url.username || url.password) {
        throw new Error("A Data Scout source reference must remain an HTTPS public source URL.");
      }
      const retrievedAt = requiredText(source.retrievedAt, "Source retrieval timestamp", 80);
      if (!Number.isFinite(Date.parse(retrievedAt))) throw new Error("A Data Scout source retrieval timestamp is invalid.");
      const title = requiredText(source.title, "Source title", 220);
      const publishedAt = typeof source.publishedAt === "string" && source.publishedAt.trim()
        ? source.publishedAt.trim().slice(0, 100) : null;
      const pageStatus = ["retrieved-unverified", "search-snippet-only"].includes(source.pageStatus)
        ? source.pageStatus : "unknown";
      const pageExcerptSha256 = typeof source.pageExcerptSha256 === "string"
        && /^sha256:[a-f0-9]{64}$/.test(source.pageExcerptSha256) ? source.pageExcerptSha256 : null;
      const matchingMemories = (Array.isArray(state.memories) ? state.memories : []).filter((memory) => {
        if (!memory || typeof memory !== "object"
          || !riskEvidenceIds.has(memory.id) || !taskEvidenceIds.has(memory.id)
          || memory.kind !== "research" || memory.verification !== "unverified-source"
          || memory.title !== title.slice(0, 120) || typeof memory.sourceUrl !== "string") return false;
        try {
          const memoryUrl = new URL(memory.sourceUrl);
          return memoryUrl.protocol === "https:"
            && !memoryUrl.username && !memoryUrl.password
            && memoryUrl.toString() === url.toString()
            && memory.source === url.hostname;
        } catch {
          return false;
        }
      });
      if (matchingMemories.length !== 1) {
        throw new Error("Each owner-reviewed claim source must resolve to exactly one saved Entity Core research memory referenced by the passing Risk receipt.");
      }
      const memory = matchingMemories[0];
      if (typeof memory.content !== "string" || !memory.content.trim()
        || typeof memory.recordedAt !== "string" || !Number.isFinite(Date.parse(memory.recordedAt))
        || typeof memory.confidence !== "number" || !Number.isFinite(memory.confidence)) {
        throw new Error("The linked Entity Core source memory is incomplete or malformed.");
      }
      const memoryMaterial = {
        id: memory.id,
        kind: memory.kind,
        title: memory.title,
        content: memory.content,
        source: memory.source,
        sourceUrl: memory.sourceUrl,
        confidence: memory.confidence,
        verification: memory.verification,
        recordedAt: memory.recordedAt,
      };
      const memoryHash = await sha256(stableJson(memoryMaterial), "Entity Core source memory");
      return {
        sourceRef,
        title,
        url: url.toString(),
        publishedAt,
        retrievedAt: new Date(retrievedAt).toISOString(),
        pageStatus,
        pageExcerptSha256,
        memoryId: memory.id,
        memoryHash,
        memoryRecordedAt: new Date(memory.recordedAt).toISOString(),
      };
    };

    const candidates = [];
    for (const [findingIndex, finding] of synthesis.findings.entries()) {
      if (!finding || typeof finding !== "object" || Array.isArray(finding)
        || typeof finding.claim !== "string" || !finding.claim.trim() || finding.claim.length > 360
        || !Array.isArray(finding.sourceRefs) || finding.sourceRefs.length < 1 || finding.sourceRefs.length > 3
        || finding.sourceRefs.some((ref) => typeof ref !== "string" || !/^S[1-6]$/.test(ref))) {
        throw new Error("The Risk-reviewed Data Scout finding is malformed and cannot enter owner review.");
      }
      const sourceRefs = [...new Set(finding.sourceRefs)];
      const sources = await Promise.all(sourceRefs.map(sourceSnapshotFor));
      const candidateMaterial = {
        reviewedStepId: verification.reviewedStepId,
        reviewerStepId: verification.reviewerStepId,
        accountId,
        taskId,
        traceId,
        executionRunId,
        verificationId,
        findingIndex,
        claimText: finding.claim.trim(),
        sourceRefs,
        sources,
        reviewedOutputHash,
        reviewedToolInvocationId: verification.reviewedToolInvocationId,
        reviewedToolOutputHash: verification.reviewedToolOutputHash,
        reviewerToolInvocationId: verification.reviewerToolInvocationId,
        reviewerToolOutputHash: verification.reviewerToolOutputHash,
      };
      const candidateHash = await sha256(stableJson(candidateMaterial), "Data Scout claim candidate");
      candidates.push({
        ...candidateMaterial,
        candidateId: "entity_claim_" + candidateHash.slice("sha256:".length, "sha256:".length + 20),
        candidateHash,
        riskStatus: "passed_integrity_only",
        claimTruthStatus: "not_assessed",
        sourceIndependenceStatus: "not_assessed",
      });
    }
    return {
      taskId,
      traceId,
      executionRunId,
      verificationId,
      candidates,
      readiness: candidates.length ? "risk_passed_unverified_claims_available" : "no_source_linked_claims",
      reviewAuthority: "signed_in_account_local_action",
      claimTruthStatus: "not_assessed",
      sourceIndependenceStatus: "not_assessed",
    };
  }

  async function readConsistentState() {
    await writeQueue;
    return (await options.loadState()) ?? createInitialEntityState();
  }

  async function loadCheckpointRecord(input) {
    const ownerAccountId = await resolvePrivateMemoryAccount(input.accountId);
    const state = await readConsistentState();
    const checkpoint = getEntityAgentCheckpoint(
      state,
      input.agentId,
      input.taskId,
      input.stepId,
      input.executionRunId ?? null,
      ownerAccountId,
    );
    if (!checkpoint) return null;
    if (checkpoint.traceId !== input.traceId) {
      throw new Error("Entity agent checkpoint trace does not match the requested execution identity.");
    }
    return JSON.parse(JSON.stringify(checkpoint));
  }

  function updateState(transform) {
    const operation = writeQueue.then(async () => {
      const current = (await options.loadState()) ?? createInitialEntityState();
      const next = await transform(current);
      if (next === current) return current;
      const persistence = await options.saveState(next);
      if (persistence && typeof persistence === "object" && persistence.supported === false) {
        throw new Error(typeof persistence.message === "string"
          ? persistence.message
          : "Entity agent state could not be persisted.");
      }
      return next;
    });
    writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  const specialistRuntime = createEntityCoreSpecialistStateAdapters({
    readState: readConsistentState,
    updateState,
    requireSignedInAccount,
    getCurrentAccountId: async () => getCurrentAccountId ? getCurrentAccountId() : null,
    now,
    makeId,
  });

  return Object.freeze({
    specialistRuntime,
    memory: Object.freeze({
      async read({ agentId, taskId, objective, limit = 6, accountId }) {
        const ownerAccountId = await resolvePrivateMemoryAccount(accountId);
        const state = await readConsistentState();
        return retrieveEntityAgentMemories(state, agentId, objective ?? taskId, limit, now(), ownerAccountId)
          .map((item) => JSON.parse(JSON.stringify(item.memory)));
      },
      async append({ agentId, taskId, entries, accountId }) {
        if (!Array.isArray(entries) || entries.length > 6) {
          throw new Error("Entity agent memory adapter accepts no more than six records per write.");
        }
        const ownerAccountId = await resolvePrivateMemoryAccount(accountId);
        return updateState((state) => appendEntityAgentMemories(
          state,
          agentId,
          entries,
          now().toISOString(),
          makeId,
          ownerAccountId,
        ));
      },
    }),
    checkpoints: Object.freeze({
      async loadRecord(input) {
        return loadCheckpointRecord(input);
      },
      async load(input) {
        const checkpoint = await loadCheckpointRecord(input);
        return checkpoint ? JSON.parse(JSON.stringify(checkpoint.state)) : null;
      },
      async save(input) {
        const ownerAccountId = await resolvePrivateMemoryAccount(input.accountId);
        const timestamp = typeof input.recordedAt === "string" ? new Date(input.recordedAt) : now();
        if (!Number.isFinite(timestamp.getTime())) {
          throw new Error("Entity agent checkpoint timestamp is invalid.");
        }
        return updateState((state) => recordEntityAgentCheckpoint(state, {
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          executionRunId: input.executionRunId ?? null,
          accountId: ownerAccountId,
          stepId: input.stepId,
          phase: input.phase,
          state: input.state,
          recordedAt: timestamp.toISOString(),
        }, timestamp, makeId));
      },
    }),
    toolInvocations: Object.freeze({
      async start(input) {
        const taskId = requiredText(input.taskId, "Task ID");
        const traceId = requiredText(input.traceId, "Trace ID");
        const executionRunId = requiredText(input.executionRunId, "Execution run ID");
        const stepId = requiredText(input.stepId, "Step ID", 120);
        const agentId = requiredText(input.agentId, "Agent ID", 80);
        const toolId = requiredText(input.toolId, "Tool ID", 120);
        const capabilityId = requiredText(input.capabilityId, "Capability ID", 160);
        const accountId = input.accountId == null ? null : requiredText(input.accountId, "Account ID", 80).toLowerCase();
        if (accountId && !ACCOUNT_UUID.test(accountId)) throw new TypeError("Tool invocation account ID must be a canonical UUID.");
        const contractId = typeof input.contractId === "string" && input.contractId.trim()
          ? input.contractId.trim().slice(0, 200) : null;
        const permissionKeys = [...new Set((Array.isArray(input.permissionKeys) ? input.permissionKeys : [])
          .filter((item) => typeof item === "string" && /^[a-z][a-z0-9._:-]{0,119}$/.test(item)))].slice(0, 24);
        const startedAtUtc = now().toISOString();
        if (!Number.isFinite(Date.parse(startedAtUtc))) throw new Error("Tool invocation start timestamp is invalid.");
        const inputHash = await sha256(stableJson({
          taskId, traceId, executionRunId, stepId, agentId, toolId, capabilityId, accountId,
          contractId, permissionKeys,
          inputManifest: input.inputManifest ?? {},
        }), "tool input");
        const record = {
          invocationId: makeId("entity-tool-invocation"),
          taskId, traceId, executionRunId, stepId, agentId, toolId, capabilityId,
          ...(accountId ? { accountId } : {}),
          ...(contractId ? { contractId } : {}),
          permissionKeys,
          inputHash,
          status: "started",
          startedAtUtc,
        };
        await updateState((state) => {
          const current = Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [];
          if (current.some((item) => item.invocationId === record.invocationId
            || (item.taskId === taskId && item.executionRunId === executionRunId
              && item.stepId === stepId && item.agentId === agentId && item.status === "started"))) {
            throw new Error("Entity Core already has an open tool invocation for this run step.");
          }
          return {
            ...state,
            executionToolInvocations: [...current, record].slice(-MAX_EXECUTION_TOOL_INVOCATIONS),
          };
        });
        return Object.freeze({ ...record });
      },
      async finish(input) {
        const invocationId = requiredText(input.invocationId, "Tool invocation ID", 200);
        const status = input.status;
        if (!["succeeded", "failed", "interrupted"].includes(status)) {
          throw new TypeError("Tool invocation terminal status is invalid.");
        }
        const endedAtUtc = now().toISOString();
        const outputHash = status === "succeeded"
          ? await sha256(stableJson(input.output ?? {}), "tool output") : null;
        const errorCode = status === "succeeded" ? null : safeErrorCode(input.error);
        return updateState((state) => {
          const current = Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [];
          const index = current.findIndex((item) => item.invocationId === invocationId);
          if (index < 0) throw new Error("Entity Core tool invocation start record is missing.");
          const prior = current[index];
          if (prior.status !== "started") {
            if (prior.status === status && prior.outputHash === outputHash && prior.errorCode === errorCode) return state;
            throw new Error("Entity Core tool invocation has already reached a different terminal state.");
          }
          const durationMs = Math.max(0, Date.parse(endedAtUtc) - Date.parse(prior.startedAtUtc));
          const resultDisposition = status === "succeeded"
            ? ({
                completed: "completed",
                blocked: "blocked",
                "waiting-for-input": "waiting_for_input",
                "waiting-for-approval": "waiting_for_approval",
                failed: "failed",
              }[input.output?.taskDisposition] ?? "completed")
            : undefined;
          const next = [...current];
          next[index] = {
            ...prior,
            status,
            endedAtUtc,
            durationMs,
            ...(outputHash ? { outputHash } : {}),
            ...(resultDisposition ? { resultDisposition } : {}),
            ...(errorCode ? { errorCode } : {}),
          };
          return { ...state, executionToolInvocations: next };
        });
      },
      async find(input) {
        const taskId = requiredText(input.taskId, "Task ID");
        const traceId = requiredText(input.traceId, "Trace ID");
        const executionRunId = requiredText(input.executionRunId, "Execution run ID");
        const stepId = requiredText(input.stepId, "Step ID", 120);
        const agentId = requiredText(input.agentId, "Agent ID", 80);
        const accountId = input.accountId == null ? null : requiredText(input.accountId, "Account ID", 80).toLowerCase();
        if (accountId && !ACCOUNT_UUID.test(accountId)) throw new TypeError("Tool invocation account ID must be a canonical UUID.");
        const outputHash = await sha256(stableJson(input.output ?? {}), "reviewed tool output");
        const state = await readConsistentState();
        const rows = (Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [])
          .filter((item) => item.taskId === taskId
            && item.traceId === traceId
            && item.executionRunId === executionRunId
            && item.stepId === stepId
            && item.agentId === agentId
            && (item.accountId ?? null) === accountId
            && item.status === "succeeded"
            && item.outputHash === outputHash)
          .sort((a, b) => Date.parse(b.endedAtUtc ?? b.startedAtUtc) - Date.parse(a.endedAtUtc ?? a.startedAtUtc));
        return rows.length ? JSON.parse(JSON.stringify(rows[0])) : null;
      },
    }),
    verifications: Object.freeze({
      async record(input) {
        const taskId = requiredText(input.taskId, "Task ID");
        const traceId = requiredText(input.traceId, "Trace ID");
        const executionRunId = requiredText(input.executionRunId, "Execution run ID");
        const reviewerAgentId = requiredText(input.reviewerAgentId, "Reviewer agent ID", 80);
        const reviewedAgentId = requiredText(input.reviewedAgentId, "Reviewed agent ID", 80);
        const reviewedStepId = requiredText(input.reviewedStepId, "Reviewed step ID", 120);
        const reviewerStepId = requiredText(input.reviewerStepId, "Reviewer step ID", 120);
        const reviewerToolInvocationId = requiredText(input.reviewerToolInvocationId, "Reviewer tool invocation ID", 200);
        const reviewedToolInvocationId = input.reviewedToolInvocationId == null
          ? null : requiredText(input.reviewedToolInvocationId, "Reviewed tool invocation ID", 200);
        const reviewedToolOutputHash = input.reviewedToolOutputHash == null ? null : requiredText(input.reviewedToolOutputHash, "Reviewed tool output hash", 80);
        if (reviewedToolOutputHash && !/^sha256:[a-f0-9]{64}$/.test(reviewedToolOutputHash)) throw new TypeError("Reviewed tool output hash must be a SHA-256 digest.");
        const accountId = input.accountId == null ? null : requiredText(input.accountId, "Account ID", 80).toLowerCase();
        if (accountId && !ACCOUNT_UUID.test(accountId)) throw new TypeError("Verification account ID must be a canonical UUID.");
        const reviewScope = input.reviewScope ?? "source-provenance";
        if (!["source-provenance", "quantitative-output-integrity", "experience-report-integrity", "commander-output-integrity", "public-research-output-integrity", "connected-system-report-integrity"].includes(reviewScope)) {
          throw new TypeError("Entity Core verification scope is invalid.");
        }
        const reviewedTaskId = input.reviewedTaskId == null ? null : requiredText(input.reviewedTaskId, "Reviewed task ID", 120);
        const reviewedTraceId = input.reviewedTraceId == null ? null : requiredText(input.reviewedTraceId, "Reviewed trace ID", 120);
        const reviewedExecutionRunId = input.reviewedExecutionRunId == null
          ? null : requiredText(input.reviewedExecutionRunId, "Reviewed execution-run ID", 180);
        const hasCrossTaskLineage = reviewedTaskId !== null || reviewedTraceId !== null || reviewedExecutionRunId !== null;
        if (hasCrossTaskLineage && (!reviewedTaskId || !reviewedTraceId || !reviewedExecutionRunId)) {
          throw new Error("Cross-task Risk verification requires the exact reviewed task, trace and execution-run identities.");
        }
        if (hasCrossTaskLineage && (reviewScope !== "source-provenance" || reviewedAgentId !== "data-scout")) {
          throw new Error("Cross-task verification is restricted to Risk Auditor review of a Data Scout source-provenance child task.");
        }
        if (reviewerAgentId !== "risk-auditor" || reviewerAgentId === reviewedAgentId) {
          throw new Error("Independent Entity Core verification requires Risk Auditor reviewing a different agent.");
        }
        if (!["data-scout", "quant-strategist", "commander", "ux-intelligence"].includes(reviewedAgentId)) {
          throw new Error("Entity Core verification target role is not eligible for this review record.");
        }
        if (reviewScope === "source-provenance" && reviewedAgentId !== "data-scout") {
          throw new Error("Entity Core source-provenance records currently accept Data Scout source-collection steps only.");
        }
        if (reviewScope === "quantitative-output-integrity" && reviewedAgentId !== "quant-strategist") {
          throw new Error("Entity Core quantitative-output-integrity records require a Quant Strategist output.");
        }
        if (reviewScope === "experience-report-integrity" && reviewedAgentId !== "ux-intelligence") {
          throw new Error("Entity Core experience-report-integrity records require a UX Intelligence output.");
        }
        if ((reviewScope === "commander-output-integrity" || reviewScope === "public-research-output-integrity" || reviewScope === "connected-system-report-integrity") && reviewedAgentId !== "commander") {
          throw new Error("Entity Core commander report-integrity records require a Commander deliverable.");
        }
        if (reviewScope === "connected-system-report-integrity"
          && (reviewedStepId !== "synthesize-selected-resource-report" || reviewerStepId !== "audit-selected-resource-report")) {
          throw new Error("Connected-system report integrity requires the exact Commander draft and Risk Auditor review steps.");
        }
        const selectedConnectorProvider = input.reviewedOutput?.commanderReport?.connectorEvidenceManifest?.provider;
        if (reviewScope === "connected-system-report-integrity" && !["github", "render"].includes(selectedConnectorProvider)) {
          throw new Error("Connected-system report integrity requires a supported provider in the Commander evidence manifest.");
        }
        if (input.verificationStatus !== undefined
          && !["passed", "failed"].includes(input.verificationStatus)) {
          throw new TypeError("Entity Core verification status is invalid.");
        }
        const verificationStatus = input.verificationStatus ?? "passed";
        const evidenceRefs = normalizedEvidenceRefs(input.evidenceRefs);
        const rawModelInvocation = input.reviewedOutput?.modelInvocation
          ?? input.reviewedOutput?.dataScoutSynthesis?.modelInvocation
          ?? input.reviewedOutput?.quantitativeSynthesis?.modelInvocation;
        let reviewedModelInvocation = null;
        if (rawModelInvocation !== undefined && rawModelInvocation !== null) {
          if (!rawModelInvocation || typeof rawModelInvocation !== "object" || Array.isArray(rawModelInvocation)
            || typeof rawModelInvocation.invocationId !== "string"
            || !rawModelInvocation.invocationId.trim()
            || rawModelInvocation.invocationId.length > 180
            || typeof rawModelInvocation.outputHash !== "string"
            || !/^sha256:[a-f0-9]{64}$/.test(rawModelInvocation.outputHash)) {
            throw new TypeError("Reviewed model invocation reference is malformed.");
          }
          reviewedModelInvocation = {
            invocationId: rawModelInvocation.invocationId.trim(),
            outputHash: rawModelInvocation.outputHash,
          };
        }
        if (input.reviewChecks !== undefined && !Array.isArray(input.reviewChecks)) {
          throw new TypeError("Entity Core verification checks must be an array.");
        }
        if (Array.isArray(input.reviewChecks) && input.reviewChecks.length > 32) {
          throw new RangeError("Entity Core verification is limited to thirty-two deterministic checks.");
        }
        const reviewChecks = [];
        for (const item of input.reviewChecks ?? []) {
          if (!item || typeof item !== "object" || Array.isArray(item)
            || typeof item.checkId !== "string"
            || !/^[a-z][a-z0-9_]{0,79}$/.test(item.checkId)
            || !["passed", "failed", "not_applicable"].includes(item.status)) {
            throw new TypeError("Entity Core verification check is malformed.");
          }
          reviewChecks.push({ checkId: item.checkId, status: item.status });
        }
        if (reviewScope === "quantitative-output-integrity" && !reviewChecks.length) {
          throw new Error("Quantitative-output-integrity verification requires deterministic review checks.");
        }
        if (reviewScope === "experience-report-integrity" && !reviewChecks.length) {
          throw new Error("Experience-report-integrity verification requires deterministic review checks.");
        }
        if (reviewScope === "public-research-output-integrity"
          && (reviewedStepId !== "synthesize-public-evidence" || reviewerStepId !== "audit-public-research-report")) {
          throw new Error("Public-research-output-integrity verification requires the exact Commander synthesis and Risk Auditor review steps.");
        }
        if (reviewScope === "commander-output-integrity" || reviewScope === "connected-system-report-integrity") {
          const expectedCommanderCheckIds = reviewedStepId === "synthesize-finance-report"
            ? COMMANDER_REPORT_REVIEW_CHECK_IDS
            : reviewedStepId === "synthesize-public-evidence"
              ? PUBLIC_RESEARCH_REPORT_REVIEW_CHECK_IDS
              : reviewedStepId === "synthesize-local-document-analysis"
                ? LOCAL_DOCUMENT_REPORT_REVIEW_CHECK_IDS
                : reviewedStepId === "synthesize-selected-resource-report"
                  ? CONNECTOR_REPORT_REVIEW_CHECK_IDS
                  : null;
          const commanderCheckIds = reviewChecks.map((item) => item.checkId);
          if (!expectedCommanderCheckIds
            || commanderCheckIds.length !== expectedCommanderCheckIds.size
            || new Set(commanderCheckIds).size !== expectedCommanderCheckIds.size
            || commanderCheckIds.some((checkId) => !expectedCommanderCheckIds.has(checkId))) {
            throw new Error("Commander-output-integrity verification requires the complete unique deterministic suite for its registered report type.");
          }
        }
        if (reviewScope === "public-research-output-integrity") {
          const publicResearchCheckIds = reviewChecks.map((item) => item.checkId);
          if (publicResearchCheckIds.length !== PUBLIC_RESEARCH_REPORT_REVIEW_CHECK_IDS.size
            || new Set(publicResearchCheckIds).size !== PUBLIC_RESEARCH_REPORT_REVIEW_CHECK_IDS.size
            || publicResearchCheckIds.some((checkId) => !PUBLIC_RESEARCH_REPORT_REVIEW_CHECK_IDS.has(checkId))) {
            throw new Error("Public-research-output-integrity verification requires the complete unique deterministic report-check suite.");
          }
        }
        if (verificationStatus === "passed" && reviewChecks.some((item) => item.status === "failed")) {
          throw new Error("Entity Core cannot persist a passed verification with failed deterministic checks.");
        }
        const reviewedOutputHash = await sha256(stableJson(input.reviewedOutput ?? {}), "reviewed output");
        const reviewOutputBaseHash = await sha256(stableJson({
          summary: typeof input.reviewSummary === "string" ? input.reviewSummary : "",
          evidenceRefs,
          verificationStatus,
          reviewScope,
          reviewChecks,
          reviewedModelInvocation,
          reviewedToolInvocationId,
          reviewedToolOutputHash,
          reviewerToolInvocationId,
          reviewerStepId,
          accountId,
          claimsIndependentlyVerified: false,
        }), "verification output");
        const recordBase = {
          verificationId: makeId("entity-verification"),
          taskId, traceId, executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId,
          reviewedStepId,
          ...(hasCrossTaskLineage ? { reviewedTaskId, reviewedTraceId, reviewedExecutionRunId } : {}),
          reviewScope,
          verificationStatus,
          reviewedOutputHash,
          reviewOutputHash: reviewOutputBaseHash,
          ...(reviewedModelInvocation ? {
            reviewedInvocationId: reviewedModelInvocation.invocationId,
            reviewedModelOutputHash: reviewedModelInvocation.outputHash,
          } : {}),
          reviewerStepId,
          ...(reviewedToolInvocationId ? { reviewedToolInvocationId } : { reviewedToolInvocationId: null }),
          ...(reviewedToolOutputHash ? { reviewedToolOutputHash } : {}),
          reviewerToolInvocationId,
          ...(accountId ? { accountId } : {}),
          ...(reviewChecks.length ? { reviewChecks } : {}),
          claimsIndependentlyVerified: false,
          evidenceRefs,
          recordedAtUtc: now().toISOString(),
        };
        return updateState(async (state) => {
          const toolRows = Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [];
          const accountMatches = (row) => (row?.accountId ?? null) === accountId;
          if (hasCrossTaskLineage) {
            const taskRows = Array.isArray(state.tasks) ? state.tasks : [];
            const reviewerTask = taskRows.find((item) => item.taskId === taskId) ?? null;
            const reviewedTask = taskRows.find((item) => item.taskId === reviewedTaskId) ?? null;
            const parentTaskId = reviewerTask?.parentTaskId ?? null;
            const parentTask = parentTaskId
              ? taskRows.find((item) => item.taskId === parentTaskId) ?? null
              : null;
            if (!reviewerTask || !reviewedTask || !parentTask
              || reviewerTask.traceId !== traceId
              || reviewerTask.executionRunId !== executionRunId
              || reviewerTask.status !== "running"
              || reviewedTask.traceId !== reviewedTraceId
              || reviewedTask.executionRunId !== reviewedExecutionRunId
              || reviewedTask.status !== "completed"
              || reviewedTask.parentTaskId !== parentTaskId
              || parentTask.parentTaskId
              || parentTask.status !== "running"
              || !Array.isArray(parentTask.childTaskIds)
              || !parentTask.childTaskIds.includes(taskId)
              || !parentTask.childTaskIds.includes(reviewedTaskId)
              || reviewerTask.domain !== "finance-news"
              || reviewedTask.domain !== reviewerTask.domain
              || reviewerTask.capabilityId !== "finance-news.direct-research"
              || reviewedTask.capabilityId !== reviewerTask.capabilityId
              || reviewerTask.conversationId !== reviewedTask.conversationId
              || reviewerTask.conversationId !== parentTask.conversationId
              || (reviewerTask.canonicalAccountId ?? null) !== accountId
              || (reviewedTask.canonicalAccountId ?? null) !== accountId
              || (parentTask.canonicalAccountId ?? null) !== accountId) {
              throw new Error("Cross-task Risk verification requires two completed-scope sibling children under the same running Finance & News Commander parent and account.");
            }
          }
          const reviewerInvocation = toolRows.find((item) => item.invocationId === reviewerToolInvocationId);
          if (!reviewerInvocation
            || reviewerInvocation.taskId !== taskId
            || reviewerInvocation.traceId !== traceId
            || reviewerInvocation.executionRunId !== executionRunId
            || reviewerInvocation.stepId !== reviewerStepId
            || reviewerInvocation.agentId !== "risk-auditor"
            || reviewerInvocation.status !== "succeeded"
            || !/^sha256:[a-f0-9]{64}$/.test(reviewerInvocation.outputHash ?? "")
            || !accountMatches(reviewerInvocation)) {
            throw new Error("Risk verification must reference the exact successful, account-bound Risk Auditor tool invocation.");
          }
          if (verificationStatus === "passed" && reviewerInvocation.resultDisposition !== "completed") {
            throw new Error("A passing Risk verification requires a completed disposition for the Risk Auditor tool invocation.");
          }
          if (reviewScope === "public-research-output-integrity"
            && reviewerInvocation.toolId !== "entity-core-public-research-commander-risk-audit") {
            throw new Error("Public-research-output-integrity verification requires the exact public-research Risk Auditor tool invocation.");
          }
          if (reviewScope === "connected-system-report-integrity"
            && reviewerInvocation.toolId !== "entity-core-" + selectedConnectorProvider + "-commander-risk-audit") {
            throw new Error("Connected-system report integrity requires the exact provider-specific Risk Auditor tool invocation.");
          }
          if (reviewerToolInvocationId === reviewedToolInvocationId) {
            throw new Error("Risk Auditor cannot review its own tool invocation.");
          }
          let reviewedToolInvocation = null;
          if (reviewedToolInvocationId) {
            reviewedToolInvocation = toolRows.find((item) => item.invocationId === reviewedToolInvocationId) ?? null;
            if (!reviewedToolInvocation
              || reviewedToolInvocation.taskId !== (reviewedTaskId ?? taskId)
              || reviewedToolInvocation.traceId !== (reviewedTraceId ?? traceId)
              || reviewedToolInvocation.executionRunId !== (reviewedExecutionRunId ?? executionRunId)
              || reviewedToolInvocation.stepId !== reviewedStepId
              || reviewedToolInvocation.agentId !== reviewedAgentId
              || reviewedToolInvocation.status !== "succeeded"
              || !reviewedToolOutputHash
              || reviewedToolInvocation.outputHash !== reviewedToolOutputHash
              || !/^sha256:[a-f0-9]{64}$/.test(reviewedToolInvocation.outputHash ?? "")
              || !accountMatches(reviewedToolInvocation)) {
              throw new Error("Risk verification does not match the exact successful target tool invocation, task, run, step, output hash, or account.");
            }
            if (verificationStatus === "passed" && reviewedToolInvocation.resultDisposition !== "completed") {
              throw new Error("A passing Risk verification requires a completed disposition for the reviewed target tool invocation.");
            }
            if (reviewScope === "public-research-output-integrity"
              && reviewedToolInvocation.toolId !== "entity-core-public-research-synthesis") {
              throw new Error("Public-research-output-integrity verification requires the exact Commander public-research synthesis tool invocation.");
            }
            if (reviewScope === "connected-system-report-integrity"
              && reviewedToolInvocation.toolId !== "entity-core-" + selectedConnectorProvider + "-synthesis") {
              throw new Error("Connected-system report integrity requires the exact provider-specific Commander synthesis tool invocation.");
            }
          } else if (verificationStatus === "passed") {
            throw new Error("A passing Risk verification requires the exact successful target tool invocation.");
          }

          if (reviewedModelInvocation) {
            if (!listModelInvocations) {
              throw new Error("Risk verification cannot validate a model invocation because the persisted Model Centre ledger is unavailable.");
            }
            const modelRows = await listModelInvocations({ taskId, limit: 500 });
            const modelInvocation = Array.isArray(modelRows)
              ? modelRows.find((item) => item?.invocationId === reviewedModelInvocation.invocationId)
              : null;
            if (!modelInvocation
              || modelInvocation.status !== "succeeded"
              || modelInvocation.agentId !== reviewedAgentId
              || modelInvocation.taskId !== taskId
              || modelInvocation.stepId !== reviewedStepId
              || modelInvocation.executionRunId !== executionRunId
              || modelInvocation.outputHash !== reviewedModelInvocation.outputHash
              || (modelInvocation.accountId ?? null) !== accountId) {
              throw new Error("Risk verification does not match the persisted Model Centre invocation, task, run, step, role, output hash, or account.");
            }
          }

          const reviewOutputHash = await sha256(stableJson({
            reviewOutputBaseHash,
            reviewerToolOutputHash: reviewerInvocation.outputHash,
          }), "verified reviewer output");
          const record = {
            ...recordBase,
            reviewOutputHash,
            reviewerToolOutputHash: reviewerInvocation.outputHash,
          };
          const current = Array.isArray(state.executionVerifications) ? state.executionVerifications : [];
          const duplicate = current.find((item) => item.taskId === taskId
            && item.executionRunId === executionRunId
            && (item.reviewedTaskId ?? null) === reviewedTaskId
            && item.reviewedStepId === reviewedStepId
            && item.reviewedAgentId === reviewedAgentId
            && item.reviewerAgentId === reviewerAgentId
            && (item.reviewScope ?? "source-provenance") === reviewScope
            && (item.accountId ?? null) === accountId);
          if (duplicate) {
            if (duplicate.reviewedOutputHash === reviewedOutputHash
              && duplicate.reviewOutputHash === reviewOutputHash
              && duplicate.reviewedToolInvocationId === reviewedToolInvocationId
              && duplicate.reviewedToolOutputHash === reviewedToolOutputHash
              && duplicate.reviewerToolInvocationId === reviewerToolInvocationId
              && (duplicate.reviewedTaskId ?? null) === reviewedTaskId
              && (duplicate.reviewedTraceId ?? null) === reviewedTraceId
              && (duplicate.reviewedExecutionRunId ?? null) === reviewedExecutionRunId
              && (duplicate.accountId ?? null) === accountId) return state;
            throw new Error("Entity Core refuses a conflicting independent-verification retry.");
          }
          return {
            ...state,
            executionVerifications: [...current, record].slice(-MAX_EXECUTION_VERIFICATIONS),
          };
        });
      },
    }),
    claimDispositions: Object.freeze({
      async project(input) {
        const accountId = await requireSignedInAccount(input?.accountId);
        const state = await readConsistentState();
        return projectClaimCandidatesFromState(state, input, accountId);
      },
      async list(input = {}) {
        const accountId = await requireSignedInAccount(input.accountId);
        const state = await readConsistentState();
        const rows = Array.isArray(state.executionClaimDispositions) ? state.executionClaimDispositions : [];
        return rows.filter((item) =>
          item.accountId === accountId
          && (!input.taskId || item.taskId === input.taskId)
          && (!input.verificationId || item.verificationId === input.verificationId)
          && (!input.candidateId || item.candidateId === input.candidateId)
        ).sort((left, right) =>
          Number(left.revision ?? 0) - Number(right.revision ?? 0)
          || String(left.createdAtUtc ?? "").localeCompare(String(right.createdAtUtc ?? ""))
        ).slice(-Math.max(1, Math.min(200, Number(input.limit ?? 100) || 100)))
          .map((item) => JSON.parse(JSON.stringify(item)));
      },
      async record(input) {
        const allowedKeys = new Set([
          "accountId", "taskId", "traceId", "executionRunId", "verificationId",
          "reviewedOutput", "candidateId", "disposition", "rationale", "requestId",
          "expectedPreviousDispositionId",
        ]);
        if (!input || typeof input !== "object" || Array.isArray(input)
          || Object.keys(input).some((key) => !allowedKeys.has(key))) {
          throw new Error("Only the account, task, Risk verification, reviewed source output, candidate, disposition, rationale and revision keys may be submitted.");
        }
        if (!Object.prototype.hasOwnProperty.call(input, "expectedPreviousDispositionId")) {
          throw new Error("expectedPreviousDispositionId is required; use null for the first owner disposition.");
        }
        const accountId = await requireSignedInAccount(input.accountId);
        const taskId = requiredText(input.taskId, "Task ID");
        const traceId = requiredText(input.traceId, "Trace ID");
        const executionRunId = requiredText(input.executionRunId, "Execution run ID");
        const verificationId = requiredText(input.verificationId, "Risk verification ID", 200);
        const candidateId = requiredText(input.candidateId, "Candidate ID", 80);
        if (!/^entity_claim_[a-f0-9]{20}$/.test(candidateId)) {
          throw new Error("candidateId must identify a canonical Entity Core source claim.");
        }
        const disposition = requiredText(input.disposition, "Owner disposition", 40);
        if (!["supported_after_review", "rejected_after_review", "more_evidence_required"].includes(disposition)) {
          throw new Error("The owner disposition is not supported.");
        }
        const rationale = requiredText(input.rationale, "Human review rationale", 1_500);
        if (rationale.length < 20) throw new Error("A human review rationale must contain at least 20 characters.");
        const requestId = requiredText(input.requestId, "Request ID", 120);
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{15,119}$/.test(requestId)) {
          throw new Error("requestId must be a client-generated idempotency key of 16 to 120 safe characters.");
        }
        const expectedPreviousDispositionId = input.expectedPreviousDispositionId === null
          ? null : requiredText(input.expectedPreviousDispositionId, "Expected previous disposition ID", 200);
        const initialState = await readConsistentState();
        const initialProjection = await projectClaimCandidatesFromState(initialState, {
          ...input, taskId, traceId, executionRunId, verificationId,
        }, accountId);
        const initialMatches = initialProjection.candidates.filter((candidate) => candidate.candidateId === candidateId);
        if (initialMatches.length !== 1) {
          throw new Error("The exact Risk-reviewed source claim is no longer eligible for owner review. Refresh the Entity Core task before deciding.");
        }
        let savedRecord = null;
        await updateState(async (state) => {
          await requireSignedInAccount(accountId);
          const currentProjection = await projectClaimCandidatesFromState(state, {
            ...input, taskId, traceId, executionRunId, verificationId,
          }, accountId);
          const matches = currentProjection.candidates.filter((candidate) =>
            candidate.candidateId === candidateId && candidate.candidateHash === initialMatches[0].candidateHash);
          if (matches.length !== 1) throw new Error("The exact Risk-reviewed candidate changed before the owner decision was committed.");
          const candidate = matches[0];
          const history = Array.isArray(state.executionClaimDispositions)
            ? state.executionClaimDispositions : [];
          const existingRequest = history.find((item) => item.requestId === requestId);
          if (existingRequest) {
            const sameRequest = existingRequest.accountId === accountId
              && existingRequest.taskId === taskId
              && existingRequest.traceId === traceId
              && existingRequest.executionRunId === executionRunId
              && existingRequest.verificationId === verificationId
              && existingRequest.candidateId === candidateId
              && existingRequest.candidateHash === candidate.candidateHash
              && existingRequest.disposition === disposition
              && existingRequest.rationale === rationale
              && existingRequest.expectedPreviousDispositionId === expectedPreviousDispositionId;
            if (!sameRequest) throw new Error("requestId was already used for a different owner disposition.");
            savedRecord = { ...existingRequest, replayed: true };
            return state;
          }
          const prior = history.filter((item) => item.accountId === accountId
            && item.taskId === taskId && item.verificationId === verificationId
            && item.candidateId === candidateId);
          const latest = prior.reduce((current, item) =>
            !current || Number(item.revision ?? 0) > Number(current.revision ?? 0) ? item : current, null);
          const latestId = typeof latest?.dispositionId === "string" ? latest.dispositionId : null;
          if (latestId !== expectedPreviousDispositionId) {
            throw new Error("The expected previous owner disposition does not match the latest saved decision. Reload the review history before revising it.");
          }
          if (history.length >= MAX_EXECUTION_CLAIM_DISPOSITIONS) {
            throw new Error("Entity Core's bounded append-only owner disposition history is full; no prior record was deleted.");
          }
          const createdAtUtc = now().toISOString();
          const record = {
            dispositionId: makeId("entity-claim-disposition"),
            accountId,
            taskId,
            traceId,
            executionRunId,
            verificationId,
            reviewerAgentId: "risk-auditor",
            reviewedAgentId: "data-scout",
            reviewedStepId: candidate.reviewedStepId ?? String(candidate.reviewedStepId ?? ""),
            reviewerStepId: candidate.reviewerStepId ?? String(candidate.reviewerStepId ?? ""),
            reviewedToolInvocationId: candidate.reviewedToolInvocationId,
            reviewedToolOutputHash: candidate.reviewedToolOutputHash,
            reviewerToolInvocationId: candidate.reviewerToolInvocationId,
            reviewerToolOutputHash: candidate.reviewerToolOutputHash,
            reviewedOutputHash: candidate.reviewedOutputHash,
            candidateId,
            candidateHash: candidate.candidateHash,
            claimText: candidate.claimText,
            sourceRefs: candidate.sourceRefs,
            sources: candidate.sources,
            disposition,
            rationale,
            reviewerType: "signed_in_account_owner",
            reviewAuthority: "signed_in_account_local_action",
            claimTruthStatus: "not_assessed",
            sourceIndependenceStatus: "not_assessed",
            automatedVerification: "not_performed",
            quantitativeApproval: "not_approved",
            requestId,
            expectedPreviousDispositionId,
            supersedesDispositionId: latestId,
            revision: Number(latest?.revision ?? 0) + 1,
            createdAtUtc,
          };
          savedRecord = record;
          return { ...state, executionClaimDispositions: [...history, record] };
        });
        if (!savedRecord) throw new Error("Entity Core did not return the saved owner disposition.");
        return savedRecord;
      },
    }),
    workspaces: Object.freeze({
      async load({ agentId, taskId, traceId, accountId }) {
        const ownerAccountId = await resolvePrivateMemoryAccount(accountId);
        const state = await readConsistentState();
        const workspace = getEntityAgentWorkspace(state, agentId, taskId, traceId, ownerAccountId);
        return workspace
          ? JSON.parse(JSON.stringify(workspace))
          : {
            agentId,
            taskId,
            traceId,
            artifacts: [],
            updatedAt: now().toISOString(),
          };
      },
      async append(input) {
        const ownerAccountId = await resolvePrivateMemoryAccount(input.accountId);
        return updateState((state) => recordEntityAgentWorkspaceArtifacts(state, {
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          stepId: input.stepId,
          entries: input.entries,
          accountId: ownerAccountId,
        }, now(), makeId));
      },
    }),
  });
}
