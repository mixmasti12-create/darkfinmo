import { ENTITY_CORE_AGENT_IDS, createEntityCoreAgentRuntime } from "./entity-core-agent-runtime.mjs";
import { createEntityCoreAgentStateAdapters } from "./entity-core-agent-state-adapters.mjs";
import { reviewEntityCoreQuantitativeOutput } from "./entity-core-quantitative-review.mjs";
import {
  extractEntityCoreQuantSourceCandidates,
  reviewEntityCoreQuantSourceBoundSensitivity,
} from "./entity-core-quant-source-candidates.mjs";
import { verifyEntityCoreExperienceReview } from "./entity-core-experience-review-audit.mjs";

const AGENT_EXECUTOR_PREFIX = "entity-core-agent:";
const COMMANDER_REPORT_REVIEW_CHECK_IDS = new Set([
  "commander_report_present",
  "report_matches_deterministic_rebuild",
  "evidence_references_match_accepted_ledger",
  "accepted_source_urls_present",
  "limitations_and_no_trade_boundary_preserved",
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
      const reviewedStepId = ({
        "entity-core-public-research-risk-audit": "collect-public-evidence",
        "entity-core-finance-news-risk-audit": "collect-finance-evidence",
      })[binding.executorId];
      if (agentId === "risk-auditor" && reviewedStepId && output?.taskDisposition === "completed") {
        const reviewed = priorOutputs.find((item) =>
          item?.stepId === reviewedStepId && item?.agentId === "data-scout"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        if (!reviewed) {
          throw new Error("Risk Auditor completed without a matching Data Scout step output to review.");
        }
        const evidenceRefs = Array.isArray(output.evidenceRefs)
          ? output.evidenceRefs.filter((item) => typeof item === "string") : [];
        const sourceReviewPassed = output?.taskDisposition === "completed" && evidenceRefs.length > 0;
        await queueVerification({
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          reviewerAgentId: "risk-auditor",
          reviewedAgentId: "data-scout",
          reviewedStepId,
          reviewScope: "source-provenance",
          reviewedOutput: reviewed.output,
          reviewSummary: output.summary,
          evidenceRefs,
          verificationStatus: sourceReviewPassed ? "passed" : "failed",
        });
        if (binding.executorId === "entity-core-finance-news-risk-audit" && !sourceReviewPassed) {
          finalOutput = {
            ...output,
            taskDisposition: "blocked",
            summary: "Risk Auditor blocked Finance & News Quant execution because no accepted Data Scout evidence was available for provenance review.",
            error: "A completed, evidence-backed source-provenance review is required before Quant Strategist can execute.",
          };
        }
      }

      const quantStepExpected = binding.executorId === "entity-core-finance-news-quant-risk-audit"
        && bindings.has("analyze-finance-instrument");
      if (agentId === "risk-auditor" && quantStepExpected) {
        const reviewedQuant = priorOutputs.find((item) =>
          item?.stepId === "analyze-finance-instrument"
          && item?.agentId === "quant-strategist"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const sourceRisk = priorOutputs.find((item) =>
          item?.stepId === "audit-finance-evidence"
          && item?.agentId === "risk-auditor"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const dataScout = priorOutputs.find((item) =>
          item?.stepId === "collect-finance-evidence"
          && item?.agentId === "data-scout"
          && item.output && typeof item.output === "object" && !Array.isArray(item.output));
        const material = reviewedQuant?.output?.quantitativeReviewMaterial ?? null;
        const quantitativeReview = reviewEntityCoreQuantitativeOutput(material);
        const candidates = Array.isArray(sourceRisk?.output?.sourceCandidates)
          ? sourceRisk.output.sourceCandidates : [];
        const quantCandidates = Array.isArray(reviewedQuant?.output?.sourceCandidates)
          ? reviewedQuant.output.sourceCandidates : [];
        const riskCandidate = candidates.length === 1 ? candidates[0] : null;
        const dataScoutSources = Array.isArray(dataScout?.output?.sources) ? dataScout.output.sources : [];
        const recomputedCandidates = await extractEntityCoreQuantSourceCandidates(
          dataScoutSources,
          input.task.taskId,
        );
        const candidateFields = [
          "candidateId", "sourceTaskId", "sourceRef", "sourceTitle", "sourceUrl", "sourceHost",
          "pageRetrievedAt", "pageExcerptSha256", "statementSha256", "entityKey", "entityLabel",
          "metricKey", "reportingPeriod", "reportingPeriodKey", "displayValue", "normalizedValue",
          "unitKey", "displayUnit", "candidateStatus", "claimTruthStatus",
          "sourceIndependenceStatus", "interpretation",
        ];
        const recomputedCandidate = recomputedCandidates.length === 1 ? recomputedCandidates[0] : null;
        const candidateMatchesRisk = Boolean(riskCandidate && recomputedCandidate
          && candidateFields.every((field) => riskCandidate[field] === recomputedCandidate[field])
          && typeof riskCandidate.sourceEvidenceRef === "string" && riskCandidate.sourceEvidenceRef.trim());
        const candidate = candidateMatchesRisk && riskCandidate && recomputedCandidate
          ? { ...recomputedCandidate, sourceEvidenceRef: riskCandidate.sourceEvidenceRef }
          : null;
        const sensitivity = reviewedQuant?.output?.sourceBoundSensitivity ?? null;
        const dataScoutReceipt = dataScout?.output?.entityCoreToolInvocation;
        const sourceRiskReceipt = sourceRisk?.output?.entityCoreToolInvocation;
        const reviewState = await options.loadState();
        const sourceRiskVerification = (reviewState.executionVerifications ?? []).find((item) =>
          item.taskId === input.task.taskId
          && item.traceId === input.task.traceId
          && item.executionRunId === input.task.executionRunId
          && item.reviewerAgentId === "risk-auditor"
          && item.reviewedAgentId === "data-scout"
          && item.reviewedStepId === "collect-finance-evidence"
          && item.reviewerStepId === "audit-finance-evidence"
          && item.reviewScope === "source-provenance"
          && item.verificationStatus === "passed"
          && item.reviewedToolInvocationId === dataScoutReceipt?.invocationId
          && item.reviewedToolOutputHash === dataScoutReceipt?.outputHash
          && item.reviewerToolInvocationId === sourceRiskReceipt?.invocationId
          && item.reviewerToolOutputHash === sourceRiskReceipt?.outputHash
          && Array.isArray(item.evidenceRefs)
          && item.evidenceRefs.length > 0
          && (!candidate || item.evidenceRefs.includes(candidate.sourceEvidenceRef ?? "")));
        const sourceRiskReceiptPassed = Boolean(sourceRiskVerification);

              item.verificationId === sensitivity.sourceRiskVerificationId
              && item.taskId === input.task.taskId
              && item.traceId === input.task.traceId
              && item.executionRunId === input.task.executionRunId
              && item.reviewerAgentId === "risk-auditor"
              && item.reviewedAgentId === "data-scout"
              && item.reviewedStepId === "collect-finance-evidence"
              && item.reviewerStepId === "audit-finance-evidence"
              && item.reviewScope === "source-provenance"
              && item.verificationStatus === "passed"
              && item.reviewedToolInvocationId === dataScoutReceipt?.invocationId
              && item.reviewedToolOutputHash === dataScoutReceipt?.outputHash
              && item.reviewerToolInvocationId === sourceRiskReceipt?.invocationId
              && item.reviewerToolOutputHash === sourceRiskReceipt?.outputHash
              && Array.isArray(item.evidenceRefs)
              && item.evidenceRefs.includes(candidate.sourceEvidenceRef ?? ""))
          : null;
        let sourceBoundReview;
        if (candidate && sensitivity) {
          const exactQuantCandidate = quantCandidates.length === 1
            && candidateFields.every((field) => quantCandidates[0][field] === candidate[field])
            && quantCandidates[0].sourceEvidenceRef === candidate.sourceEvidenceRef;
          const review = reviewEntityCoreQuantSourceBoundSensitivity(
            candidate,
            sensitivity,
            Array.isArray(sourceRisk?.output?.evidenceRefs) ? sourceRisk.output.evidenceRefs : [],
            sourceRiskVerification ?? {},
          );
          sourceBoundReview = {
            verificationStatus: exactQuantCandidate && sourceRiskVerification
              ? review.verificationStatus : "failed",
            checks: [
              ...review.checks,
              {
                checkId: "quant_candidate_matches_risk_review",
                status: exactQuantCandidate && sourceRiskVerification ? "passed" : "failed",
              },
            ],
            summary: exactQuantCandidate && sourceRiskVerification
              ? review.summary
              : "The Quant candidate or source Risk receipt did not match the exact Data Scout source review.",
          };
        } else if (candidates.length === 1) {
          sourceBoundReview = {
            verificationStatus: "failed",
            checks: [{ checkId: "source_bound_sensitivity_missing", status: "failed" }],
            summary: "One source candidate passed the Data Scout provenance review, but Quant did not preserve its derived sensitivity.",
          };
        } else if (!sourceRiskReceiptPassed) {
          sourceBoundReview = {
            verificationStatus: "failed",
            checks: [{ checkId: "source_provenance_receipt_missing", status: "failed" }],
            summary: "Risk Auditor could not re-resolve a passing, invocation-bound Data Scout source-provenance receipt.",
          };
        } else {
          sourceBoundReview = {
            verificationStatus: "not_applicable",
            checks: [{
              checkId: "source_bound_sensitivity_not_applicable",
              status: "not_applicable",
            }],
            summary: candidates.length > 1
              ? "Quant abstained because multiple source candidates were eligible; no ambiguous base was selected."
              : "No eligible full-page source candidate was available; no source-bound sensitivity was produced.",
          };
        }
        const declaredReview = output?.sourceBoundSensitivityReview;
        const riskStepComplete = output?.taskDisposition === "completed"
          && declaredReview && typeof declaredReview === "object"
          && ["passed", "failed"].includes(declaredReview.verificationStatus)
          && Array.isArray(declaredReview.checks) && declaredReview.checks.length > 0
          && declaredReview.checks.every((item) => item && typeof item === "object"
            && ["passed", "failed", "not_applicable"].includes(item.status));
        const checks = [
          ...(reviewedQuant ? [] : [{ checkId: "quant_step_output_present", status: "failed" }]),
          ...quantitativeReview.checks,
          ...sourceBoundReview.checks,
          {
            checkId: "risk_step_returned_deterministic_review",
            status: riskStepComplete ? "passed" : "failed",
          },
        ];
        const quantVerified = Boolean(reviewedQuant)
          && quantitativeReview.verificationStatus === "passed"
          && sourceBoundReview.verificationStatus !== "failed"
          && riskStepComplete
          && declaredReview.verificationStatus === "passed"
          && declaredReview.checks.every((item) => item.status !== "failed");
        const reviewSummary = !reviewedQuant
          ? "Quantitative-output integrity review failed: the planned Quant Strategist output was missing from Risk Auditor's dependency evidence."
          : !riskStepComplete
            ? "Quantitative-output integrity review failed because the separate Risk Auditor Quant review did not return a deterministic review record."
            : quantitativeReview.verificationStatus !== "passed"
              ? quantitativeReview.summary
              : sourceBoundReview.verificationStatus === "failed"
                ? sourceBoundReview.summary
                : "Risk Auditor independently recomputed Quant integrity and the exact Data Scout → source Risk → Quant sensitivity lineage. Source claim truth remains not assessed.";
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
          reviewChecks: checks,
          evidenceRefs: quantEvidenceRefs,
          verificationStatus: quantVerified ? "passed" : "failed",
        });
        if (output?.taskDisposition === "completed" && !quantVerified) {
          finalOutput = {
            ...output,
            taskDisposition: "blocked",
            summary: "Risk Auditor blocked Commander synthesis because quantitative integrity or the exact source-candidate sensitivity lineage failed independent review.",
            error: reviewSummary,
            quantitativeReviewStatus: "failed",
          };
        } else if (output?.taskDisposition === "completed") {
          finalOutput = {
            ...output,
            summary: (typeof output.summary === "string" ? output.summary : "Risk Auditor completed the Quant output review.")
              + " Quantitative integrity passed; publisher claim truth and source independence remain not assessed.",
            quantitativeReviewStatus: "passed",
          };
        }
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
    runtime,
    getAgentIds: () => [...activeAgentIds],
    getExecutorIds: () => Object.keys(executors).sort(),
  });
}
