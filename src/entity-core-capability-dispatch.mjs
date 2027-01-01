import { createSharedAgentToolContractRegistry } from "../shared/agent-tool-contract.mjs";
import { isEntityCoreInstrumentResearchRequest } from "./entity-core-instrument-request.mjs";
export { isEntityCoreInstrumentResearchRequest } from "./entity-core-instrument-request.mjs";
import { listBusinessCapabilityAssignments, validateBusinessCapabilityAssignment } from "../shared/business-capability-contract.mjs";
import { ENTITY_CORE_AGENT_PROFILES } from "./entity-core-agent-runtime.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE,
  reviewQuantStandardBenchmarkArtifact,
} from "./entity-core-quant-standard-finance-benchmark-suite.mjs";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE,
  reviewQuantComplexBenchmarkArtifact,
} from "./entity-core-quant-complex-finance-benchmark-suite.mjs";

const AGENT_IDS = new Set([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);

// Each route is explicitly bound to one capability-scoped executor and lead
// specialist. Dedicated handlers override the fallback by executor ID; the
// fallback remains only for routes that have not yet been extracted.
const CAPABILITIES = Object.freeze([
  {
    capabilityId: "general.conversation-assistance",
    routes: ["conversation-assistance"],
    executorId: "entity-core-general-assistance",
    agentId: "commander",
  },
  {
    capabilityId: "general.coding-assistance",
    routes: ["coding-assistance"],
    executorId: "entity-core-coding-assistance",
    agentId: "commander",
  },
  {
    capabilityId: "general.public-web-research",
    routes: ["public-web-research"],
    executorId: "entity-core-public-research",
    agentId: "data-scout",
  },
  {
    capabilityId: "general.local-document-analysis",
    routes: ["local-document-analysis", "source-code-review"],
    executorId: "entity-core-local-documents",
    agentId: "data-scout",
  },
  {
    capabilityId: "general.first-party-experience-review",
    routes: ["first-party-experience-review"],
    executorId: "entity-core-ux-review",
    agentId: "ux-intelligence",
  },
  {
    capabilityId: "general.local-evidence-memory",
    routes: ["local-task-history"],
    executorId: "entity-core-task-history",
    agentId: "commander",
  },
  {
    capabilityId: "general.github-readonly",
    routes: ["github-readonly"],
    executorId: "entity-core-github-readonly",
    agentId: "data-scout",
  },
  {
    capabilityId: "general.render-readonly",
    routes: ["render-readonly"],
    executorId: "entity-core-render-readonly",
    agentId: "data-scout",
  },
  {
    capabilityId: "general.connected-app-review",
    routes: ["connected-app-readonly"],
    executorId: "entity-core-connected-app-review",
    agentId: "data-scout",
  },
  {
    capabilityId: "finance-news.direct-research",
    routes: ["finance-news-direct-research", "entity-core-quant-standard-benchmark", "entity-core-quant-complex-benchmark"],
    executorId: "entity-core-finance-news",
    agentId: "data-scout",
  },
]);
// Entity Core business capability assignments are projected from the shared BCL catalogue.
// This is an organizational consistency check, not an authorization grant.
const ENTITY_CORE_BCL_ASSIGNMENTS = new Map(
  listBusinessCapabilityAssignments({ runtime: "entity-core" }).map((row) => [row.workUnitType, row]),
);

const AUXILIARY_EXECUTORS = Object.freeze([
  {
    capabilityId: "finance-news.direct-research",
    executorId: "entity-core-finance-news-quant",
    agentId: "quant-strategist",
    executionMode: "deterministic-calculation",
  },
  {
    capabilityId: "finance-news.direct-research",
    executorId: "entity-core-finance-news-risk-audit",
    agentId: "risk-auditor",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "finance-news.direct-research",
    executorId: "entity-core-finance-news-synthesis",
    agentId: "commander",
    executionMode: "model-synthesis",
  },
  {
    capabilityId: "finance-news.direct-research",
    executorId: "entity-core-finance-news-ux-review",
    agentId: "ux-intelligence",
    executionMode: "deterministic-review",
  },
  {
    capabilityId: "finance-news.direct-research",
    executorId: "entity-core-finance-news-commander-risk-audit",
    agentId: "risk-auditor",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "finance-news.direct-research",
    executorId: "entity-core-finance-news-publish",
    agentId: "commander",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.public-web-research",
    executorId: "entity-core-public-research-risk-audit",
    agentId: "risk-auditor",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.public-web-research",
    executorId: "entity-core-public-research-synthesis",
    agentId: "commander",
    executionMode: "model-synthesis",
  },
  {
    capabilityId: "general.public-web-research",
    executorId: "entity-core-public-research-commander-risk-audit",
    agentId: "risk-auditor",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.public-web-research",
    executorId: "entity-core-public-research-publish",
    agentId: "commander",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.local-document-analysis",
    executorId: "entity-core-local-documents-synthesis",
    agentId: "commander",
    executionMode: "model-synthesis",
  },
  {
    capabilityId: "general.local-document-analysis",
    executorId: "entity-core-local-documents-commander-risk-audit",
    agentId: "risk-auditor",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.local-document-analysis",
    executorId: "entity-core-local-documents-publish",
    agentId: "commander",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.github-readonly",
    executorId: "entity-core-github-synthesis",
    agentId: "commander",
    executionMode: "model-synthesis",
  },
  {
    capabilityId: "general.github-readonly",
    executorId: "entity-core-github-commander-risk-audit",
    agentId: "risk-auditor",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.github-readonly",
    executorId: "entity-core-github-publish",
    agentId: "commander",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.render-readonly",
    executorId: "entity-core-render-synthesis",
    agentId: "commander",
    executionMode: "model-synthesis",
  },
  {
    capabilityId: "general.render-readonly",
    executorId: "entity-core-render-commander-risk-audit",
    agentId: "risk-auditor",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.render-readonly",
    executorId: "entity-core-render-publish",
    agentId: "commander",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.first-party-experience-review",
    executorId: "entity-core-ux-review-risk-audit",
    agentId: "risk-auditor",
    executionMode: "deterministic-audit",
  },
  {
    capabilityId: "general.evolution-review",
    executorId: "entity-core-evolution-review",
    agentId: "evolution-agent",
    executionMode: "advisory",
  },
]);
const ALL_EXECUTORS = [...CAPABILITIES, ...AUXILIARY_EXECUTORS];
const CAPABILITY_BY_ID = new Map(CAPABILITIES.map((item) => [item.capabilityId, item]));
const CAPABILITY_BY_EXECUTOR = new Map(ALL_EXECUTORS.map((item) => [item.executorId, item]));

function requiredText(value, field, max = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new Error(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}

export function getEntityCoreCapabilityExecutorId(capabilityId, route) {
  const id = requiredText(capabilityId, "Capability ID");
  const selectedRoute = requiredText(route, "Route");
  const definition = CAPABILITY_BY_ID.get(id);
  if (!definition || !definition.routes.includes(selectedRoute)) {
    throw new Error("No registered Entity Core executor is available for capability " + id + " on route " + selectedRoute + ".");
  }
  return definition.executorId;
}

const ENTITY_CAPABILITY_REGISTRATION_STATUS = Object.freeze({
  available: "enabled",
  "session-only": "session-only",
  "inbox-handoff": "handoff-only",
  "user-opt-in": "user-opt-in",
  "not-enabled": "disabled",
  unavailable: "unavailable",
});

function entityEvidencePolicy(capabilityId) {
  if (capabilityId === "general.public-web-research" || capabilityId === "finance-news.direct-research") {
    return "source-linked";
  }
  if (capabilityId === "general.local-document-analysis") return "local-document";
  if (capabilityId === "general.local-evidence-memory") return "local-memory";
  if (capabilityId === "general.first-party-experience-review") return "user-observation";
  return "none";
}

/**
 * Describe only capability-scoped executors actually present in the live
 * Entity Core handler registry. Permission checks and task-step authorization
 * remain in Entity Core's dispatcher and orchestrator.
 */
export function getEntityCoreToolContracts(capabilities, registeredExecutorIds) {
  if (!Array.isArray(capabilities)) {
    throw new Error("Entity Core tool contracts require the live capability catalogue.");
  }
  if (!Array.isArray(registeredExecutorIds)
    || registeredExecutorIds.some((id) => typeof id !== "string" || !id.trim())) {
    throw new Error("Entity Core tool contracts require the actual registered executor IDs.");
  }
  const uniqueExecutorIds = new Set(registeredExecutorIds);
  if (uniqueExecutorIds.size !== registeredExecutorIds.length) {
    throw new Error("Entity Core executor IDs cannot contain duplicates.");
  }
  const knownExecutorIds = new Set(ALL_EXECUTORS.map((item) => item.executorId));
  const unknown = [...uniqueExecutorIds].filter((id) => !knownExecutorIds.has(id));
  if (unknown.length) {
    throw new Error("Entity Core tool registry received unregistered executors: " + unknown.join(", ") + ".");
  }
  const capabilitiesById = new Map(capabilities.map((capability) => [capability.id, capability]));
  const selectedExecutors = ALL_EXECUTORS.filter((executor) => uniqueExecutorIds.has(executor.executorId));
  for (const executor of selectedExecutors) {
    const capability = capabilitiesById.get(executor.capabilityId);
    if (!capability) {
      throw new Error("Entity Core executor " + executor.executorId + " has no live capability definition.");
    }
    const isExecutable = ["available", "session-only"].includes(capability.status);
    const assignment = ENTITY_CORE_BCL_ASSIGNMENTS.get(executor.executorId);
    if (!assignment && isExecutable) {
      throw new Error("Entity Core Business Capability Layer has no accountable assignment for executable handler " + executor.executorId + ".");
    }
    if (!assignment) continue;
    if (assignment.agentId !== executor.agentId) {
      throw new Error("Entity Core Business Capability Layer assigns the wrong accountable role for " + executor.executorId + ".");
    }
    const checked = validateBusinessCapabilityAssignment({
      capabilityId: assignment.capabilityId,
      runtime: "entity-core",
      workUnitType: executor.executorId,
      agentId: executor.agentId,
    });
    if (!checked.allowed) {
      throw new Error("Entity Core Business Capability Layer mapping failed for " + executor.executorId + ": " + checked.reasonCode + ".");
    }
  }
  const contracts = selectedExecutors.map((executor) => {
      const capability = capabilitiesById.get(executor.capabilityId);
      if (!capability) {
        throw new Error("Entity Core executor " + executor.executorId + " has no live capability definition.");
      }
      const registrationStatus = ENTITY_CAPABILITY_REGISTRATION_STATUS[capability.status];
      if (!registrationStatus) {
        throw new Error("Entity Core capability " + executor.capabilityId + " has an unsupported availability state.");
      }
      const executableAgentIds = ["available", "session-only"].includes(capability.status) ? [executor.agentId] : [];
      const assignment = ENTITY_CORE_BCL_ASSIGNMENTS.get(executor.executorId);
      const approvalGate = assignment?.approvalGate === "commander-human-review"
        ? "commander-human-review"
        : capability.executionMode === "user-opt-in"
          ? "model-opt-in"
          : capability.executionMode === "handoff-only"
            ? "commander-human-review"
            : "user-action";
      return {
        runtime: "entity-core",
        toolId: executor.executorId,
        version: "1.0.0",
        name: executor.executorId,
        description: capability.description,
        ownerAgentIds: [executor.agentId],
        executableAgentIds,
        permissionKeys: ENTITY_CORE_AGENT_PROFILES[executor.agentId].permissions,
        inputContractId: "entity-core." + executor.capabilityId + "." + executor.executorId + ".input.v1",
        outputContractId: "entity-core." + executor.capabilityId + "." + executor.executorId + ".output.v1",
        executorId: executor.executorId,
        executionMode: executor.executionMode ?? capability.executionMode,
        dataBoundary: capability.domain === "finance-news" ? "finance-news-read-only" : "entity-core-general",
        approvalGate,
        evidencePolicy: entityEvidencePolicy(executor.capabilityId),
        registrationStatus,
        executable: executableAgentIds.length > 0,
        availabilityReason: executableAgentIds.length === 0 ? capability.statusLabel : undefined,
      };
    });
  return createSharedAgentToolContractRegistry(contracts);
}

function isEntityCoreCommanderHandoffRequest(query) {
  if (typeof query !== "string") return false;
  return /\b(?:send|route|delegate|escalate)\b.{0,48}\b(?:commander|specialists?|agents?|mission)\b/i.test(query)
    || /\bhand\s+(?:this|it|the\s+request)\s+(?:off\s+)?to\s+(?:the\s+)?(?:commander|specialists?|agents?)\b/i.test(query)
    || /\b(?:create|open)\s+(?:a\s+)?(?:finance\s+)?mission\s+(?:for|with)\s+(?:the\s+)?(?:commander|specialists?)\b/i.test(query);
}

export function createEntityCoreCapabilityDispatchPlan(input, now = new Date()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Capability dispatch plan input must be an object.");
  }
  const route = requiredText(input.route, "Route");
  const capabilityId = requiredText(input.capabilityId, "Capability ID");
  const definition = CAPABILITY_BY_ID.get(capabilityId);
  const executorId = getEntityCoreCapabilityExecutorId(capabilityId, route);
  const selected = Array.isArray(input.selectedAgentIds) ? [...new Set(input.selectedAgentIds)] : ["commander"];
  if (selected.length < 1 || selected.length > AGENT_IDS.size || selected.some((id) => !AGENT_IDS.has(id))) {
    throw new Error("Capability dispatch plan contains an invalid agent selection.");
  }
  const isPublicResearch = capabilityId === "general.public-web-research";
  const isLocalDocumentAnalysis = capabilityId === "general.local-document-analysis";
  const isGitHubReadOnly = capabilityId === "general.github-readonly";
  const isRenderReadOnly = capabilityId === "general.render-readonly";
  const isSelectedConnectorReadOnly = isGitHubReadOnly || isRenderReadOnly;
  const isExperienceReview = capabilityId === "general.first-party-experience-review";
  const isFinanceNews = capabilityId === "finance-news.direct-research";
  const isQuantStandardBenchmark = isFinanceNews && route === "entity-core-quant-standard-benchmark";
  const isQuantComplexBenchmark = isFinanceNews && route === "entity-core-quant-complex-benchmark";
  const isQuantBenchmark = isQuantStandardBenchmark || isQuantComplexBenchmark;
  const isFinanceCommanderHandoff = isFinanceNews && isEntityCoreCommanderHandoffRequest(input.query);
  const isFinanceInstrumentQuery = isFinanceNews && isEntityCoreInstrumentResearchRequest(input.query);
  const requiredAgentIds = isQuantBenchmark
    ? ["quant-strategist", "risk-auditor"]
    : isPublicResearch || isExperienceReview || isLocalDocumentAnalysis || isSelectedConnectorReadOnly
    ? ["risk-auditor"]
    : isFinanceNews
      ? ["risk-auditor", ...(isFinanceCommanderHandoff ? [] : ["ux-intelligence"]), ...(isFinanceInstrumentQuery ? ["quant-strategist"] : [])]
      : [];
  const selectedAgentIds = isQuantBenchmark
    ? ["commander", "quant-strategist", "risk-auditor"]
    : [...new Set([
        "commander",
        definition.agentId,
        ...requiredAgentIds,
        ...selected.filter((id) => id !== "commander" && id !== definition.agentId),
      ])];
  const steps = isQuantBenchmark
    ? isQuantComplexBenchmark
      ? [
          {
            stepId: "run-entity-core-quant-complex-benchmark",
            instruction: "Quant Strategist runs the five registered synthetic complex finance-calculation cases (DCF, WACC, portfolio variance, drawdown/recovery and multi-scenario valuation) against the already-loaded Entity Core local model. No live data or finance tools are permitted.",
            expectedOutcome: "A model-attested complex five-case artifact with exact account/task/run and per-case model-invocation receipts.",
            agentId: "quant-strategist",
            executorId: "entity-core-finance-news-quant",
            dependsOn: [],
          },
          {
            stepId: "audit-entity-core-quant-complex-benchmark",
            instruction: "Risk Auditor independently replays the exact complex Quant artifact, checks the attested model digest and five same-run model invocations, and records a separate account-bound verification.",
            expectedOutcome: "A passing or failed complex-profile Risk verification bound to the exact Quant task/run; complex recommendations remain blocked pending all runtime and quality gates.",
            agentId: "risk-auditor",
            executorId: "entity-core-finance-news-risk-audit",
            dependsOn: ["run-entity-core-quant-complex-benchmark"],
          },
        ]
      : [
          {
            stepId: "run-entity-core-quant-standard-benchmark",
            instruction: "Quant Strategist runs the five registered synthetic standard finance-calculation cases against the already-loaded Entity Core local model, without live data or finance tools.",
            expectedOutcome: "A model-attested five-case result with exact task/run and per-case model-invocation receipts.",
            agentId: "quant-strategist",
            executorId: "entity-core-finance-news-quant",
            dependsOn: [],
          },
          {
            stepId: "audit-entity-core-quant-standard-benchmark",
            instruction: "Risk Auditor independently replays the Quant artifact, verifies the same-run model invocation lineage, and records an account-bound quantitative-output-integrity decision.",
            expectedOutcome: "A distinct Risk verification for the exact Quant artifact; no model recommendation or live financial action.",
            agentId: "risk-auditor",
            executorId: "entity-core-finance-news-risk-audit",
            dependsOn: ["run-entity-core-quant-standard-benchmark"],
          },
        ]
    : isPublicResearch
    ? [
        {
          stepId: "collect-public-evidence",
          instruction: "Data Scout retrieves public source leads and preserves source URLs and retrieval timestamps.",
          expectedOutcome: "A bounded set of timestamped public source records, or an explicit source-unavailable warning.",
          agentId: "data-scout",
          executorId,
          dependsOn: [],
        },
        {
          stepId: "audit-public-evidence",
          instruction: "Risk Auditor checks source URL safety, retrieval timestamp integrity, duplicate URLs and evidence completeness before the evidence ledger is written.",
          expectedOutcome: "A provenance review, an explicit accepted/rejected source count and linked evidence references.",
          agentId: "risk-auditor",
          executorId: "entity-core-public-research-risk-audit",
          dependsOn: ["collect-public-evidence"],
        },
        {
          stepId: "synthesize-public-evidence",
          instruction: "Commander synthesizes only the Risk Auditor-reviewed evidence and reports the limits of unverified source content.",
          expectedOutcome: "A cited answer or an explicit wait state when the local model is unavailable.",
          agentId: "commander",
          executorId: "entity-core-public-research-synthesis",
          dependsOn: ["audit-public-evidence"],
        },
        {
          stepId: "audit-public-research-report",
          instruction: "Risk Auditor independently rebuilds the Commander report envelope from the exact draft, accepted source links and evidence references before publication.",
          expectedOutcome: "A task/run/step/invocation-bound Commander output-integrity verification; block publication when any check fails.",
          agentId: "risk-auditor",
          executorId: "entity-core-public-research-commander-risk-audit",
          dependsOn: ["synthesize-public-evidence"],
        },
        {
          stepId: "publish-public-research-report",
          instruction: "Commander publishes and closes the public-research task only after the persisted Risk Auditor report-integrity verification passes.",
          expectedOutcome: "A source-linked public-research report with a persisted passing independent review.",
          agentId: "commander",
          executorId: "entity-core-public-research-publish",
          dependsOn: ["audit-public-research-report"],
        },
      ]
    : isLocalDocumentAnalysis
      ? [
          {
            stepId: "collect-local-document-context",
            instruction: "Data Scout validates supported local attachments, extracts bounded text and records only safe file metadata in the task checkpoint.",
            expectedOutcome: "A browser-local document context or an explicit input/file-validation wait state.",
            agentId: "data-scout",
            executorId,
            dependsOn: [],
          },
          {
            stepId: "synthesize-local-document-analysis",
            instruction: "Commander analyzes the Data Scout-validated local document context and prepares an unpublished, manifest-bound report.",
            expectedOutcome: "A bounded draft tied to the exact browser-local extracted-text manifest, or an explicit local-model wait state.",
            agentId: "commander",
            executorId: "entity-core-local-documents-synthesis",
            dependsOn: ["collect-local-document-context"],
          },
          {
            stepId: "audit-local-document-analysis",
            instruction: "Risk Auditor independently rebuilds the Commander report from the exact draft and Data Scout file manifest, checks extracted-text digests and privacy limitations, and blocks publication on mismatch.",
            expectedOutcome: "A task/run/step/invocation-bound local-document Commander output-integrity verification.",
            agentId: "risk-auditor",
            executorId: "entity-core-local-documents-commander-risk-audit",
            dependsOn: ["synthesize-local-document-analysis"],
          },
          {
            stepId: "publish-local-document-analysis",
            instruction: "Commander publishes and closes the local-document task only after the persisted Risk Auditor verification passes for the exact draft and file manifest.",
            expectedOutcome: "A browser-local, manifest-bound report with an independently persisted passing review.",
            agentId: "commander",
            executorId: "entity-core-local-documents-publish",
            dependsOn: ["audit-local-document-analysis"],
          },
        ]
    : isSelectedConnectorReadOnly
      ? [
          {
            stepId: "read-selected-resource",
            instruction: "Data Scout reads only the explicitly selected " + (isGitHubReadOnly ? "GitHub repository" : "Render service") + " through the authenticated read-only connector and records a bounded context digest plus safe source links.",
            expectedOutcome: "A selected-resource read result and metadata-only connector evidence manifest, or an explicit wait-for-input state.",
            agentId: "data-scout",
            executorId,
            dependsOn: [],
          },
          {
            stepId: "synthesize-selected-resource-report",
            instruction: "Commander synthesizes the freshly fetched selected-resource context into an unpublished report tied to the exact Data Scout provider/context manifest.",
            expectedOutcome: "A bounded report draft with source links, provider scope and context digest, or an explicit local-model wait state.",
            agentId: "commander",
            executorId: isGitHubReadOnly ? "entity-core-github-synthesis" : "entity-core-render-synthesis",
            dependsOn: ["read-selected-resource"],
          },
          {
            stepId: "refresh-selected-resource-for-risk",
            instruction: "Data Scout re-fetches the same explicitly selected provider resource through the authenticated read-only connector after Commander synthesis, recording a new bounded context digest and safe source links.",
            expectedOutcome: "A fresh selected-resource manifest for Risk Auditor comparison, or an explicit wait-for-input state.",
            agentId: "data-scout",
            executorId,
            dependsOn: ["synthesize-selected-resource-report"],
          },
          {
            stepId: "audit-selected-resource-report",
            instruction: "Risk Auditor independently rebuilds the Commander report and compares its provider scope, context digest and source links against both the original Data Scout intake and the fresh Data Scout re-read. Block if either manifest differs.",
            expectedOutcome: "A task/run/step/invocation-bound Commander output-integrity verification using Data Scout evidence only.",
            agentId: "risk-auditor",
            executorId: isGitHubReadOnly ? "entity-core-github-commander-risk-audit" : "entity-core-render-commander-risk-audit",
            dependsOn: ["refresh-selected-resource-for-risk"],
          },
          {
            stepId: "publish-selected-resource-report",
            instruction: "Commander publishes the selected-resource report and closes the task only after the exact persisted Risk Auditor verification passes.",
            expectedOutcome: "A read-only report with a persisted passing independent verification bound to the Commander and Risk execution receipts.",
            agentId: "commander",
            executorId: isGitHubReadOnly ? "entity-core-github-publish" : "entity-core-render-publish",
            dependsOn: ["audit-selected-resource-report"],
          },
        ]
      : isExperienceReview
        ? [
            {
              stepId: "review-first-party-experience",
              instruction: "UX Intelligence builds a bounded index of the supplied first-party experience observations. It must not claim live-site, accessibility-conformance or usability-test results.",
              expectedOutcome: "A report bound to the supplied observation text, with explicit scope limitations.",
              agentId: "ux-intelligence",
              executorId,
              dependsOn: [],
            },
            {
              stepId: "audit-first-party-experience",
              instruction: "Risk Auditor independently recomputes the deterministic experience report from the same ephemeral user observation and checks its dimensions, coverage, quotes, timestamp and caveats before the task can complete.",
              expectedOutcome: "A task-bound experience-report-integrity record; block completion if the report is missing or inconsistent.",
              agentId: "risk-auditor",
              executorId: "entity-core-ux-review-risk-audit",
              dependsOn: ["review-first-party-experience"],
            },
          ]
        : isFinanceNews
        ? [
            {
              stepId: "collect-finance-evidence",
              instruction: "Data Scout collects timestamped public finance/news leads and any relevant structured public macroeconomic records.",
              expectedOutcome: "A bounded finance evidence set with source dates, retrieval timestamps and explicit provider warnings.",
              agentId: "data-scout",
              executorId,
              dependsOn: [],
            },
            {
              stepId: "audit-finance-evidence",
              instruction: "Risk Auditor checks Data Scout finance source URL safety, retrieval timestamp integrity and duplicate records before Quant receives any source-dependent inputs.",
              expectedOutcome: "A source-provenance verification bound to the exact Data Scout output and Risk invocation; rejected leads are excluded before Quant execution.",
              agentId: "risk-auditor",
              executorId: "entity-core-finance-news-risk-audit",
              dependsOn: ["collect-finance-evidence"],
            },
            ...(isFinanceInstrumentQuery ? [{
              stepId: "analyze-finance-instrument",
              instruction: "Quant Strategist runs only after the Data Scout source-provenance review passes, using the Risk-accepted research evidence and explicit source limitations.",
              expectedOutcome: "Issuer-aware research and available quantitative status, or an explicit provider limitation without invented metrics.",
              agentId: "quant-strategist",
              executorId: "entity-core-finance-news-quant",
              dependsOn: ["audit-finance-evidence"],
            }, {
              stepId: "audit-finance-quantitative-output",
              instruction: "Risk Auditor independently validates Quant's deterministic review material and exact output invocation before Commander synthesis.",
              expectedOutcome: "A separate quantitative-output-integrity verification bound to the Quant task step, invocation and hashes; block Commander on any failed check.",
              agentId: "risk-auditor",
              executorId: "entity-core-finance-news-risk-audit",
              dependsOn: ["analyze-finance-instrument"],
            }] : []),
            {
              stepId: "synthesize-finance-report",
              instruction: "Commander composes the Finance & News report from Risk Auditor-reviewed evidence and the Quant Strategist result, or saves an explicitly requested human-reviewed handoff.",
              expectedOutcome: "A bounded, evidence-linked report in the originating conversation or an explicit waiting-for-approval handoff.",
              agentId: "commander",
              executorId: "entity-core-finance-news-synthesis",
              dependsOn: [isFinanceInstrumentQuery ? "audit-finance-quantitative-output" : "audit-finance-evidence"],
            },
            ...(!isFinanceCommanderHandoff ? [
              {
                stepId: "review-finance-report-ux",
                instruction: "UX Intelligence inspects the exact unpublished Commander report for scope clarity, section hierarchy, source attribution, readability and visible limitations. It must not alter the report, add financial claims or present this presentation check as factual or usability-test verification.",
                expectedOutcome: "A report-hash-bound, evidence-linked presentation review with bounded deterministic checks and explicit limits.",
                agentId: "ux-intelligence",
                executorId: "entity-core-finance-news-ux-review",
                dependsOn: ["synthesize-finance-report"],
              },
              {
                stepId: "audit-finance-report",
                instruction: "Risk Auditor independently reconstructs the Commander report from the accepted source ledger, verifies the exact draft and evidence references, and confirms UX Intelligence reviewed the same report hash before publication.",
                expectedOutcome: "A task/run/step-bound Commander integrity verification including a passing UX review bound to the exact draft; block publication if any check fails.",
                agentId: "risk-auditor",
                executorId: "entity-core-finance-news-commander-risk-audit",
                dependsOn: ["review-finance-report-ux"],
              },
              {
                stepId: "publish-finance-report",
                instruction: "Commander publishes the reviewed report and closes the originating task only after the persisted Risk Auditor verification passes.",
                expectedOutcome: "A published, evidence-linked report with a terminal task record backed by the persisted passing Risk review.",
                agentId: "commander",
                executorId: "entity-core-finance-news-publish",
                dependsOn: ["audit-finance-report"],
              },
            ] : []),
          ]
        : [{
            stepId: "dispatch-" + executorId.replace(/^entity-core-/, ""),
            instruction: "Execute the explicitly registered " + definition.agentId + " adapter for " + capabilityId + ".",
            expectedOutcome: "A real capability result or an explicit waiting, blocked or failed state.",
            agentId: definition.agentId,
            executorId,
            dependsOn: [],
          }];
  return {
    version: 1,
    route,
    capabilityId,
    approvalGate: "user-action",
    createdAt: now.toISOString(),
    selectedAgentIds,
    steps,
  };
}

/**
 * Split the Finance & News source specialists into separate bounded child tasks.
 * Quant, Commander synthesis, UX, final Risk and publication remain in the
 * existing owner-facing parent execution plan. The returned union plan is used
 * only to bind the registered agent executors for both parent and child runs.
 */
export function createEntityCoreFinanceNewsChildDispatchPlans(parentPlan) {
  if (!parentPlan || typeof parentPlan !== "object" || Array.isArray(parentPlan)
    || parentPlan.capabilityId !== "finance-news.direct-research"
    || !Array.isArray(parentPlan.steps)) return null;
  const scout = parentPlan.steps.find((step) => step.stepId === "collect-finance-evidence");
  const risk = parentPlan.steps.find((step) => step.stepId === "audit-finance-evidence");
  const ux = parentPlan.steps.find((step) => step.stepId === "review-finance-report-ux");
  if (!scout || !risk || !ux) return null;
  if (scout.agentId !== "data-scout" || scout.executorId !== "entity-core-finance-news"
    || risk.agentId !== "risk-auditor" || risk.executorId !== "entity-core-finance-news-risk-audit"
    || !Array.isArray(risk.dependsOn) || !risk.dependsOn.includes(scout.stepId)) {
    throw new Error("Finance & News child dispatch refused an unexpected Data Scout or Risk Auditor plan binding.");
  }
  const coordinator = {
    stepId: "coordinate-finance-child-tasks",
    instruction: "Commander creates and executes the bounded Data Scout and Risk Auditor child tasks, persists the exact cross-task Risk receipt, and validates their brief before downstream work.",
    expectedOutcome: "A persisted Risk-reviewed child brief bound to exact parent, child tasks, traces, execution runs, source manifests and tool invocations.",
    agentId: "commander",
    executorId: "entity-core-finance-news-synthesis",
    dependsOn: [],
  };
  const parentSteps = [
    coordinator,
    ...parentPlan.steps
      .filter((step) => step.stepId !== scout.stepId && step.stepId !== risk.stepId)
      .map((step) => ({
        ...step,
        dependsOn: (Array.isArray(step.dependsOn) ? step.dependsOn : [])
          .map((dependency) => dependency === risk.stepId ? coordinator.stepId : dependency),
      })),
  ];
  const childPlan = (step) => ({
    version: parentPlan.version,
    route: parentPlan.route,
    capabilityId: parentPlan.capabilityId,
    approvalGate: parentPlan.approvalGate,
    createdAt: parentPlan.createdAt,
    selectedAgentIds: [step.agentId],
    steps: [{ ...step, dependsOn: [] }],
  });
  const dataScoutPlan = childPlan(scout);
  const riskAuditorPlan = childPlan(risk);
  const agentDispatchPlan = {
    ...parentPlan,
    selectedAgentIds: [...new Set([
      ...(parentPlan.selectedAgentIds ?? []),
      "commander", "data-scout", "risk-auditor",
    ])],
    steps: [...parentSteps, ...dataScoutPlan.steps, ...riskAuditorPlan.steps],
  };
  const ids = agentDispatchPlan.steps.map((step) => step.stepId);
  if (ids.length > 12 || new Set(ids).size !== ids.length
    || agentDispatchPlan.steps.some((step) => !AGENT_IDS.has(step.agentId)
      || typeof step.executorId !== "string" || !step.executorId)) {
    throw new Error("Finance & News child dispatch produced an invalid or unbounded combined executor plan.");
  }
  if (parentSteps.some((step) => ["collect-finance-evidence", "audit-finance-evidence"].includes(step.stepId))) {
    throw new Error("Finance & News parent plan must not execute the Data Scout or source Risk step directly.");
  }
  return Object.freeze({
    parentPlan: Object.freeze({ ...parentPlan, steps: parentSteps }),
    dataScoutPlan: Object.freeze(dataScoutPlan),
    riskAuditorPlan: Object.freeze(riskAuditorPlan),
    agentDispatchPlan: Object.freeze(agentDispatchPlan),
  });
}

function normalizeConnectorEvidenceManifest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const provider = value.provider;
  if (provider !== "github" && provider !== "render") return null;
  if (!Number.isSafeInteger(value.contextCharacters)
    || value.contextCharacters < 1 || value.contextCharacters > 12_000
    || typeof value.contextSha256 !== "string"
    || !/^sha256:[a-f0-9]{64}$/.test(value.contextSha256)
    || !Array.isArray(value.sources) || value.sources.length > 6) return null;
  const sources = [];
  for (const item of value.sources) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || typeof item.title !== "string" || !item.title.trim() || item.title.trim().length > 220
      || typeof item.url !== "string" || item.url.length > 2048) return null;
    let url;
    try {
      url = new URL(item.url);
      const host = url.hostname.toLowerCase();
      const allowed = provider === "github"
        ? host === "github.com"
        : host === "dashboard.render.com" || host.endsWith(".onrender.com");
      if (url.protocol !== "https:" || url.username || url.password || !allowed) return null;
    } catch { return null; }
    sources.push({
      title: item.title.trim(),
      url: url.href,
      publishedAt: typeof item.publishedAt === "string" ? item.publishedAt.slice(0, 80) : null,
    });
  }
  return {
    provider,
    contextCharacters: value.contextCharacters,
    contextSha256: value.contextSha256,
    sources,
  };
}

function normalizeFinanceNewsSourceManifest(value) {
  if (!Array.isArray(value) || value.length > 6) return null;
  const output = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || typeof item.title !== "string" || !item.title.trim() || item.title.trim().length > 220
      || typeof item.url !== "string" || item.url.length > 500
      || typeof item.retrievedAt !== "string" || !Number.isFinite(Date.parse(item.retrievedAt))) return null;
    let url;
    try { url = new URL(item.url); } catch { return null; }
    if (url.protocol !== "https:" || url.username || url.password || url.href.length > 500) return null;
    output.push({
      title: item.title.trim(),
      url: url.toString(),
      snippet: typeof item.snippet === "string" ? item.snippet.trim().slice(0, 900) : "",
      publishedAt: typeof item.publishedAt === "string" ? item.publishedAt.slice(0, 100) : null,
      retrievedAt: new Date(item.retrievedAt).toISOString(),
      pageTitle: typeof item.pageTitle === "string" ? item.pageTitle.trim().slice(0, 220) : null,
      pagePublishedAt: typeof item.pagePublishedAt === "string" ? item.pagePublishedAt.slice(0, 100) : null,
      pageRetrievedAt: typeof item.pageRetrievedAt === "string" && Number.isFinite(Date.parse(item.pageRetrievedAt))
        ? new Date(item.pageRetrievedAt).toISOString() : null,
      pageFinalUrl: typeof item.pageFinalUrl === "string" ? item.pageFinalUrl.trim().slice(0, 500) : null,
      pageFinalUrlStatus: ["reported_unverified", "invalid"].includes(item.pageFinalUrlStatus)
        ? item.pageFinalUrlStatus : "not_reported",
      pageCanonicalUrl: typeof item.pageCanonicalUrl === "string" ? item.pageCanonicalUrl.trim().slice(0, 500) : null,
      pageCanonicalUrlStatus: ["declared_unverified", "declared_unusable", "invalid"].includes(item.pageCanonicalUrlStatus)
        ? item.pageCanonicalUrlStatus : "not_reported",
      pageExcerpt: typeof item.pageExcerpt === "string" ? item.pageExcerpt.trim().slice(0, 2200) : null,
      pageExcerptSha256: typeof item.pageExcerptSha256 === "string" && /^sha256:[a-f0-9]{64}$/.test(item.pageExcerptSha256)
        ? item.pageExcerptSha256 : null,
      entityContextHint: typeof item.entityContextHint === "string" && item.entityContextHint.trim()
        ? item.entityContextHint.trim().slice(0, 120) : null,
      pageStatus: item.pageStatus === "retrieved-unverified" ? "retrieved-unverified" : "search-snippet-only",
    });
  }
  return output;
}

const QUANT_SYNTHESIS_ADVICE = /\b(?:buy|sell|hold|bullish|bearish|outperform|underperform|price target|target price|trade|trading|order|entry point|exit point|upside|downside|price prediction|price forecast)\b/i;
const QUANT_SYNTHESIS_NUMERIC = /[0-9%$₹€£]/;

function safeQuantitativeSynthesisText(value, maximum) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximum
    && !QUANT_SYNTHESIS_NUMERIC.test(value) && !QUANT_SYNTHESIS_ADVICE.test(value);
}

function buildQuantitativeSynthesisReport(value) {
  return [
    "Quant Strategist local-model evidence commentary — non-directional and not investment advice",
    "",
    value.summary + " [" + value.summaryRefs.join(", ") + "]",
    ...(value.observations.length ? ["", "Evidence-coverage observations", ...value.observations.map((item) =>
      "- " + item.text + " [" + item.refs.join(", ") + "]")] : []),
    ...(value.gaps.length ? ["", "Evidence gaps", ...value.gaps.map((gap) => "- " + gap)] : []),
    "",
    "The deterministic Risk Auditor checks remain authoritative. This commentary does not verify source claims or establish an investment decision.",
  ].join("\n").slice(0, 2_600);
}

function normalizeQuantitativeSynthesis(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || !["completed", "not_available", "failed", "not_applicable"].includes(value.status)
    || typeof value.message !== "string" || !value.message.trim() || value.message.length > 500) return null;
  if (value.status !== "completed") return { status: value.status, message: value.message.trim() };
  const allowed = (ref) => typeof ref === "string" && /^(?:Q1|S[1-6])$/.test(ref);
  const summary = safeQuantitativeSynthesisText(value.summary, 700) ? value.summary.trim() : null;
  const summaryRefs = Array.isArray(value.summaryRefs) && value.summaryRefs.length >= 1
    && value.summaryRefs.length <= 3 && value.summaryRefs.every(allowed)
    ? [...new Set(value.summaryRefs)] : [];
  const observationsInput = Array.isArray(value.observations) ? value.observations : null;
  const observations = observationsInput && observationsInput.length <= 4
    ? observationsInput.flatMap((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)
          || !safeQuantitativeSynthesisText(item.text, 260)
          || !Array.isArray(item.refs) || item.refs.length < 1 || item.refs.length > 3
          || !item.refs.every(allowed)) return [];
        return [{ text: item.text.trim(), refs: [...new Set(item.refs)] }];
      })
    : [];
  const gapsInput = Array.isArray(value.gaps) ? value.gaps : null;
  const gaps = gapsInput && gapsInput.length <= 5
    ? gapsInput.flatMap((item) => safeQuantitativeSynthesisText(item, 180) ? [item.trim()] : [])
    : [];
  const invocation = value.modelInvocation && typeof value.modelInvocation === "object"
    && !Array.isArray(value.modelInvocation)
    && typeof value.modelInvocation.invocationId === "string"
    && value.modelInvocation.invocationId.trim().length > 0
    && value.modelInvocation.invocationId.length <= 180
    && typeof value.modelInvocation.outputHash === "string"
    && /^sha256:[a-f0-9]{64}$/.test(value.modelInvocation.outputHash)
    ? { invocationId: value.modelInvocation.invocationId.trim(), outputHash: value.modelInvocation.outputHash }
    : null;
  if (!summary || !summaryRefs.includes("Q1") || !observationsInput
    || observations.length !== observationsInput.length
    || !gapsInput || gaps.length !== gapsInput.length || !invocation) return null;
  const normalized = { summary, summaryRefs, observations, gaps };
  const reportText = buildQuantitativeSynthesisReport(normalized);
  if (typeof value.reportText !== "string" || value.reportText !== reportText) return null;
  return {
    status: "completed",
    message: value.message.trim(),
    ...normalized,
    reportText,
    ...(typeof value.modelId === "string" && value.modelId.trim() ? { modelId: value.modelId.trim().slice(0, 180) } : {}),
    modelInvocation: invocation,
  };
}

function normalizeQuantitativeReview(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || !["passed", "failed"].includes(value.verificationStatus)
    || typeof value.summary !== "string" || !value.summary.trim() || value.summary.length > 1_200
    || !Array.isArray(value.checks) || value.checks.length < 1 || value.checks.length > 32) return null;
  const checks = value.checks.flatMap((item) =>
    item && typeof item === "object" && !Array.isArray(item)
      && typeof item.checkId === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(item.checkId)
      && ["passed", "failed", "not_applicable"].includes(item.status)
      ? [{ checkId: item.checkId, status: item.status }]
      : []);
  if (checks.length !== value.checks.length) return null;
  const derivedStatus = checks.some((item) => item.status === "failed") ? "failed" : "passed";
  if (derivedStatus !== value.verificationStatus) return null;
  return {
    verificationStatus: value.verificationStatus,
    summary: value.summary.trim(),
    checks,
  };
}

function capabilityOutput(outcome, capabilityId, executorId) {
  if (!outcome || typeof outcome !== "object" || Array.isArray(outcome)) {
    return {
      taskDisposition: "blocked",
      summary: "The capability handler returned no task record.",
      error: "No capability task state was available after execution.",
      evidenceRefs: [],
    };
  }
  const status = typeof outcome.status === "string" ? outcome.status : "";
  const summary = typeof outcome.summary === "string" && outcome.summary.trim()
    ? outcome.summary.trim().slice(0, 500)
    : "The capability handler returned no task summary.";
  const evidenceRefs = Array.isArray(outcome.evidenceMemoryIds)
    ? [...new Set(outcome.evidenceMemoryIds.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()))].slice(0, 40)
    : [];
  const sources = normalizeFinanceNewsSourceManifest(outcome.sources);
  const acceptedSources = normalizeFinanceNewsSourceManifest(outcome.acceptedSources);
  const sourceManifestBlocked = (outcome.sources !== undefined && sources === null)
    || (outcome.acceptedSources !== undefined && acceptedSources === null);
  const rawReviewMaterial = outcome.quantitativeReviewMaterial;
  const reviewMaterial = rawReviewMaterial && typeof rawReviewMaterial === "object"
    && !Array.isArray(rawReviewMaterial)
    && rawReviewMaterial.materialVersion === 1
    && Object.keys(rawReviewMaterial).every((key) => [
      "materialVersion", "generatedAt", "queryType", "resolution", "research",
      "marketData", "fiveYearHistory", "fundamentals", "scenarios", "investmentPlan", "forecast",
    ].includes(key))
    && (() => {
      try { return JSON.stringify(rawReviewMaterial).length <= 24_000; } catch { return false; }
    })()
    ? rawReviewMaterial : null;
  const sourceProvenanceStatus = outcome.sourceProvenanceStatus === "passed" ? "passed" : null;
  const publicResearchExecutor = capabilityId === "general.public-web-research"
    && (executorId === "entity-core-public-research"
      || executorId === "entity-core-public-research-risk-audit");
  const sourceDisposition = publicResearchExecutor
    && outcome.sourceDisposition === "no_sources"
    && sources !== null
    && sources.length === 0
    && (executorId !== "entity-core-public-research-risk-audit"
      || (outcome.reviewedSourceCount === 0
        && outcome.acceptedSourceCount === 0
        && outcome.rejectedSourceCount === 0
        && evidenceRefs.length === 0))
    ? "no_sources" : null;
  const rawQuantitativeSynthesis = outcome.quantitativeSynthesis;
  const quantitativeSynthesis = normalizeQuantitativeSynthesis(rawQuantitativeSynthesis);
  const quantSynthesisBlocked = rawQuantitativeSynthesis?.status === "completed" && !quantitativeSynthesis;
  const quantitativeReview = normalizeQuantitativeReview(outcome.quantitativeReview);
  const quantitativeReviewBlocked = outcome.quantitativeReview !== undefined && !quantitativeReview;
  const rawModelInvocation = outcome.modelInvocation;
  const modelInvocation = rawModelInvocation && typeof rawModelInvocation === "object"
    && !Array.isArray(rawModelInvocation)
    && typeof rawModelInvocation.invocationId === "string"
    && rawModelInvocation.invocationId.trim().length > 0
    && rawModelInvocation.invocationId.length <= 180
    && typeof rawModelInvocation.outputHash === "string"
    && /^sha256:[a-f0-9]{64}$/.test(rawModelInvocation.outputHash)
    ? {
        invocationId: rawModelInvocation.invocationId.trim(),
        outputHash: rawModelInvocation.outputHash,
      }
    : null;
  const rawDataScoutSynthesis = outcome.dataScoutSynthesis;
  let dataScoutSynthesis = null;
  if (rawDataScoutSynthesis && typeof rawDataScoutSynthesis === "object"
    && !Array.isArray(rawDataScoutSynthesis)
    && ["completed", "not_available", "failed", "no_sources"].includes(rawDataScoutSynthesis.status)
    && typeof rawDataScoutSynthesis.message === "string"
    && rawDataScoutSynthesis.message.trim().length <= 500) {
    const summarySourceRefs = Array.isArray(rawDataScoutSynthesis.summarySourceRefs)
      && rawDataScoutSynthesis.summarySourceRefs.length >= 1
      && rawDataScoutSynthesis.summarySourceRefs.length <= 3
      && rawDataScoutSynthesis.summarySourceRefs.every((ref) => typeof ref === "string" && /^S[1-6]$/.test(ref))
      ? [...new Set(rawDataScoutSynthesis.summarySourceRefs)] : [];
    const findings = Array.isArray(rawDataScoutSynthesis.findings)
      ? rawDataScoutSynthesis.findings.slice(0, 5).flatMap((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)
            || typeof item.claim !== "string" || !item.claim.trim() || item.claim.length > 360
            || !Array.isArray(item.sourceRefs) || item.sourceRefs.length < 1 || item.sourceRefs.length > 3
            || item.sourceRefs.some((ref) => typeof ref !== "string" || !/^S[1-6]$/.test(ref))) return [];
          return [{
            claim: item.claim.trim(),
            sourceRefs: [...new Set(item.sourceRefs)],
          }];
        })
      : [];
    const gaps = Array.isArray(rawDataScoutSynthesis.gaps)
      ? rawDataScoutSynthesis.gaps.slice(0, 5).filter((item) =>
          typeof item === "string" && item.trim() && item.length <= 220).map((item) => item.trim())
      : [];
    const synthesisInvocation = rawDataScoutSynthesis.modelInvocation
      && typeof rawDataScoutSynthesis.modelInvocation === "object"
      && !Array.isArray(rawDataScoutSynthesis.modelInvocation)
      && typeof rawDataScoutSynthesis.modelInvocation.invocationId === "string"
      && rawDataScoutSynthesis.modelInvocation.invocationId.trim().length > 0
      && rawDataScoutSynthesis.modelInvocation.invocationId.length <= 180
      && typeof rawDataScoutSynthesis.modelInvocation.outputHash === "string"
      && /^sha256:[a-f0-9]{64}$/.test(rawDataScoutSynthesis.modelInvocation.outputHash)
      ? {
          invocationId: rawDataScoutSynthesis.modelInvocation.invocationId.trim(),
          outputHash: rawDataScoutSynthesis.modelInvocation.outputHash,
        }
      : null;
    if (rawDataScoutSynthesis.status !== "completed" || (synthesisInvocation && summarySourceRefs.length)) {
      dataScoutSynthesis = {
        status: rawDataScoutSynthesis.status,
        message: rawDataScoutSynthesis.message.trim(),
        ...(typeof rawDataScoutSynthesis.summary === "string" && rawDataScoutSynthesis.summary.trim().length <= 900
          ? { summary: rawDataScoutSynthesis.summary.trim() } : {}),
        ...(summarySourceRefs.length ? { summarySourceRefs } : {}),
        ...(findings.length ? { findings } : {}),
        ...(gaps.length ? { gaps } : {}),
        ...(typeof rawDataScoutSynthesis.reportText === "string" && rawDataScoutSynthesis.reportText.length <= 3_000
          ? { reportText: rawDataScoutSynthesis.reportText } : {}),
        ...(typeof rawDataScoutSynthesis.modelId === "string" && rawDataScoutSynthesis.modelId.trim().length <= 180
          ? { modelId: rawDataScoutSynthesis.modelId.trim() } : {}),
        ...(synthesisInvocation ? { modelInvocation: synthesisInvocation } : {}),
      };
    }
  }
  const connectorEvidenceManifest = normalizeConnectorEvidenceManifest(outcome.connectorEvidenceManifest);
  const rawCommanderReport = outcome.commanderReport;
  let commanderReport = null;
  if (rawCommanderReport && typeof rawCommanderReport === "object" && !Array.isArray(rawCommanderReport)
    && typeof rawCommanderReport.reportText === "string"
    && rawCommanderReport.reportText.length > 0 && rawCommanderReport.reportText.length <= 10_000
    && Array.isArray(rawCommanderReport.evidenceRefs) && rawCommanderReport.evidenceRefs.length <= 40
    && rawCommanderReport.evidenceRefs.every((item) => typeof item === "string" && item.trim().length <= 180)) {
    commanderReport = {
      reportText: rawCommanderReport.reportText,
      evidenceRefs: [...new Set(rawCommanderReport.evidenceRefs.map((item) => item.trim()))],
      ...(typeof rawCommanderReport.draftAnswer === "string" && rawCommanderReport.draftAnswer.length <= 7_000
        ? { draftAnswer: rawCommanderReport.draftAnswer } : {}),
      ...(Array.isArray(rawCommanderReport.needs) && rawCommanderReport.needs.length <= 12
        && rawCommanderReport.needs.every((item) => typeof item === "string" && item.length <= 500)
        ? { needs: rawCommanderReport.needs } : {}),
      ...(typeof rawCommanderReport.modelId === "string" && rawCommanderReport.modelId.length <= 180
        ? { modelId: rawCommanderReport.modelId } : {}),
      ...(rawCommanderReport.synthesisMode === "local-model" || rawCommanderReport.synthesisMode === "retrieval-only"
        ? { synthesisMode: rawCommanderReport.synthesisMode } : {}),
      ...(normalizeConnectorEvidenceManifest(rawCommanderReport.connectorEvidenceManifest)
        ? { connectorEvidenceManifest: normalizeConnectorEvidenceManifest(rawCommanderReport.connectorEvidenceManifest) } : {}),
      ...(Array.isArray(rawCommanderReport.localDocumentManifest)
        && rawCommanderReport.localDocumentManifest.length >= 1
        && rawCommanderReport.localDocumentManifest.length <= 3
        && rawCommanderReport.localDocumentManifest.every((item) => item && typeof item === "object"
          && !Array.isArray(item)
          && typeof item.fileName === "string" && item.fileName.length > 0 && item.fileName.length <= 120
          && ["text", "markdown", "csv", "jsonl", "source-code", "word", "spreadsheet", "pdf"].includes(item.kind)
          && Number.isSafeInteger(item.fileSize) && item.fileSize > 0 && item.fileSize <= 5 * 1024 * 1024
          && Number.isSafeInteger(item.extractedCharacters) && item.extractedCharacters > 0 && item.extractedCharacters <= 8_400
          && Number.isSafeInteger(item.chunkCount) && item.chunkCount > 0 && item.chunkCount <= 8
          && Number.isSafeInteger(item.parserWarningCount) && item.parserWarningCount >= 0 && item.parserWarningCount <= 20
          && typeof item.extractedTextSha256 === "string" && /^sha256:[a-f0-9]{64}$/.test(item.extractedTextSha256))
        ? { localDocumentManifest: rawCommanderReport.localDocumentManifest.map((item) => ({
            fileName: item.fileName,
            kind: item.kind,
            fileSize: item.fileSize,
            extractedCharacters: item.extractedCharacters,
            chunkCount: item.chunkCount,
            parserWarningCount: item.parserWarningCount,
            extractedTextSha256: item.extractedTextSha256,
          })) } : {}),
    };
  }
  const rawCommanderReportReview = outcome.commanderReportReview;
  let commanderReportReview = null;
  if (rawCommanderReportReview && typeof rawCommanderReportReview === "object" && !Array.isArray(rawCommanderReportReview)
    && Array.isArray(rawCommanderReportReview.checks) && rawCommanderReportReview.checks.length > 0
    && rawCommanderReportReview.checks.length <= 16
    && rawCommanderReportReview.checks.every((item) => item && typeof item === "object"
      && !Array.isArray(item) && typeof item.checkId === "string"
      && /^[a-z][a-z0-9_]{0,79}$/.test(item.checkId)
      && ["passed", "failed", "not_applicable"].includes(item.status))) {
    commanderReportReview = {
      checks: rawCommanderReportReview.checks.map((item) => ({ checkId: item.checkId, status: item.status })),
    };
  }
  const rawFinanceReportUxReview = outcome.financeReportUxReview;
  const financeReportUxReviewCheckIds = new Set([
    "report_length_bounded",
    "report_section_hierarchy_clear",
    "request_scope_visible",
    "accepted_sources_attributed",
    "limitations_and_no_trade_boundary_visible",
  ]);
  let financeReportUxReview = null;
  if (rawFinanceReportUxReview && typeof rawFinanceReportUxReview === "object"
    && !Array.isArray(rawFinanceReportUxReview)
    && rawFinanceReportUxReview.reviewType === "finance-report-presentation-review.v1"
    && typeof rawFinanceReportUxReview.reportSha256 === "string"
    && /^sha256:[a-f0-9]{64}$/.test(rawFinanceReportUxReview.reportSha256)
    && (rawFinanceReportUxReview.verificationStatus === "passed"
      || rawFinanceReportUxReview.verificationStatus === "failed")
    && typeof rawFinanceReportUxReview.summary === "string"
    && rawFinanceReportUxReview.summary.length > 0
    && rawFinanceReportUxReview.summary.length <= 500
    && Array.isArray(rawFinanceReportUxReview.evidenceRefs)
    && rawFinanceReportUxReview.evidenceRefs.length <= 40
    && rawFinanceReportUxReview.evidenceRefs.every((ref) => typeof ref === "string" && ref.trim().length > 0 && ref.length <= 180)
    && Array.isArray(rawFinanceReportUxReview.checks)
    && rawFinanceReportUxReview.checks.length === 5
    && rawFinanceReportUxReview.checks.every((check) => check && typeof check === "object"
      && !Array.isArray(check) && financeReportUxReviewCheckIds.has(check.checkId)
      && (check.status === "passed" || check.status === "failed"))
    && rawFinanceReportUxReview.checks.every((check) => check.status === "passed")
      === (rawFinanceReportUxReview.verificationStatus === "passed")
    && financeReportUxReviewCheckIds.size === rawFinanceReportUxReview.checks.length
    && [...financeReportUxReviewCheckIds].every((checkId) =>
      rawFinanceReportUxReview.checks.some((check) => check.checkId === checkId))
    && Object.keys(rawFinanceReportUxReview).every((key) =>
      ["reviewType", "reportSha256", "verificationStatus", "summary", "evidenceRefs", "checks"].includes(key))) {
    financeReportUxReview = {
      reviewType: rawFinanceReportUxReview.reviewType,
      reportSha256: rawFinanceReportUxReview.reportSha256,
      verificationStatus: rawFinanceReportUxReview.verificationStatus,
      summary: rawFinanceReportUxReview.summary,
      evidenceRefs: [...new Set(rawFinanceReportUxReview.evidenceRefs.map((ref) => ref.trim()))],
      checks: rawFinanceReportUxReview.checks.map((check) => ({ checkId: check.checkId, status: check.status })),
    };
  }
  const rawQuantStandardBenchmarkArtifact = outcome.quantStandardBenchmarkArtifact;
  const quantStandardBenchmarkArtifactReview = rawQuantStandardBenchmarkArtifact
    && typeof rawQuantStandardBenchmarkArtifact === "object"
    && !Array.isArray(rawQuantStandardBenchmarkArtifact)
    && (() => {
      try {
        return JSON.stringify(rawQuantStandardBenchmarkArtifact).length <= 32_000
          && reviewQuantStandardBenchmarkArtifact(rawQuantStandardBenchmarkArtifact).passed === true;
      } catch { return false; }
    })()
    ? rawQuantStandardBenchmarkArtifact : null;
  const quantStandardBenchmarkArtifactHash = typeof outcome.quantStandardBenchmarkArtifactHash === "string"
    && /^sha256:[a-f0-9]{64}$/i.test(outcome.quantStandardBenchmarkArtifactHash)
    ? outcome.quantStandardBenchmarkArtifactHash : null;
  const quantStandardBenchmarkStatus = outcome.quantStandardBenchmarkStatus === "passed"
    || outcome.quantStandardBenchmarkStatus === "failed"
      ? outcome.quantStandardBenchmarkStatus : null;
  const quantStandardBenchmarkArtifactValid = Boolean(quantStandardBenchmarkArtifactReview
    && quantStandardBenchmarkArtifactReview.suiteId === QUANT_STANDARD_FINANCE_CALCULATION_SUITE.suiteId
    && quantStandardBenchmarkArtifactReview.suiteVersion === QUANT_STANDARD_FINANCE_CALCULATION_SUITE.version
    && quantStandardBenchmarkArtifactReview.sourceRuntime === "entity-core"
    && quantStandardBenchmarkArtifactReview.agentId === "quant-strategist"
    && quantStandardBenchmarkArtifactReview.capabilityId === QUANT_STANDARD_FINANCE_CALCULATION_SUITE.capabilityId
    && quantStandardBenchmarkArtifactReview.workUnitType === QUANT_STANDARD_FINANCE_CALCULATION_SUITE.workUnitType
    && quantStandardBenchmarkArtifactReview.taskProfileId === QUANT_STANDARD_FINANCE_CALCULATION_SUITE.taskProfileId
    && quantStandardBenchmarkArtifactReview.complexity === "standard"
    && quantStandardBenchmarkArtifactReview.modelPassed === (quantStandardBenchmarkStatus === "passed")
    && quantStandardBenchmarkArtifactHash);
  const rawQuantStandardBenchmarkRiskReview = outcome.quantStandardBenchmarkRiskReview;
  const quantStandardBenchmarkRiskReview = rawQuantStandardBenchmarkRiskReview
    && typeof rawQuantStandardBenchmarkRiskReview === "object"
    && !Array.isArray(rawQuantStandardBenchmarkRiskReview)
    && ["passed", "failed"].includes(rawQuantStandardBenchmarkRiskReview.status)
    && rawQuantStandardBenchmarkRiskReview.passed === (rawQuantStandardBenchmarkRiskReview.status === "passed")
    && rawQuantStandardBenchmarkRiskReview.reviewerAgentId === "risk-auditor"
    && rawQuantStandardBenchmarkRiskReview.sourceRuntime === "entity-core"
    && rawQuantStandardBenchmarkRiskReview.reviewScope === "model_task_benchmark_artifact_integrity"
    && typeof rawQuantStandardBenchmarkRiskReview.targetTaskId === "string"
    && typeof rawQuantStandardBenchmarkRiskReview.targetRunId === "string"
    && /^sha256:[a-f0-9]{64}$/.test(rawQuantStandardBenchmarkRiskReview.targetArtifactHash ?? "")
    && Number.isFinite(Date.parse(rawQuantStandardBenchmarkRiskReview.reviewedAt))
    && rawQuantStandardBenchmarkRiskReview.modelInvocation
    && typeof rawQuantStandardBenchmarkRiskReview.modelInvocation.invocationId === "string"
    && /^sha256:[a-f0-9]{64}$/.test(rawQuantStandardBenchmarkRiskReview.modelInvocation.outputHash ?? "")
    && Array.isArray(rawQuantStandardBenchmarkRiskReview.checks)
    && rawQuantStandardBenchmarkRiskReview.checks.length > 0
    && rawQuantStandardBenchmarkRiskReview.checks.length <= 20
    && rawQuantStandardBenchmarkRiskReview.checks.every((item) => item && typeof item.checkId === "string"
      && /^[a-z][a-z0-9_]{0,79}$/.test(item.checkId) && ["passed", "failed"].includes(item.status))
    ? {
        status: rawQuantStandardBenchmarkRiskReview.status,
        passed: rawQuantStandardBenchmarkRiskReview.passed,
        reviewerAgentId: "risk-auditor",
        sourceRuntime: "entity-core",
        reviewScope: rawQuantStandardBenchmarkRiskReview.reviewScope,
        targetTaskId: rawQuantStandardBenchmarkRiskReview.targetTaskId,
        targetRunId: rawQuantStandardBenchmarkRiskReview.targetRunId,
        targetArtifactHash: rawQuantStandardBenchmarkRiskReview.targetArtifactHash,
        reviewedAt: rawQuantStandardBenchmarkRiskReview.reviewedAt,
        response: rawQuantStandardBenchmarkRiskReview.response,
        modelInvocation: {
          invocationId: rawQuantStandardBenchmarkRiskReview.modelInvocation.invocationId,
          outputHash: rawQuantStandardBenchmarkRiskReview.modelInvocation.outputHash,
        },
        checks: rawQuantStandardBenchmarkRiskReview.checks.map((item) => ({ checkId: item.checkId, status: item.status })),
      }
    : null;
  const rawQuantComplexBenchmarkArtifact = outcome.quantComplexBenchmarkArtifact;
  const quantComplexBenchmarkArtifactReview = rawQuantComplexBenchmarkArtifact
    && typeof rawQuantComplexBenchmarkArtifact === "object"
    && !Array.isArray(rawQuantComplexBenchmarkArtifact)
    && (() => {
      try {
        return JSON.stringify(rawQuantComplexBenchmarkArtifact).length <= 32_000
          && reviewQuantComplexBenchmarkArtifact(rawQuantComplexBenchmarkArtifact).passed === true;
      } catch { return false; }
    })()
    ? rawQuantComplexBenchmarkArtifact : null;
  const quantComplexBenchmarkArtifactHash = typeof outcome.quantComplexBenchmarkArtifactHash === "string"
    && /^sha256:[a-f0-9]{64}$/i.test(outcome.quantComplexBenchmarkArtifactHash)
    ? outcome.quantComplexBenchmarkArtifactHash : null;
  const quantComplexBenchmarkStatus = outcome.quantComplexBenchmarkStatus === "passed"
    || outcome.quantComplexBenchmarkStatus === "failed"
      ? outcome.quantComplexBenchmarkStatus : null;
  const quantComplexBenchmarkArtifactValid = Boolean(quantComplexBenchmarkArtifactReview
    && quantComplexBenchmarkArtifactReview.suiteId === QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.suiteId
    && quantComplexBenchmarkArtifactReview.suiteVersion === QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.version
    && quantComplexBenchmarkArtifactReview.sourceRuntime === "entity-core"
    && quantComplexBenchmarkArtifactReview.agentId === "quant-strategist"
    && quantComplexBenchmarkArtifactReview.capabilityId === QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.capabilityId
    && quantComplexBenchmarkArtifactReview.workUnitType === QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.workUnitType
    && quantComplexBenchmarkArtifactReview.taskProfileId === QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.taskProfileId
    && quantComplexBenchmarkArtifactReview.complexity === "complex"
    && quantComplexBenchmarkArtifactReview.modelPassed === (quantComplexBenchmarkStatus === "passed")
    && quantComplexBenchmarkArtifactHash);
  const rawQuantComplexBenchmarkRiskReview = outcome.quantComplexBenchmarkRiskReview;
  const quantComplexBenchmarkRiskReview = rawQuantComplexBenchmarkRiskReview
    && typeof rawQuantComplexBenchmarkRiskReview === "object"
    && !Array.isArray(rawQuantComplexBenchmarkRiskReview)
    && ["passed", "failed"].includes(rawQuantComplexBenchmarkRiskReview.status)
    && rawQuantComplexBenchmarkRiskReview.passed === (rawQuantComplexBenchmarkRiskReview.status === "passed")
    && rawQuantComplexBenchmarkRiskReview.reviewerAgentId === "risk-auditor"
    && rawQuantComplexBenchmarkRiskReview.sourceRuntime === "entity-core"
    && rawQuantComplexBenchmarkRiskReview.reviewScope === "model_task_benchmark_artifact_integrity"
    && typeof rawQuantComplexBenchmarkRiskReview.targetTaskId === "string"
    && typeof rawQuantComplexBenchmarkRiskReview.targetRunId === "string"
    && /^sha256:[a-f0-9]{64}$/.test(rawQuantComplexBenchmarkRiskReview.targetArtifactHash ?? "")
    && Number.isFinite(Date.parse(rawQuantComplexBenchmarkRiskReview.reviewedAt))
    && rawQuantComplexBenchmarkRiskReview.modelInvocation
    && typeof rawQuantComplexBenchmarkRiskReview.modelInvocation.invocationId === "string"
    && /^sha256:[a-f0-9]{64}$/.test(rawQuantComplexBenchmarkRiskReview.modelInvocation.outputHash ?? "")
    && Array.isArray(rawQuantComplexBenchmarkRiskReview.checks)
    && rawQuantComplexBenchmarkRiskReview.checks.length > 0
    && rawQuantComplexBenchmarkRiskReview.checks.length <= 20
    && rawQuantComplexBenchmarkRiskReview.checks.every((item) => item && typeof item.checkId === "string"
      && /^[a-z][a-z0-9_]{0,79}$/.test(item.checkId) && ["passed", "failed"].includes(item.status))
    ? {
        status: rawQuantComplexBenchmarkRiskReview.status,
        passed: rawQuantComplexBenchmarkRiskReview.passed,
        reviewerAgentId: "risk-auditor",
        sourceRuntime: "entity-core",
        reviewScope: rawQuantComplexBenchmarkRiskReview.reviewScope,
        targetTaskId: rawQuantComplexBenchmarkRiskReview.targetTaskId,
        targetRunId: rawQuantComplexBenchmarkRiskReview.targetRunId,
        targetArtifactHash: rawQuantComplexBenchmarkRiskReview.targetArtifactHash,
        reviewedAt: rawQuantComplexBenchmarkRiskReview.reviewedAt,
        response: rawQuantComplexBenchmarkRiskReview.response,
        modelInvocation: {
          invocationId: rawQuantComplexBenchmarkRiskReview.modelInvocation.invocationId,
          outputHash: rawQuantComplexBenchmarkRiskReview.modelInvocation.outputHash,
        },
        checks: rawQuantComplexBenchmarkRiskReview.checks.map((item) => ({ checkId: item.checkId, status: item.status })),
      }
    : null;
  const rawExperienceReviewMaterial = outcome.experienceReviewMaterial;
  const experienceReviewMaterial = rawExperienceReviewMaterial
    && typeof rawExperienceReviewMaterial === "object"
    && !Array.isArray(rawExperienceReviewMaterial)
    && rawExperienceReviewMaterial.reviewType === "user-supplied-first-party-observation-index"
    && typeof rawExperienceReviewMaterial.generatedAt === "string"
    && Number.isFinite(Date.parse(rawExperienceReviewMaterial.generatedAt))
    && Number.isInteger(rawExperienceReviewMaterial.characterCount)
    && rawExperienceReviewMaterial.characterCount >= 20
    && rawExperienceReviewMaterial.characterCount <= 5_000
    && Array.isArray(rawExperienceReviewMaterial.dimensions)
    && rawExperienceReviewMaterial.dimensions.length === 6
    && Array.isArray(rawExperienceReviewMaterial.caveats)
    && rawExperienceReviewMaterial.caveats.length <= 12
    && rawExperienceReviewMaterial.caveats.every((item) => typeof item === "string" && item.length <= 500)
    && Object.keys(rawExperienceReviewMaterial).every((key) =>
      ["reviewType", "generatedAt", "characterCount", "dimensions", "caveats"].includes(key))
    && (() => { try { return JSON.stringify(rawExperienceReviewMaterial).length <= 16_000; } catch { return false; } })()
    ? rawExperienceReviewMaterial : null;
  const quantStandardBenchmarkBlocked = outcome.quantStandardBenchmarkArtifact !== undefined
    && !quantStandardBenchmarkArtifactValid;
  const quantStandardBenchmarkRiskBlocked = outcome.quantStandardBenchmarkRiskReview !== undefined
    && (!quantStandardBenchmarkRiskReview || quantStandardBenchmarkRiskReview.status !== "passed");
  const quantComplexBenchmarkBlocked = outcome.quantComplexBenchmarkArtifact !== undefined
    && !quantComplexBenchmarkArtifactValid;
  const quantComplexBenchmarkRiskBlocked = outcome.quantComplexBenchmarkRiskReview !== undefined
    && (!quantComplexBenchmarkRiskReview || quantComplexBenchmarkRiskReview.status !== "passed");
  const output = {
    taskDisposition: sourceManifestBlocked
      || (dataScoutSynthesis === null && rawDataScoutSynthesis?.status === "completed")
      || quantSynthesisBlocked || quantitativeReviewBlocked
      || quantStandardBenchmarkBlocked || quantStandardBenchmarkRiskBlocked
      || quantComplexBenchmarkBlocked || quantComplexBenchmarkRiskBlocked
      ? "blocked" : "completed",
    summary: sourceManifestBlocked
      ? "The Finance & News source manifest failed its bounded HTTPS and retrieval-metadata contract; dependent work is blocked."
      : dataScoutSynthesis === null && rawDataScoutSynthesis?.status === "completed"
        ? "Data Scout model synthesis had no valid persisted invocation reference; dependent work is blocked."
      : quantSynthesisBlocked
        ? "Quant Strategist commentary did not satisfy its persisted citation, non-directional output and invocation contract; dependent work is blocked."
        : quantitativeReviewBlocked
          ? "Risk Auditor review record failed its bounded schema or check-status validation; dependent work is blocked."
          : quantStandardBenchmarkBlocked
            ? "Entity Core standard Quant benchmark artifact failed suite replay or exact profile validation; dependent work is blocked."
            : quantStandardBenchmarkRiskBlocked
              ? "Risk Auditor did not pass the independent Entity Core standard Quant benchmark review."
              : quantComplexBenchmarkBlocked
                ? "Entity Core complex Quant benchmark artifact failed suite replay or exact profile validation; dependent work is blocked."
                : quantComplexBenchmarkRiskBlocked
                  ? "Risk Auditor did not pass the independent Entity Core complex Quant benchmark review."
                  : summary,
    evidenceRefs,
    ...(sources !== null ? { sources } : {}),
    ...(acceptedSources !== null ? { acceptedSources } : {}),
    ...(sourceProvenanceStatus ? { sourceProvenanceStatus } : {}),
    ...(sourceDisposition ? {
      sourceDisposition,
      sourceCount: sources?.length ?? 0,
      ...(executorId === "entity-core-public-research-risk-audit" ? {
        reviewedSourceCount: 0,
        acceptedSourceCount: 0,
        rejectedSourceCount: 0,
      } : {}),
    } : {}),
    ...(quantStandardBenchmarkArtifactValid ? {
      quantStandardBenchmarkArtifact: quantStandardBenchmarkArtifactReview,
      quantStandardBenchmarkArtifactHash,
      quantStandardBenchmarkStatus,
    } : {}),
    ...(quantStandardBenchmarkRiskReview ? {
      quantStandardBenchmarkRiskReview,
      verificationStatus: quantStandardBenchmarkRiskReview.status,
      reviewChecks: quantStandardBenchmarkRiskReview.checks,
    } : {}),
    ...(quantComplexBenchmarkArtifactValid ? {
      quantComplexBenchmarkArtifact: quantComplexBenchmarkArtifactReview,
      quantComplexBenchmarkArtifactHash,
      quantComplexBenchmarkStatus,
    } : {}),
    ...(quantComplexBenchmarkRiskReview ? {
      quantComplexBenchmarkRiskReview,
      verificationStatus: quantComplexBenchmarkRiskReview.status,
      reviewChecks: quantComplexBenchmarkRiskReview.checks,
    } : {}),
    ...(reviewMaterial ? { quantitativeReviewMaterial: reviewMaterial } : {}),
    ...(modelInvocation ? { modelInvocation } : {}),
    ...(dataScoutSynthesis ? { dataScoutSynthesis } : {}),
    ...(quantitativeSynthesis ? { quantitativeSynthesis } : {}),
    ...(quantitativeReview ? {
      quantitativeReview,
      quantitativeReviewStatus: quantitativeReview.verificationStatus,
    } : {}),
    ...(experienceReviewMaterial ? { experienceReviewMaterial } : {}),
    ...(financeReportUxReview ? { financeReportUxReview } : {}),
    ...(commanderReport ? { commanderReport } : {}),
    ...(commanderReportReview ? { commanderReportReview } : {}),
    ...(connectorEvidenceManifest ? { connectorEvidenceManifest } : {}),
    ...(Array.isArray(outcome.fileManifest)
      && outcome.fileManifest.length >= 1
      && outcome.fileManifest.length <= 3
      && outcome.fileManifest.every((item) => item && typeof item === "object" && !Array.isArray(item)
        && typeof item.fileName === "string" && item.fileName.length > 0 && item.fileName.length <= 120
        && ["text", "markdown", "csv", "jsonl", "source-code", "word", "spreadsheet", "pdf"].includes(item.kind)
        && Number.isSafeInteger(item.fileSize) && item.fileSize > 0 && item.fileSize <= 5 * 1024 * 1024
        && Number.isSafeInteger(item.extractedCharacters) && item.extractedCharacters > 0 && item.extractedCharacters <= 8_400
        && Number.isSafeInteger(item.chunkCount) && item.chunkCount > 0 && item.chunkCount <= 8
        && Number.isSafeInteger(item.parserWarningCount) && item.parserWarningCount >= 0 && item.parserWarningCount <= 20
        && typeof item.extractedTextSha256 === "string" && /^sha256:[a-f0-9]{64}$/.test(item.extractedTextSha256))
      ? { fileManifest: outcome.fileManifest.map((item) => ({
          fileName: item.fileName,
          kind: item.kind,
          fileSize: item.fileSize,
          extractedCharacters: item.extractedCharacters,
          chunkCount: item.chunkCount,
          parserWarningCount: item.parserWarningCount,
          extractedTextSha256: item.extractedTextSha256,
        })) } : {}),
  };
  if (status === "completed") return output;
  if (status === "waiting-for-input") return { taskDisposition: "waiting-for-input", summary, evidenceRefs };
  if (status === "waiting-for-approval") return { taskDisposition: "waiting-for-approval", summary, evidenceRefs };
  if (status === "delegated") return { taskDisposition: "delegated", summary, evidenceRefs };
  if (status === "failed") return { taskDisposition: "failed", summary, error: summary, evidenceRefs };
  if (status === "interrupted") {
    return {
      taskDisposition: "blocked",
      summary: "The capability was interrupted before completion. Its saved checkpoints are retained.",
      error: "The capability task was interrupted.",
      evidenceRefs,
    };
  }
  return {
    taskDisposition: "blocked",
    summary: "The capability handler returned without a terminal task update.",
    error: "Capability task status was " + (status || "missing") + ".",
    evidenceRefs,
  };
}

/**
 * A route-scoped adapter for the universal orchestrator. It refuses a task
 * whose capability or executor ID does not match this adapter, before the
 * shared implementation callback can run.
 */
export function createEntityCoreCapabilityExecutor({ executorId, capabilityId, executeCapability, readOutcome }) {
  const id = requiredText(executorId, "Executor ID");
  const cap = requiredText(capabilityId, "Capability ID");
  const definition = CAPABILITY_BY_EXECUTOR.get(id);
  if (!definition || definition.capabilityId !== cap) {
    throw new Error("Executor ID is not registered for the requested capability.");
  }
  if (typeof executeCapability !== "function") {
    throw new Error("Capability executor requires an executeCapability function.");
  }
  if (typeof readOutcome !== "function") {
    throw new Error("Capability executor requires a readOutcome function.");
  }
  return async function executeScopedCapability(input) {
    if (input?.task?.capabilityId !== cap || input?.step?.executorId !== id) {
      throw new Error("Capability executor refused a task or step outside its registered scope.");
    }
    await executeCapability(input);
    return capabilityOutput(await readOutcome(input), cap, id);
  };
}

/**
 * Build the explicit adapter registry. Each entry has an immutable executor
 * and capability identity. A dedicated implementation is selected when one
 * is supplied for that executor ID; the shared callback is a temporary
 * fallback for capabilities still awaiting extraction.
 */
export function createEntityCoreCapabilityExecutors({ executeCapability, handlers = {}, readOutcome }) {
  if (typeof executeCapability !== "function") {
    throw new Error("Capability executor registry requires a fallback executeCapability function.");
  }
  if (typeof readOutcome !== "function") {
    throw new Error("Capability executor registry requires a readOutcome function.");
  }
  if (!handlers || typeof handlers !== "object" || Array.isArray(handlers)) {
    throw new Error("Capability executor handlers must be an executor-ID map.");
  }
  for (const [executorId, handler] of Object.entries(handlers)) {
    if (!CAPABILITY_BY_EXECUTOR.has(executorId)) {
      throw new Error("Capability handler references an unregistered executor: " + executorId + ".");
    }
    if (typeof handler !== "function") {
      throw new Error("Capability handler for " + executorId + " must be a function.");
    }
  }
  return Object.fromEntries(ALL_EXECUTORS.map((definition) => [
    definition.executorId,
    createEntityCoreCapabilityExecutor({
      executorId: definition.executorId,
      capabilityId: definition.capabilityId,
      executeCapability: handlers[definition.executorId] ?? executeCapability,
      readOutcome,
    }),
  ]));
}
