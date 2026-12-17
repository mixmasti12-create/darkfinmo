import { ENTITY_CORE_AGENT_IDS, createEntityCoreAgentRuntime } from "./entity-core-agent-runtime.mjs";
import { createEntityCoreAgentStateAdapters } from "./entity-core-agent-state-adapters.mjs";
import { verifyEntityCoreExperienceReview } from "./entity-core-experience-review-audit.mjs";
import {
  ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,
  ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID,
  ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID,
  ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID,
} from "./entity-core-quant-benchmark-contract.mjs";

const AGENT_EXECUTOR_PREFIX = "entity-core-agent:";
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
    ...(typeof options.listModelInvocations === "function" ? { listModelInvocations: options.listModelInvocations } : {}),
    ...(typeof options.getCurrentAccountId === "function" ? { getCurrentAccountId: options.getCurrentAccountId } : {}),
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
    const priorOutputs = Array.isArray(input.priorOutputs) ? input.priorOutputs : [];
    const toolContract = (Array.isArray(input.skills) ? input.skills : [])
      .flatMap((skill) => Array.isArray(skill?.requiredToolContracts) ? skill.requiredToolContracts : [])
      .find((contract) => contract?.executorId === binding.executorId);
    const invocation = typeof input.task?.executionRunId === "string" && input.task.executionRunId
      ? await stateAdapters.toolInvocations.start({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          stepId: input.step.stepId,
          agentId,
          accountId: typeof userContext.entityCoreCanonicalAccountId === "string" ? userContext.entityCoreCanonicalAccountId : null,
          toolId: binding.executorId,
          capabilityId,
          contractId: typeof toolContract?.contractId === "string" ? toolContract.contractId : null,
          permissionKeys: Array.isArray(toolContract?.permissionKeys) ? toolContract.permissionKeys : [],
          inputManifest: {
            priorOutputs: priorOutputs.map((item) => ({
              stepId: item?.stepId,
              agentId: item?.agentId,
              summary: typeof item?.output?.summary === "string" ? item.output.summary : "",
              evidenceRefs: Array.isArray(item?.output?.evidenceRefs) ? item.output.evidenceRefs : [],
            })),
          },
        })
      : null;
    let invocationFinished = false;
    const pendingVerifications = [];
    const accountId = typeof userContext.entityCoreCanonicalAccountId === "string"
      ? userContext.entityCoreCanonicalAccountId : null;
    const queueVerification = async (verification) => {
      const receipt = verification.reviewedOutput?.entityCoreToolInvocation;
      pendingVerifications.push({
        ...verification,
        reviewedToolInvocationId: typeof receipt?.invocationId === "string" ? receipt.invocationId : null,
        reviewedToolOutputHash: typeof receipt?.outputHash === "string" ? receipt.outputHash : null,
        reviewerStepId: input.step.stepId,
        accountId,
      });
    };
    try {
      const output = await capabilityExecutor({
        task: input.task,
        step: { ...input.step, agentId, executorId: binding.executorId },
        context: {
          ...userContext,
          entityAgent: {
            agentId,
            identity: input.identity,
            privateMemory: input.privateMemory,
            resumeCheckpoint: input.resumeCheckpoint,
            skills: input.skills,
            workspace: input.workspace,
            modelCentre: input.modelCentre,
          },
        },
        priorOutputs,
      });
      let finalOutput = output;
      const reviewedStepId = binding.executorId === "entity-core-public-research-risk-audit"
        ? "collect-public-evidence"
        : binding.executorId === "entity-core-finance-news-risk-audit"
          && input.step.stepId === "audit-finance-evidence"
          ? "collect-finance-evidence"
          : null;
      if (agentId === "risk-auditor" && reviewedStepId && output?.taskDisposition === "completed") {
        const reviewed = priorOutputs.find((item) =>
          item?.stepId === reviewedStepId && item?.agentId === "data-scout"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const crossTaskReview = binding.executorId === "entity-core-finance-news-risk-audit"
          && input.step.stepId === "audit-finance-evidence"
          && userContext.entityCoreReviewedChildTask
          && typeof userContext.entityCoreReviewedChildTask === "object"
          && !Array.isArray(userContext.entityCoreReviewedChildTask)
          ? userContext.entityCoreReviewedChildTask : null;
        const reviewedOutput = reviewed?.output
          ?? (crossTaskReview?.output && typeof crossTaskReview.output === "object"
            && !Array.isArray(crossTaskReview.output) ? crossTaskReview.output : null);
        const crossTaskIdentity = crossTaskReview
          && typeof crossTaskReview.taskId === "string"
          && typeof crossTaskReview.traceId === "string"
          && typeof crossTaskReview.executionRunId === "string"
          && crossTaskReview.stepId === reviewedStepId
          ? {
              reviewedTaskId: crossTaskReview.taskId,
              reviewedTraceId: crossTaskReview.traceId,
              reviewedExecutionRunId: crossTaskReview.executionRunId,
            } : null;
        if (!reviewedOutput || (crossTaskReview && !crossTaskIdentity)) {
          throw new Error("Risk Auditor completed without an exact same-task dependency or verified Data Scout child-task reference.");
        }
        const evidenceRefs = Array.isArray(output.evidenceRefs)
          ? output.evidenceRefs.filter((item) => typeof item === "string") : [];
        const emptyPublicResearchDisposition = capabilityId === "general.public-web-research"
          && output?.taskDisposition === "completed"
          && output?.sourceDisposition === "no_sources"
          && output?.reviewedSourceCount === 0
          && output?.acceptedSourceCount === 0
          && output?.rejectedSourceCount === 0
          && evidenceRefs.length === 0
          && reviewedOutput?.sourceDisposition === "no_sources"
          && reviewedOutput?.sourceCount === 0
          && Array.isArray(reviewedOutput?.sources)
          && reviewedOutput.sources.length === 0;
        if (emptyPublicResearchDisposition) {
          // A completed, independently reviewed empty search is an abstention,
          // not a failed provenance check and never evidence that a claim is true.
          // Do not create a "passed source provenance" receipt with no sources.
          finalOutput = {
            ...output,
            sourceProvenanceStatus: "no_sources",
            summary: "Risk Auditor confirmed that Data Scout returned zero usable public source leads. No publisher claim was verified; Commander must publish an explicit retrieval-only limitation report.",
          };
        } else {
          const sourceVerified = output?.taskDisposition === "completed"
            && Boolean(reviewedOutput)
            && evidenceRefs.length > 0;
          await queueVerification({
            taskId: input.task.taskId,
            traceId: input.task.traceId,
            executionRunId: input.task.executionRunId,
            reviewerAgentId: "risk-auditor",
            reviewedAgentId: "data-scout",
            reviewedStepId,
            ...(crossTaskIdentity ?? {}),
            reviewScope: "source-provenance",
            reviewedOutput,
            reviewSummary: output.summary,
            evidenceRefs,
            verificationStatus: sourceVerified ? "passed" : "failed",
          });
          finalOutput = sourceVerified
            ? { ...output, sourceProvenanceStatus: "passed" }
            : {
                ...output,
                taskDisposition: "blocked",
                summary: "Risk Auditor blocked Quant because the Data Scout source-provenance review did not pass.",
                error: "Source provenance evidence was missing or the Risk review did not complete.",
                sourceProvenanceStatus: "failed",
              };
        }
      }

      const quantStepExpected = binding.executorId === "entity-core-finance-news-risk-audit"
        && input.step.stepId === "audit-finance-quantitative-output"
        && bindings.has("analyze-finance-instrument");
      if (agentId === "risk-auditor" && quantStepExpected) {
        const reviewedQuant = priorOutputs.find((item) =>
          item?.stepId === "analyze-finance-instrument"
          && item?.agentId === "quant-strategist"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const material = reviewedQuant?.output?.quantitativeReviewMaterial ?? null;
        const { reviewEntityCoreQuantitativeOutput } = await import("./entity-core-quantitative-review.mjs");
        const materialReview = reviewEntityCoreQuantitativeOutput(material);
        const chatReview = output?.quantitativeReview && typeof output.quantitativeReview === "object"
          && !Array.isArray(output.quantitativeReview) ? output.quantitativeReview : null;
        const chatReviewChecks = Array.isArray(chatReview?.checks) ? chatReview.checks : [];
        const quantCommentaryCompleted = reviewedQuant?.output?.quantitativeSynthesis?.status === "completed";
        const requiredQuantCommentaryChecks = quantCommentaryCompleted
          ? [
              "quant_synthesis_status_explicit",
              "quant_synthesis_summary_safe",
              "quant_synthesis_summary_citations_bound",
              "quant_synthesis_observations_safe_and_cited",
              "quant_synthesis_gaps_bounded_and_safe",
              "quant_synthesis_invocation_receipt_valid",
              "quant_synthesis_invocation_persisted_for_exact_task_step",
              "quant_synthesis_report_matches_reviewed_fields",
            ]
          : [
              "quant_synthesis_status_explicit",
              "quant_synthesis_commentary_not_accepted",
            ];
        const quantCommentaryChecksComplete = requiredQuantCommentaryChecks.every((checkId) =>
          chatReviewChecks.some((item) => item?.checkId === checkId
            && (quantCommentaryCompleted ? item.status === "passed"
              : checkId === "quant_synthesis_commentary_not_accepted"
                ? item.status === "not_applicable" : item.status === "passed")));
        const normalizedQuantCommentaryChecks = requiredQuantCommentaryChecks.map((checkId) => {
          const recorded = chatReviewChecks.find((item) => item?.checkId === checkId);
          const accepted = quantCommentaryCompleted
            ? recorded?.status === "passed"
            : checkId === "quant_synthesis_commentary_not_accepted"
              ? recorded?.status === "not_applicable"
              : recorded?.status === "passed";
          return { checkId, status: accepted ? recorded.status : "failed" };
        });
        const chatReviewPassed = chatReview?.verificationStatus === "passed"
          && chatReviewChecks.length > 0
          && chatReviewChecks.every((item) => ["passed", "not_applicable"].includes(item?.status))
          && quantCommentaryChecksComplete;
        const persistedInvocationCheckPassed = chatReviewChecks.some((item) =>
          item?.checkId === "quant_synthesis_invocation_persisted_for_exact_task_step"
          && item.status === "passed");
        const quantVerified = output?.taskDisposition === "completed"
          && Boolean(reviewedQuant)
          && materialReview.verificationStatus === "passed"
          && chatReviewPassed
          && (!quantCommentaryCompleted || persistedInvocationCheckPassed);
        const reviewSummary = !reviewedQuant
          ? "Quantitative-output integrity review failed: the planned Quant Strategist step output was missing from Risk Auditor's dependency evidence."
          : output?.taskDisposition !== "completed"
            ? "Quantitative-output integrity review failed because Risk Auditor's own source audit did not complete."
            : !chatReviewPassed
              ? "Quantitative-output integrity review failed because the exact commentary review receipt was missing or invalid."
              : chatReview.summary + " " + materialReview.summary;
        const reviewChecks = [
          ...(reviewedQuant ? [] : [{ checkId: "quant_step_output_present", status: "failed" }]),
          ...(output?.taskDisposition === "completed" ? [] : [
            { checkId: "risk_audit_step_completed", status: "failed" },
          ]),
          ...(chatReviewChecks.length
            ? chatReviewChecks.filter((item) => !requiredQuantCommentaryChecks.includes(item?.checkId))
            : [{ checkId: "quantitative_commentary_review_receipt_present", status: "failed" }]),
          ...normalizedQuantCommentaryChecks,
          {
            checkId: "agent_runtime_quantitative_material_rechecked",
            status: materialReview.verificationStatus === "passed" ? "passed" : "failed",
          },
          ...(quantCommentaryCompleted && !persistedInvocationCheckPassed
            && !chatReviewChecks.some((item) => item?.checkId === "quant_synthesis_invocation_persisted_for_exact_task_step")
            ? [{ checkId: "quant_synthesis_invocation_persisted_for_exact_task_step", status: "failed" }]
            : []),
        ];
        const quantEvidenceRefs = Array.isArray(reviewedQuant?.output?.evidenceRefs)
          ? reviewedQuant.output.evidenceRefs.filter((item) => typeof item === "string") : [];
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "quant-strategist",
          reviewedStepId: "analyze-finance-instrument",
          reviewScope: "quantitative-output-integrity",
          reviewedOutput: reviewedQuant?.output ?? {
            summary: "The planned Quant Strategist output was not available.",
            evidenceRefs: [],
            quantitativeReviewMaterial: null,
          },
          reviewSummary,
          reviewChecks,
          evidenceRefs: quantEvidenceRefs,
          verificationStatus: quantVerified ? "passed" : "failed",
        });
        if (output?.taskDisposition === "completed" && !quantVerified) {
          finalOutput = {
            ...output,
            taskDisposition: "blocked",
            summary: "Risk Auditor blocked Commander synthesis because the Quant Strategist output did not pass the quantitative-output integrity review.",
            error: "Quantitative-output integrity review failed or its review material was missing.",
            quantitativeReviewStatus: "failed",
          };
        } else if (output?.taskDisposition === "completed") {
          finalOutput = {
            ...output,
            summary: (typeof output.summary === "string" ? output.summary : "Risk Auditor completed the finance evidence review.")
              + " Quantitative-output integrity checks passed; underlying publisher and market claims were not independently verified.",
            quantitativeReviewStatus: "passed",
          };
        }
      }

      const quantStandardBenchmarkRiskExpected = binding.executorId === "entity-core-finance-news-risk-audit"
        && input.step.stepId === ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID
        && bindings.has(ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID);
      if (agentId === "risk-auditor" && quantStandardBenchmarkRiskExpected) {
        const reviewedQuant = priorOutputs.find((item) =>
          item?.stepId === ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID
          && item?.agentId === "quant-strategist"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const { evaluateEntityCoreQuantStandardBenchmarkReview } = await import("./entity-core-quant-standard-benchmark-runtime.mjs");
        const evaluation = await evaluateEntityCoreQuantStandardBenchmarkReview({
          task: input.task,
          quantOutput: reviewedQuant?.output ?? null,
          riskOutput: output,
          accountId,
          listModelInvocations: options.listModelInvocations,
        });
        const quantVerified = output?.taskDisposition === "completed"
          && Boolean(reviewedQuant)
          && evaluation.verificationStatus === "passed";
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "quant-strategist",
          reviewedStepId: ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,
          reviewScope: "quantitative-output-integrity",
          reviewedOutput: reviewedQuant?.output ?? {
            summary: "The registered Quant standard benchmark output was missing.",
            modelInvocation: null,
            quantStandardBenchmarkArtifact: null,
          },
          reviewSummary: evaluation.summary,
          reviewChecks: evaluation.reviewChecks,
          evidenceRefs: [],
          verificationStatus: quantVerified ? "passed" : "failed",
        });
        finalOutput = quantVerified
          ? {
              ...output,
              summary: evaluation.summary,
              quantitativeReviewStatus: "passed",
              quantStandardBenchmarkVerification: {
                status: "passed",
                artifactHash: evaluation.artifactHash,
                checks: evaluation.reviewChecks,
              },
            }
          : {
              ...output,
              taskDisposition: "blocked",
              summary: evaluation.summary,
              error: "Risk Auditor rejected the standard Quant benchmark artifact or its exact task/run/model invocation lineage.",
              quantitativeReviewStatus: "failed",
              quantStandardBenchmarkVerification: {
                status: "failed",
                artifactHash: evaluation.artifactHash,
                checks: evaluation.reviewChecks,
              },
            };
      }

      const quantComplexBenchmarkRiskExpected = binding.executorId === "entity-core-finance-news-risk-audit"
        && input.step.stepId === ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID
        && bindings.has(ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID);
      if (agentId === "risk-auditor" && quantComplexBenchmarkRiskExpected) {
        const reviewedQuant = priorOutputs.find((item) =>
          item?.stepId === ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID
          && item?.agentId === "quant-strategist"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const { evaluateEntityCoreQuantComplexBenchmarkReview } = await import("./entity-core-quant-complex-benchmark-runtime.mjs");
        const evaluation = await evaluateEntityCoreQuantComplexBenchmarkReview({
          task: input.task,
          quantOutput: reviewedQuant?.output ?? null,
          riskOutput: output,
          accountId,
          listModelInvocations: options.listModelInvocations,
        });
        const quantVerified = output?.taskDisposition === "completed"
          && Boolean(reviewedQuant)
          && evaluation.verificationStatus === "passed";
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "quant-strategist",
          reviewedStepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID,
          reviewScope: "quantitative-output-integrity",
          reviewedOutput: reviewedQuant?.output ?? {
            summary: "The registered Quant complex benchmark output was missing.",
            modelInvocation: null,
            quantComplexBenchmarkArtifact: null,
          },
          reviewSummary: evaluation.summary,
          reviewChecks: evaluation.reviewChecks,
          evidenceRefs: [],
          verificationStatus: quantVerified ? "passed" : "failed",
        });
        finalOutput = quantVerified
          ? {
              ...output,
              summary: evaluation.summary,
              quantitativeReviewStatus: "passed",
              quantComplexBenchmarkVerification: {
                status: "passed",
                artifactHash: evaluation.artifactHash,
                checks: evaluation.reviewChecks,
              },
            }
          : {
              ...output,
              taskDisposition: "blocked",
              summary: evaluation.summary,
              error: "Risk Auditor rejected the complex Quant benchmark artifact or its exact task/run/model invocation lineage.",
              quantitativeReviewStatus: "failed",
              quantComplexBenchmarkVerification: {
                status: "failed",
                artifactHash: evaluation.artifactHash,
                checks: evaluation.reviewChecks,
              },
            };
      }

      const uxReviewExpected = binding.executorId === "entity-core-ux-review-risk-audit"
        && bindings.has("review-first-party-experience");
      if (agentId === "risk-auditor" && uxReviewExpected) {
        const reviewedUx = priorOutputs.find((item) =>
          item?.stepId === "review-first-party-experience"
          && item?.agentId === "ux-intelligence"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const observation = typeof userContext.entityCoreUxObservation === "string"
          ? userContext.entityCoreUxObservation : "";
        const review = verifyEntityCoreExperienceReview(
          observation,
          reviewedUx?.output?.experienceReviewMaterial ?? null,
        );
        const riskStepCompleted = output?.taskDisposition === "completed";
        const reviewChecks = [
          ...review.checks,
          { checkId: "risk_audit_step_completed", status: riskStepCompleted ? "passed" : "failed" },
          ...(!reviewedUx ? [{ checkId: "ux_step_output_present", status: "failed" }] : []),
        ];
        const uxVerified = riskStepCompleted
          && Boolean(reviewedUx)
          && review.verificationStatus === "passed";
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "ux-intelligence",
          reviewedStepId: "review-first-party-experience",
          reviewScope: "experience-report-integrity",
          reviewedOutput: reviewedUx?.output ?? {
            summary: "UX Intelligence did not return a review report.",
            evidenceRefs: [],
            experienceReviewMaterial: null,
          },
          reviewSummary: uxVerified
            ? review.summary
            : "Experience-report integrity verification failed. " + review.summary,
          reviewChecks,
          evidenceRefs: [],
          verificationStatus: uxVerified ? "passed" : "failed",
        });
        if (riskStepCompleted && !uxVerified) {
          finalOutput = {
            ...output,
            taskDisposition: "blocked",
            summary: "Risk Auditor blocked Entity Core completion because the UX Intelligence report failed independent integrity verification.",
            error: "The first-party experience report was missing or inconsistent with the supplied observations.",
            experienceReviewStatus: "failed",
          };
        } else if (uxVerified) {
          finalOutput = {
            ...output,
            summary: (typeof output.summary === "string" ? output.summary : "Risk Auditor completed the experience-report review.")
              + " Deterministic report integrity passed; live interface behavior, WCAG conformance and usability were not tested.",
            experienceReviewStatus: "passed",
          };
        }
      }

      const commanderReportExpected = binding.executorId === "entity-core-finance-news-commander-risk-audit"
        && bindings.has("synthesize-finance-report");
      const publicResearchCommanderReportExpected = binding.executorId === "entity-core-public-research-commander-risk-audit"
        && bindings.has("synthesize-public-evidence");
      const localDocumentCommanderReportExpected = binding.executorId === "entity-core-local-documents-commander-risk-audit"
        && bindings.has("synthesize-local-document-analysis");
      const selectedConnectorCommanderReportExpected = [
        "entity-core-github-commander-risk-audit",
        "entity-core-render-commander-risk-audit",
      ].includes(binding.executorId) && bindings.has("synthesize-selected-resource-report");
      if (agentId === "risk-auditor" && commanderReportExpected) {
        const reviewedCommander = priorOutputs.find((item) =>
          item?.stepId === "synthesize-finance-report"
          && item?.agentId === "commander"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const rawChecks = Array.isArray(output?.commanderReportReview?.checks)
          ? output.commanderReportReview.checks : [];
        const validChecksById = new Map(rawChecks
          .filter((item) => item && typeof item === "object" && !Array.isArray(item)
            && typeof item.checkId === "string"
            && COMMANDER_REPORT_REVIEW_CHECK_IDS.has(item.checkId)
            && ["passed", "failed", "not_applicable"].includes(item.status))
          .map((item) => [item.checkId, item]));
        const reviewChecks = Array.from(COMMANDER_REPORT_REVIEW_CHECK_IDS, (checkId) => ({
          checkId,
          status: reviewedCommander && validChecksById.get(checkId)?.status === "passed" ? "passed" : "failed",
        }));
        const checksPassed = reviewChecks.every((item) => item.status === "passed");
        const commanderVerified = output?.taskDisposition === "completed"
          && Boolean(reviewedCommander?.output?.commanderReport)
          && checksPassed;
        const reviewSummary = commanderVerified
          ? (typeof output.summary === "string" ? output.summary : "Risk Auditor verified the Commander report.")
          : "Commander-output integrity review failed: the report, accepted-evidence references, deterministic rebuild or required limitations did not pass.";
        const evidenceRefs = Array.isArray(reviewedCommander?.output?.evidenceRefs)
          ? reviewedCommander.output.evidenceRefs.filter((item) => typeof item === "string") : [];
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "commander",
          reviewedStepId: "synthesize-finance-report",
          reviewScope: "commander-output-integrity",
          reviewedOutput: reviewedCommander?.output ?? {
            summary: "Commander did not return a Finance & News report.",
            evidenceRefs: [],
          },
          reviewSummary,
          reviewChecks,
          evidenceRefs,
          verificationStatus: commanderVerified ? "passed" : "failed",
        });
        finalOutput = commanderVerified
          ? {
              ...output,
              summary: reviewSummary + " Underlying market and publisher claims remain unverified.",
              commanderReportIntegrityStatus: "passed",
            }
          : {
              ...output,
              taskDisposition: "blocked",
              summary: "Risk Auditor blocked publication because the Commander Finance & News report failed deterministic integrity verification.",
              error: reviewSummary,
              commanderReportIntegrityStatus: "failed",
            };
      }


      if (agentId === "risk-auditor" && publicResearchCommanderReportExpected) {
        const reviewedCommander = priorOutputs.find((item) =>
          item?.stepId === "synthesize-public-evidence"
          && item?.agentId === "commander"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const rawChecks = Array.isArray(output?.commanderReportReview?.checks)
          ? output.commanderReportReview.checks : [];
        const validChecksById = new Map(rawChecks
          .filter((item) => item && typeof item === "object" && !Array.isArray(item)
            && typeof item.checkId === "string"
            && PUBLIC_RESEARCH_REPORT_REVIEW_CHECK_IDS.has(item.checkId)
            && ["passed", "failed", "not_applicable"].includes(item.status))
          .map((item) => [item.checkId, item]));
        const reviewChecks = Array.from(PUBLIC_RESEARCH_REPORT_REVIEW_CHECK_IDS, (checkId) => ({
          checkId,
          status: reviewedCommander && validChecksById.get(checkId)?.status === "passed" ? "passed" : "failed",
        }));
        const checksPassed = reviewChecks.every((item) => item.status === "passed");
        const commanderVerified = output?.taskDisposition === "completed"
          && Boolean(reviewedCommander?.output?.commanderReport)
          && checksPassed;
        const reviewSummary = commanderVerified
          ? (typeof output.summary === "string" ? output.summary : "Risk Auditor verified the public-research Commander report.")
          : "Public-research Commander output-integrity review failed: the draft, accepted evidence references, source links or required limitations did not pass.";
        const evidenceRefs = Array.isArray(reviewedCommander?.output?.evidenceRefs)
          ? reviewedCommander.output.evidenceRefs.filter((item) => typeof item === "string") : [];
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "commander",
          reviewedStepId: "synthesize-public-evidence",
          reviewScope: "public-research-output-integrity",
          reviewedOutput: reviewedCommander?.output ?? {
            summary: "Commander did not return a public-research report.",
            evidenceRefs: [],
          },
          reviewSummary,
          reviewChecks,
          evidenceRefs,
          verificationStatus: commanderVerified ? "passed" : "failed",
        });
        finalOutput = commanderVerified
          ? {
              ...output,
              summary: reviewSummary + " Underlying source claims remain unverified.",
              commanderReportIntegrityStatus: "passed",
            }
          : {
              ...output,
              taskDisposition: "blocked",
              summary: "Risk Auditor blocked publication because the public-research Commander report failed deterministic integrity verification.",
              error: reviewSummary,
              commanderReportIntegrityStatus: "failed",
            };
      }

      if (agentId === "risk-auditor" && localDocumentCommanderReportExpected) {
        const reviewedCommander = priorOutputs.find((item) =>
          item?.stepId === "synthesize-local-document-analysis"
          && item?.agentId === "commander"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const rawChecks = Array.isArray(output?.commanderReportReview?.checks)
          ? output.commanderReportReview.checks : [];
        const validChecksById = new Map(rawChecks
          .filter((item) => item && typeof item === "object" && !Array.isArray(item)
            && typeof item.checkId === "string"
            && LOCAL_DOCUMENT_REPORT_REVIEW_CHECK_IDS.has(item.checkId)
            && ["passed", "failed", "not_applicable"].includes(item.status))
          .map((item) => [item.checkId, item]));
        const reviewChecks = Array.from(LOCAL_DOCUMENT_REPORT_REVIEW_CHECK_IDS, (checkId) => ({
          checkId,
          status: reviewedCommander && validChecksById.get(checkId)?.status === "passed" ? "passed" : "failed",
        }));
        const checksPassed = reviewChecks.every((item) => item.status === "passed");
        const commanderVerified = output?.taskDisposition === "completed"
          && Boolean(reviewedCommander?.output?.commanderReport)
          && checksPassed;
        const reviewSummary = commanderVerified
          ? (typeof output.summary === "string" ? output.summary : "Risk Auditor verified the local-document Commander report.")
          : "Local-document Commander output-integrity review failed: the draft, exact file manifest, extracted-text digests, evidence references or privacy limitations did not pass.";
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "commander",
          reviewedStepId: "synthesize-local-document-analysis",
          reviewScope: "commander-output-integrity",
          reviewedOutput: reviewedCommander?.output ?? {
            summary: "Commander did not return a local-document report.",
            evidenceRefs: [],
          },
          reviewSummary,
          reviewChecks,
          evidenceRefs: [],
          verificationStatus: commanderVerified ? "passed" : "failed",
        });
        finalOutput = commanderVerified
          ? {
              ...output,
              summary: reviewSummary + " Document claims and safety remain unverified.",
              commanderReportIntegrityStatus: "passed",
            }
          : {
              ...output,
              taskDisposition: "blocked",
              summary: "Risk Auditor blocked publication because the local-document Commander report failed deterministic integrity verification.",
              error: reviewSummary,
              commanderReportIntegrityStatus: "failed",
            };
      }


      if (agentId === "risk-auditor" && selectedConnectorCommanderReportExpected) {
        const reviewedCommander = priorOutputs.find((item) =>
          item?.stepId === "synthesize-selected-resource-report"
          && item?.agentId === "commander"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const rawChecks = Array.isArray(output?.commanderReportReview?.checks)
          ? output.commanderReportReview.checks : [];
        const validChecksById = new Map(rawChecks
          .filter((item) => item && typeof item === "object" && !Array.isArray(item)
            && typeof item.checkId === "string"
            && CONNECTOR_REPORT_REVIEW_CHECK_IDS.has(item.checkId)
            && ["passed", "failed", "not_applicable"].includes(item.status))
          .map((item) => [item.checkId, item]));
        const reviewChecks = Array.from(CONNECTOR_REPORT_REVIEW_CHECK_IDS, (checkId) => ({
          checkId,
          status: reviewedCommander && validChecksById.get(checkId)?.status === "passed" ? "passed" : "failed",
        }));
        const checksPassed = reviewChecks.every((item) => item.status === "passed");
        const commanderVerified = output?.taskDisposition === "completed"
          && Boolean(reviewedCommander?.output?.commanderReport)
          && checksPassed;
        const reviewSummary = commanderVerified
          ? (typeof output.summary === "string" ? output.summary : "Risk Auditor verified the selected-resource Commander report.")
          : "Selected-resource Commander output-integrity review failed: provider scope, fresh context digest, source links, deterministic reconstruction or read-only limitations did not pass.";
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "commander",
          reviewedStepId: "synthesize-selected-resource-report",
          reviewScope: "connected-system-report-integrity",
          reviewedOutput: reviewedCommander?.output ?? {
            summary: "Commander did not return a selected-resource report.",
            evidenceRefs: [],
          },
          reviewSummary,
          reviewChecks,
          evidenceRefs: [],
          verificationStatus: commanderVerified ? "passed" : "failed",
        });
        finalOutput = commanderVerified
          ? {
              ...output,
              summary: reviewSummary + " Provider content and operational claims remain unverified.",
              commanderReportIntegrityStatus: "passed",
            }
          : {
              ...output,
              taskDisposition: "blocked",
              summary: "Risk Auditor blocked publication because the selected-resource Commander report failed deterministic integrity verification.",
              error: reviewSummary,
              commanderReportIntegrityStatus: "failed",
            };
      }

      let finishedInvocation = null;
      if (invocation) {
        const savedState = await stateAdapters.toolInvocations.finish({
          invocationId: invocation.invocationId,
          status: "succeeded",
          output: finalOutput,
        });
        invocationFinished = true;
        finishedInvocation = (savedState.executionToolInvocations ?? [])
          .find((item) => item.invocationId === invocation.invocationId) ?? null;
        if (!finishedInvocation || finishedInvocation.status !== "succeeded" || !finishedInvocation.outputHash) {
          throw new Error("Entity Core could not confirm the completed tool invocation receipt.");
        }
        finalOutput = {
          ...finalOutput,
          entityCoreToolInvocation: {
            invocationId: finishedInvocation.invocationId,
            outputHash: finishedInvocation.outputHash,
          },
        };
      }
      if (pendingVerifications.length && (!invocation || !invocationFinished || !finishedInvocation)) {
        throw new Error("Risk verification cannot be persisted without the completed Risk Auditor tool invocation.");
      }
      for (const verification of pendingVerifications) {
        const finalizedVerification = finalOutput?.taskDisposition === "completed"
          || verification.verificationStatus !== "passed"
          ? verification
          : {
              ...verification,
              verificationStatus: "failed",
              reviewSummary: (typeof verification.reviewSummary === "string" ? verification.reviewSummary + " " : "")
                + "Risk Auditor's final tool disposition was not completed; this review is retained as failed and is not eligible for a passing evidence cohort.",
            };
        await stateAdapters.verifications.record({
          ...finalizedVerification,
          reviewerToolInvocationId: finishedInvocation.invocationId,
        });
      }
      return finalOutput;
    } catch (error) {
      if (invocation && !invocationFinished) {
        try {
          await stateAdapters.toolInvocations.finish({
            invocationId: invocation.invocationId,
            status: "failed",
            error,
          });
        } catch {
          // Keep the original executor error; an unfinished ledger row remains visibly non-terminal.
        }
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
    // Expose the same owner-bound persistent store to the supervised specialist
    // runtime bridge; this does not register or authorize any dynamic executor.
    specialistRuntime: stateAdapters.specialistRuntime,
    claimDispositions: stateAdapters.claimDispositions,
    runtime,
    getAgentIds: () => [...activeAgentIds],
    getExecutorIds: () => Object.keys(executors).sort(),
  });
}
