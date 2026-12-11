/**
 * Shared Digital Workforce Business Capability Layer.
 * Work capability is separate from agent identity and runtime. This catalogue
 * validates organizational assignments only; it never grants permissions,
 * authorizes access, executes tools or merges runtime stores.
 */
export const BUSINESS_CAPABILITY_SCHEMA_VERSION = 1;

const RUNTIMES = new Set(["node-agent-os", "browser-agent-os", "entity-core"]);
const AGENTS = new Set(["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"]);
const DOMAINS = new Set(["research-intelligence", "financial-analysis", "quality-compliance", "product-experience", "organizational-improvement", "software-development", "operations", "data-management"]);
const MODES = new Set(["read-only", "deterministic", "coordination", "advisory", "disabled"]);
const GATES = new Set(["approved-task", "commander-human-review", "owner-action", "disabled"]);

const definitions = [
  {
    capabilityId: "finance.research-intelligence", version: "1.0.0", domain: "research-intelligence",
    name: "Finance research and intelligence",
    objective: "Acquire permitted finance evidence, preserve provenance and chronology, identify missing information and deliver source-linked research.",
    assignments: {
      "node-agent-os": { finance_research: ["data-scout"], news_research: ["ux-intelligence"] },
      "browser-agent-os": { finance_research: ["data-scout"], news_research: ["ux-intelligence"] },
      "entity-core": {
        "entity-core-public-research": ["data-scout"],
        "entity-core-public-research-synthesis": ["commander"],
        "entity-core-public-research-publish": ["commander"],
        "entity-core-finance-news": ["data-scout"],
        "entity-core-finance-news-synthesis": ["commander"],
        "entity-core-finance-news-publish": ["commander"]
      }
    },
    supportingAgentIds: ["commander", "risk-auditor", "quant-strategist", "ux-intelligence"],
    reviewerAgentId: "risk-auditor", executionMode: "read-only", approvalGate: "approved-task",
    expectedDeliverables: ["timestamped-source-records", "source-limitations", "missing-data-report", "research-brief"],
    requiredEvidence: ["task", "run", "successful-tool-invocation", "source-record", "retrieval-timestamp", "artifact", "risk-review-receipt"],
    authorityBoundary: ["No external write", "No broker or trading action", "Search leads are not verified claims", "Publisher authenticity and source independence must remain explicitly assessed or unassessed"]
  },
  {
    capabilityId: "finance.deterministic-analysis", version: "1.0.0", domain: "financial-analysis",
    name: "Financial analysis and scenario modelling",
    objective: "Perform reproducible finance calculations from explicit inputs, retain assumptions and limitations, and produce deterministic analysis artifacts.",
    assignments: {
      "node-agent-os": { finance_calculation: ["quant-strategist"], scenario_analysis: ["quant-strategist"], quantitative_review: ["quant-strategist"] },
      "browser-agent-os": { finance_calculation: ["quant-strategist"] },
      "entity-core": { "entity-core-finance-news-quant": ["quant-strategist"] }
    },
    supportingAgentIds: ["data-scout", "risk-auditor", "commander"],
    reviewerAgentId: "risk-auditor", executionMode: "deterministic", approvalGate: "approved-task",
    expectedDeliverables: ["calculation-record", "scenario-sensitivity", "assumptions-and-limitations"],
    requiredEvidence: ["task", "run", "successful-tool-invocation", "calculation-inputs", "calculation-result", "artifact", "risk-review-receipt"],
    authorityBoundary: ["No autonomous investment decision", "No broker or trading action", "Scenario sensitivity is not a forecast or probability unless separately validated"]
  },
  {
    capabilityId: "quality.independent-verification", version: "1.0.0", domain: "quality-compliance",
    name: "Independent quality and risk verification",
    objective: "Independently check another employee's deliverable against evidence, invocation, integrity and policy requirements; preserve objections and unresolved claims.",
    assignments: {
      "node-agent-os": { risk_review: ["risk-auditor"] },
      "browser-agent-os": { risk_review: ["risk-auditor"] },
      "entity-core": {
        "entity-core-public-research-risk-audit": ["risk-auditor"],
        "entity-core-public-research-commander-risk-audit": ["risk-auditor"],
        "entity-core-finance-news-risk-audit": ["risk-auditor"],
        "entity-core-finance-news-ux-risk-audit": ["risk-auditor"],
        "entity-core-finance-news-commander-risk-audit": ["risk-auditor"],
        "entity-core-local-documents-commander-risk-audit": ["risk-auditor"],
        "entity-core-github-commander-risk-audit": ["risk-auditor"],
        "entity-core-render-commander-risk-audit": ["risk-auditor"],
        "entity-core-ux-review-risk-audit": ["risk-auditor"]
      }
    },
    supportingAgentIds: ["commander"], reviewerAgentId: null,
    executionMode: "deterministic", approvalGate: "approved-task",
    expectedDeliverables: ["verification-receipt", "failed-checks", "objections", "unresolved-claims"],
    requiredEvidence: ["target-task-reference", "target-run-reference", "target-artifact-hash", "reviewer-invocation", "reviewer-artifact", "verification-receipt"],
    authorityBoundary: ["A passing integrity receipt does not establish factual truth, publisher authenticity, source independence or legal reuse rights", "Risk cannot verify its own deliverable as an independent reviewer"]
  },
  {
    capabilityId: "product.experience-review", version: "1.0.0", domain: "product-experience",
    name: "Product and user experience review",
    objective: "Assess bounded first-party UX observations and finance/news workflows, preserve reproduction context and deliver prioritized findings without private customer telemetry.",
    assignments: {
      "node-agent-os": { ux_audit: ["ux-intelligence"], ux_observation_review: ["ux-intelligence"], first_party_experience_review: ["ux-intelligence"] },
      "browser-agent-os": { ux_audit: ["ux-intelligence"] },
      "entity-core": {
        "entity-core-ux-review": ["ux-intelligence"],
        "entity-core-finance-news-ux-review": ["ux-intelligence"]
      }
    },
    supportingAgentIds: ["commander", "risk-auditor"], reviewerAgentId: "risk-auditor",
    executionMode: "read-only", approvalGate: "approved-task",
    expectedDeliverables: ["observation-index", "reproduction-notes", "prioritized-findings", "coverage-limitations"],
    requiredEvidence: ["user-supplied-observation", "task", "run", "tool-invocation", "artifact", "risk-review-receipt"],
    authorityBoundary: ["No customer-data access", "No unapproved telemetry collection", "No external customer communication"]
  },
  {
    capabilityId: "organization.performance-improvement", version: "1.0.0", domain: "organizational-improvement",
    name: "Evaluated learning and bounded improvement",
    objective: "Investigate eligible terminal outcomes, propose evidence-linked improvements, evaluate measured results and keep doctrine inactive until review and approval pass.",
    assignments: {
      "node-agent-os": { "learning-review": ["evolution-agent"] },
      "browser-agent-os": { "learning-review": ["evolution-agent"] },
      "entity-core": { "entity-core-evolution-review": ["evolution-agent"] }
    },
    supportingAgentIds: ["commander", "risk-auditor"], reviewerAgentId: "risk-auditor",
    executionMode: "advisory", approvalGate: "commander-human-review",
    expectedDeliverables: ["eligible-evidence-index", "post-mortem", "targeted-research-follow-up", "inactive-doctrine-proposal", "outcome-evaluation"],
    requiredEvidence: ["terminal-task-outcomes", "risk-dispositions", "model-and-tool-lineage", "proposal-artifact", "risk-review-receipt", "commander-approval"],
    authorityBoundary: ["No self-granted permission", "No follow-up task creation; targeted research remains a human-approved suggestion", "No direct production code or configuration change", "No model-weight update", "No doctrine activation without independent review and explicit owner approval"]
  },
  {
    capabilityId: "organization.mission-coordination", version: "1.0.0", domain: "operations",
    name: "Finance mission coordination",
    objective: "Produce a bounded finance-only work breakdown, map each deliverable to an accountable specialist and explicit inputs, and preserve dependencies and approval boundaries.",
    assignments: {
      "node-agent-os": { mission_planning: ["commander"], mission_closeout_review: ["commander"] },
      "browser-agent-os": { "mission-planning": ["commander"] }
    },
    supportingAgentIds: ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"],
    reviewerAgentId: "risk-auditor", executionMode: "coordination", approvalGate: "approved-task",
    expectedDeliverables: ["bounded-work-breakdown", "role-matched-task-assignments", "dependencies-and-inputs"],
    requiredEvidence: ["mission-reference", "planning-invocation", "proposed-assignments", "risk-review-receipt"],
    authorityBoundary: ["Creates or proposes internal mission tasks only", "A task assignment does not execute the specialist task", "No permission change or permission escalation", "No external write, broker or trading action", "Owner and existing runtime authorization remain authoritative"]
  },
  {
    capabilityId: "technology.repository-inspection", version: "1.0.0", domain: "software-development",
    name: "Repository inspection and patch preparation",
    objective: "Inspect explicitly selected repositories, trace defects and prepare evidence-linked patch proposals without repository writes or unrun-test claims.",
    assignments: {
      "entity-core": {
        "entity-core-github-readonly": ["data-scout"],
        "entity-core-github-synthesis": ["commander"],
        "entity-core-github-publish": ["commander"]
      }
    },
    supportingAgentIds: ["commander", "risk-auditor"], reviewerAgentId: "risk-auditor",
    executionMode: "read-only", approvalGate: "approved-task",
    expectedDeliverables: ["repository-inspection-report", "evidence-linked-findings", "output-only-patch-proposal", "unrun-validation-list"],
    requiredEvidence: ["selected-repository-reference", "source-file-references", "task", "run", "artifact", "risk-review-receipt"],
    authorityBoundary: ["No repository write", "No shell or arbitrary code execution", "No commit, merge, workflow dispatch or deployment", "Never claim tests passed unless the execution receipt proves they ran"]
  },
  {
    capabilityId: "operations.service-monitoring", version: "1.0.0", domain: "operations",
    name: "Service health and operational diagnostics",
    objective: "Inspect explicitly selected service health, metrics and permitted logs; identify likely failure conditions and deliver bounded diagnostics.",
    assignments: {
      "entity-core": {
        "entity-core-render-readonly": ["data-scout"],
        "entity-core-render-synthesis": ["commander"],
        "entity-core-render-publish": ["commander"]
      }
    },
    supportingAgentIds: ["commander", "risk-auditor"], reviewerAgentId: "risk-auditor",
    executionMode: "read-only", approvalGate: "approved-task",
    expectedDeliverables: ["service-health-snapshot", "diagnostic-findings", "evidence-references", "recommended-next-checks"],
    requiredEvidence: ["selected-service-reference", "read-only-observation", "retrieval-timestamp", "task", "run", "artifact", "risk-review-receipt"],
    authorityBoundary: ["No environment-secret reads", "No service restart", "No configuration change", "No deploy, rollback or paid-resource change"]
  },
  {
    capabilityId: "data.document-analysis", version: "1.0.0", domain: "data-management",
    name: "Local document and data analysis",
    objective: "Read supported user-selected documents locally, extract bounded content and metadata, and produce analysis without uploading originals or executing embedded code.",
    assignments: {
      "entity-core": {
        "entity-core-local-documents": ["data-scout"],
        "entity-core-local-documents-synthesis": ["commander"],
        "entity-core-local-documents-publish": ["commander"]
      }
    },
    supportingAgentIds: ["commander", "risk-auditor"], reviewerAgentId: "risk-auditor",
    executionMode: "read-only", approvalGate: "approved-task",
    expectedDeliverables: ["document-inventory", "bounded-extracted-content", "analysis-report", "unsupported-format-limitations"],
    requiredEvidence: ["user-selected-file-reference", "file-type-and-size-check", "task", "run", "artifact", "risk-review-receipt"],
    authorityBoundary: ["Local browser processing only for supported formats", "No code or macro execution", "No original-file upload", "No unsupported PDF OCR or legacy Office parsing claim"]
  },
  {
    capabilityId: "organization.owner-assistance", version: "1.0.0", domain: "operations",
    name: "Owner communication and task clarification",
    objective: "Respond to owner questions, clarify delegated work and explain current task states through explicitly opted-in local inference; distinguish answers from executed business outcomes.",
    assignments: {
      "entity-core": { "entity-core-general-assistance": ["commander"] }
    },
    supportingAgentIds: ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"],
    reviewerAgentId: null, executionMode: "advisory", approvalGate: "owner-action",
    expectedDeliverables: ["owner-facing-response", "clarifying-questions", "delegation-readiness-notes", "capability-limitations"],
    requiredEvidence: ["owner-request", "task-reference-when-applicable", "model-invocation", "response-artifact"],
    authorityBoundary: ["A conversational response is not proof that a business task was executed", "No external write or privileged action", "Local model use requires explicit owner opt-in"]
  },
  {
    capabilityId: "technology.code-assistance", version: "1.0.0", domain: "software-development",
    name: "Local code generation and debugging assistance",
    objective: "Explain and review user-supplied code, prepare bounded patch proposals and identify tests to run without executing code or writing repositories.",
    assignments: {
      "entity-core": { "entity-core-coding-assistance": ["commander"] }
    },
    supportingAgentIds: ["data-scout", "risk-auditor"], reviewerAgentId: null,
    executionMode: "advisory", approvalGate: "owner-action",
    expectedDeliverables: ["code-explanation", "patch-proposal", "tests-to-run", "unrun-validation-list"],
    requiredEvidence: ["user-supplied-code-or-request", "task", "model-invocation", "patch-proposal", "validation-status"],
    authorityBoundary: ["No shell or arbitrary code execution", "No repository write, commit, pull-request creation or deployment", "Never claim tests passed unless execution evidence proves they ran"]
  },
  {
    capabilityId: "data.local-evidence-memory", version: "1.0.0", domain: "data-management",
    name: "Local task history and evidence memory",
    objective: "Retrieve bounded task states, trace summaries and linked evidence from the current browser profile while preserving source-runtime and storage limitations.",
    assignments: {
      "entity-core": { "entity-core-task-history": ["commander"] }
    },
    supportingAgentIds: ["data-scout", "risk-auditor"], reviewerAgentId: null,
    executionMode: "read-only", approvalGate: "approved-task",
    expectedDeliverables: ["bounded-task-history", "task-status-timeline", "linked-evidence-references", "profile-scope-limitations"],
    requiredEvidence: ["owner-request", "current-profile-reference", "source-owned-task-records", "read-only-observation", "retrieval-timestamp"],
    authorityBoundary: ["Current browser profile only", "No automatic cross-device sync", "History and workspace notes are not verified financial evidence"]
  },
  {
    capabilityId: "organization.external-actions", version: "1.0.0", domain: "operations",
    name: "External business actions and recurring automation",
    objective: "Reserved for future owner-approved external actions; currently disabled and not executable.",
    assignments: {}, supportingAgentIds: [], reviewerAgentId: "risk-auditor",
    executionMode: "disabled", approvalGate: "disabled",
    expectedDeliverables: [], requiredEvidence: [],
    authorityBoundary: ["Disabled in current product scope", "No external write or recurring automation may be inferred from this catalogue"]
  }
];

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}
function clone(value) {
  return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}
function text(value, field, max = 180) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const result = value.trim();
  if (!result || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) throw new TypeError(field + " must contain 1 to " + max + " printable characters.");
  return result;
}

export const BUSINESS_CAPABILITY_DEFINITIONS = deepFreeze(Object.fromEntries(definitions.map((item) => [item.capabilityId, item])));

function assignmentInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("A business capability assignment must be an object.");
  const allowed = new Set(["capabilityId", "runtime", "workUnitType", "agentId"]);
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new TypeError("Unsupported business capability assignment field " + key + ".");
  const result = {
    capabilityId: text(input.capabilityId, "capabilityId", 120),
    runtime: text(input.runtime, "runtime", 40),
    workUnitType: text(input.workUnitType, "workUnitType", 120),
    agentId: text(input.agentId, "agentId", 80)
  };
  if (!RUNTIMES.has(result.runtime)) throw new TypeError("runtime must identify a registered DarkFinMo runtime.");
  if (!AGENTS.has(result.agentId)) throw new TypeError("agentId must identify one of the six canonical workforce roles.");
  return result;
}

export function getBusinessCapabilityDefinition(id) {
  const definition = BUSINESS_CAPABILITY_DEFINITIONS[text(id, "capabilityId", 120)];
  return definition ? clone(definition) : null;
}

export function listBusinessCapabilityDefinitions(options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("Business capability list options must be an object.");
  const allowed = new Set(["domain", "runtime", "includeDisabled"]);
  for (const key of Object.keys(options)) if (!allowed.has(key)) throw new TypeError("Unsupported business capability list option " + key + ".");
  const domain = options.domain === undefined ? null : text(options.domain, "domain", 80);
  const runtime = options.runtime === undefined ? null : text(options.runtime, "runtime", 40);
  if (domain && !DOMAINS.has(domain)) throw new TypeError("domain is not registered.");
  if (runtime && !RUNTIMES.has(runtime)) throw new TypeError("runtime is not registered.");
  return Object.values(BUSINESS_CAPABILITY_DEFINITIONS)
    .filter((item) => options.includeDisabled === true || item.executionMode !== "disabled")
    .filter((item) => !domain || item.domain === domain)
    .filter((item) => !runtime || Object.hasOwn(item.assignments, runtime))
    .map(clone);
}

/** Catalogue consistency only; a true result does not authorize runtime execution. */
export function validateBusinessCapabilityAssignment(input) {
  const row = assignmentInput(input);
  const definition = BUSINESS_CAPABILITY_DEFINITIONS[row.capabilityId];
  if (!definition) return { allowed: false, reasonCode: "unknown_capability", ...row };
  if (definition.executionMode === "disabled" || definition.approvalGate === "disabled") return { allowed: false, reasonCode: "capability_disabled", ...row };
  const runtime = definition.assignments[row.runtime];
  if (!runtime) return { allowed: false, reasonCode: "runtime_not_supported", ...row };
  const agents = runtime[row.workUnitType];
  if (!agents) return { allowed: false, reasonCode: "work_unit_not_supported", ...row };
  if (!agents.includes(row.agentId)) return { allowed: false, reasonCode: "agent_not_accountable_for_work_unit", ...row };
  return {
    allowed: true, reasonCode: "catalogue_assignment_valid", ...row,
    capabilityVersion: definition.version, domain: definition.domain, executionMode: definition.executionMode,
    approvalGate: definition.approvalGate, reviewerAgentId: definition.reviewerAgentId,
    requiredEvidence: [...definition.requiredEvidence], expectedDeliverables: [...definition.expectedDeliverables],
    authorityBoundary: [...definition.authorityBoundary], externalWriteAllowed: false
  };
}


/**
 * Resolve the one accountable business capability for a runtime work unit.
 * This is an organizational responsibility check only; it does not authorize
 * permissions, model use, tools, external effects or execution.
 */
export function resolveBusinessCapabilityTaskAssignment(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("A runtime business capability assignment must be an object.");
  }
  const allowed = new Set(["runtime", "workUnitType", "agentId"]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new TypeError("Unsupported runtime business capability assignment field " + key + ".");
  }
  const row = {
    runtime: text(input.runtime, "runtime", 40),
    workUnitType: text(input.workUnitType, "workUnitType", 120),
    agentId: text(input.agentId, "agentId", 80),
  };
  if (!RUNTIMES.has(row.runtime)) throw new TypeError("runtime must identify a registered DarkFinMo runtime.");
  if (!AGENTS.has(row.agentId)) throw new TypeError("agentId must identify one of the six canonical workforce roles.");
  const matches = listBusinessCapabilityAssignments({ runtime: row.runtime })
    .filter((item) => item.workUnitType === row.workUnitType);
  if (matches.length === 0) {
    return { allowed: false, reasonCode: "work_unit_not_supported", ...row };
  }
  if (matches.length > 1) {
    return {
      allowed: false,
      reasonCode: "ambiguous_capability_assignment",
      ...row,
      candidateCapabilityIds: [...new Set(matches.map((item) => item.capabilityId))].sort(),
    };
  }
  return validateBusinessCapabilityAssignment({
    capabilityId: matches[0].capabilityId,
    ...row,
  });
}

/** Enumerate exact runtime/work-unit/role tuples for audits and adapter integration. */
export function listBusinessCapabilityAssignments(options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("Assignment filters must be an object.");
  const allowed = new Set(["runtime", "capabilityId"]);
  for (const key of Object.keys(options)) if (!allowed.has(key)) throw new TypeError("Unsupported assignment filter " + key + ".");
  const runtime = options.runtime === undefined ? null : text(options.runtime, "runtime", 40);
  const capabilityId = options.capabilityId === undefined ? null : text(options.capabilityId, "capabilityId", 120);
  if (runtime && !RUNTIMES.has(runtime)) throw new TypeError("runtime is not registered.");
  const rows = capabilityId ? [BUSINESS_CAPABILITY_DEFINITIONS[capabilityId]].filter(Boolean) : Object.values(BUSINESS_CAPABILITY_DEFINITIONS);
  return rows.flatMap((definition) => Object.entries(definition.assignments)
    .filter(([key]) => !runtime || key === runtime)
    .flatMap(([key, units]) => Object.entries(units)
      .flatMap(([workUnitType, agentIds]) => agentIds.map((agentId) => ({
        capabilityId: definition.capabilityId, runtime: key, workUnitType, agentId,
        executionMode: definition.executionMode, approvalGate: definition.approvalGate
      })))));
}

export function validateBusinessCapabilityCatalogue() {
  const errors = [];
  const ids = Object.keys(BUSINESS_CAPABILITY_DEFINITIONS);
  const accountableWorkUnits = new Set();
  if (ids.length !== definitions.length) errors.push("Capability identifiers must be unique.");
  for (const item of Object.values(BUSINESS_CAPABILITY_DEFINITIONS)) {
    if (!DOMAINS.has(item.domain)) errors.push(item.capabilityId + ": invalid domain.");
    if (!MODES.has(item.executionMode)) errors.push(item.capabilityId + ": invalid execution mode.");
    if (!GATES.has(item.approvalGate)) errors.push(item.capabilityId + ": invalid approval gate.");
    if (!item.version || !item.name || !item.objective) errors.push(item.capabilityId + ": missing identity or objective.");
    for (const agent of [...item.supportingAgentIds, ...(item.reviewerAgentId ? [item.reviewerAgentId] : [])]) {
      if (!AGENTS.has(agent)) errors.push(item.capabilityId + ": unknown agent " + agent + ".");
    }
    for (const [runtime, units] of Object.entries(item.assignments)) {
      if (!RUNTIMES.has(runtime)) errors.push(item.capabilityId + ": unknown runtime " + runtime + ".");
      for (const [workUnit, agents] of Object.entries(units)) {
        if (!workUnit || !Array.isArray(agents) || agents.length !== 1) {
          errors.push(item.capabilityId + ": each work unit must have exactly one accountable agent (" + workUnit + ").");
        }
        const assignmentKey = runtime + "\u0000" + workUnit;
        if (accountableWorkUnits.has(assignmentKey)) {
          errors.push(item.capabilityId + ": duplicate accountable work-unit mapping for " + runtime + " / " + workUnit + ".");
        }
        accountableWorkUnits.add(assignmentKey);
        if (Array.isArray(agents) && new Set(agents).size !== agents.length) {
          errors.push(item.capabilityId + ": duplicate accountable agent for work unit " + workUnit + ".");
        }
        for (const agent of agents ?? []) if (!AGENTS.has(agent)) errors.push(item.capabilityId + ": unknown accountable agent " + agent + ".");
      }
    }
    if (item.executionMode === "disabled" && Object.keys(item.assignments).length) errors.push(item.capabilityId + ": disabled capability has assignments.");
    if (item.executionMode !== "disabled" && !item.requiredEvidence.length) errors.push(item.capabilityId + ": enabled capability requires evidence criteria.");
  }
  return { valid: errors.length === 0, capabilityCount: ids.length, errors };
}
