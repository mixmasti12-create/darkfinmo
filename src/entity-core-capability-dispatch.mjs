import { createSharedAgentToolContractRegistry } from "../shared/agent-tool-contract.mjs";
import { ENTITY_CORE_AGENT_PROFILES } from "./entity-core-agent-runtime.mjs";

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
    routes: ["finance-news-direct-research"],
    executorId: "entity-core-finance-news",
    agentId: "data-scout",
  },
]);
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
  const contracts = ALL_EXECUTORS
    .filter((executor) => uniqueExecutorIds.has(executor.executorId))
    .map((executor) => {
      const capability = capabilitiesById.get(executor.capabilityId);
      if (!capability) {
        throw new Error("Entity Core executor " + executor.executorId + " has no live capability definition.");
      }
      const registrationStatus = ENTITY_CAPABILITY_REGISTRATION_STATUS[capability.status];
      if (!registrationStatus) {
        throw new Error("Entity Core capability " + executor.capabilityId + " has an unsupported availability state.");
      }
      const executableAgentIds = ["available", "session-only"].includes(capability.status) ? [executor.agentId] : [];
      const approvalGate = capability.executionMode === "user-opt-in"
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

function isInstrumentResearchRequest(value) {
  if (typeof value !== "string") return false;
  const query = value.trim();
  if (/\b(?:stock|stocks|share|shares|equity|ticker|issuer|market cap|market capitalization|nse|bse|nasdaq|nyse|sensex|nifty)\b/i.test(query)) {
    return true;
  }
  if (/^[A-Z][A-Z0-9.^-]{1,11}$/.test(query)) return true;
  const stopWords = new Set(["US", "USA", "USD", "INR", "EUR", "GBP", "GDP", "CPI", "PCE", "RBI", "SEBI", "NSE", "BSE", "NYSE", "NASDAQ", "ETF", "CEO", "IPO", "API", "AI"]);
  return (query.match(/\b[A-Z][A-Z0-9.^-]{1,11}\b/g) ?? []).some((token) => !stopWords.has(token));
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
  const isFinanceInstrumentQuery = isFinanceNews && isInstrumentResearchRequest(input.query);
  const requiredAgentIds = isPublicResearch || isExperienceReview || isLocalDocumentAnalysis || isSelectedConnectorReadOnly
    ? ["risk-auditor"]
    : isFinanceNews
      ? ["risk-auditor", ...(isFinanceInstrumentQuery ? ["quant-strategist"] : [])]
      : [];
  const selectedAgentIds = [...new Set([
    "commander",
    definition.agentId,
    ...requiredAgentIds,
    ...selected.filter((id) => id !== "commander" && id !== definition.agentId),
  ])];
  const steps = isPublicResearch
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
            {
              stepId: "audit-finance-report",
              instruction: "Risk Auditor independently reconstructs the Commander Finance & News report from the accepted source ledger, checks its exact evidence references and verifies that source and no-trade limitations remain explicit.",
              expectedOutcome: "A task/run/step-bound commander-output-integrity verification; block publication if the draft differs from accepted task evidence.",
              agentId: "risk-auditor",
              executorId: "entity-core-finance-news-commander-risk-audit",
              dependsOn: ["synthesize-finance-report"],
            },
            {
              stepId: "publish-finance-report",
              instruction: "Commander publishes the reviewed report and closes the originating task only after the persisted Risk Auditor verification passes.",
              expectedOutcome: "A published, evidence-linked report with a terminal task record backed by the persisted passing Risk review.",
              agentId: "commander",
              executorId: "entity-core-finance-news-publish",
              dependsOn: ["audit-finance-report"],
            },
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

function capabilityOutput(outcome) {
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
  const rawEvidenceRefs = Array.isArray(outcome.evidenceMemoryIds)
    ? outcome.evidenceMemoryIds
    : Array.isArray(outcome.evidenceRefs) ? outcome.evidenceRefs : [];
  const evidenceRefs = [...new Set(rawEvidenceRefs
    .filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()))].slice(0, 40);
  const rawSources = Array.isArray(outcome.sources) ? outcome.sources.slice(0, 6) : [];
  const sources = rawSources.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || typeof item.title !== "string" || !item.title.trim() || item.title.length > 220
      || typeof item.url !== "string" || typeof item.retrievedAt !== "string"
      || !Number.isFinite(Date.parse(item.retrievedAt))) return [];
    let url;
    try { url = new URL(item.url); } catch { return []; }
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return [];
    const pageRetrievedAt = typeof item.pageRetrievedAt === "string" && Number.isFinite(Date.parse(item.pageRetrievedAt))
      ? new Date(item.pageRetrievedAt).toISOString() : null;
    const pageExcerpt = typeof item.pageExcerpt === "string" && item.pageExcerpt.length <= 2_200
      ? item.pageExcerpt : "";
    const pageStatus = item.pageStatus === "retrieved-unverified" && pageRetrievedAt && pageExcerpt.length >= 20
      ? "retrieved-unverified" : "search-snippet-only";
    return [{
      title: item.title.trim(),
      url: url.toString().slice(0, 500),
      snippet: typeof item.snippet === "string" ? item.snippet.slice(0, 900) : "",
      publishedAt: typeof item.publishedAt === "string" ? item.publishedAt.slice(0, 100) : null,
      retrievedAt: new Date(item.retrievedAt).toISOString(),
      pageTitle: typeof item.pageTitle === "string" ? item.pageTitle.slice(0, 220) : null,
      pagePublishedAt: typeof item.pagePublishedAt === "string" ? item.pagePublishedAt.slice(0, 100) : null,
      pageRetrievedAt,
      pageExcerpt: pageStatus === "retrieved-unverified" ? pageExcerpt : null,
      pageStatus,
    }];
  });
  const rawSourceCandidates = Array.isArray(outcome.sourceCandidates) ? outcome.sourceCandidates.slice(0, 3) : [];
  const sourceCandidates = rawSourceCandidates.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || typeof item.candidateId !== "string" || !/^entity_claim_[a-f0-9]{24}$/.test(item.candidateId)
      || typeof item.sourceTaskId !== "string" || !item.sourceTaskId.trim() || item.sourceTaskId.length > 160
      || typeof item.sourceRef !== "string" || !/^S[1-6]$/.test(item.sourceRef)
      || typeof item.sourceTitle !== "string" || item.sourceTitle.length > 220
      || typeof item.sourceUrl !== "string" || typeof item.sourceHost !== "string" || item.sourceHost.length > 120
      || typeof item.pageRetrievedAt !== "string" || !Number.isFinite(Date.parse(item.pageRetrievedAt))
      || !/^sha256:[a-f0-9]{64}$/.test(item.pageExcerptSha256 ?? "")
      || !/^sha256:[a-f0-9]{64}$/.test(item.statementSha256 ?? "")
      || typeof item.entityKey !== "string" || item.entityKey.length > 160
      || typeof item.entityLabel !== "string" || item.entityLabel.length > 180
      || typeof item.metricKey !== "string" || item.metricKey.length > 80
      || typeof item.reportingPeriod !== "string" || item.reportingPeriod.length > 80
      || typeof item.reportingPeriodKey !== "string" || item.reportingPeriodKey.length > 80
      || typeof item.displayValue !== "number" || !Number.isFinite(item.displayValue) || item.displayValue < 0
      || typeof item.normalizedValue !== "number" || !Number.isFinite(item.normalizedValue) || item.normalizedValue < 0
      || typeof item.unitKey !== "string" || item.unitKey.length > 80
      || typeof item.displayUnit !== "string" || item.displayUnit.length > 80
      || item.candidateStatus !== "candidate_unverified"
      || item.claimTruthStatus !== "not_assessed"
      || item.sourceIndependenceStatus !== "not_assessed"
      || item.interpretation !== "illustrative_sensitivity_not_forecast") return [];
    let sourceUrl;
    try { sourceUrl = new URL(item.sourceUrl); } catch { return []; }
    if (sourceUrl.protocol !== "https:" || sourceUrl.username || sourceUrl.password) return [];
    const sourceEvidenceRef = typeof item.sourceEvidenceRef === "string"
      && item.sourceEvidenceRef.trim().length > 0 && item.sourceEvidenceRef.length <= 180
      ? item.sourceEvidenceRef.trim() : undefined;
    return [{
      candidateId: item.candidateId,
      sourceTaskId: item.sourceTaskId.trim(),
      sourceRef: item.sourceRef,
      sourceTitle: item.sourceTitle,
      sourceUrl: sourceUrl.toString(),
      sourceHost: item.sourceHost,
      pageRetrievedAt: new Date(item.pageRetrievedAt).toISOString(),
      pageExcerptSha256: item.pageExcerptSha256,
      statementSha256: item.statementSha256,
      entityKey: item.entityKey,
      entityLabel: item.entityLabel,
      metricKey: item.metricKey,
      reportingPeriod: item.reportingPeriod,
      reportingPeriodKey: item.reportingPeriodKey,
      displayValue: item.displayValue,
      normalizedValue: item.normalizedValue,
      unitKey: item.unitKey,
      displayUnit: item.displayUnit,
      candidateStatus: "candidate_unverified",
      claimTruthStatus: "not_assessed",
      sourceIndependenceStatus: "not_assessed",
      interpretation: "illustrative_sensitivity_not_forecast",
      ...(sourceEvidenceRef ? { sourceEvidenceRef } : {}),
    }];
  });
  const rawSensitivity = outcome.sourceBoundSensitivity;
  let sourceBoundSensitivity = null;
  if (rawSensitivity && typeof rawSensitivity === "object" && !Array.isArray(rawSensitivity)
    && rawSensitivity.schemaVersion === 1 && rawSensitivity.operation === "scenario_sensitivity"
    && typeof rawSensitivity.candidateId === "string" && /^entity_claim_[a-f0-9]{24}$/.test(rawSensitivity.candidateId)
    && typeof rawSensitivity.sourceTaskId === "string" && rawSensitivity.sourceTaskId.length <= 160
    && typeof rawSensitivity.sourceEvidenceRef === "string" && rawSensitivity.sourceEvidenceRef.length <= 180
    && typeof rawSensitivity.sourceRiskVerificationId === "string" && rawSensitivity.sourceRiskVerificationId.length <= 180
    && typeof rawSensitivity.sourceUrl === "string" && typeof rawSensitivity.sourceHost === "string"
    && typeof rawSensitivity.pageRetrievedAt === "string" && Number.isFinite(Date.parse(rawSensitivity.pageRetrievedAt))
    && /^sha256:[a-f0-9]{64}$/.test(rawSensitivity.pageExcerptSha256 ?? "")
    && /^sha256:[a-f0-9]{64}$/.test(rawSensitivity.statementSha256 ?? "")
    && typeof rawSensitivity.entityKey === "string" && typeof rawSensitivity.entityLabel === "string"
    && typeof rawSensitivity.metricKey === "string" && typeof rawSensitivity.reportingPeriodKey === "string"
    && typeof rawSensitivity.baseValue === "number" && Number.isFinite(rawSensitivity.baseValue) && rawSensitivity.baseValue >= 0
    && typeof rawSensitivity.unitKey === "string"
    && rawSensitivity.candidateStatus === "candidate_unverified"
    && rawSensitivity.claimTruthStatus === "not_assessed"
    && rawSensitivity.sourceIndependenceStatus === "not_assessed"
    && rawSensitivity.interpretation === "illustrative_sensitivity_not_forecast"
    && rawSensitivity.assumptions && rawSensitivity.assumptions.bullChangePercent === 25
    && rawSensitivity.assumptions.baseChangePercent === 0
    && rawSensitivity.assumptions.stressChangePercent === -20
    && Array.isArray(rawSensitivity.scenarios) && rawSensitivity.scenarios.length === 3) {
    const expected = [
      ["Bull", 25], ["Base", 0], ["Stress", -20],
    ].map(([label, changePercent]) => ({
      label,
      changePercent,
      value: Math.round(rawSensitivity.baseValue * (1 + changePercent / 100) * 1e8) / 1e8,
    }));
    const valid = rawSensitivity.scenarios.every((item, index) =>
      item && item.label === expected[index].label
      && item.changePercent === expected[index].changePercent
      && item.value === expected[index].value);
    if (valid) sourceBoundSensitivity = {
      schemaVersion: 1,
      operation: "scenario_sensitivity",
      candidateId: rawSensitivity.candidateId,
      sourceTaskId: rawSensitivity.sourceTaskId,
      sourceRef: typeof rawSensitivity.sourceRef === "string" ? rawSensitivity.sourceRef.slice(0, 12) : "",
      sourceEvidenceRef: rawSensitivity.sourceEvidenceRef,
      sourceRiskVerificationId: rawSensitivity.sourceRiskVerificationId,
      sourceUrl: rawSensitivity.sourceUrl.slice(0, 500),
      sourceHost: rawSensitivity.sourceHost.slice(0, 120),
      pageRetrievedAt: new Date(rawSensitivity.pageRetrievedAt).toISOString(),
      pageExcerptSha256: rawSensitivity.pageExcerptSha256,
      statementSha256: rawSensitivity.statementSha256,
      entityKey: rawSensitivity.entityKey.slice(0, 160),
      entityLabel: rawSensitivity.entityLabel.slice(0, 180),
      metricKey: rawSensitivity.metricKey.slice(0, 80),
      reportingPeriodKey: rawSensitivity.reportingPeriodKey.slice(0, 80),
      baseValue: rawSensitivity.baseValue,
      unitKey: rawSensitivity.unitKey.slice(0, 80),
      assumptions: { bullChangePercent: 25, baseChangePercent: 0, stressChangePercent: -20 },
      scenarios: expected,
      candidateStatus: "candidate_unverified",
      claimTruthStatus: "not_assessed",
      sourceIndependenceStatus: "not_assessed",
      interpretation: "illustrative_sensitivity_not_forecast",
      note: typeof rawSensitivity.note === "string" ? rawSensitivity.note.slice(0, 500) : "",
    };
  }
  const sourceProvenanceStatus = ["passed", "failed"].includes(outcome.sourceProvenanceStatus)
    ? outcome.sourceProvenanceStatus : null;
  const quantitativeReviewStatus = ["passed", "failed"].includes(outcome.quantitativeReviewStatus)
    ? outcome.quantitativeReviewStatus : null;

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
  const output = {
    taskDisposition: dataScoutSynthesis === null && rawDataScoutSynthesis?.status === "completed"
      ? "blocked" : "completed",
    summary: dataScoutSynthesis === null && rawDataScoutSynthesis?.status === "completed"
      ? "Data Scout model synthesis had no valid persisted invocation reference; dependent work is blocked."
      : summary,
    evidenceRefs,
    ...(sources.length ? { sources } : {}),
    ...(sourceCandidates.length ? { sourceCandidates } : {}),
    ...(sourceBoundSensitivity ? { sourceBoundSensitivity } : {}),
    ...(sourceProvenanceStatus ? { sourceProvenanceStatus } : {}),
    ...(quantitativeReviewStatus ? { quantitativeReviewStatus } : {}),
    ...(reviewMaterial ? { quantitativeReviewMaterial: reviewMaterial } : {}),
    ...(modelInvocation ? { modelInvocation } : {}),
    ...(dataScoutSynthesis ? { dataScoutSynthesis } : {}),
    ...(experienceReviewMaterial ? { experienceReviewMaterial } : {}),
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
    return capabilityOutput(await readOutcome(input));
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
