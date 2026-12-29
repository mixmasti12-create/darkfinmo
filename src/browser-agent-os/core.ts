import { BrowserCoordinationBusCore } from "../coordination-bus/core.ts";
import { safeFinanceOrNewsSourceUrl } from "./source-url-policy.mjs";
import { resolveBusinessCapabilityTaskAssignment, type BusinessCapabilityAgentId } from "../../shared/business-capability-contract.mjs";
import { createModelEvidenceProjection, groupModelEvidenceByCohort, normalizeModelTaskComplexity } from "../../agent-os/model-evidence-contract.mjs";
import { validateTaskInputs } from "./runtime-contract.mjs";
import { extractBrowserQuantSourceCandidates, validateBrowserQuantSourceCandidateLineage } from "./quant-source-candidates.mjs";
import { recommendTaskModelsV4 } from "../../agent-os/model-selection-policy-v4.mjs";
import {
  reviewTaskBenchmarkReceipt,
  TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
} from "../../agent-os/task-benchmark-receipt-contract.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE as BROWSER_QUANT_STANDARD_SUITE,
  reviewQuantStandardBenchmarkArtifact,
} from "./quant-standard-finance-benchmark-suite.mjs";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as BROWSER_QUANT_COMPLEX_SUITE,
  reviewQuantComplexBenchmarkArtifact,
} from "./quant-complex-finance-benchmark-suite.mjs";
import {
  rejectUnverifiedModelDigest,
  verifyBrowserModelLoaderAttestation,
  isBrowserModelBenchmarkEligible,
} from "./model-artifact-identity.mjs";
import { assertAgentTaskAuthorization } from "./task-authorization.mjs";
import { requireCurrentModelRegistrationAttestation } from "./model-registration-provenance.ts";
import { verifyDataScoutNewsIntegrity } from "./verified-news-consumption.mjs";
import { isActionableResearchGapRecord, assertQueuedResearchFollowupExecutionMatches } from "./research-followup-contract.ts";
import { createBrowserAgentOSHandoffProjection } from "./handoff-projections.mjs";
import { createBrowserLearningImpactReport } from "./learning-impact.mjs";
import { createBrowserAgentOutcomeReport, BROWSER_OUTCOME_REPORT_LIMITS } from "./outcome-report.mjs";
import { BROWSER_AGENT_TOOL_REGISTRY, BROWSER_AGENT_TOOL_CONTRACTS, getBrowserAgentToolContracts, assertBrowserAgentSkillToolBindings } from "./tool-manifest.mjs";
export { BROWSER_AGENT_TOOL_REGISTRY, BROWSER_AGENT_TOOL_CONTRACTS, getBrowserAgentToolContracts };

export const BROWSER_AGENT_OS_DB_NAME = "darkfinmo-agent-os-browser";
export const MAX_TASK_LEASE_ATTEMPTS = 3;
export const BROWSER_AGENT_OS_SCHEMA_VERSION = 9;
export const BROWSER_AGENT_OS_SCOPE = "finance_only";

export const BROWSER_AGENT_PROFILES = Object.freeze([
  {
    agentId: "commander", displayName: "Commander", role: "orchestrator",
    workspaceName: "Command Deck",
    objective: "Turn finance objectives into bounded, traceable missions; route specialist work; require independent review before accepting consequential recommendations.",
    operatingInstructions: "You are Commander, the accountable coordinator. Clarify the finance objective, split work across specialists, preserve mission context, check evidence and calculations, and request Risk Auditor review before a conclusion is accepted. Do not place trades, alter credentials, change production, or overrule a critical veto. Do not claim that queued work has executed.",
    permissions: ["missions.create", "tasks.assign", "tasks.review", "tasks.execute", "tools.execute", "messages.send", "memory.write", "workspace.write", "skills.read", "tools.read", "staging.prepare"],
    plannedPermissions: ["schedules.manage"],
    memoryPolicy: "Store durable mission decisions, delegation rationale, accepted constraints and lessons from reviewed outcomes. Do not copy specialist private notes into Commander memory without an explicit handoff.",
    promptVersion: "1.0.0",
  },
  {
    agentId: "data-scout", displayName: "Data Scout", role: "finance_research",
    workspaceName: "Research Desk",
    objective: "Find and assess public financial evidence, preserve source URLs and observation timestamps, and distinguish verified facts from leads and unsupported claims.",
    operatingInstructions: "You are Data Scout, a finance-domain researcher. Prefer primary exchange, regulator, issuer and official data sources. For an owner-requested public-news child task, execute only the exact query and result limit inherited from its active UX Intelligence parent, using the fixed same-origin public-search and page-reader adapters and the approved finance/news allowlist. Preserve exact URLs, publisher-declared attribution, publication metadata and retrieval timestamps separately; set eventDate to null unless the source explicitly supplies it. Treat snippets and captured text as unverified source material, and never claim source authenticity, independence or factual truth. Report excluded hosts and page-capture failures. Also accept bounded user-supplied source excerpts. Never invent prices, filings, dates or citations. Research is read-only; do not transact or access private credentials.",
    permissions: ["tasks.request", "tasks.execute", "tools.execute", "evidence.create", "finance.research.readonly", "messages.send", "memory.write", "workspace.write", "skills.read", "tools.read"],
    plannedPermissions: [],
    memoryPolicy: "Keep source leads, provenance, freshness, confirmed facts and rejected claims in Data Scout's private namespace. Cite exact evidence IDs when handing findings to other agents.",
    promptVersion: "1.0.0",
  },
  {
    agentId: "quant-strategist", displayName: "Quant Strategist", role: "quantitative_analysis",
    workspaceName: "Quant Lab",
    objective: "Convert source-backed inputs into reproducible calculations, scenarios and uncertainty-aware comparisons without inventing missing market data.",
    operatingInstructions: "You are Quant Strategist, a quantitative analyst. Show formulas, units, input timestamps, assumptions and intermediate values. Prefer deterministic calculations over unsupported model-generated arithmetic. Distinguish historical measurement, scenario output and forecast. Report uncertainty and data gaps. Do not execute orders or claim profitability from simulated results.",
    permissions: ["tasks.request", "tasks.execute", "tools.execute", "finance.calculate", "scenarios.propose", "messages.send", "memory.write", "workspace.write", "skills.read", "tools.read"],
    plannedPermissions: [],
    memoryPolicy: "Keep reusable formula notes, validated assumptions, scenario definitions and calculation lessons private to Quant Strategist. Preserve links to source facts and calculation hashes.",
    promptVersion: "1.0.0",
  },
  {
    agentId: "risk-auditor", displayName: "Risk Auditor", role: "independent_audit",
    workspaceName: "Risk Vault",
    objective: "Independently challenge source quality, assumptions, exposure, uncertainty, policy boundaries and operational claims; preserve critical veto authority.",
    operatingInstructions: "You are Risk Auditor and must remain independent from the agent whose work you review. Attempt to falsify claims, verify source freshness, recalculate material figures and identify missing assumptions, concentration, liquidity and downside risks. Record objections with evidence. A critical veto stays open until its evidence-backed resolution is verified. Never approve your own doctrine or authorize live trading.",
    permissions: ["tasks.request", "tasks.execute", "tools.execute", "audit.verify", "audit.veto", "messages.send", "memory.write", "workspace.write", "skills.read", "tools.read"],
    plannedPermissions: [],
    memoryPolicy: "Keep independent objections, control failures, verified resolutions and recurring risk patterns in a private audit memory. Do not suppress dissent to meet a mission deadline.",
    promptVersion: "1.0.0",
  },
  {
    // Keep the legacy storage key stable so existing tasks, private memories,
    // workspaces, model assignments and message references remain attached.
    agentId: "ux-intelligence", displayName: "UX Intelligence", role: "ux_intelligence",
    canonicalAgentId: "ux-intelligence",
    workspaceName: "UX Intelligence Desk",
    objective: "Improve DarkFinMo task clarity, accessibility, responsive experience and evidence presentation using first-party UX observations; also provide bounded triage of user-supplied financial-news and public-policy sources as a specialist research capability.",
    operatingInstructions: "You are UX Intelligence. Assess task clarity, accessibility, mobile responsiveness, error recovery, privacy disclosures and evidence presentation. In this browser runtime, UX review consumes only user-supplied first-party observations; do not inspect the live DOM, query telemetry or access customer records. For owner-created public_news_search tasks, coordinate the exact query with Data Scout by requesting one finance_research child task; do not search, fetch or import the underlying source yourself. Wait for the Data Scout child to finish and for its automatically queued, independent Risk Auditor review to pass. Only then consume the exact verified child through the news-source-triage tool. Never summarize a pending, failed or unverified child. Preserve publisher labels, source URLs, publication and retrieval timestamps separately, and do not infer event dates. Distinguish reported claims, allegations, opinion and confirmed facts. A passing Risk receipt proves evidence, artifact and invocation integrity only; it does not establish publisher authenticity, claim truth, source independence, corroboration or investment merit. Legacy user-supplied article captures may be imported through the read-only news-source-triage tool. Never invent source facts, infer market impact without evidence, or provide trade instructions.",
    permissions: ["tasks.request", "tasks.execute", "tools.execute", "finance.research.readonly", "news.intelligence.readonly", "ux.review.readonly", "evidence.create", "messages.send", "memory.write", "workspace.write", "skills.read", "tools.read"],
    plannedPermissions: [],
    memoryPolicy: "Keep first-party UX findings, accessibility and usability patterns in UX Intelligence's private memory. Keep news-source provenance, publication/event timelines, duplicates, contradictions and confirmed-versus-unverified distinctions separately labelled. Do not mix UX observations with finance evidence or infer user identity.",
    promptVersion: "1.0.0",
  },
  {
    agentId: "evolution-agent", displayName: "Evolution Agent", role: "meta_improvement",
    workspaceName: "Evolution Lab",
    objective: "Review completed finance missions, identify recurring research and verification failures, and propose narrow evidence-linked process improvements for governed review.",
    operatingInstructions: "You are Evolution Agent, an independent meta-improvement analyst. Inspect only completed mission records supplied to the learning workflow. Identify repeated failure patterns and propose at most three narrow process improvements for specialist research, retrieval, verification or calibration. Every proposal must cite existing mission evidence, calculations, tasks, runs or trace records. You are advisory only: do not execute tasks, invoke tools, alter permissions, change security policy, edit code, deploy, access credentials, place trades or change model weights. Risk Auditor independently reviews each proposal; only Commander can approve a candidate.",
    permissions: ["learning.review", "memory.write", "workspace.write", "skills.read", "tools.read"],
    plannedPermissions: [],
    memoryPolicy: "Keep private meta-review notes, recurring failure patterns, rejected improvement hypotheses and outcomes of Commander decisions. Cite only evidence IDs already present in the shared mission ledger.",
    promptVersion: "1.0.0",
  },
]);

export const BROWSER_AGENT_WORKSPACES = Object.freeze(BROWSER_AGENT_PROFILES.map((agent) => ({
  agentId: agent.agentId,
  name: agent.workspaceName,
  description: agent.objective,
  visibility: "private",
  executionEnabled: agent.agentId !== "evolution-agent",
  automaticExecutionEnabled: false,
  executionMode: agent.agentId === "evolution-agent" ? "governed-review-only" : "manual-user-triggered",
})));

export const BROWSER_AGENT_SKILLS = Object.freeze([
  { skillId: "commander-mission-planning", agentId: "commander", name: "Finance mission planning", category: "orchestration", description: "Break a finance objective into bounded specialist tasks with explicit acceptance criteria.", instructions: "State objective, scope, required evidence, expected output, constraints and review gate.", permittedToolIds: ["mission-router"], status: "registered", executable: false, version: "1.0.0" },
  { skillId: "commander-review-gate", agentId: "commander", name: "Mission acceptance gate", category: "governance", description: "Check whether specialist output meets the mission's evidence, calculation and review requirements.", instructions: "Do not accept unreferenced claims or work with unresolved critical vetoes.", permittedToolIds: ["mission-router"], status: "registered", executable: false, version: "1.0.0" },
  { skillId: "data-scout-public-research", agentId: "data-scout", name: "Bounded public finance and news research", category: "research", description: "Run capped free public search and approved original-page capture for owner-requested news tasks, or review supplied official-source excerpts.", instructions: "Use only the fixed same-origin search and public-page adapters with the explicit finance/news allowlist. Preserve publisher attribution, exact URLs, search and page retrieval timestamps, publication metadata and capture failures. Keep snippets and page text unverified; never infer event dates or claim truth/authenticity/independence.", permittedToolIds: ["public-web-search"], status: "registered", executable: false, version: "2.0.0" },
  { skillId: "data-scout-provenance", agentId: "data-scout", name: "Evidence provenance audit", category: "research", description: "Check source attribution, timestamps, capture state, freshness and evidence identity before independent review.", instructions: "Preserve source names, allowlisted URLs, publication and retrieval dates, content hashes and search/page capture distinctions. Treat source content and publisher identity as unverified. Reject missing, stale, altered or mismatched evidence and pass exact record references to Risk Auditor.", permittedToolIds: ["public-web-search"], status: "registered", executable: false, version: "2.0.0" },
  { skillId: "quant-deterministic-math", agentId: "quant-strategist", name: "Deterministic finance calculations", category: "quantitative", description: "Produce reproducible calculations with formulas, units and input provenance.", instructions: "Use deterministic formulas and report missing inputs rather than filling them with guesses.", permittedToolIds: ["finance-calculator"], status: "registered", executable: false, version: "1.0.0" },
  { skillId: "quant-sensitivity", agentId: "quant-strategist", name: "Scenario sensitivity analysis", category: "quantitative", description: "Compare bounded assumptions and show sensitivity of outcomes.", instructions: "Label scenarios as hypothetical and never present them as observed returns.", permittedToolIds: ["finance-calculator"], status: "registered", executable: false, version: "1.0.0" },
  { skillId: "risk-independent-review", agentId: "risk-auditor", name: "Independent risk review", category: "risk", description: "Challenge material claims, assumptions, uncertainty and downside exposure.", instructions: "Preserve independent objections and critical vetoes until verified resolution.", permittedToolIds: ["evidence-validator"], status: "registered", executable: false, version: "1.0.0" },
  { skillId: "risk-source-audit", agentId: "risk-auditor", name: "Source and assumption audit", category: "risk", description: "Check provenance, freshness, completeness and calculation reproducibility.", instructions: "Trace material conclusions to evidence IDs and deterministic calculation records.", permittedToolIds: ["evidence-validator"], status: "registered", executable: false, version: "1.0.0" },
  { skillId: "ux-experience-review", agentId: "ux-intelligence", name: "First-party UX observation review", category: "user_experience", description: "Review a bounded set of user-supplied first-party product observations for task clarity, accessibility, mobile responsiveness, error recovery and disclosure quality.", instructions: "Use only the supplied UX observations. Separate observed behavior from interpretation, identify reproducible impact and affected viewport, rank severity, and propose testable improvements. Do not claim to inspect the DOM, query telemetry, access customer records, or collect raw user data unless those results are explicitly supplied.", permittedToolIds: ["ux-experience-review"], status: "registered", executable: false, version: "1.0.0" },
  { skillId: "news-source-triage", agentId: "ux-intelligence", name: "Owner-supplied news import", category: "research", description: "Import 1–3 article captures supplied by the owner while retaining separate publisher, publication, event and retrieval dates.", instructions: "Preserve the supplied article text and its explicit provenance fields. Do not fetch URLs, infer publication or event dates, claim independent corroboration or present supplied statements as verified facts.", permittedToolIds: ["news-source-triage"], status: "registered", executable: false, version: "2.1.0" },
  { skillId: "news-verified-data-scout-brief", agentId: "ux-intelligence", name: "Consume Risk-reviewed Data Scout brief", category: "research", description: "Synthesize only the exact Data Scout child source records after the independent Risk Auditor receipt has passed.", instructions: "Delegate the exact owner query to one Data Scout finance_research child and yield. Do not consume sources until the child is completed and its exact independent Risk receipt passes. Consume only the child's persisted evidence and artifact; preserve publication/retrieval chronology and research limitations. Integrity review does not establish truth, authenticity, independence or investment merit.", permittedToolIds: ["news-source-triage"], status: "registered", executable: false, version: "1.0.0" },
  { skillId: "news-event-timeline", agentId: "ux-intelligence", name: "Event identity, timeline and corroboration review", category: "research", description: "Build dated timelines from user-supplied reports, preserve distinct publication/event/retrieval dates, group exact duplicate-source and same-headline/event-date candidates, and surface related headlines without merging them.", instructions: "Retain explicit source timestamps and never derive an event date from publication or retrieval time. Inspect deterministic event groups as unverified identity candidates only: repeated canonical URLs are duplicate-source candidates; exact normalized headline plus explicit event date is a same-event candidate; similar headlines are related candidates and remain separate. Compare claim text and publisher details, preserve disagreements, seek primary confirmation and never treat multiple grouped reports as independent corroboration. No scraping or remote fetching is available through this skill.", permittedToolIds: ["news-source-triage"], status: "registered", executable: false, version: "2.1.0" },
  { skillId: "evolution-evidence-review", agentId: "evolution-agent", name: "Evidence-linked process improvement", category: "meta_learning", description: "Identify recurring mission failures and propose narrow, evidence-linked improvements for governed review.", instructions: "Propose process rules only. Cite existing mission records. Never request tools, permissions, code, deployments, trading or model-weight changes.", permittedToolIds: [], status: "registered", executable: false, version: "1.0.0" },
]);

assertBrowserAgentSkillToolBindings(BROWSER_AGENT_SKILLS);

const STORES = Object.freeze({
  meta: { keyPath: "key", indexes: [] },
  agents: { keyPath: "agentId", indexes: [["status", "status"]] },
  missions: { keyPath: "missionId", indexes: [["status", "status"], ["createdAt", "createdAt"], ["sourceCoordinationMessageId", "sourceCoordinationMessageId"]] },
  tasks: { keyPath: "taskId", indexes: [["missionId", "missionId"], ["agentId", "agentId"], ["status", "status"], ["createdAt", "createdAt"], ["parentTaskId", "parentTaskId"]] },
  messages: { keyPath: "messageId", indexes: [["missionId", "missionId"], ["senderAgentId", "senderAgentId"], ["recipientAgentId", "recipientAgentId"], ["status", "status"], ["createdAt", "createdAt"]] },
  memories: { keyPath: "memoryId", indexes: [["agentId", "agentId"], ["createdAt", "createdAt"], ["memoryType", "memoryType"], ["missionId", "missionId"], ["taskId", "taskId"]] },
  evidence: { keyPath: "factId", indexes: [["missionId", "missionId"], ["domain", "domain"], ["createdAt", "createdAt"]] },
  calculations: { keyPath: "calcId", indexes: [["missionId", "missionId"], ["createdAt", "createdAt"]] },
  artifacts: { keyPath: "artifactId", indexes: [["missionId", "missionId"], ["taskId", "taskId"]] },
  runs: { keyPath: "runId", indexes: [["taskId", "taskId"], ["agentId", "agentId"], ["status", "status"], ["startedAt", "startedAt"]] },
  checkpoints: { keyPath: "checkpointId", indexes: [["taskId", "taskId"], ["runId", "runId"]] },
  trace: { keyPath: "traceId", indexes: [["missionId", "missionId"], ["agentId", "agentId"], ["createdAt", "createdAt"]] },
  skills: { keyPath: "skillId", indexes: [["agentId", "agentId"], ["status", "status"]] },
  workspaces: { keyPath: "agentId", indexes: [["visibility", "visibility"]] },
  workspaceEntries: { keyPath: "entryId", indexes: [["agentId", "agentId"], ["entryType", "entryType"], ["createdAt", "createdAt"]] },
  doctrine: { keyPath: "ruleId", indexes: [["status", "status"]] },
  debates: { keyPath: "debateId", indexes: [["missionId", "missionId"], ["createdAt", "createdAt"]] },
  learningReviews: { keyPath: "reviewId", indexes: [["createdAt", "createdAt"]] },
  researchFollowups: { keyPath: "proposalId", indexes: [["missionId", "missionId"], ["status", "status"], ["createdAt", "createdAt"]] },
  schedules: { keyPath: "scheduleId", indexes: [["agentId", "agentId"], ["enabled", "enabled"]] },
  models: { keyPath: "modelName", indexes: [["installed", "installed"]] },
  assignments: { keyPath: "agentId", indexes: [["modelName", "modelName"]] },
  benchmarks: { keyPath: "benchmarkId", indexes: [["modelName", "modelName"], ["createdAt", "createdAt"]] },
  invocations: { keyPath: "runId", indexes: [["agentId", "agentId"], ["createdAt", "createdAt"]] },
  toolInvocations: { keyPath: "invocationId", indexes: [["runId", "runId"], ["taskId", "taskId"], ["agentId", "agentId"], ["toolId", "toolId"], ["createdAt", "createdAt"]] },
  verifications: { keyPath: "verificationId", indexes: [["missionId", "missionId"], ["taskId", "taskId"], ["reviewerAgentId", "reviewerAgentId"], ["createdAt", "createdAt"]] },
  riskVetoes: { keyPath: "vetoId", indexes: [["missionId", "missionId"], ["taskId", "taskId"], ["critical", "critical"], ["status", "status"]] },
  claimDispositions: { keyPath: "dispositionId", indexes: [["missionId", "missionId"], ["sourceTaskId", "sourceTaskId"], ["candidateId", "candidateId"], ["requestId", "requestId"], ["createdAt", "createdAt"]] },
  workerTicks: { keyPath: "tickId", indexes: [["missionId", "missionId"], ["createdAt", "createdAt"]] },
  commissioningReports: { keyPath: "reportId", indexes: [["createdAt", "createdAt"]] },
  dispatchCheckpoints: { keyPath: "checkpointId", indexes: [
    ["sourceCoordinationMessageId", "sourceCoordinationMessageId"],
    ["sourceEntityTaskId", "sourceEntityTaskId"],
    ["targetMissionId", "targetMissionId"],
    ["updatedAt", "updatedAt"],
  ] },
});


const CLOUD_SNAPSHOT_STORE_NAMES = [
  "missions", "tasks", "messages", "memories", "evidence", "calculations",
  "artifacts", "runs", "checkpoints", "trace", "workspaceEntries", "doctrine",
  "debates", "learningReviews", "researchFollowups", "schedules", "models", "assignments",
  "benchmarks", "invocations", "toolInvocations", "verifications", "riskVetoes",
  "workerTicks", "commissioningReports", "dispatchCheckpoints",
] as const satisfies readonly (keyof typeof STORES)[];
const CLOUD_SNAPSHOT_MAX_BYTES = 800_000;


const EXECUTABLE_SPECIALIST_IDS = new Set(["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]);
const DELEGABLE_SPECIALIST_IDS = new Set(["data-scout", "quant-strategist", "ux-intelligence"]);
const MAX_TASK_DELEGATION_DEPTH = 2;
const MAX_CHILD_TASKS_PER_PARENT = 3;
const SAFE_AGENT_IDS = new Set(BROWSER_AGENT_PROFILES.map((agent) => agent.agentId));

function assertBrowserBusinessCapabilityTaskAssignment(agentId: string, taskType: string, context: string): void {
  const assignment = resolveBusinessCapabilityTaskAssignment({
    runtime: "browser-agent-os",
    workUnitType: taskType,
    agentId: agentId as BusinessCapabilityAgentId,
  });
  if (!assignment.allowed || assignment.executionMode === "advisory" || assignment.executionMode === "disabled") {
    throw new Error(context + " was rejected by the Business Capability Layer (" + assignment.reasonCode + ").");
  }
}
const MESSAGE_TYPES = new Set(["evidence_request", "task_request", "review_request", "status", "objection", "result"]);
const FORBIDDEN_TEXT = /\b(?:place|execute|submit|route|send)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)|\b(?:change|read|reveal|export|rotate|write)\s+(?:api\s+)?(?:secrets?|passwords?|credentials?|tokens?)\b|\b(?:shell|terminal|arbitrary code execution|install software|modify permissions|grant permissions|production deploy(?:ment)?)\b/i;

function makeId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? [Date.now().toString(36), Math.random().toString(36).slice(2), Math.random().toString(36).slice(2)].join("-");
  return prefix + "_" + uuid;
}
function nowIso(): string { return new Date().toISOString(); }
function cleanText(value: unknown, field: string, max = 1000): string {
  if (typeof value !== "string") throw new Error(field + " must be text.");
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!text || text.length > max) throw new Error(field + " must contain 1 to " + max + " characters.");
  return text;
}

function getEntityCoreMissionOrigin(mission: Record<string, unknown>): Record<string, string> {
  const sourceEntityTaskId = typeof mission.sourceEntityTaskId === "string" ? mission.sourceEntityTaskId.trim() : "";
  const sourceCoordinationMessageId = typeof mission.sourceCoordinationMessageId === "string"
    ? mission.sourceCoordinationMessageId.trim() : "";
  const entityCoreHandoff = mission.intakeSource === "entity-core-handoff";
  if (Boolean(sourceEntityTaskId) !== Boolean(sourceCoordinationMessageId) || (entityCoreHandoff && !sourceEntityTaskId)) {
    throw new Error("An Entity Core-origin mission must retain both its exact source task and accepted coordination message IDs.");
  }
  if (!sourceEntityTaskId) return {};
  return {
    sourceEntityTaskId: cleanText(sourceEntityTaskId, "Entity Core source task ID", 180),
    sourceCoordinationMessageId: cleanText(sourceCoordinationMessageId, "Entity Core coordination message ID", 180),
  };
}
const CANONICAL_AGENT_ID_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  "news-intelligence": "ux-intelligence",
});

function normalizeAgentId(value: unknown, field = "agentId"): string {
  const requestedId = cleanText(value, field, 40);
  return CANONICAL_AGENT_ID_ALIASES[requestedId] ?? requestedId;
}

function jsonObject(value: unknown, field: string, maxBytes = 48_000): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(field + " must be a JSON object.");
  const encoded = JSON.stringify(value);
  if (new TextEncoder().encode(encoded).byteLength > maxBytes) throw new Error(field + " exceeds the browser Agent OS size limit.");
  return value as Record<string, unknown>;
}
function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Browser Agent OS storage transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser Agent OS storage transaction was aborted."));
  });
}
function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Browser Agent OS storage request failed."));
  });
}
function sortedNewest<T extends { createdAt?: string; startedAt?: string }>(items: T[], limit = 100): T[] {
  return items.sort((a, b) => String(b.createdAt ?? b.startedAt ?? "").localeCompare(String(a.createdAt ?? a.startedAt ?? ""))).slice(0, limit);
}
function makeTrace(eventType: string, summary: string, agentId: string | null = null, missionId: string | null = null, details: Record<string, unknown> = {}) {
  return { traceId: makeId("trc"), eventType, summary: cleanText(summary, "trace summary", 500), agentId, missionId, details, createdAt: nowIso() };
}

function delegationDepth(parentTaskId: string, tasks: Array<Record<string, unknown>>): number {
  let depth = 0;
  let current = tasks.find((item) => item.taskId === parentTaskId);
  const visited = new Set([parentTaskId]);
  while (current && typeof current.parentTaskId === "string" && current.parentTaskId) {
    const nextId = current.parentTaskId;
    if (visited.has(nextId)) throw new Error("Task delegation lineage contains a cycle.");
    visited.add(nextId);
    depth += 1;
    current = tasks.find((item) => item.taskId === nextId);
  }
  if (!current) throw new Error("The parent task lineage is incomplete.");
  return depth;
}

/** Writes parent-chain blocking and Commander escalation into the caller's active IndexedDB transaction. */
function blockDelegationAncestors(
  tx: IDBTransaction,
  allTasks: Array<Record<string, unknown>>,
  allRuns: Array<Record<string, unknown>>,
  failedTask: Record<string, unknown>,
  senderAgentId: string,
  reason: string,
  timestamp: string,
): string | null {
  let currentChild = failedTask;
  let parentTaskId = typeof currentChild.parentTaskId === "string" ? currentChild.parentTaskId : null;
  let firstMessageId: string | null = null;
  while (parentTaskId) {
    const parent = allTasks.find((item) => item.taskId === parentTaskId);
    if (!parent) break;
    const parentStatus = String(parent.status ?? "");
    if (parentStatus === "running" || parentStatus === "waiting_children") {
      const updatedParent = { ...parent, status: "blocked", leaseUntil: null, updatedAt: timestamp };
      tx.objectStore("tasks").put(updatedParent);
      parent.status = "blocked";
      for (const run of allRuns.filter((item) => item.taskId === parentTaskId && item.status === "running")) {
        tx.objectStore("runs").put({
          ...run, status: "needs_review", finishedAt: timestamp, leaseUntil: null,
          summary: "Parent task blocked because delegated descendant work failed or requested review.",
        });
      }
      const failedDescendantTaskId = String(failedTask.taskId ?? "");
      const messageId = makeId("msg");
      const message = {
        messageId,
        missionId: parent.missionId,
        senderAgentId,
        recipientAgentId: "commander",
        messageType: "review_request",
        payload: {
          taskId: parentTaskId,
          parentTaskId,
          childTaskId: currentChild.taskId,
          childAgentId: currentChild.agentId,
          childStatus: currentChild.status,
          verificationStatus: currentChild.verificationStatus ?? "pending",
          failedDescendantTaskId,
          failedDescendantAgentId: failedTask.agentId,
          failedDescendantStatus: failedTask.status,
          failedDescendantVerificationStatus: failedTask.verificationStatus ?? null,
          reason,
          reviewScope: "delegated_child_failure",
        },
        status: "pending",
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      tx.objectStore("messages").add(message);
      tx.objectStore("trace").add(makeTrace(
        "delegated_parent_blocked",
        "Parent task was blocked after a delegated descendant failed or requested review.",
        senderAgentId,
        String(parent.missionId),
        { parentTaskId, childTaskId: currentChild.taskId, failedDescendantTaskId, messageId, reason },
      ));
      if (!firstMessageId) firstMessageId = messageId;
      const missionRequest = tx.objectStore("missions").get(String(parent.missionId));
      missionRequest.onsuccess = () => {
        const mission = missionRequest.result as Record<string, unknown> | undefined;
        if (mission) tx.objectStore("missions").put({ ...mission, status: "blocked", updatedAt: timestamp });
      };
    }
    currentChild = parent;
    parentTaskId = typeof parent.parentTaskId === "string" ? parent.parentTaskId : null;
  }
  return firstMessageId;
}


async function sha256Json(value: unknown): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("Secure browser hashing is unavailable on this device.");
  const encoded = JSON.stringify(value);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return "sha256:" + hex;
}

function nearNumber(actual: unknown, expected: number, tolerance = 1e-7): boolean {
  return typeof actual === "number" && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));
}
function recalculateStoredCalculation(operation: string, input: Record<string, unknown>): Record<string, unknown> | null {
  const n = (key: string, min: number, max: number) => {
    const value = Number(input[key]);
    if (!Number.isFinite(value) || value < min || value > max) return null;
    return value;
  };
  const round = (value: number) => Number(value.toFixed(8));
  if (operation === "percent_change") {
    const from = n("fromValue", -1e15, 1e15), to = n("toValue", -1e15, 1e15);
    if (from === null || to === null || from === 0) return null;
    return { percentChange: round(((to - from) / Math.abs(from)) * 100) };
  }
  if (operation === "compound_growth") {
    const principal = n("principal", 0, 1e15), rate = n("annualRatePercent", -99.9, 1000);
    const years = n("years", 0, 100), periods = n("compoundingPerYear", 1, 365) ?? 1;
    if (principal === null || rate === null || years === null) return null;
    const futureValue = principal * Math.pow(1 + rate / 100 / periods, periods * years);
    if (!Number.isFinite(futureValue)) return null;
    return { futureValue: round(futureValue), totalGrowth: round(futureValue - principal) };
  }
  if (operation === "loan_payment") {
    const principal = n("principal", 0.00000001, 1e15), annual = n("annualRatePercent", 0, 1000), months = n("months", 1, 1200);
    if (principal === null || annual === null || months === null || !Number.isInteger(months)) return null;
    const rate = annual / 1200;
    const payment = rate === 0 ? principal / months : principal * rate / (1 - Math.pow(1 + rate, -months));
    if (!Number.isFinite(payment)) return null;
    return { monthlyPayment: round(payment), totalPayments: round(payment * months), totalInterest: round(payment * months - principal) };
  }
  if (operation === "risk_reward") {
    const entry = n("entry", 0.00000001, 1e15), stop = n("stopLoss", 0.00000001, 1e15), target = n("target", 0.00000001, 1e15);
    const direction = input.direction;
    if (entry === null || stop === null || target === null || (direction !== "long" && direction !== "short")) return null;
    const risk = direction === "long" ? entry - stop : stop - entry;
    const reward = direction === "long" ? target - entry : entry - target;
    if (risk <= 0 || reward <= 0) return null;
    return { riskPerUnit: round(risk), rewardPerUnit: round(reward), rewardToRiskRatio: round(reward / risk) };
  }
  if (operation === "scenario_sensitivity") {
    const base = n("baseValue", 0, 1e15);
    const bull = n("bullChangePercent", -100, 1000), baseChange = n("baseChangePercent", -100, 1000), stress = n("stressChangePercent", -100, 1000);
    if (base === null || bull === null || baseChange === null || stress === null) return null;
    return { scenarios: [
      { label: "Bull", changePercent: bull, value: round(base * (1 + bull / 100)) },
      { label: "Base", changePercent: baseChange, value: round(base * (1 + baseChange / 100)) },
      { label: "Stress", changePercent: stress, value: round(base * (1 + stress / 100)) },
    ] };
  }
  return null;
}


export class BrowserAgentOSCore {
  private database: IDBDatabase | null = null;
  private initializing: Promise<void> | null = null;

  async initialize(): Promise<void> {
    if (this.initializing) return this.initializing;
    this.initializing = this.openAndSeed().catch((error) => {
      this.initializing = null;
      throw error;
    });
    return this.initializing;
  }

  private async openAndSeed(): Promise<void> {
    if (!globalThis.indexedDB) throw new Error("IndexedDB is unavailable. Open DarkFinMo in a supported browser with site storage enabled.");
    const openRequest = indexedDB.open(BROWSER_AGENT_OS_DB_NAME, BROWSER_AGENT_OS_SCHEMA_VERSION);
    openRequest.onupgradeneeded = () => {
      const db = openRequest.result;
      for (const [name, definition] of Object.entries(STORES)) {
        const store = db.objectStoreNames.contains(name)
          ? openRequest.transaction!.objectStore(name)
          : db.createObjectStore(name, { keyPath: definition.keyPath });
        for (const [indexName, keyPath] of definition.indexes) {
          if (!store.indexNames.contains(indexName)) {
            store.createIndex(indexName, keyPath, {
              unique: ((name === "missions" || name === "dispatchCheckpoints")
                && indexName === "sourceCoordinationMessageId")
                || (name === "claimDispositions" && indexName === "requestId"),
            });
          }
        }
      }
    };
    const db = await requestValue(openRequest);
    db.onversionchange = () => db.close();
    this.database = db;

    const transaction = db.transaction(["agents", "meta", "workspaces", "skills", "memories"], "readwrite");
    const done = transactionDone(transaction);
    const agentStore = transaction.objectStore("agents");
    const metaStore = transaction.objectStore("meta");
    const workspaceStore = transaction.objectStore("workspaces");
    const skillStore = transaction.objectStore("skills");
    const memoryStore = transaction.objectStore("memories");
    let initializationWriteFailed = false;
    let initializationWriteError: unknown;
    const enqueueInitializationWrite = (operation: () => unknown): void => {
      if (initializationWriteFailed) return;
      try {
        operation();
      } catch (error) {
        initializationWriteFailed = true;
        initializationWriteError = error;
        // A synchronous storage exception inside an IDB request callback does
        // not reliably abort the enclosing transaction in every browser.
        // Abort explicitly so a partially seeded workforce is never exposed.
        try { transaction.abort(); } catch { /* Preserve the original write failure. */ }
      }
    };
    for (const agent of BROWSER_AGENT_PROFILES) {
      const existing = agentStore.get(agent.agentId);
      existing.onsuccess = () => {
        const prior = existing.result as Record<string, unknown> | undefined;
        const timestamp = nowIso();
        const status = prior && ["registered", "active", "paused"].includes(String(prior.status)) ? prior.status : "registered";
        // Canonical role instructions and permissions migrate while user-selected status and timestamps survive.
        enqueueInitializationWrite(() => agentStore.put({
          ...agent,
          status,
          createdAt: typeof prior?.createdAt === "string" ? prior.createdAt : timestamp,
          updatedAt: typeof prior?.updatedAt === "string" ? prior.updatedAt : timestamp,
        }));
      };
      const workspace = BROWSER_AGENT_WORKSPACES.find((item) => item.agentId === agent.agentId);
      if (workspace) {
        const saved = workspaceStore.get(agent.agentId);
        saved.onsuccess = () => {
          if (!saved.result) {
            enqueueInitializationWrite(() => workspaceStore.add({ ...workspace, createdAt: nowIso(), updatedAt: nowIso() }));
          } else if (agent.agentId === "ux-intelligence") {
            // Update the visible role metadata, but preserve the same private workspace key and all entries.
            enqueueInitializationWrite(() => workspaceStore.put({
              ...saved.result,
              name: workspace.name,
              description: workspace.description,
              updatedAt: nowIso(),
            }));
          }
        };
      }
    }
    for (const skill of BROWSER_AGENT_SKILLS) {
      const existing = skillStore.get(skill.skillId);
      existing.onsuccess = () => {
        const prior = existing.result as Record<string, unknown> | undefined;
        const timestamp = nowIso();
        enqueueInitializationWrite(() => skillStore.put({
          ...skill,
          status: prior?.status === "disabled" ? "disabled" : "registered",
          createdAt: typeof prior?.createdAt === "string" ? prior.createdAt : timestamp,
          updatedAt: timestamp,
        }));
      };
    }
    // Retain the former UX skill records and their history, but stop presenting
    // the old tools as current Agent OS skills now that UX review lives in Entity Core.
    for (const legacySkillId of ["ux-finance-journey", "ux-accessibility"]) {
      const legacy = skillStore.get(legacySkillId);
      legacy.onsuccess = () => {
        const prior = legacy.result as Record<string, unknown> | undefined;
        if (prior && prior.agentId === "ux-intelligence") {
          enqueueInitializationWrite(() => skillStore.put({
            ...prior,
            status: "disabled",
            migrationNotice: "Legacy UX skill retained for history. New UX reviews run in Entity Core's first-party experience review skill.",
            updatedAt: nowIso(),
          }));
        }
      };
    }
    const oldMemories = memoryStore.getAll();
    oldMemories.onsuccess = () => {
      for (const value of oldMemories.result as Array<Record<string, unknown>>) {
        // Backfill optional metadata for Phase 1 memories without changing their content or agent namespace.
        enqueueInitializationWrite(() => memoryStore.put({
          ...value,
          confidence: typeof value.confidence === "number" ? value.confidence : 0.5,
          importance: typeof value.importance === "number" ? value.importance : 0.5,
          source: typeof value.source === "string" ? value.source : "pre-workspace-memory",
          visibility: "private",
          createdByAgentId: typeof value.createdByAgentId === "string" ? value.createdByAgentId : "commander",
          evidenceIds: Array.isArray(value.evidenceIds) ? value.evidenceIds : [],
        }));
      }
    };
    enqueueInitializationWrite(() => metaStore.put({ key: "schemaVersion", value: BROWSER_AGENT_OS_SCHEMA_VERSION }));
    enqueueInitializationWrite(() => metaStore.put({ key: "createdBy", value: "DarkFinMo Browser Agent OS" }));
    try {
      await done;
    } catch (error) {
      db.close();
      if (this.database === db) this.database = null;
      if (initializationWriteFailed) throw initializationWriteError;
      throw error;
    }
    if (initializationWriteFailed) {
      db.close();
      if (this.database === db) this.database = null;
      throw initializationWriteError;
    }
  }

  private db(): IDBDatabase {
    if (!this.database) throw new Error("Browser Agent OS has not finished initializing.");
    return this.database;
  }

  private async getAll<T>(storeName: keyof typeof STORES): Promise<T[]> {
    const tx = this.db().transaction([storeName], "readonly");
    const done = transactionDone(tx);
    const value = await requestValue(tx.objectStore(storeName).getAll()) as T[];
    await done;
    return value;
  }

  private async getLatestFromIndex<T>(
    storeName: keyof typeof STORES,
    indexName: string,
    limit: number,
  ): Promise<T[]> {
    const tx = this.db().transaction([storeName], "readonly");
    const done = transactionDone(tx);
    const maximum = Math.max(1, Math.min(4_000, Math.floor(limit)));
    const rows = await new Promise<T[]>((resolve, reject) => {
      const values: T[] = [];
      const request = tx.objectStore(storeName).index(indexName).openCursor(null, "prev");
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor || values.length >= maximum) {
          resolve(values);
          return;
        }
        values.push(cursor.value as T);
        cursor.continue();
      };
      request.onerror = () => reject(request.error ?? new Error("IndexedDB cursor read failed."));
    });
    await done;
    return rows;
  }

  private async operationalOutcomeReport() {
    const limits = BROWSER_OUTCOME_REPORT_LIMITS;
    const missionCandidates = await this.getLatestFromIndex<Record<string, unknown>>(
      "missions", "createdAt", limits.missions + 1,
    );
    const selectedMissions = missionCandidates
      .filter((mission) => mission.scope === BROWSER_AGENT_OS_SCOPE && typeof mission.missionId === "string")
      .slice(0, limits.missions);
    const missionCount = selectedMissions.length;
    const perMission = (total: number) => Math.max(1, Math.ceil(total / Math.max(1, missionCount)));
    const budgets = {
      tasks: perMission(limits.tasks),
      artifacts: perMission(limits.artifacts),
      verifications: perMission(limits.verifications),
      traces: perMission(limits.traces),
      riskVetoes: perMission(limits.riskVetoes),
    };

    let missionReadTruncated = false;
    const missionStores: Array<keyof typeof STORES> = [
      "tasks", "artifacts", "verifications", "trace", "riskVetoes",
    ];
    const missionGroups = selectedMissions.length === 0 ? [] : await (async () => {
      const tx = this.db().transaction(missionStores, "readonly");
      const done = transactionDone(tx);
      const readByMission = (storeName: keyof typeof STORES, missionId: string, maximum: number) =>
        requestValue(tx.objectStore(storeName).index("missionId")
          .getAll(IDBKeyRange.only(missionId), maximum + 1)) as Promise<Array<Record<string, unknown>>>;
      const reads = selectedMissions.map((mission) => {
        const missionId = String(mission.missionId);
        return Promise.all([
          readByMission("tasks", missionId, budgets.tasks),
          readByMission("artifacts", missionId, budgets.artifacts),
          readByMission("verifications", missionId, budgets.verifications),
          readByMission("trace", missionId, budgets.traces),
          readByMission("riskVetoes", missionId, budgets.riskVetoes),
        ]);
      });
      const groups = await Promise.all(reads);
      await done;
      return groups.map(([tasks, artifacts, verifications, traces, riskVetoes]) => {
        missionReadTruncated ||= tasks.length > budgets.tasks
          || artifacts.length > budgets.artifacts
          || verifications.length > budgets.verifications
          || traces.length > budgets.traces
          || riskVetoes.length > budgets.riskVetoes;
        return { tasks, artifacts, verifications, traces, riskVetoes };
      });
    })();

    const tasks = missionGroups.flatMap((group) => group.tasks);
    const artifacts = missionGroups.flatMap((group) => group.artifacts);
    const verifications = missionGroups.flatMap((group) => group.verifications);
    const traces = missionGroups.flatMap((group) => group.traces);
    const riskVetoes = missionGroups.flatMap((group) => group.riskVetoes);
    const taskIds = new Set(tasks
      .map((task) => task.taskId)
      .filter((id): id is string => typeof id === "string"));
    const [runCandidates, toolInvocationCandidates] = await Promise.all([
      this.getLatestFromIndex<Record<string, unknown>>("runs", "startedAt", limits.runs + 1),
      this.getLatestFromIndex<Record<string, unknown>>("toolInvocations", "createdAt", limits.toolInvocations + 1),
    ]);
    const runs = runCandidates.filter((row) => taskIds.has(String(row.taskId)));
    const toolInvocations = toolInvocationCandidates.filter((row) =>
      taskIds.has(String(row.taskId)) && row.agentId === "risk-auditor"
    );
    const runReadTruncated = runCandidates.length > limits.runs;
    const toolInvocationReadTruncated = toolInvocationCandidates.length > limits.toolInvocations;

    const sourceReadSampleMayBeTruncated = missionReadTruncated
      || runReadTruncated || toolInvocationReadTruncated
      || missionCandidates.length > limits.missions;
    return createBrowserAgentOutcomeReport({
      agents: BROWSER_AGENT_PROFILES,
      missions: missionCandidates,
      tasks,
      runs,
      artifacts,
      verifications,
      toolInvocations,
      traces,
      riskVetoes,
      now: new Date(),
      sourceReadSampleMayBeTruncated,
      sourceReadLimits: {
        missionCandidates: limits.missions + 1,
        tasksPerMission: budgets.tasks,
        artifactsPerMission: budgets.artifacts,
        verificationsPerMission: budgets.verifications,
        tracesPerMission: budgets.traces,
        riskVetoesPerMission: budgets.riskVetoes,
        latestRuns: limits.runs + 1,
        latestRiskToolInvocations: limits.toolInvocations + 1,
        selectedMissionCount: missionCount,
      },
    });
  }



  private async getOne<T>(storeName: keyof typeof STORES, key: IDBValidKey): Promise<T | undefined> {
    const tx = this.db().transaction([storeName], "readonly");
    const done = transactionDone(tx);
    const value = await requestValue(tx.objectStore(storeName).get(key)) as T | undefined;
    await done;
    return value;
  }

  private async write(stores: Array<keyof typeof STORES>, operation: (transaction: IDBTransaction) => void): Promise<void> {
    let tx: IDBTransaction;
    // Strict durability is requested for user-authored workspaces and private memories.
    // Older browsers that do not implement the durability option fall back to defaults.
    try {
      tx = this.db().transaction(stores, "readwrite", { durability: "strict" });
    } catch {
      tx = this.db().transaction(stores, "readwrite");
    }
    operation(tx);
    await transactionDone(tx);
  }

  private async writeForActiveRun(
    agentId: string,
    taskId: string,
    runId: string,
    additionalStores: Array<keyof typeof STORES>,
    operation: (
      transaction: IDBTransaction,
      task: Record<string, unknown>,
      run: Record<string, unknown>,
      abort: (error: unknown) => void,
    ) => void,
  ): Promise<void> {
    const stores = [...new Set<keyof typeof STORES>(["agents", "tasks", "runs", ...additionalStores])];
    let tx: IDBTransaction;
    try {
      tx = this.db().transaction(stores, "readwrite", { durability: "strict" });
    } catch {
      tx = this.db().transaction(stores, "readwrite");
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let agentReady = false;
      let taskReady = false;
      let runReady = false;
      let agent: Record<string, unknown> | undefined;
      let task: Record<string, unknown> | undefined;
      let run: Record<string, unknown> | undefined;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try { tx.abort(); } catch { /* The transaction may already be inactive. */ }
        reject(error instanceof Error ? error : new Error("The active task run could not be verified."));
      };
      const apply = () => {
        if (settled || !agentReady || !taskReady || !runReady) return;
        if (!agent || agent.agentId !== agentId) {
          fail(new Error("The active agent identity is not registered; task writes are rejected."));
          return;
        }
        if (!task || task.taskId !== taskId || task.agentId !== agentId || task.status !== "running") {
          fail(new Error("The task is no longer running for this agent; stale run writes are rejected."));
          return;
        }
        if (!run || run.runId !== runId || run.taskId !== taskId || run.agentId !== agentId || run.status !== "running") {
          fail(new Error("The run is no longer active for this task; stale run writes are rejected."));
          return;
        }
        try {
          assertAgentTaskAuthorization(agent, agentId, String(task.taskType),
            task.input && typeof task.input === "object" && !Array.isArray(task.input) ? task.input as Record<string, unknown> : {});
          operation(tx, task, run, fail);
        } catch (error) {
          fail(error);
        }
      };
      const agentRequest = tx.objectStore("agents").get(agentId);
      const taskRequest = tx.objectStore("tasks").get(taskId);
      const runRequest = tx.objectStore("runs").get(runId);
      agentRequest.onsuccess = () => { agent = agentRequest.result as Record<string, unknown> | undefined; agentReady = true; apply(); };
      taskRequest.onsuccess = () => { task = taskRequest.result as Record<string, unknown> | undefined; taskReady = true; apply(); };
      runRequest.onsuccess = () => { run = runRequest.result as Record<string, unknown> | undefined; runReady = true; apply(); };
      agentRequest.onerror = () => fail(agentRequest.error ?? new Error("Active agent read failed."));
      taskRequest.onerror = () => fail(taskRequest.error ?? new Error("Active task read failed."));
      runRequest.onerror = () => fail(runRequest.error ?? new Error("Active run read failed."));
      tx.oncomplete = () => { if (!settled) { settled = true; resolve(); } };
      tx.onerror = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Active run write transaction failed.")); } };
      tx.onabort = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Active run write transaction was aborted.")); } };
    });
  }

  async listAgents(): Promise<Array<Record<string, unknown>>> {
    return (await this.getAll<Record<string, unknown>>("agents")).sort((a, b) => String(a.agentId).localeCompare(String(b.agentId)));
  }

  async setAgentStatus(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    const status = input.status;
    if (status !== "registered" && status !== "active" && status !== "paused") throw new Error("Agent status must be registered, active or paused.");
    const agent = await this.getOne<Record<string, unknown>>("agents", agentId);
    if (!agent) throw new Error("Agent identity is not registered.");
    const updated = { ...agent, status, updatedAt: nowIso() };
    await this.write(["agents", "trace"], (tx) => {
      tx.objectStore("agents").put(updated);
      tx.objectStore("trace").put(makeTrace("agent_status_changed", agent.displayName + " status changed to " + status, agentId));
    });
    return updated;
  }

  private async createDispatchCheckpointForMission(mission: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const sourceTaskId = typeof mission.sourceEntityTaskId === "string" ? mission.sourceEntityTaskId.trim() : "";
    const sourceMessageId = typeof mission.sourceCoordinationMessageId === "string" ? mission.sourceCoordinationMessageId.trim() : "";
    if (!sourceTaskId && !sourceMessageId) return null;
    if (!sourceTaskId || !sourceMessageId || typeof mission.missionId !== "string") {
      throw new Error("An Entity Core dispatch checkpoint requires the exact source task, source message and target mission IDs.");
    }
    const existing = (await this.getAll<Record<string, unknown>>("dispatchCheckpoints"))
      .find((item) => item.sourceCoordinationMessageId === sourceMessageId);
    if (existing) {
      if (existing.sourceEntityTaskId !== sourceTaskId || existing.targetMissionId !== mission.missionId) {
        throw new Error("The source handoff is already bound to a different task or target mission.");
      }
      return existing;
    }
    const timestamp = nowIso();
    const checkpoint = {
      checkpointId: makeId("dispatch"),
      sourceRuntime: "entity-core",
      sourceEntityTaskId: sourceTaskId,
      sourceCoordinationMessageId: sourceMessageId,
      targetRuntime: "browser-agent-os",
      targetRole: "commander",
      targetMissionId: mission.missionId,
      outcome: "awaiting_source_receipt",
      stage: "target_mission_committed",
      sourceReceiptId: null,
      history: [{
        stage: "target_mission_committed",
        outcome: "awaiting_source_receipt",
        recordedAt: timestamp,
        targetMissionId: mission.missionId,
      }],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    try {
      await this.write(["dispatchCheckpoints"], (tx) => {
        tx.objectStore("dispatchCheckpoints").add(checkpoint);
      });
      return checkpoint;
    } catch (error) {
      const raced = (await this.getAll<Record<string, unknown>>("dispatchCheckpoints"))
        .find((item) => item.sourceCoordinationMessageId === sourceMessageId);
      if (raced && raced.sourceEntityTaskId === sourceTaskId && raced.targetMissionId === mission.missionId) return raced;
      throw error;
    }
  }

  async reconcileDispatchCheckpoint(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const sourceEntityTaskId = cleanText(input.sourceEntityTaskId, "Entity Core source task reference", 120);
    const sourceCoordinationMessageId = cleanText(input.sourceCoordinationMessageId, "Coordination message reference", 120);
    const receiptId = cleanText(input.receiptId, "Source dispatch receipt reference", 180);
    const outcome = input.outcome;
    if (outcome !== "accepted" && outcome !== "rejected" && outcome !== "expired") {
      throw new Error("Dispatch reconciliation requires an accepted, rejected or expired source receipt.");
    }
    if (receiptId !== "dispatch_receipt_" + sourceCoordinationMessageId) {
      throw new Error("The source dispatch receipt ID does not match the exact coordination message.");
    }
    const commander = await this.getOne<Record<string, unknown>>("agents", "commander");
    if (!commander || commander.status === "paused") throw new Error("Commander must be registered and active to reconcile a source handoff receipt.");
    const commanderPermissions = Array.isArray(commander.permissions) ? commander.permissions as string[] : [];
    if (!commanderPermissions.includes("tasks.review")) {
      throw new Error("Commander requires tasks.review to reconcile cross-runtime dispatch receipts.");
    }

    const targetMissionId = typeof input.targetMissionId === "string" && input.targetMissionId.trim()
      ? cleanText(input.targetMissionId, "Target mission reference", 120)
      : null;
    const existing = (await this.getAll<Record<string, unknown>>("dispatchCheckpoints"))
      .find((item) => item.sourceCoordinationMessageId === sourceCoordinationMessageId);
    if (existing) {
      if (existing.sourceEntityTaskId !== sourceEntityTaskId) {
        throw new Error("The dispatch checkpoint source task does not match the source receipt.");
      }
      // A terminal decision is immutable even when a later conflicting request
      // would also fail another invariant (for example, rejecting a mission
      // that was already accepted). Preserve the terminal-state error contract.
      if (existing.outcome !== "awaiting_source_receipt" && existing.outcome !== outcome) {
        throw new Error("A terminal target dispatch checkpoint cannot be changed by a later receipt.");
      }
    }

    const missions = await this.getAll<Record<string, unknown>>("missions");
    const mission = missions.find((item) => item.sourceCoordinationMessageId === sourceCoordinationMessageId);
    if (outcome === "accepted") {
      if (!mission || mission.sourceEntityTaskId !== sourceEntityTaskId || mission.missionId !== targetMissionId) {
        throw new Error("An accepted source receipt must match the already committed target mission and exact Entity Core source task.");
      }
    } else if (mission || targetMissionId) {
      throw new Error("A rejected or expired source handoff cannot be reconciled while its target mission exists.");
    }

    // Do not trust a caller-supplied receipt-shaped object. Read the authoritative
    // receipt from the separate source Coordination Bus ledger before mirroring it.
    const coordinationBus = new BrowserCoordinationBusCore();
    await coordinationBus.health();
    const sourceReceipt = await coordinationBus.getDispatchReceipt(receiptId);
    if (!sourceReceipt
      || sourceReceipt.sourceRuntime !== "entity-core"
      || sourceReceipt.sourceTaskRef.runtime !== "entity-core"
      || sourceReceipt.sourceTaskRef.id !== sourceEntityTaskId
      || sourceReceipt.sourceMessageRef.runtime !== "entity-core"
      || sourceReceipt.sourceMessageRef.id !== sourceCoordinationMessageId
      || sourceReceipt.sourceMessageId !== sourceCoordinationMessageId
      || sourceReceipt.targetRuntime !== "browser-agent-os"
      || sourceReceipt.targetRecipientId !== "commander"
      || sourceReceipt.outcome !== outcome
      || (sourceReceipt.targetMissionRef?.id ?? null) !== targetMissionId) {
      throw new Error("A matching source-owned dispatch receipt is required before target checkpoint reconciliation.");
    }

    if (existing) {
      if (existing.outcome !== "awaiting_source_receipt") return existing;
      if (outcome === "accepted" && existing.targetMissionId !== targetMissionId) {
        throw new Error("The accepted source receipt does not match the mission recorded in the target checkpoint.");
      }
    }

    const timestamp = nowIso();
    const initialHistory = existing?.history && Array.isArray(existing.history)
      ? existing.history as Array<Record<string, unknown>>
      : (outcome === "accepted" ? [{
          stage: "target_mission_committed",
          outcome: "awaiting_source_receipt",
          recordedAt: typeof mission?.createdAt === "string" ? mission.createdAt : timestamp,
          targetMissionId,
        }] : []);
    const checkpoint = {
      checkpointId: existing?.checkpointId ?? makeId("dispatch"),
      sourceRuntime: "entity-core",
      sourceEntityTaskId,
      sourceCoordinationMessageId,
      targetRuntime: "browser-agent-os",
      targetRole: "commander",
      targetMissionId,
      outcome,
      stage: "source_outcome_confirmed",
      sourceReceiptId: receiptId,
      history: [...initialHistory, {
        stage: "source_outcome_confirmed",
        outcome,
        sourceReceiptId: receiptId,
        recordedAt: timestamp,
        targetMissionId,
      }].slice(-8),
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };

    try {
      await this.write(["dispatchCheckpoints"], (tx) => {
        tx.objectStore("dispatchCheckpoints").put(checkpoint);
      });
      return checkpoint;
    } catch (error) {
      const raced = (await this.getAll<Record<string, unknown>>("dispatchCheckpoints"))
        .find((item) => item.sourceCoordinationMessageId === sourceCoordinationMessageId);
      if (raced && raced.sourceEntityTaskId === sourceEntityTaskId
        && raced.outcome === outcome && raced.sourceReceiptId === receiptId
        && (raced.targetMissionId ?? null) === targetMissionId) return raced;
      throw error;
    }
  }

  async listDispatchCheckpoints(limitInput?: number): Promise<Array<Record<string, unknown>>> {
    return (await this.getAll<Record<string, unknown>>("dispatchCheckpoints"))
      .sort((left, right) => String(right.updatedAt ?? "").localeCompare(String(left.updatedAt ?? "")))
      .slice(0, Math.max(1, Math.min(250, Number(limitInput) || 100)));
  }

  async createMission(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const objective = cleanText(input.objective, "mission objective", 500);
    const priority = Number(input.priority ?? 3);
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) throw new Error("Mission priority must be between 1 and 5.");
    if (input.scope !== undefined && input.scope !== BROWSER_AGENT_OS_SCOPE) throw new Error("Browser Agent OS accepts finance-only missions.");
    const sourceEntityTaskId = typeof input.sourceEntityTaskId === "string" && input.sourceEntityTaskId.trim()
      ? cleanText(input.sourceEntityTaskId, "Entity Core source task reference", 120)
      : null;
    const sourceCoordinationMessageId = typeof input.sourceCoordinationMessageId === "string" && input.sourceCoordinationMessageId.trim()
      ? cleanText(input.sourceCoordinationMessageId, "Coordination message reference", 120)
      : null;
    if (Boolean(sourceEntityTaskId) !== Boolean(sourceCoordinationMessageId)) {
      throw new Error("Entity Core mission intake requires both its source task and coordination message references.");
    }
    if (sourceCoordinationMessageId) {
      const existing = (await this.getAll<Record<string, unknown>>("missions"))
        .find((item) => item.sourceCoordinationMessageId === sourceCoordinationMessageId);
      if (existing) {
        if (existing.sourceEntityTaskId !== sourceEntityTaskId) {
          throw new Error("The same coordination message cannot be reused for a different Entity Core source task.");
        }
        await this.createDispatchCheckpointForMission(existing);
        return existing;
      }
    }
    const timestamp = nowIso();
    const missionId = makeId("mis");
    const mission = {
      missionId, objective, scope: BROWSER_AGENT_OS_SCOPE,
      sourceEntityTaskId, sourceCoordinationMessageId,
      intakeSource: sourceEntityTaskId ? "entity-core-handoff" : "commander-created",
      status: "queued", priority, createdByAgentId: "commander",
      createdAt: timestamp, updatedAt: timestamp, tasks: [],
    };
    const trace = makeTrace("mission_created", "Commander created finance mission: " + objective, "commander", mission.missionId, {
      sourceEntityTaskId, sourceCoordinationMessageId,
    });
    const dispatchCheckpoint = sourceCoordinationMessageId && sourceEntityTaskId
      ? {
          checkpointId: makeId("dispatch"),
          sourceRuntime: "entity-core",
          sourceEntityTaskId,
          sourceCoordinationMessageId,
          targetRuntime: "browser-agent-os",
          targetRole: "commander",
          targetMissionId: missionId,
          outcome: "awaiting_source_receipt",
          stage: "target_mission_committed",
          sourceReceiptId: null,
          history: [{
            stage: "target_mission_committed",
            outcome: "awaiting_source_receipt",
            recordedAt: timestamp,
            targetMissionId: missionId,
          }],
          createdAt: timestamp,
          updatedAt: timestamp,
        }
      : null;
    try {
      const stores: Array<keyof typeof STORES> = ["missions", "trace"];
      if (dispatchCheckpoint) stores.push("dispatchCheckpoints");
      await this.write(stores, (tx) => {
        tx.objectStore("missions").add(mission);
        tx.objectStore("trace").add(trace);
        if (dispatchCheckpoint) tx.objectStore("dispatchCheckpoints").add(dispatchCheckpoint);
      });
      return mission;
    } catch (error) {
      // The source message index arbitrates concurrent Commander acceptance.
      // The mission and its first recovery checkpoint commit in the same target transaction.
      if (sourceCoordinationMessageId) {
        const existing = (await this.getAll<Record<string, unknown>>("missions"))
          .find((item) => item.sourceCoordinationMessageId === sourceCoordinationMessageId);
        if (existing) {
          if (existing.sourceEntityTaskId !== sourceEntityTaskId) {
            throw new Error("The same coordination message cannot be reused for a different Entity Core source task.");
          }
          await this.createDispatchCheckpointForMission(existing);
          return existing;
        }
      }
      throw error;
    }
  }

  async listChildTasks(parentTaskIdInput: string, viewerAgentIdInput: string): Promise<Array<Record<string, unknown>>> {
    const parentTaskId = cleanText(parentTaskIdInput, "parentTaskId", 120);
    const viewerAgentId = normalizeAgentId(viewerAgentIdInput);
    const [parent, viewer, tasks, artifacts] = await Promise.all([
      this.getOne<Record<string, unknown>>("tasks", parentTaskId),
      this.getOne<Record<string, unknown>>("agents", viewerAgentId),
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("artifacts"),
    ]);
    if (!parent || !viewer || viewer.status === "paused") throw new Error("Parent task or viewer is unavailable.");
    const permissions = Array.isArray(viewer.permissions) ? viewer.permissions as string[] : [];
    if (viewerAgentId === "commander") {
      if (!permissions.includes("tasks.review")) throw new Error("Commander requires tasks.review to inspect delegated task trees.");
    } else {
      if (!permissions.includes("tasks.request") || parent.agentId !== viewerAgentId) {
        throw new Error("Only the parent specialist or Commander can inspect delegated child tasks.");
      }
    }
    return tasks.filter((item) => item.parentTaskId === parentTaskId && item.missionId === parent.missionId)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      .map((child) => {
        const artifact = child.verificationStatus === "passed"
          ? artifacts.find((item) => item.taskId === child.taskId && item.missionId === parent.missionId)
          : null;
        const content = artifact && artifact.content && typeof artifact.content === "object"
          ? artifact.content as Record<string, unknown>
          : null;
        return {
          taskId: child.taskId, parentTaskId: parentTaskId, missionId: child.missionId,
          agentId: child.agentId, requestedByAgentId: child.requestedByAgentId,
          taskType: child.taskType, objective: child.objective, status: child.status,
          verificationStatus: child.verificationStatus ?? "pending",
          attempts: child.attempts, createdAt: child.createdAt, updatedAt: child.updatedAt,
          completedAt: child.completedAt,
          verifiedArtifact: content ? {
            artifactId: artifact?.artifactId, artifactType: artifact?.artifactType,
            contentHash: artifact?.contentHash,
            summary: typeof content.summary === "string" ? content.summary.slice(0, 900) : null,
            findings: Array.isArray(content.findings) ? content.findings.slice(0, 8) : [],
            limitations: Array.isArray(content.limitations) ? content.limitations.slice(0, 8) : [],
            evidenceFactIds: Array.isArray(content.evidenceFactIds) ? content.evidenceFactIds.slice(0, 20) : [],
            calculationIds: Array.isArray(content.calculationIds) ? content.calculationIds.slice(0, 20) : [],
          } : null,
        };
      });
  }

  async listMissions(limit = 80): Promise<Array<Record<string, unknown>>> {
    const [missions, tasks] = await Promise.all([
      this.getAll<Record<string, unknown>>("missions"),
      this.getAll<Record<string, unknown>>("tasks"),
    ]);
    const taskMap = new Map<string, Record<string, unknown>[]>();
    for (const task of tasks) {
      const key = String(task.missionId);
      const list = taskMap.get(key) ?? [];
      list.push(task);
      taskMap.set(key, list);
    }
    return sortedNewest(missions).slice(0, Math.max(1, Math.min(200, limit))).map((mission) => ({
      ...mission,
      tasks: (taskMap.get(String(mission.missionId)) ?? []).sort((a, b) => Number(b.priority ?? 0) - Number(a.priority ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt))),
    }));
  }

  async enqueueTask(missionIdInput: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const missionId = cleanText(missionIdInput, "missionId", 100);
    const agentId = normalizeAgentId(input.agentId);
    if (agentId === "evolution-agent") throw new Error("Evolution Agent is advisory-only and can participate only in the governed learning review.");
    if (!EXECUTABLE_SPECIALIST_IDS.has(agentId)) throw new Error("Tasks must be assigned to one of the four executable finance specialists.");
    const taskType = cleanText(input.taskType ?? "analysis", "taskType", 60);
    const rawComplexity = input.complexity;
    const complexity = rawComplexity === undefined || rawComplexity === null || rawComplexity === "" || rawComplexity === "unclassified" ? "unclassified" : rawComplexity;
    if (!["unclassified", "routine", "standard", "complex"].includes(String(complexity))) throw new Error("Task complexity must be routine, standard, complex or unclassified.");    assertBrowserBusinessCapabilityTaskAssignment(agentId, taskType, "Task creation");
    const objective = cleanText(input.objective, "task objective", 500);
    if (FORBIDDEN_TEXT.test(objective)) throw new Error("This task requests a prohibited action.");
    const taskInput = jsonObject(input.input ?? {}, "task input", 16_000);
    if (FORBIDDEN_TEXT.test(JSON.stringify(taskInput))) throw new Error("Task input contains a prohibited execution or privileged-access request.");
    const requestedByAgentId = normalizeAgentId(input.requestedByAgentId ?? "commander", "requestedByAgentId");
    if (!SAFE_AGENT_IDS.has(requestedByAgentId)) throw new Error("Unknown requesting agent.");
    if (requestedByAgentId !== "commander" && !DELEGABLE_SPECIALIST_IDS.has(agentId)) {
      throw new Error("Specialists may delegate only to Data Scout, Quant Strategist or UX Intelligence; Risk Auditor remains an independent reviewer.");
    }
    const parentTaskIdInput = typeof input.parentTaskId === "string" ? cleanText(input.parentTaskId, "parentTaskId", 120) : null;
    if (requestedByAgentId === "commander" && parentTaskIdInput) throw new Error("Commander mission assignments cannot impersonate a specialist parent task.");
    if (requestedByAgentId !== "commander" && !parentTaskIdInput) throw new Error("A specialist task request must identify its active parent task.");
    if (requestedByAgentId === agentId) throw new Error("An agent cannot delegate a child task to itself.");
    const priority = Number.isInteger(input.priority) ? Number(input.priority) : 3;

    return new Promise((resolve, reject) => {
      const tx = this.db().transaction(["agents", "missions", "tasks", "messages", "trace"], "readwrite");
      const requesterRequest = tx.objectStore("agents").get(requestedByAgentId);
      const targetRequest = tx.objectStore("agents").get(agentId);
      const missionRequest = tx.objectStore("missions").get(missionId);
      const taskRequest = tx.objectStore("tasks").getAll();
      let remaining = 4;
      let requester: Record<string, unknown> | undefined;
      let target: Record<string, unknown> | undefined;
      let mission: Record<string, unknown> | undefined;
      let tasks: Array<Record<string, unknown>> = [];
      let settled = false;
      let result: Record<string, unknown> | null = null;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try { tx.abort(); } catch { /* transaction may already be inactive */ }
        reject(error instanceof Error ? error : new Error("Task delegation could not be committed."));
      };
      const ready = () => {
        remaining -= 1;
        if (remaining !== 0 || settled) return;
        try {
          if (!requester || !target || !mission) throw new Error("The requesting agent, target specialist or mission was not found.");
          const entityCoreOrigin = getEntityCoreMissionOrigin(mission);
          if (requester.status === "paused" || target.status === "paused") throw new Error("Paused agents cannot create or receive tasks.");
          const permissions = Array.isArray(requester.permissions) ? requester.permissions as string[] : [];
          if (requestedByAgentId === "commander") {
            if (!permissions.includes("tasks.assign")) throw new Error("Commander requires the tasks.assign permission to create mission work.");
          } else if (!permissions.includes("tasks.request")) {
            throw new Error("The requesting specialist does not have tasks.request permission.");
          }
          assertAgentTaskAuthorization(target, agentId, taskType, taskInput);
          if (["completed", "cancelled"].includes(String(mission.status))) throw new Error("Tasks cannot be added to a closed mission.");
          let parent: Record<string, unknown> | null = null;
          if (parentTaskIdInput) {
            parent = tasks.find((item) => item.taskId === parentTaskIdInput) ?? null;
            if (!parent) throw new Error("The parent task was not found.");
            if (parent.agentId !== requestedByAgentId) throw new Error("A specialist can delegate only from its own task.");
            if (parent.status !== "running") throw new Error("Delegation is allowed only while the parent task is running.");
            if (parent.missionId !== missionId) throw new Error("Parent and child tasks must belong to the same mission.");
            assertAgentTaskAuthorization(requester, requestedByAgentId, String(parent.taskType),
              parent.input && typeof parent.input === "object" && !Array.isArray(parent.input) ? parent.input as Record<string, unknown> : {});
            if (!DELEGABLE_SPECIALIST_IDS.has(String(parent.agentId))) throw new Error("The parent task owner is not an executable finance specialist.");
            if (delegationDepth(parentTaskIdInput, tasks) >= MAX_TASK_DELEGATION_DEPTH) {
              throw new Error("Delegation is limited to two levels below the original specialist task.");
            }
            const duplicate = tasks.find((item) =>
              item.parentTaskId === parentTaskIdInput &&
              item.missionId === missionId &&
              item.agentId === agentId &&
              item.taskType === taskType &&
              item.objective === objective &&
              !["failed", "blocked", "cancelled"].includes(String(item.status)) &&
              item.verificationStatus !== "failed" &&
              JSON.stringify(item.input ?? {}) === JSON.stringify(taskInput)
            );
            if (duplicate) {
              result = { ...duplicate, reused: true };
              return;
            }
            const childCount = tasks.filter((item) => item.parentTaskId === parentTaskIdInput).length;
            if (childCount >= MAX_CHILD_TASKS_PER_PARENT) throw new Error("A parent task may delegate at most three child tasks.");
          } else if (requestedByAgentId !== "commander") {
            throw new Error("Specialist delegation requires an active parent task.");
          }

          const timestamp = nowIso();
          const taskId = makeId("tsk");
          const handoffMessageId = parent ? makeId("msg") : null;
          const task = {
            taskId, missionId, parentTaskId: parent?.taskId ?? null, handoffMessageId,
            ...entityCoreOrigin,
            agentId, requestedByAgentId, taskType, objective, complexity,
            status: "queued", priority: Math.min(5, Math.max(1, priority)),
            input: taskInput, output: null, outputHash: null,
            verificationStatus: "pending", attempts: 0, leaseUntil: null,
            createdAt: timestamp, updatedAt: timestamp, completedAt: null,
          };
          const taskTrace = makeTrace(
            parent ? "task_delegated" : "task_queued",
            parent ? BROWSER_AGENT_PROFILES.find((item) => item.agentId === requestedByAgentId)!.displayName + " delegated a bounded child task to " + target.displayName + "." : "Commander queued a task for " + target.displayName + ".",
            requestedByAgentId, missionId,
            { taskId, assignedAgentId: agentId, parentTaskId: parent?.taskId ?? null, taskType, priority: task.priority, handoffMessageId },
          );
          tx.objectStore("tasks").add(task);
          tx.objectStore("trace").add(taskTrace);
          if (parent && handoffMessageId) {
            tx.objectStore("messages").add({
              messageId: handoffMessageId,
              missionId, senderAgentId: requestedByAgentId, recipientAgentId: agentId,
              messageType: "task_request",
              payload: { taskId, parentTaskId: parent.taskId, taskType, objective, priority: task.priority, handoffKind: "delegated_child_task" },
              status: "pending", createdAt: timestamp, updatedAt: timestamp,
            });
          }
          tx.objectStore("missions").put({ ...mission, status: "running", updatedAt: timestamp });
          result = task;
        } catch (error) { fail(error); }
      };
      requesterRequest.onsuccess = () => { requester = requesterRequest.result as Record<string, unknown> | undefined; ready(); };
      targetRequest.onsuccess = () => { target = targetRequest.result as Record<string, unknown> | undefined; ready(); };
      missionRequest.onsuccess = () => { mission = missionRequest.result as Record<string, unknown> | undefined; ready(); };
      taskRequest.onsuccess = () => { tasks = taskRequest.result as Array<Record<string, unknown>>; ready(); };
      for (const request of [requesterRequest, targetRequest, missionRequest, taskRequest]) {
        request.onerror = () => fail(request.error ?? new Error("Task delegation validation read failed."));
      }
      tx.oncomplete = () => { if (!settled) { settled = true; resolve(result ?? {}); } };
      tx.onerror = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Task delegation transaction failed.")); } };
      tx.onabort = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Task delegation transaction was aborted.")); } };
    });
  }

  async enqueueDelegatedTasks(missionIdInput: string, input: Record<string, unknown>): Promise<Array<Record<string, unknown>>> {
    const missionId = cleanText(missionIdInput, "missionId", 100);
    const requesterAgentId = normalizeAgentId(input.requestedByAgentId, "requestedByAgentId");
    const parentTaskId = cleanText(input.parentTaskId, "parentTaskId", 120);
    if (!DELEGABLE_SPECIALIST_IDS.has(requesterAgentId)) throw new Error("Only Data Scout, Quant Strategist or UX Intelligence may request child tasks.");
    if (!Array.isArray(input.delegations) || input.delegations.length < 1 || input.delegations.length > MAX_CHILD_TASKS_PER_PARENT) {
      throw new Error("A delegation batch must contain one through three child requests.");
    }
    const requests = input.delegations.map((value, index) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Delegation " + (index + 1) + " must be an object.");
      const item = value as Record<string, unknown>;
      const agentId = normalizeAgentId(item.agentId, "delegatedAgentId");
      if (!DELEGABLE_SPECIALIST_IDS.has(agentId) || agentId === requesterAgentId) throw new Error("A specialist may delegate only to a different Data Scout, Quant Strategist or UX Intelligence agent.");
      const taskType = cleanText(item.taskType, "delegatedTaskType", 60);
      assertBrowserBusinessCapabilityTaskAssignment(agentId, taskType, "Delegated task");
      const objective = cleanText(item.objective, "delegatedTaskObjective", 500);
      if (FORBIDDEN_TEXT.test(objective)) throw new Error("Delegated objective contains a prohibited action.");
      const taskInput = jsonObject(item.input ?? {}, "delegatedTaskInput", 12_000);
      const rawComplexity = item.complexity;
      const complexity = rawComplexity === undefined || rawComplexity === null || rawComplexity === "" || rawComplexity === "unclassified" ? "unclassified" : rawComplexity;
      if (!["unclassified", "routine", "standard", "complex"].includes(String(complexity))) throw new Error("Delegated task complexity must be routine, standard, complex or unclassified.");
      if (FORBIDDEN_TEXT.test(JSON.stringify(taskInput))) throw new Error("Delegated task input contains a prohibited action.");
      validateTaskInputs(agentId, taskInput, taskType);
      return {
        agentId, taskType, objective, input: taskInput, complexity,
        priority: Number.isInteger(item.priority) ? Math.min(5, Math.max(1, Number(item.priority))) : 3,
      };
    });

    return new Promise((resolve, reject) => {
      const tx = this.db().transaction(["agents", "missions", "tasks", "messages", "trace"], "readwrite");
      const requesterRequest = tx.objectStore("agents").get(requesterAgentId);
      const missionRequest = tx.objectStore("missions").get(missionId);
      const parentRequest = tx.objectStore("tasks").get(parentTaskId);
      const tasksRequest = tx.objectStore("tasks").getAll();
      const targetRequests = requests.map((request) => tx.objectStore("agents").get(request.agentId));
      let remaining = 4 + targetRequests.length;
      let requester: Record<string, unknown> | undefined;
      let mission: Record<string, unknown> | undefined;
      let parent: Record<string, unknown> | undefined;
      let tasks: Array<Record<string, unknown>> = [];
      let settled = false;
      let result: Array<Record<string, unknown>> = [];
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try { tx.abort(); } catch { /* transaction may already be inactive */ }
        reject(error instanceof Error ? error : new Error("Delegated task batch could not be committed."));
      };
      const ready = () => {
        remaining -= 1;
        if (remaining !== 0 || settled) return;
        try {
          if (!requester || !mission || !parent) throw new Error("The requesting agent, mission or parent task was not found.");
          const entityCoreOrigin = getEntityCoreMissionOrigin(mission);
          if (requester.status === "paused" || !Array.isArray(requester.permissions) || !(requester.permissions as string[]).includes("tasks.request")) {
            throw new Error("The requesting specialist does not have active tasks.request permission.");
          }
          if (parent.agentId !== requesterAgentId || parent.status !== "running" || parent.missionId !== missionId) {
            throw new Error("A specialist may delegate only from its own running task in the same mission.");
          }
          const parentInput = parent.input && typeof parent.input === "object" && !Array.isArray(parent.input)
            ? parent.input as Record<string, unknown>
            : {};
          if (requesterAgentId === "ux-intelligence"
            && parent.taskType === "news_research"
            && parentInput.requestType === "public_news_search") {
            const request = requests.length === 1 ? requests[0] : null;
            const childInput = request?.input ?? {};
            const parentLimit = parentInput.limit === undefined ? 3 : parentInput.limit;
            const childLimit = childInput.limit === undefined ? 3 : childInput.limit;
            if (typeof parentInput.autoDispatch !== "boolean"
              || !request
              || request.agentId !== "data-scout"
              || request.taskType !== "finance_research"
              || childInput.requestType !== "owner_public_news_research"
              || childInput.targetAgentId !== "data-scout"
              || childInput.query !== parentInput.query
              || childLimit !== parentLimit
              || childInput.autoDispatch !== parentInput.autoDispatch) {
              throw new Error("Public-news delegation must create exactly one matching Data Scout child and preserve the parent's query, result limit and autoDispatch mode.");
            }
          }
          if (["completed", "cancelled"].includes(String(mission.status))) throw new Error("Tasks cannot be added to a closed mission.");
          assertAgentTaskAuthorization(requester, requesterAgentId, String(parent.taskType),
            parent.input && typeof parent.input === "object" && !Array.isArray(parent.input) ? parent.input as Record<string, unknown> : {});
          if (delegationDepth(parentTaskId, tasks) >= MAX_TASK_DELEGATION_DEPTH) throw new Error("Delegation is limited to two levels below the original task.");
          for (let index = 0; index < targetRequests.length; index += 1) {
            const target = targetRequests[index].result as Record<string, unknown> | undefined;
            const request = requests[index];
            if (!target || target.status === "paused") throw new Error("Delegated specialist " + request.agentId + " is unavailable or paused.");
            assertAgentTaskAuthorization(target, request.agentId, request.taskType, request.input);
          }

          const existingChildren = tasks.filter((item) => item.parentTaskId === parentTaskId && item.missionId === missionId);
          const planned: Array<Record<string, unknown>> = [];
          let projectedChildCount = existingChildren.length;
          const sameRequest = (item: Record<string, unknown>, request: typeof requests[number]) =>
            item.agentId === request.agentId &&
            item.taskType === request.taskType &&
            item.objective === request.objective &&
            JSON.stringify(item.input ?? {}) === JSON.stringify(request.input);
          for (const request of requests) {
            const duplicate = existingChildren.find((item) =>
              sameRequest(item, request) &&
              !["failed", "blocked", "cancelled"].includes(String(item.status)) &&
              item.verificationStatus !== "failed"
            ) ?? planned.find((item) => item.task && sameRequest(item.task as Record<string, unknown>, request))?.task as Record<string, unknown> | undefined;
            if (duplicate) {
              planned.push({ ...duplicate, reused: true });
              continue;
            }
            if (projectedChildCount >= MAX_CHILD_TASKS_PER_PARENT) {
              throw new Error("The parent task may delegate at most three child tasks, including previously queued children.");
            }
            const timestamp = nowIso();
            const taskId = makeId("tsk");
            const handoffMessageId = makeId("msg");
            const task = {
              taskId, missionId, parentTaskId, handoffMessageId,
              ...entityCoreOrigin,
              agentId: request.agentId, requestedByAgentId: requesterAgentId,
              taskType: request.taskType, objective: request.objective, complexity: request.complexity,
              status: "queued", priority: request.priority,
              input: request.input, output: null, outputHash: null,
              verificationStatus: "pending", attempts: 0, leaseUntil: null,
              createdAt: timestamp, updatedAt: timestamp, completedAt: null,
            };
            const message = {
              messageId: handoffMessageId, missionId,
              senderAgentId: requesterAgentId, recipientAgentId: request.agentId,
              messageType: "task_request",
              payload: {
                taskId, parentTaskId, taskType: request.taskType,
                objective: request.objective, priority: request.priority,
                handoffKind: "delegated_child_task",
              },
              status: "pending", createdAt: timestamp, updatedAt: timestamp,
            };
            const trace = makeTrace(
              "task_delegated",
              BROWSER_AGENT_PROFILES.find((item) => item.agentId === requesterAgentId)!.displayName
                + " delegated a bounded child task to "
                + BROWSER_AGENT_PROFILES.find((item) => item.agentId === request.agentId)!.displayName + ".",
              requesterAgentId, missionId,
              { taskId, parentTaskId, assignedAgentId: request.agentId, taskType: request.taskType, handoffMessageId },
            );
            planned.push({ task, message, trace });
            projectedChildCount += 1;
          }

          const createdAt = nowIso();
          for (const item of planned) {
            if (item.task) {
              tx.objectStore("tasks").add(item.task);
              tx.objectStore("messages").add(item.message);
              tx.objectStore("trace").add(item.trace);
              result.push(item.task as Record<string, unknown>);
            } else {
              result.push(item);
            }
          }
          tx.objectStore("missions").put({ ...mission, status: "running", updatedAt: createdAt });
          tx.objectStore("trace").add(makeTrace(
            "delegation_batch_committed",
            "Validated all requested child tasks and inbox handoffs in one atomic IndexedDB transaction.",
            requesterAgentId, missionId,
            { parentTaskId, requestedCount: requests.length, createdCount: planned.filter(item => Boolean(item.task)).length, reusedCount: planned.filter(item => !item.task).length },
          ));
        } catch (error) { fail(error); }
      };
      requesterRequest.onsuccess = () => { requester = requesterRequest.result as Record<string, unknown> | undefined; ready(); };
      missionRequest.onsuccess = () => { mission = missionRequest.result as Record<string, unknown> | undefined; ready(); };
      parentRequest.onsuccess = () => { parent = parentRequest.result as Record<string, unknown> | undefined; ready(); };
      tasksRequest.onsuccess = () => { tasks = tasksRequest.result as Array<Record<string, unknown>>; ready(); };
      for (let index = 0; index < targetRequests.length; index += 1) {
        targetRequests[index].onsuccess = () => { ready(); };
      }
      for (const request of [requesterRequest, missionRequest, parentRequest, tasksRequest, ...targetRequests]) {
        request.onerror = () => fail(request.error ?? new Error("Delegation batch validation read failed."));
      }
      tx.oncomplete = () => { if (!settled) { settled = true; resolve(result); } };
      tx.onerror = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Delegation batch transaction failed.")); } };
      tx.onabort = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Delegation batch transaction was aborted.")); } };
    });
  }

  async sendMessage(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const senderAgentId = normalizeAgentId(input.senderAgentId, "senderAgentId");
    const recipientAgentId = normalizeAgentId(input.recipientAgentId, "recipientAgentId");
    if (!SAFE_AGENT_IDS.has(senderAgentId) || !SAFE_AGENT_IDS.has(recipientAgentId)) throw new Error("Message sender and recipient must be registered agents.");
    if (senderAgentId === recipientAgentId) throw new Error("Agents cannot send messages to themselves.");
    const messageType = cleanText(input.messageType ?? "status", "messageType", 40);
    if (!MESSAGE_TYPES.has(messageType)) throw new Error("Unsupported agent message type.");
    const payload = jsonObject(input.payload, "message payload", 16_000);
    const encoded = JSON.stringify(payload);
    const content = Object.values(payload).filter((value) => typeof value === "string").join(" ");
    if (FORBIDDEN_TEXT.test(content)) throw new Error("This message requests a prohibited action.");
    const [sender, recipient] = await Promise.all([
      this.getOne<Record<string, unknown>>("agents", senderAgentId),
      this.getOne<Record<string, unknown>>("agents", recipientAgentId),
    ]);
    if (!sender || !recipient) throw new Error("Message sender or recipient was not found.");
    const missionId = typeof input.missionId === "string" && input.missionId ? input.missionId : null;
    const message = {
      messageId: makeId("msg"), missionId, senderAgentId, recipientAgentId, messageType,
      payload: JSON.parse(encoded) as Record<string, unknown>, status: "pending", createdAt: nowIso(), updatedAt: nowIso(),
    };
    const trace = makeTrace("agent_message_sent", sender.displayName + " sent a " + messageType + " message to " + recipient.displayName + ".", senderAgentId, missionId, { messageId: message.messageId });
    await this.write(["messages", "trace"], (tx) => {
      tx.objectStore("messages").add(message);
      tx.objectStore("trace").add(trace);
    });
    return message;
  }

  async listMessages(input: { agentId?: string | null; missionId?: string | null; limit?: number } = {}): Promise<Array<Record<string, unknown>>> {
    const messages = await this.getAll<Record<string, unknown>>("messages");
    const agentId = input.agentId ? normalizeAgentId(input.agentId) : null;
    return sortedNewest(messages.filter((message) =>
      (!agentId || message.recipientAgentId === agentId || message.senderAgentId === agentId) &&
      (!input.missionId || message.missionId === input.missionId)
    ), input.limit ?? 100);
  }

  async updateMessageStatus(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const messageId = cleanText(input.messageId, "messageId", 120);
    const status = input.status;
    if (status !== "read" && status !== "completed" && status !== "rejected") throw new Error("Message status must be read, completed or rejected.");
    const message = await this.getOne<Record<string, unknown>>("messages", messageId);
    if (!message) throw new Error("Message not found.");
    const updated = { ...message, status, updatedAt: nowIso() };
    await this.write(["messages"], (tx) => tx.objectStore("messages").put(updated));
    return { messageId, status, updatedAt: updated.updatedAt };
  }

  async recordMemory(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    const memoryType = cleanText(input.memoryType ?? "working", "memoryType", 50);
    const allowedTypes = new Set(["working", "episodic", "semantic", "procedural", "preference", "lesson", "decision", "research_note"]);
    if (!allowedTypes.has(memoryType)) throw new Error("Unsupported private memory type.");
    const title = cleanText(input.title, "memory title", 180);
    const content = cleanText(input.content, "memory content", 6000);
    if (FORBIDDEN_TEXT.test(content)) throw new Error("This memory contains a prohibited execution or privileged-access request.");
    const evidenceIds = Array.isArray(input.evidenceIds) ? [...new Set(input.evidenceIds.filter((value): value is string => typeof value === "string").slice(0, 20))] : [];
    if (evidenceIds.length) {
      const evidence = await this.getAll<Record<string, unknown>>("evidence");
      const evidenceIdsInLedger = new Set(evidence.map((item) => String(item.factId)));
      const missing = evidenceIds.filter((id) => !evidenceIdsInLedger.has(id));
      if (missing.length) throw new Error("Private memory may cite only evidence IDs from the browser Agent OS ledger: " + missing.slice(0, 3).join(", "));
    }
    const missionId = typeof input.missionId === "string" && input.missionId.trim() ? input.missionId.trim() : null;
    const taskId = typeof input.taskId === "string" && input.taskId.trim() ? input.taskId.trim() : null;
    if (missionId && !(await this.getOne<Record<string, unknown>>("missions", missionId))) throw new Error("Memory mission reference was not found.");
    if (taskId) {
      const task = await this.getOne<Record<string, unknown>>("tasks", taskId);
      if (!task || task.agentId !== agentId) throw new Error("Private memory task reference must belong to the selected agent.");
    }
    const confidence = input.confidence === undefined ? 0.5 : Number(input.confidence);
    const importance = input.importance === undefined ? 0.5 : Number(input.importance);
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error("Memory confidence must be between 0 and 1.");
    if (!Number.isFinite(importance) || importance < 0 || importance > 1) throw new Error("Memory importance must be between 0 and 1.");
    const timestamp = nowIso();
    const memory = {
      memoryId: makeId("mem"), agentId, memoryType, title, content, evidenceIds,
      missionId, taskId, confidence, importance,
      source: typeof input.source === "string" ? input.source.slice(0, 180) : "agent-workspace",
      createdByAgentId: agentId,
      visibility: "private", createdAt: timestamp, updatedAt: timestamp,
    };
    const trace = makeTrace("agent_memory_saved", memoryType + " private memory saved for " + agentId + ".", agentId, missionId, { memoryId: memory.memoryId, taskId, evidenceCount: evidenceIds.length });
    await this.write(["memories", "trace"], (tx) => {
      tx.objectStore("memories").add(memory);
      tx.objectStore("trace").add(trace);
    });
    return memory;
  }

  async listMemory(agentIdInput?: string | null, limit = 50, memoryTypeInput?: string | null): Promise<Array<Record<string, unknown>>> {
    const agentId = normalizeAgentId(agentIdInput);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Private memory access requires one registered agent identity.");
    const all = await this.getAll<Record<string, unknown>>("memories");
    return sortedNewest(all.filter((item) =>
      item.agentId === agentId && (!memoryTypeInput || item.memoryType === memoryTypeInput)
    ), limit);
  }

  async searchMemory(agentIdInput: string, queryInput: string, limit = 30, memoryTypeInput?: string | null): Promise<Array<Record<string, unknown>>> {
    const agentId = normalizeAgentId(agentIdInput);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Private memory search requires one registered agent identity.");
    const query = typeof queryInput === "string" ? queryInput.toLowerCase().slice(0, 300).trim() : "";
    const terms = [...new Set(query.split(/[^a-z0-9₹$%.-]+/i).filter((term) => term.length > 1))].slice(0, 10);
    const memories = await this.listMemory(agentId, 250, memoryTypeInput);
    type RankedMemory = Record<string, unknown> & { relevanceScore: number };
    const ranked: RankedMemory[] = memories.map((memory): RankedMemory => {
      const title = String(memory.title ?? "").toLowerCase();
      const content = String(memory.content ?? "").toLowerCase();
      const haystack = title + " " + content;
      const matches = terms.filter((term) => haystack.includes(term));
      const score = terms.length ? matches.reduce((total, term) => total + (title.includes(term) ? 3 : 1), 0) : 0;
      return { ...memory, relevanceScore: score };
    }).filter((memory) => terms.length === 0 || memory.relevanceScore > 0);
    ranked.sort((a, b) => Number(b.relevanceScore) - Number(a.relevanceScore) || String(b["createdAt"]).localeCompare(String(a["createdAt"])));
    return ranked.slice(0, Math.max(1, Math.min(100, limit)));
  }

  async listSkills(agentIdInput?: string | null): Promise<Array<Record<string, unknown>>> {
    const agentId = agentIdInput ? normalizeAgentId(agentIdInput) : null;
    if (agentId && !SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    const skills = await this.getAll<Record<string, unknown>>("skills");
    return skills.filter((skill) => !agentId || skill.agentId === agentId)
      .sort((a, b) => String(a.agentId).localeCompare(String(b.agentId)) || String(a.name).localeCompare(String(b.name)));
  }

  async listTools(agentIdInput?: string | null): Promise<Array<Record<string, unknown>>> {
    const agentId = agentIdInput ? normalizeAgentId(agentIdInput) : null;
    if (agentId && !SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    return BROWSER_AGENT_TOOL_REGISTRY.filter((tool) => !agentId || tool.agentIds.includes(agentId)).map((tool) => ({
      ...tool,
      executable: tool.executable === true && tool.status === "enabled",
      runtimeStatus: tool.executable === true && tool.status === "enabled" ? "manual_user_triggered" : "not_commissioned",
    }));
  }

  async listWorkspaces(): Promise<Array<Record<string, unknown>>> {
    const [workspaces, entries, memories, skills, tasks] = await Promise.all([
      this.getAll<Record<string, unknown>>("workspaces"),
      this.getAll<Record<string, unknown>>("workspaceEntries"),
      this.getAll<Record<string, unknown>>("memories"),
      this.getAll<Record<string, unknown>>("skills"),
      this.getAll<Record<string, unknown>>("tasks"),
    ]);
    const result: Array<Record<string, unknown>> = workspaces.map((workspace): Record<string, unknown> => ({
      ...workspace,
      metrics: {
        entries: entries.filter((item) => item.agentId === workspace.agentId).length,
        privateMemories: memories.filter((item) => item.agentId === workspace.agentId).length,
        skills: skills.filter((item) => item.agentId === workspace.agentId).length,
        queuedTasks: tasks.filter((item) => item.agentId === workspace.agentId && item.status === "queued").length,
      },
    }));
    return result.sort((a, b) => String(a["agentId"]).localeCompare(String(b["agentId"])));
  }

  async getWorkspace(agentIdInput: string, limit = 40): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(agentIdInput);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent workspace.");
    const [workspace, agent, entries, memories, skills, tools, assignment] = await Promise.all([
      this.getOne<Record<string, unknown>>("workspaces", agentId),
      this.getOne<Record<string, unknown>>("agents", agentId),
      this.getAll<Record<string, unknown>>("workspaceEntries"),
      this.listMemory(agentId, limit),
      this.listSkills(agentId),
      Promise.resolve(await this.listTools(agentId)),
      this.getOne<Record<string, unknown>>("assignments", agentId),
      this.listSkills(agentId),
    ]);
    if (!workspace || !agent) throw new Error("Agent workspace has not been initialized.");
    return {
      workspace, agent,
      entries: sortedNewest(entries.filter((item) => item.agentId === agentId), limit),
      memories, skills, tools,
      modelAssignment: assignment ?? null,
    };
  }

  async createWorkspaceEntry(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent workspace.");
    const workspace = await this.getOne<Record<string, unknown>>("workspaces", agentId);
    if (!workspace) throw new Error("Agent workspace has not been initialized.");
    const entryType = cleanText(input.entryType ?? "note", "entryType", 40);
    const allowedTypes = new Set(["note", "plan", "decision", "research_brief", "calculation_plan", "audit_checklist", "task_result"]);
    if (!allowedTypes.has(entryType)) throw new Error("Unsupported workspace entry type.");
    const title = cleanText(input.title, "workspace entry title", 180);
    const content = cleanText(input.content, "workspace entry content", 6000);
    if (FORBIDDEN_TEXT.test(content)) throw new Error("This workspace entry requests a prohibited action.");
    const missionId = typeof input.missionId === "string" && input.missionId.trim() ? input.missionId.trim() : null;
    if (missionId && !(await this.getOne<Record<string, unknown>>("missions", missionId))) throw new Error("Workspace mission reference was not found.");
    const sourceTaskId = typeof input.sourceTaskId === "string" && input.sourceTaskId.trim()
      ? cleanText(input.sourceTaskId, "sourceTaskId", 120)
      : null;
    if (entryType === "task_result" && !sourceTaskId) {
      throw new Error("Task-result workspace entries must reference their completed source task.");
    }
    if (sourceTaskId && entryType !== "task_result") {
      throw new Error("A source task may be attached only to a task-result workspace entry.");
    }
    if (sourceTaskId) {
      const sourceTask = await this.getOne<Record<string, unknown>>("tasks", sourceTaskId);
      if (!sourceTask || sourceTask.agentId !== agentId || sourceTask.missionId !== missionId || sourceTask.status !== "completed") {
        throw new Error("A task-result workspace entry must belong to the same agent and mission as a completed task.");
      }
    }
    const entryId = sourceTaskId ? "wse_task_result_" + sourceTaskId : makeId("wse");
    if (sourceTaskId) {
      const existing = await this.getOne<Record<string, unknown>>("workspaceEntries", entryId);
      if (existing) {
        const sameTaskResult = existing.agentId === agentId
          && existing.entryType === "task_result"
          && existing.sourceTaskId === sourceTaskId
          && existing.missionId === missionId
          && existing.title === title
          && existing.content === content;
        if (!sameTaskResult) throw new Error("A different private workspace result is already recorded for this task.");
        return existing;
      }
    }
    const timestamp = nowIso();
    const entry = {
      entryId, agentId, entryType, title, content, missionId,
      ...(sourceTaskId ? { sourceTaskId } : {}),
      visibility: "private", createdByAgentId: sourceTaskId ? agentId : "commander",
      createdAt: timestamp, updatedAt: timestamp,
    };
    const trace = makeTrace("workspace_entry_saved", agentId + " workspace saved a " + entryType + ".", agentId, missionId, { entryId: entry.entryId });
    await this.write(["workspaceEntries", "trace"], (tx) => {
      tx.objectStore("workspaceEntries").add(entry);
      tx.objectStore("trace").add(trace);
    });
    return entry;
  }

  async listRuns(input: { agentId?: string | null; limit?: number } = {}): Promise<Array<Record<string, unknown>>> {
    const all = await this.getAll<Record<string, unknown>>("runs");
    const agentId = input.agentId ? normalizeAgentId(input.agentId) : null;
    return sortedNewest(all.filter((item) => !agentId || item.agentId === agentId), input.limit ?? 100);
  }

  async listTrace(input: { agentId?: string | null; missionId?: string | null; limit?: number } = {}): Promise<Array<Record<string, unknown>>> {
    const all = await this.getAll<Record<string, unknown>>("trace");
    const agentId = input.agentId ? normalizeAgentId(input.agentId) : null;
    return sortedNewest(all.filter((item) =>
      (!agentId || item.agentId === agentId) && (!input.missionId || item.missionId === input.missionId)
    ), input.limit ?? 120);
  }

  async listStored(storeName: "evidence" | "calculations" | "artifacts" | "debates" | "learningReviews" | "researchFollowups" | "doctrine" | "skills" | "schedules" | "checkpoints" | "verifications" | "riskVetoes" | "claimDispositions" | "toolInvocations" | "trace" | "workerTicks" | "benchmarks" | "commissioningReports", input: { missionId?: string | null; taskId?: string | null; agentId?: string | null; limit?: number } = {}): Promise<Array<Record<string, unknown>>> {
    const all = await this.getAll<Record<string, unknown>>(storeName);
    const agentId = input.agentId ? normalizeAgentId(input.agentId) : null;
    return sortedNewest(all.filter((item) =>
      (!input.missionId || item.missionId === input.missionId) &&
      (!input.taskId || item.taskId === input.taskId) &&
      (!agentId || item.agentId === agentId)
    ), input.limit ?? 100);
  }

  async listQuantSourceCandidates(missionIdInput: string, sourceTaskIdInput?: string | null): Promise<Record<string, unknown>> {
    const missionId = cleanText(missionIdInput, "missionId", 100);
    const sourceTaskId = typeof sourceTaskIdInput === "string" && sourceTaskIdInput.trim()
      ? cleanText(sourceTaskIdInput, "sourceTaskId", 120)
      : null;
    const [mission, tasks, evidence, artifacts, runs, verifications, toolInvocations, vetoes] = await Promise.all([
      this.getOne<Record<string, unknown>>("missions", missionId),
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("artifacts"),
      this.getAll<Record<string, unknown>>("runs"),
      this.getAll<Record<string, unknown>>("verifications"),
      this.getAll<Record<string, unknown>>("toolInvocations"),
      this.getAll<Record<string, unknown>>("riskVetoes"),
    ]);
    if (!mission || mission.scope !== BROWSER_AGENT_OS_SCOPE) {
      return { missionId, sourceTaskId: null, candidates: [], readiness: "mission_not_available" };
    }
    const missionTasks = tasks.filter((item) => item.missionId === missionId);
    const completedDataScoutTasks = missionTasks
      .filter((item) => item.agentId === "data-scout" && item.taskType === "finance_research"
        && item.status === "completed");
    if (completedDataScoutTasks.length === 0) {
      return { missionId, sourceTaskId: null, candidates: [], readiness: "no_completed_data_scout_task" };
    }
    // Never choose an arbitrary "latest" source when multiple completed
    // Data Scout tasks have tied or missing completion timestamps. Node Agent
    // OS applies the same fail-closed ordering rule at resolution time.
    let latestDataScoutTask = completedDataScoutTasks[0];
    if (completedDataScoutTasks.length > 1) {
      const completionTimes = completedDataScoutTasks.map((task) => Date.parse(String(task.completedAt ?? "")));
      if (completionTimes.some((value) => !Number.isFinite(value))
        || new Set(completionTimes).size !== completionTimes.length) {
        return {
          missionId,
          sourceTaskId: null,
          candidates: [],
          readiness: "data_scout_task_completion_order_ambiguous",
        };
      }
      const orderedTasks = completedDataScoutTasks.slice().sort((left, right) =>
        Date.parse(String(right.completedAt)) - Date.parse(String(left.completedAt)));
      latestDataScoutTask = orderedTasks[0];
    }
    if (sourceTaskId && sourceTaskId !== latestDataScoutTask.taskId) {
      return {
        missionId,
        sourceTaskId: latestDataScoutTask.taskId,
        candidates: [],
        readiness: "source_task_not_latest_completed_data_scout_task",
      };
    }
    // A newer completed Data Scout task must not leave a prior Risk-passed
    // source selectable while the latest result is still awaiting review.
    if (latestDataScoutTask.verificationStatus !== "passed") {
      return {
        missionId,
        sourceTaskId: latestDataScoutTask.taskId,
        candidates: [],
        readiness: "latest_data_scout_task_not_risk_passed",
      };
    }
    const sourceTask = latestDataScoutTask;
    if (vetoes.some((item) => item.missionId === missionId && item.critical === true && item.status === "open")) {
      return { missionId, sourceTaskId: sourceTask.taskId, candidates: [], readiness: "blocked_critical_veto" };
    }

    const sourceArtifacts = artifacts.filter((item) => item.missionId === missionId && item.taskId === sourceTask.taskId);
    const targetRuns = runs.filter((item) => item.missionId === missionId && item.taskId === sourceTask.taskId
      && item.agentId === "data-scout" && item.status === "completed"
      && item.finishedAt === sourceTask.completedAt);
    if (sourceArtifacts.length !== 1 || targetRuns.length !== 1
      || sourceArtifacts[0].contentHash !== sourceTask.outputHash
      || sourceArtifacts[0].createdAt !== sourceTask.completedAt
      || await sha256Json(sourceArtifacts[0].content) !== sourceTask.outputHash) {
      return { missionId, sourceTaskId: sourceTask.taskId, candidates: [], readiness: "source_artifact_or_run_integrity_failed" };
    }
    const targetRun = targetRuns[0];
    const sourceOutput = sourceArtifacts[0].content && typeof sourceArtifacts[0].content === "object"
      ? sourceArtifacts[0].content as Record<string, unknown> : {};
    const sourceToolOutput = sourceOutput.toolOutput && typeof sourceOutput.toolOutput === "object" && !Array.isArray(sourceOutput.toolOutput)
      ? sourceOutput.toolOutput as Record<string, unknown> : {};
    // Search-result snippets are discovery leads, not captured publisher content.
    // Only explicit user-supplied source captures may feed a Quant base candidate.
    if (sourceToolOutput.retrievalMode !== "user_supplied_local_import") {
      return {
        missionId,
        sourceTaskId: sourceTask.taskId,
        candidates: [],
        readiness: "source_retrieval_mode_not_candidate_eligible",
      };
    }
    const sourceEvidenceIds = Array.isArray(sourceOutput.evidenceFactIds)
      ? sourceOutput.evidenceFactIds.filter((value): value is string => typeof value === "string") : [];
    const sourceFacts = evidence.filter((item) => item.missionId === missionId && item.taskId === sourceTask.taskId
      && item.agentId === "data-scout" && sourceEvidenceIds.includes(String(item.factId)));

    // Verification records are indexed by the verified target in `taskId`; `targetTaskId`
    // is retained in the reviewer artifact, not the receipt schema.
    const receipts = verifications.filter((item) => item.missionId === missionId
      && item.taskId === sourceTask.taskId && item.targetRunId === targetRun.runId
      && item.targetArtifactId === sourceArtifacts[0].artifactId
      && item.targetArtifactHash === sourceArtifacts[0].contentHash
      && item.reviewerAgentId === "risk-auditor" && item.passed === true && item.critical === false
      && item.checks && typeof item.checks === "object" && Object.keys(item.checks as object).length > 0
      && Object.values(item.checks as Record<string, unknown>).every((value) => value === true));
    const validReceipts: Array<Record<string, unknown>> = [];
    for (const receipt of receipts) {
      const reviewerTask = missionTasks.find((item) => item.taskId === receipt.reviewerTaskId);
      const reviewerRun = runs.find((item) => item.runId === receipt.reviewerRunId);
      const reviewerArtifacts = artifacts.filter((item) => item.missionId === missionId && item.taskId === receipt.reviewerTaskId);
      const invocationMatches = toolInvocations.filter((item) =>
        item.invocationId === receipt.reviewerInvocationId
          && item.taskId === receipt.reviewerTaskId
          && item.runId === receipt.reviewerRunId
          && item.agentId === "risk-auditor"
          && item.toolId === "evidence-validator"
          && item.status === "succeeded"
          && item.inputHash === receipt.reviewerInputHash
          && item.outputHash === receipt.reviewerOutputHash
      );
      if (!reviewerTask || reviewerTask.agentId !== "risk-auditor" || reviewerTask.taskType !== "risk_review"
        || reviewerTask.status !== "completed" || reviewerTask.outputHash !== receipt.reviewerOutputHash
        || !reviewerRun || reviewerRun.agentId !== "risk-auditor" || reviewerRun.taskId !== reviewerTask.taskId
        || reviewerRun.status !== "completed" || reviewerRun.finishedAt !== reviewerTask.completedAt
        || reviewerArtifacts.length !== 1 || reviewerArtifacts[0].contentHash !== reviewerTask.outputHash
        || reviewerArtifacts[0].createdAt !== reviewerTask.completedAt
        || invocationMatches.length !== 1) continue;
      const reviewerContent = reviewerArtifacts[0].content && typeof reviewerArtifacts[0].content === "object"
        ? reviewerArtifacts[0].content as Record<string, unknown> : {};
      const expectedReviewerInputHash = await sha256Json({
        targetTaskId: sourceTask.taskId,
        targetRunId: targetRun.runId,
        targetArtifactId: sourceArtifacts[0].artifactId,
        targetArtifactHash: sourceArtifacts[0].contentHash,
        reviewerTaskId: receipt.reviewerTaskId,
        reviewerRunId: receipt.reviewerRunId,
        reviewerAgentId: "risk-auditor",
        toolId: "evidence-validator",
      });
      const expectedReviewerOutputHash = await sha256Json(reviewerContent);
      if (expectedReviewerInputHash !== receipt.reviewerInputHash
        || expectedReviewerOutputHash !== receipt.reviewerOutputHash
        || reviewerContent.verificationId !== receipt.verificationId
        || reviewerContent.targetTaskId !== sourceTask.taskId
        || reviewerContent.targetRunId !== targetRun.runId
        || reviewerContent.targetArtifactId !== sourceArtifacts[0].artifactId
        || reviewerContent.targetArtifactHash !== sourceArtifacts[0].contentHash
        || reviewerContent.passed !== true) continue;
      validReceipts.push(receipt);
    }
    if (validReceipts.length !== 1 || sourceFacts.length === 0) {
      return { missionId, sourceTaskId: sourceTask.taskId, candidates: [], readiness: "exact_invocation_bound_risk_receipt_missing" };
    }

    const integrityCheckedFacts: Record<string, unknown>[] = [];
    for (const fact of sourceFacts) {
      const expectedHash = await sha256Json({
        sourceName: fact.sourceName,
        publicationDate: fact.publicationDate,
        eventDate: fact.eventDate,
        claim: fact.claim,
        sourceLocation: fact.sourceLocation,
        retrievedAtUtc: fact.retrievedAtUtc,
        content: fact.content,
      });
      if (fact.contentSha256 !== expectedHash || !fact.freshness
        || (fact.freshness as Record<string, unknown>).status !== "fresh") continue;
      integrityCheckedFacts.push(fact);
    }
    const candidates = await extractBrowserQuantSourceCandidates(integrityCheckedFacts, String(sourceTask.taskId));
    return {
      missionId,
      sourceTaskId: sourceTask.taskId,
      candidates,
      readiness: candidates.length ? "risk_passed_unverified_candidates_available" : "no_unambiguous_numeric_claim_candidates",
      sourceTaskCompletedAt: sourceTask.completedAt,
      riskVerificationId: validReceipts[0].verificationId,
    };
  }

  async listModelInvocations(input: { missionId?: string | null; taskId?: string | null; agentId?: string | null; limit?: number } = {}): Promise<Array<Record<string, unknown>>> {
    const all = await this.getAll<Record<string, unknown>>("invocations");
    const agentId = input.agentId ? normalizeAgentId(input.agentId) : null;
    const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(500, Number(input.limit))) : 100;
    return sortedNewest(all.filter((item) =>
      (!input.missionId || item.missionId === input.missionId) &&
      (!input.taskId || item.taskId === input.taskId) &&
      (!agentId || item.agentId === agentId)
    ), limit);
  }

  async recordModelInvocation(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    if (!SAFE_AGENT_IDS.has(agentId) || agentId === "evolution-agent") {
      throw new Error("Browser Agent OS model invocation must belong to an executable registered agent.");
    }
    const missionId = cleanText(input.missionId, "missionId", 100);
    const stepId = input.stepId === undefined || input.stepId === null
      ? null : cleanText(input.stepId, "model stepId", 120);
    const taskId = input.taskId === undefined || input.taskId === null
      ? null : cleanText(input.taskId, "model taskId", 120);
    const taskRunId = input.taskRunId === undefined || input.taskRunId === null
      ? null : cleanText(input.taskRunId, "taskRunId", 120);
    if (Boolean(taskId) !== Boolean(taskRunId)) {
      throw new Error("A task-correlated model invocation requires both taskId and active taskRunId.");
    }
    if (stepId && !taskId) throw new Error("A model step reference requires its source task reference.");
    const status = input.status;
    if (status !== "succeeded" && status !== "failed") throw new Error("Model invocation status must be succeeded or failed.");
    const hash = (value: unknown, field: string, required = false): string | null => {
      if (value === undefined || value === null || value === "") {
        if (required) throw new Error(field + " must be a SHA-256 hash.");
        return null;
      }
      if (typeof value !== "string" || !/^(?:sha256:)?[a-f0-9]{64}$/i.test(value)) throw new Error(field + " must be a SHA-256 hash.");
      return "sha256:" + value.replace(/^sha256:/i, "").toLowerCase();
    };
    const promptHash = hash(input.promptHash, "promptHash", true)!;
    const outputHash = hash(input.outputHash, "outputHash");
    if (status === "succeeded" && !outputHash) throw new Error("A successful model invocation requires an output SHA-256 hash.");
    const modelId = cleanText(input.modelId, "modelId", 180);
    if (modelId === "unknown-local-model" || modelId === "browser-model-not-reported") {
      throw new Error("A model invocation requires the observed browser model identity.");
    }
    const providerId = cleanText(input.providerId, "providerId", 100);
    const providerKind = input.providerKind;
    if (providerId !== "browser-webgpu" || providerKind !== "browser_webllm" || input.executionLocation !== "browser") {
      throw new Error("Browser Agent OS invocations must identify the browser-local WebLLM provider and execution location.");
    }
    const promptTemplateId = cleanText(input.promptTemplateId, "promptTemplateId", 180);
    const inputContractId = cleanText(input.inputContractId, "inputContractId", 180);
    const outputContractId = input.outputContractId === undefined || input.outputContractId === null
      ? null : cleanText(input.outputContractId, "outputContractId", 180);
    const durationMs = Number.isFinite(Number(input.durationMs))
      ? Math.max(0, Math.min(3_600_000, Math.round(Number(input.durationMs))))
      : null;
    const usageInput = input.usage && typeof input.usage === "object" && !Array.isArray(input.usage) ? input.usage as Record<string, unknown> : {};
    const usage = {
      ...(Number.isSafeInteger(usageInput.promptTokens) && Number(usageInput.promptTokens) >= 0 ? { promptTokens: Number(usageInput.promptTokens) } : {}),
      ...(Number.isSafeInteger(usageInput.generatedTokens) && Number(usageInput.generatedTokens) >= 0 ? { generatedTokens: Number(usageInput.generatedTokens) } : {}),
    };
    const errorCode = status === "failed" ? "inference_failed" : null;
    const safetyDisposition = input.safetyDisposition === "permitted" || input.safetyDisposition === "blocked" || input.safetyDisposition === "requires_review"
      ? input.safetyDisposition : "not_evaluated";
    const executionLocation = "browser" as const;
    const idempotencyKey = cleanText(input.idempotencyKey, "idempotencyKey", 220);
    const timestamp = nowIso();
    const assignment = (await this.listAssignments()).find((item) => item.agentId === agentId);
    if (!assignment?.modelName || assignment.modelName !== modelId) {
      throw new Error("Model invocation does not match the model assigned to this agent.");
    }
    const invocation = {
      runId: makeId("infer"),
      taskRunId,
      taskId,
      stepId,
      missionId,
      agentId,
      providerId,
      providerKind,
      modelId,
      executionLocation,
      promptTemplateId,
      promptHash,
      inputContractId,
      outputContractId,
      status,
      outputHash,
      durationMs,
      usage,
      errorCode,
      safetyDisposition,
      idempotencyKey,
      createdAt: timestamp,
    };
    let result = invocation as Record<string, unknown>;
    const persist = (tx: IDBTransaction, task: Record<string, unknown> | null = null) => {
      const store = tx.objectStore("invocations");
      const existingRequest = store.getAll();
      existingRequest.onsuccess = () => {
        const existing = (existingRequest.result as Array<Record<string, unknown>>)
          .find((row) => row.idempotencyKey === idempotencyKey && row.agentId === agentId);
        if (existing) {
          const sameContent = existing.missionId === missionId
            && existing.taskId === taskId
            && existing.taskRunId === taskRunId
            && (existing.stepId ?? null) === stepId
            && existing.agentId === agentId
            && existing.providerId === providerId
            && existing.modelId === modelId
            && existing.providerKind === providerKind
            && existing.executionLocation === executionLocation
            && existing.promptTemplateId === promptTemplateId
            && existing.promptHash === promptHash
            && existing.inputContractId === inputContractId
            && existing.outputContractId === outputContractId
            && existing.status === status
            && existing.outputHash === outputHash
            && existing.errorCode === errorCode
            && existing.safetyDisposition === safetyDisposition
            && existing.durationMs === durationMs
            && JSON.stringify(existing.usage ?? {}) === JSON.stringify(usage);
          if (!sameContent) {
            try { tx.abort(); } catch { /* transaction already completed */ }
            return;
          }
          result = existing;
          return;
        }
        if (task && task.missionId !== missionId) {
          try { tx.abort(); } catch { /* transaction already completed */ }
          return;
        }
        store.add(invocation);
        tx.objectStore("trace").add(makeTrace(
          "model_invocation_" + status,
          "Recorded a metadata-only browser-local model invocation.",
          agentId,
          missionId,
          { invocationId: invocation.runId, taskId, stepId, taskRunId, promptHash, outputHash, modelId, providerId, status },
        ));
      };
      existingRequest.onerror = () => { try { tx.abort(); } catch { /* transaction already completed */ } };
    };
    if (taskId && taskRunId) {
      await this.writeForActiveRun(agentId, taskId, taskRunId, ["invocations", "trace"], (tx, task) => persist(tx, task));
    } else {
      const [mission, agent] = await Promise.all([
        this.getOne<Record<string, unknown>>("missions", missionId),
        this.getOne<Record<string, unknown>>("agents", agentId),
      ]);
      if (!mission || mission.scope !== "finance_only") throw new Error("Model invocation mission must exist in the finance-only ledger.");
      if (!agent || agent.status === "paused" || !Array.isArray(agent.permissions) || !(agent.permissions as string[]).includes("tasks.execute")) {
        throw new Error("Agent is not permitted to invoke the browser-local model.");
      }
      await this.write(["invocations", "trace"], (tx) => persist(tx));
    }
    return result;
  }


  async listTaskModelEvidence(input: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const taskId = cleanText(input.taskId, "taskId", 120);
    const requestedByAgentId = normalizeAgentId(input.requestedByAgentId ?? "commander", "requestedByAgentId");
    const [task, requester, invocations, runs] = await Promise.all([
      this.getOne<Record<string, unknown>>("tasks", taskId),
      this.getOne<Record<string, unknown>>("agents", requestedByAgentId),
      this.listModelInvocations({ taskId, limit: Number.isInteger(input.limit) ? Number(input.limit) : 100 }),
      this.getAll<Record<string, unknown>>("runs"),
    ]);
    if (!task) throw new Error("The requested Browser Agent OS task was not found.");
    const reviewerPermissions = Array.isArray(requester?.permissions) ? requester.permissions as string[] : [];
    const reviewerAllowed = requestedByAgentId === "commander"
      ? reviewerPermissions.includes("tasks.review")
      : requestedByAgentId === "risk-auditor" && reviewerPermissions.includes("audit.verify");
    if (!requester || requester.status === "paused" || !reviewerAllowed) {
      throw new Error("Task-scoped model evidence requires an active Commander or Risk Auditor reviewer.");
    }
    const taskAgentId = cleanText(task.agentId, "task agentId", 80);
    const taskType = cleanText(task.taskType, "taskType", 80);
    const taskStatus = cleanText(task.status, "task status", 40);
    const terminalTask = ["completed", "failed", "cancelled", "expired"].includes(taskStatus);
    const records: Array<Record<string, unknown>> = [];
    let rejectedInvocationCount = 0;
    for (const invocation of invocations) {
      const sourceRunId = typeof invocation.taskRunId === "string" ? invocation.taskRunId : "";
      const invocationAgentId = typeof invocation.agentId === "string" ? invocation.agentId : "";
      const sourceRun = runs.find((run) => run.runId === sourceRunId);
      const runMatches = Boolean(sourceRun && sourceRun.taskId === taskId && sourceRun.agentId === invocationAgentId
        && sourceRun.missionId === task.missionId
        && ["completed", "failed", "cancelled", "expired"].includes(String(sourceRun.status)));
      if (!terminalTask || !runMatches || invocation.missionId !== task.missionId) {
        rejectedInvocationCount += 1;
        continue;
      }
      try {
        records.push(createModelEvidenceProjection({
          sourceRuntime: "browser-agent-os",
          task: { taskId, agentId: taskAgentId, taskType, status: taskStatus, complexity: task.complexity },
          invocation: {
            invocationId: cleanText(invocation.runId, "invocationId", 240),
            sourceRuntime: "browser-agent-os",
            sourceTaskId: taskId,
            sourceRunId,
            ...(typeof invocation.stepId === "string" ? { sourceStepId: invocation.stepId } : {}),
            agentId: cleanText(invocationAgentId, "invocation agentId", 80),
            providerId: cleanText(invocation.providerId, "providerId", 96),
            providerKind: cleanText(invocation.providerKind, "providerKind", 40),
            modelId: cleanText(invocation.modelId, "modelId", 180),
            status: cleanText(invocation.status, "invocation status", 40),
            durationMs: typeof invocation.durationMs === "number" ? invocation.durationMs : Number.NaN,
            recordedAt: typeof invocation.createdAt === "string" ? invocation.createdAt : "",
          },
        }));
      } catch {
        rejectedInvocationCount += 1;
      }
    }
    const nowValue = input.now;
    const now = typeof nowValue === "string" || typeof nowValue === "number" || nowValue instanceof Date
      ? nowValue : new Date();
    const maxAgeDays = input.maxAgeDays === undefined ? undefined : Number(input.maxAgeDays);
    const cohorts = groupModelEvidenceByCohort(records, {
      now,
      ...(maxAgeDays === undefined ? {} : { maxAgeDays }),
    });
    const eligibleRecordCount = cohorts.reduce((total, cohort) => total + cohort.records.length, 0);
    const complexity = normalizeModelTaskComplexity(task.complexity);
    return {
      sourceRuntime: "browser-agent-os", taskId, agentId: taskAgentId, taskType,
      taskStatus, complexity, recordCount: records.length, eligibleRecordCount,
      rejectedInvocationCount, records, cohorts,
      cohortStatus: !terminalTask ? "awaiting_terminal_task" : complexity === "unclassified" ? "unclassified" : eligibleRecordCount > 0 ? "available" : "insufficient_recent_evidence",
    };
  }
  async listTaskModelEvidenceCohort(input: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const requestedByAgentId = normalizeAgentId(input.requestedByAgentId ?? "commander", "requestedByAgentId");
    const [requester, allTasks, allRuns, allInvocations] = await Promise.all([
      this.getOne<Record<string, unknown>>("agents", requestedByAgentId),
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("runs"),
      this.getAll<Record<string, unknown>>("invocations"),
    ]);
    const reviewerPermissions = Array.isArray(requester?.permissions) ? requester.permissions as string[] : [];
    const reviewerAllowed = requestedByAgentId === "commander"
      ? reviewerPermissions.includes("tasks.review")
      : requestedByAgentId === "risk-auditor" && reviewerPermissions.includes("audit.verify");
    if (!requester || requester.status === "paused" || !reviewerAllowed) {
      throw new Error("Task-evidence history requires an active Commander or Risk Auditor reviewer.");
    }

    const agentId = normalizeAgentId(input.agentId, "agentId");
    const taskType = cleanText(input.taskType, "taskType", 60);
    assertBrowserBusinessCapabilityTaskAssignment(agentId, taskType, "Task evidence profile");
    const complexity = input.complexity ?? "unclassified";
    if (!["routine", "standard", "complex", "unclassified"].includes(String(complexity))) {
      throw new Error("Task complexity must be routine, standard, complex or unclassified.");
    }
    const providerId = cleanText(input.providerId ?? "browser-webgpu", "providerId", 100);
    const providerKind = input.providerKind ?? "browser_webllm";
    if (providerId !== "browser-webgpu" || providerKind !== "browser_webllm") {
      throw new Error("Browser Agent OS evidence supports only the registered browser WebLLM provider.");
    }
    const maxAgeDays = input.maxAgeDays === undefined ? 30 : Number(input.maxAgeDays);
    if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > 30) {
      throw new Error("Browser evidence freshness must be an integer from 1 to 30 days.");
    }
    const taskLimit = input.taskLimit === undefined ? 50 : Number(input.taskLimit);
    if (!Number.isInteger(taskLimit) || taskLimit < 1 || taskLimit > 50) {
      throw new Error("Browser evidence history is limited to 1 through 50 terminal tasks.");
    }
    const nowValue = input.now;
    const nowTimestamp = nowValue instanceof Date || typeof nowValue === "string" || typeof nowValue === "number"
      ? new Date(nowValue).getTime() : Date.now();
    if (!Number.isFinite(nowTimestamp)) throw new Error("Browser evidence reference time must be valid.");
    const now = new Date(nowTimestamp).toISOString();
    const cutoff = new Date(nowTimestamp - maxAgeDays * 24 * 60 * 60 * 1000).toISOString();
    const terminalStatuses = new Set(["completed", "failed", "blocked", "cancelled", "expired"]);
    const terminalTasks = allTasks.filter((task) => {
      if (task.agentId !== agentId || task.taskType !== taskType
        || (task.complexity ?? "unclassified") !== complexity
        || !terminalStatuses.has(String(task.status))) return false;
      if (task.status === "completed" && task.verificationStatus !== "passed") return false;
      const finishedAt = typeof task.completedAt === "string" ? task.completedAt : task.updatedAt;
      return typeof finishedAt === "string" && finishedAt >= cutoff && finishedAt <= now;
    }).sort((left, right) => {
      const leftAt = String(left.completedAt ?? left.updatedAt);
      const rightAt = String(right.completedAt ?? right.updatedAt);
      return rightAt.localeCompare(leftAt) || String(left.taskId).localeCompare(String(right.taskId));
    }).slice(0, taskLimit);

    const runsById = new Map(allRuns.map((run) => [String(run.runId), run]));
    const records: Array<Record<string, unknown>> = [];
    let rejectedInvocationCount = 0;
    let tasksWithoutModelInvocationCount = 0;
    for (const task of terminalTasks) {
      const taskInvocations = allInvocations.filter((invocation) => {
        if (invocation.taskId !== task.taskId || invocation.missionId !== task.missionId
          || invocation.agentId !== agentId || invocation.providerId !== providerId
          || invocation.providerKind !== providerKind) return false;
        const sourceRun = runsById.get(String(invocation.taskRunId ?? ""));
        return Boolean(sourceRun
          && sourceRun.taskId === task.taskId
          && sourceRun.missionId === task.missionId
          && sourceRun.agentId === agentId
          && sourceRun.status !== "running");
      }).sort((left, right) =>
        String(right.createdAt).localeCompare(String(left.createdAt))
        || String(left.runId).localeCompare(String(right.runId))
      ).slice(0, 10);

      if (!taskInvocations.length) tasksWithoutModelInvocationCount += 1;
      for (const invocation of taskInvocations) {
        const sourceRunId = String(invocation.taskRunId);
        try {
          records.push(createModelEvidenceProjection({
            sourceRuntime: "browser-agent-os",
            task: {
              taskId: String(task.taskId),
              agentId,
              taskType,
              status: String(task.status),
              complexity: task.complexity,
            },
            invocation: {
              invocationId: cleanText(invocation.runId, "invocationId", 240),
              sourceRuntime: "browser-agent-os",
              sourceTaskId: String(task.taskId),
              sourceRunId,
              ...(typeof invocation.stepId === "string" ? { sourceStepId: invocation.stepId } : {}),
              agentId,
              providerId,
              providerKind,
              modelId: cleanText(invocation.modelId, "modelId", 180),
              status: cleanText(invocation.status, "invocation status", 40),
              durationMs: typeof invocation.durationMs === "number" ? invocation.durationMs : Number.NaN,
              recordedAt: typeof invocation.createdAt === "string" ? invocation.createdAt : "",
            },
          }));
        } catch {
          rejectedInvocationCount += 1;
        }
      }
    }

    const cohorts = groupModelEvidenceByCohort(records, { now, maxAgeDays });
    const eligibleRecordCount = cohorts.reduce((total, cohort) => total + cohort.records.length, 0);
    const distinctTaskCount = new Set(cohorts.flatMap((cohort) =>
      cohort.records.map((record) => record.sourceTaskId),
    )).size;
    return {
      sourceRuntime: "browser-agent-os",
      agentId,
      taskType,
      taskProfileId: "agent-task:" + taskType,
      complexity,
      providerId,
      providerKind,
      evidenceWindowDays: maxAgeDays,
      terminalTaskCount: terminalTasks.length,
      tasksWithoutModelInvocationCount,
      recordCount: records.length,
      eligibleRecordCount,
      distinctTaskCount,
      rejectedInvocationCount,
      records,
      cohorts,
      historyLimit: {
        maxTerminalTasks: taskLimit,
        maxInvocationsPerTask: 10,
        maxTotalInvocations: taskLimit * 10,
      },
      verificationBoundary: "completed_tasks_require_risk_auditor_pass",
    };
  }

  async listQualifiedTaskBenchmarkReceipts(
    agentId: string,
    taskType: string,
    complexity: "standard" | "complex",
    models: Array<Record<string, unknown>>,
    now: Date,
  ): Promise<Array<Record<string, unknown>>> {
    const suite = complexity === "complex" ? BROWSER_QUANT_COMPLEX_SUITE : BROWSER_QUANT_STANDARD_SUITE;
    if (agentId !== "quant-strategist" || taskType !== suite.taskType
      || !["standard", "complex"].includes(complexity)) return [];
    const [tasks, artifacts, runs, verifications, toolInvocations, modelInvocations] = await Promise.all([
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("artifacts"),
      this.getAll<Record<string, unknown>>("runs"),
      this.getAll<Record<string, unknown>>("verifications"),
      this.getAll<Record<string, unknown>>("toolInvocations"),
      this.getAll<Record<string, unknown>>("invocations"),
    ]);
    const qualified: Array<Record<string, unknown>> = [];
    for (const model of models) {
      const modelName = String(model.modelName ?? "");
      const modelDigest = String(model.digest ?? "");
      if (!modelName || model.installed !== true || model.benchmarkEligible !== true
        || !/^sha256:[a-f0-9]{64}$/i.test(modelDigest)) continue;
      const candidates = tasks.filter((task) => {
        const input = task.input && typeof task.input === "object" && !Array.isArray(task.input)
          ? task.input as Record<string, unknown> : {};
        return task.agentId === agentId && task.taskType === taskType
          && task.status === "completed" && task.verificationStatus === "passed"
          && task.complexity === complexity
          && input.taskPurpose === "model_task_benchmark"
          && input.benchmarkSuiteId === suite.suiteId
          && input.benchmarkSuiteVersion === suite.version
          && input.modelName === modelName && input.modelDigest === modelDigest;
      });
      for (const task of candidates) {
        const targetArtifacts = artifacts.filter((item) => item.taskId === task.taskId
          && item.missionId === task.missionId && item.agentId === agentId
          && item.artifactType === "agent_runtime_result");
        const verificationRecords = verifications.filter((item) => item.taskId === task.taskId
          && item.missionId === task.missionId && item.reviewerAgentId === "risk-auditor");
        if (targetArtifacts.length !== 1 || verificationRecords.length !== 1) continue;
        const artifact = targetArtifacts[0];
        const content = artifact.content && typeof artifact.content === "object" && !Array.isArray(artifact.content)
          ? artifact.content as Record<string, unknown> : null;
        const verification = verificationRecords[0];
        if (!content || verification.passed !== true
          || verification.sourceRuntime !== "browser-agent-os"
          || verification.reviewScope !== TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE
          || verification.targetArtifactId !== artifact.artifactId
          || verification.targetArtifactHash !== artifact.contentHash
          || artifact.contentHash !== task.outputHash
          || artifact.contentHash !== await sha256Json(content)
          || verification.reviewerAgentId !== "risk-auditor") continue;
        const targetRunId = String(verification.targetRunId ?? "");
        const reviewerTaskId = String(verification.reviewerTaskId ?? "");
        const reviewerRunId = String(verification.reviewerRunId ?? "");
        const reviewerInvocationId = String(verification.reviewerInvocationId ?? "");
        const targetRuns = runs.filter((item) => item.runId === targetRunId
          && item.taskId === task.taskId && item.missionId === task.missionId
          && item.agentId === agentId && item.status === "completed"
          && item.finishedAt === task.completedAt);
        const targetModelInvocations = modelInvocations.filter((item) => item.taskId === task.taskId);
        const benchmarkCaseIds = suite.cases.map((item) => item.caseId);
        const artifactCases = Array.isArray(content.caseResults) ? content.caseResults : [];
        const modelInvocationLineagePass = targetModelInvocations.length === benchmarkCaseIds.length
          && new Set(targetModelInvocations.map((item) => item.stepId)).size === benchmarkCaseIds.length
          && benchmarkCaseIds.every((caseId) => targetModelInvocations.some((invocation) => {
            const caseResult = artifactCases.find((item) => item.caseId === caseId);
            return invocation.stepId === caseId
              && invocation.runId === caseResult?.invocationId
              && Array.isArray(content.invocationIds)
              && content.invocationIds.includes(invocation.runId)
              && invocation.missionId === task.missionId
              && invocation.taskRunId === targetRunId
              && invocation.agentId === agentId
              && invocation.modelId === modelName
              && invocation.providerId === "browser-webgpu"
              && invocation.providerKind === "browser_webllm"
              && invocation.executionLocation === "browser"
              && invocation.status === "succeeded"
              && /^sha256:[a-f0-9]{64}$/i.test(String(invocation.promptHash ?? ""))
              && /^sha256:[a-f0-9]{64}$/i.test(String(invocation.outputHash ?? ""))
              && typeof invocation.createdAt === "string"
              && Date.parse(String(invocation.createdAt)) >= Date.parse(String(targetRuns[0]?.startedAt ?? ""))
              && Date.parse(String(invocation.createdAt)) <= Date.parse(String(targetRuns[0]?.finishedAt ?? ""));
          }));
        const reviewerTasks = tasks.filter((item) => item.taskId === reviewerTaskId
          && item.missionId === task.missionId && item.agentId === "risk-auditor"
          && item.taskType === "risk_review" && item.status === "completed"
          && item.completedAt === verification.createdAt
          && (item.input as Record<string, unknown> | undefined)?.targetTaskId === task.taskId);
        const reviewerRuns = runs.filter((item) => item.runId === reviewerRunId
          && item.taskId === reviewerTaskId && item.missionId === task.missionId
          && item.agentId === "risk-auditor" && item.status === "completed"
          && item.finishedAt === verification.createdAt);
        const reviewerArtifacts = artifacts.filter((item) => item.taskId === reviewerTaskId
          && item.missionId === task.missionId && item.agentId === "risk-auditor"
          && item.artifactType === "risk_verification_result");
        const reviewerInvocations = toolInvocations.filter((item) => item.invocationId === reviewerInvocationId
          && item.taskId === reviewerTaskId && item.missionId === task.missionId
          && item.runId === reviewerRunId && item.agentId === "risk-auditor"
          && item.toolId === "evidence-validator" && item.status === "succeeded"
          && item.outputHash === verification.reviewerOutputHash);
        const reviewerTask = reviewerTasks[0];
        const reviewerArtifact = reviewerArtifacts[0];
        const riskChecks = verification.checks && typeof verification.checks === "object" && !Array.isArray(verification.checks)
          ? verification.checks as Record<string, unknown> : {};
        if (targetRuns.length !== 1 || !modelInvocationLineagePass
          || reviewerTasks.length !== 1 || reviewerRuns.length !== 1
          || reviewerArtifacts.length !== 1 || reviewerInvocations.length !== 1
          || reviewerTask.outputHash !== reviewerArtifact.contentHash
          || reviewerArtifact.contentHash !== verification.reviewerOutputHash
          || reviewerArtifact.contentHash !== await sha256Json(reviewerArtifact.content)
          || !/^sha256:[a-f0-9]{64}$/i.test(String(reviewerInvocations[0].inputHash ?? ""))
          || !Object.keys(riskChecks).length || !Object.values(riskChecks).every((value) => value === true)) continue;

        const receipt = {
          suiteId: content.suiteId,
          suiteVersion: content.suiteVersion,
          benchmarkTaskId: task.taskId,
          benchmarkRunId: targetRuns[0].runId,
          recordedAt: artifact.createdAt,
          artifact: content,
          riskReview: {
            verificationId: verification.verificationId,
            sourceRuntime: "browser-agent-os",
            reviewerAgentId: "risk-auditor",
            reviewScope: TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
            status: "passed",
            passed: true,
            reviewerTaskId,
            reviewerRunId,
            reviewerInvocationId,
            reviewerOutputHash: verification.reviewerOutputHash,
            targetTaskId: task.taskId,
            targetRunId,
            targetArtifactHash: verification.targetArtifactHash,
            checksPassed: Object.values(riskChecks).filter((value) => value === true).length,
            checksTotal: Object.keys(riskChecks).length,
            reviewedAt: verification.createdAt,
          },
        };
        const qualification = await reviewTaskBenchmarkReceipt(receipt, {
          sourceRuntime: "browser-agent-os",
          agentId,
          taskType,
          capabilityId: null,
          workUnitType: suite.workUnitType,
          taskProfileId: suite.taskProfileId,
          complexity,
          providerId: "browser-webgpu",
          providerKind: "browser_webllm",
          modelName,
          modelDigest,
        }, { now: now.toISOString() });
        if (!qualification.qualified) continue;
        qualified.push({
          ...qualification,
          qualified: true,
          status: "qualified",
          suiteId: suite.suiteId,
          suiteVersion: suite.version,
          sourceRuntime: "browser-agent-os",
          agentId,
          taskType,
          capabilityId: null,
          workUnitType: suite.workUnitType,
          taskProfileId: suite.taskProfileId,
          complexity,
          modelName,
          modelDigest,
          providerId: "browser-webgpu",
          providerKind: "browser_webllm",
          syntheticDataOnly: true,
          modelPassed: content.modelPassed === true,
          recordedAt: artifact.createdAt,
          reviewedAt: verification.createdAt,
        });
      }
    }
    return qualified.sort((left, right) =>
      Date.parse(String(right.reviewedAt ?? "")) - Date.parse(String(left.reviewedAt ?? "")));
  }

  async recommendModelsV4(input: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const allowedInputKeys = new Set(["requestedByAgentId", "agentId", "taskProfile"]);
    if (Object.keys(input).some((key) => !allowedInputKeys.has(key))) {
      throw new Error("Browser Agent OS v4 accepts requestedByAgentId, agentId and taskProfile only.");
    }
    const agentId = normalizeAgentId(input.agentId, "agentId");
    const rawProfile = input.taskProfile;
    if (!rawProfile || typeof rawProfile !== "object" || Array.isArray(rawProfile)) {
      throw new Error("A Browser Agent OS v4 task profile is required.");
    }
    const profile = rawProfile as Record<string, unknown>;
    const allowedProfileKeys = new Set(["taskType", "complexity", "maxMedianLatencyMs"]);
    if (Object.keys(profile).some((key) => !allowedProfileKeys.has(key))) {
      throw new Error("Browser Agent OS v4 accepts taskType, complexity and maxMedianLatencyMs only.");
    }
    const taskType = cleanText(profile.taskType, "taskType", 80);
    const complexity = profile.complexity ?? "unclassified";
    if (!["routine", "standard", "complex", "unclassified"].includes(String(complexity))) {
      throw new Error("Task complexity must be routine, standard, complex or unclassified.");
    }
    const taskProfile = {
      sourceRuntime: "browser-agent-os" as const,
      taskType,
      complexity: String(complexity) as "routine" | "standard" | "complex" | "unclassified",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      ...(profile.maxMedianLatencyMs === undefined ? {} : { maxMedianLatencyMs: profile.maxMedianLatencyMs as number }),
    };
    const requestedByAgentId = input.requestedByAgentId ?? "commander";
    const referenceTime = new Date();

    // Unclassified profiles remain blocked. Quant's standard and complex
    // profiles are admitted only for their exact Browser-owned task suites.
    if (taskProfile.complexity !== "routine"
      && !((taskProfile.complexity === "standard" || taskProfile.complexity === "complex")
        && agentId === "quant-strategist"
        && taskType === (taskProfile.complexity === "complex"
          ? BROWSER_QUANT_COMPLEX_SUITE.taskType : BROWSER_QUANT_STANDARD_SUITE.taskType))) {
      return { ...recommendTaskModelsV4({
        agentId,
        taskProfile,
        models: [],
        benchmarksByModel: {},
        taskEvidenceRecords: [],
        now: referenceTime,
      }) };
    }

    const models = (await this.listModels()).filter((model) => model.installed === true);
    const readinessCaseByAgent: Record<string, string> = {
      "data-scout": "evidence-abstention-v1",
      "quant-strategist": "forecast-abstention-v1",
      "risk-auditor": "independent-review-boundary-v1",
      "ux-intelligence": "ux-observation-review-v1",
    };
    const requiredReadinessCase = readinessCaseByAgent[agentId];
    if (!requiredReadinessCase) {
      throw new Error("The selected Browser Agent OS role has no commissioned v4 readiness case.");
    }

    // Browser readiness receipts stay in this IndexedDB runtime. Only a receipt
    // containing the selected role's exact v2 readiness case is projected.
    const benchmarkRows = await this.listStored("benchmarks", { limit: 100 });
    const benchmarksByModel = Object.fromEntries(models.map((model) => {
      const receipts = benchmarkRows
        .filter((benchmark) => {
          if (benchmark.modelName !== model.modelName
            || !benchmark.results || typeof benchmark.results !== "object"
            || Array.isArray(benchmark.results)) return false;
          const results = benchmark.results as Record<string, unknown>;
          const cases = Array.isArray(results.cases) ? results.cases : [];
          return results.suite === "darkfinmo-digital-workforce-readiness-v2"
            && cases.some((item) => Boolean(item && typeof item === "object"
              && !Array.isArray(item)
              && (item as Record<string, unknown>).caseId === requiredReadinessCase));
        })
        .map((benchmark) => ({ ...benchmark, sourceRuntime: "browser-agent-os", agentId }));
      return [String(model.modelName), receipts];
    }));

    const evidenceHistory = await this.listTaskModelEvidenceCohort({
      agentId,
      taskType,
      complexity: taskProfile.complexity,
      providerId: taskProfile.providerId,
      providerKind: taskProfile.providerKind,
      maxAgeDays: 30,
      taskLimit: 50,
      requestedByAgentId,
      now: referenceTime,
    });
    const taskBenchmarkReceipts = taskProfile.complexity === "standard" || taskProfile.complexity === "complex"
      ? await this.listQualifiedTaskBenchmarkReceipts(agentId, taskType, taskProfile.complexity, models, referenceTime)
      : [];
    const recommendation = recommendTaskModelsV4({
      agentId,
      taskProfile,
      models,
      benchmarksByModel,
      taskEvidenceRecords: Array.isArray(evidenceHistory.records)
        ? evidenceHistory.records as Array<Record<string, unknown>> : [],
      taskBenchmarkReceipts,
      now: referenceTime,
      maxEvidenceAgeDays: 30,
    });
    return {
      ...recommendation,
      ...(taskProfile.complexity === "standard" || taskProfile.complexity === "complex" ? {
        taskBenchmarkReceiptSummary: {
          required: true,
          complexity: taskProfile.complexity,
          qualifiedCount: taskBenchmarkReceipts.length,
          suiteIds: [...new Set(taskBenchmarkReceipts.map((item) => String(item.suiteId)))],
          interpretation: "A qualified receipt proves this exact synthetic Browser Agent OS suite and same-runtime Risk invocation/artifact integrity only. It does not establish financial accuracy, forecast quality, probability calibration or profitability.",
        },
      } : {}),
      taskEvidenceSummary: {
        sourceRuntime: evidenceHistory.sourceRuntime,
        taskProfileId: evidenceHistory.taskProfileId,
        complexity: evidenceHistory.complexity,
        evidenceWindowDays: evidenceHistory.evidenceWindowDays,
        terminalTaskCount: evidenceHistory.terminalTaskCount,
        tasksWithoutModelInvocationCount: evidenceHistory.tasksWithoutModelInvocationCount,
        distinctTaskCount: evidenceHistory.distinctTaskCount,
        recordCount: evidenceHistory.recordCount,
        eligibleRecordCount: evidenceHistory.eligibleRecordCount,
        rejectedInvocationCount: evidenceHistory.rejectedInvocationCount,
        verificationBoundary: evidenceHistory.verificationBoundary,
        historyLimit: evidenceHistory.historyLimit,
      },
    };
  }

  async claimNextTask(
    agentIdInput: string,
    missionIdInput?: string | null,
    claimOptions: { taskId?: string | null; autoDispatchOnly?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(agentIdInput);
    const missionId = missionIdInput ? cleanText(missionIdInput, "missionId", 100) : null;
    const requestedTaskId = claimOptions.taskId === undefined || claimOptions.taskId === null
      ? null : cleanText(claimOptions.taskId, "taskId", 120);
    if (claimOptions.autoDispatchOnly !== undefined && typeof claimOptions.autoDispatchOnly !== "boolean") {
      throw new Error("Automatic claim scope must be an explicit boolean.");
    }
    const autoDispatchOnly = claimOptions.autoDispatchOnly === true;
    if (requestedTaskId && !missionId) throw new Error("An exact task claim must also identify its mission.");
    if (autoDispatchOnly && !requestedTaskId) throw new Error("Automatic task claims require an exact task ID.");
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    if (agentId === "evolution-agent") throw new Error("Evolution Agent cannot claim execution tasks.");
    return new Promise((resolve, reject) => {
      const stores = ["agents", "tasks", "runs", "checkpoints", "trace", "messages"];
      const tx = this.db().transaction(stores, "readwrite");
      const agentRequest = tx.objectStore("agents").get(agentId);
      const taskRequest = tx.objectStore("tasks").getAll();
      const runRequest = tx.objectStore("runs").getAll();
      const checkpointRequest = tx.objectStore("checkpoints").getAll();
      let remaining = 4;
      let agent: Record<string, unknown> | undefined;
      let tasks: Array<Record<string, unknown>> = [];
      let runs: Array<Record<string, unknown>> = [];
      let checkpoints: Array<Record<string, unknown>> = [];
      let result: Record<string, unknown> = { status: "idle", agentId, task: null, runId: null, latestCheckpoint: null };
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try { tx.abort(); } catch { /* transaction may already be inactive */ }
        reject(error instanceof Error ? error : new Error("Task claim failed."));
      };
      const ready = () => {
        remaining -= 1;
        if (remaining !== 0 || settled) return;
        try {
          if (!agent) throw new Error("Agent identity is not registered.");
          if (agent.status === "paused") throw new Error("Paused agents cannot claim tasks.");
          const nowDate = new Date();
          const now = nowDate.toISOString();
          const leaseUntil = new Date(nowDate.getTime() + 10 * 60_000).toISOString();
          const taskStore = tx.objectStore("tasks");
          const runStore = tx.objectStore("runs");
          const traceStore = tx.objectStore("trace");
          const messageStore = tx.objectStore("messages");

          const recoveredTaskIds = new Set<string>();
          for (const stale of tasks.filter((item) =>
            item.agentId === agentId &&
            (!requestedTaskId || String(item.taskId ?? "") === requestedTaskId) &&
            (!missionId || item.missionId === missionId) &&
            item.status === "running" &&
            typeof item.leaseUntil === "string" && item.leaseUntil <= now
          )) {
            const staleTaskId = String(stale.taskId);
            const attempts = Number(stale.attempts ?? 0);
            const recoveryExhausted = attempts >= MAX_TASK_LEASE_ATTEMPTS;
            if (!recoveryExhausted) recoveredTaskIds.add(staleTaskId);
            taskStore.put({
              ...stale,
              status: recoveryExhausted ? "blocked" : "queued",
              leaseUntil: null,
              updatedAt: now,
              ...(recoveryExhausted ? { recoveryBlockReason: "lease-attempt-limit" } : {}),
            });
            const interruptedRuns = runs.filter((item) =>
              item.taskId === stale.taskId && item.agentId === agentId && item.status === "running"
            );
            for (const run of interruptedRuns) {
              runStore.put({
                ...run, status: "recovered", finishedAt: now,
                summary: recoveryExhausted
                  ? "Lease expired at the maximum attempt count; task blocked for Commander review."
                  : "Lease expired; task returned to queue.",
              });
            }
            const reviewMessageId = recoveryExhausted ? makeId("msg") : null;
            if (reviewMessageId) {
              const latestInterruptedRun = [...interruptedRuns].sort((left, right) =>
                String(right.startedAt ?? "").localeCompare(String(left.startedAt ?? ""))
              )[0];
              const reason = "Task lease recovery exhausted after " + attempts
                + " interrupted attempts. Review the task inputs, checkpoints and run history before creating any follow-up work.";
              messageStore.add({
                messageId: reviewMessageId,
                missionId: stale.missionId,
                senderAgentId: agentId,
                recipientAgentId: "commander",
                messageType: "review_request",
                payload: {
                  taskId: stale.taskId,
                  previousRunId: latestInterruptedRun?.runId ?? null,
                  reason,
                  attempts,
                  maximumAttempts: MAX_TASK_LEASE_ATTEMPTS,
                  recoveryBlockReason: "lease-attempt-limit",
                },
                status: "pending",
                createdAt: now,
                updatedAt: now,
              });
            }
            traceStore.add(makeTrace(
              recoveryExhausted ? "task_lease_recovery_exhausted" : "task_lease_expired",
              recoveryExhausted
                ? "Task reached the bounded lease attempt limit, was blocked and sent to Commander review."
                : "Expired user-triggered task lease was recovered and returned to the queue.",
              agentId, String(stale.missionId), {
                taskId: stale.taskId, attempts, maximumAttempts: MAX_TASK_LEASE_ATTEMPTS,
                reviewMessageId,
              },
            ));
          }

          const active = tasks.find((item) =>
            item.agentId === agentId && item.status === "running" &&
            typeof item.leaseUntil === "string" && item.leaseUntil > now
          );
          if (active) {
            result = { status: "busy", agentId, taskId: active.taskId, reason: "This agent already has a non-expired run. Wait for it to finish or its lease to expire." };
            return;
          }
          // Include tasks requeued earlier in this same transaction. Otherwise
          // the first claim after lease expiry reports idle until another click/tick.
          const next = tasks.map((item) => recoveredTaskIds.has(String(item.taskId))
            ? { ...item, status: "queued", leaseUntil: null, updatedAt: now }
            : item)
            .filter((item) => item.agentId === agentId
              && item.status === "queued"
              && (!missionId || item.missionId === missionId)
              && (!requestedTaskId || String(item.taskId ?? "") === requestedTaskId)
              && (!autoDispatchOnly || (
                item.input && typeof item.input === "object" && !Array.isArray(item.input)
                && (item.input as Record<string, unknown>).autoDispatch === true
              )))
            .sort((a, b) => Number(b.priority ?? 0) - Number(a.priority ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt)))[0];
          if (!next) {
            result = { status: "idle", agentId, task: null, runId: null, latestCheckpoint: null };
            return;
          }
          assertAgentTaskAuthorization(agent, agentId, String(next.taskType ?? ""),
            next.input && typeof next.input === "object" && !Array.isArray(next.input) ? next.input as Record<string, unknown> : {});
          const updatedTask = {
            ...next,
            status: "running",
            attempts: Number(next.attempts ?? 0) + 1,
            leaseUntil,
            updatedAt: now,
          };
          const runId = makeId("run");
          const run = {
            runId, taskId: next.taskId, missionId: next.missionId, agentId,
            status: "running", startedAt: now, finishedAt: null,
            attempt: updatedTask.attempts, leaseUntil,
            summary: autoDispatchOnly ? "Owner-opted-in automatic browser task run started." : "User-triggered agent run started.",
          };
          taskStore.put(updatedTask);
          runStore.add(run);
          traceStore.add(makeTrace("task_claimed", autoDispatchOnly
            ? "Agent claimed the exact owner-opted-in automatic finance task in the visible-page runtime."
            : "Agent claimed one finance-only task after an explicit user action.", agentId, String(next.missionId), { taskId: next.taskId, runId, attempt: updatedTask.attempts, leaseUntil }));
          const latestCheckpoint = checkpoints
            .filter((item) => item.taskId === next.taskId && item.agentId === agentId)
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0] ?? null;
          result = { status: "claimed", agentId, task: updatedTask, runId, leaseUntil, latestCheckpoint };
        } catch (error) { fail(error); }
      };
      agentRequest.onsuccess = () => { agent = agentRequest.result as Record<string, unknown> | undefined; ready(); };
      taskRequest.onsuccess = () => { tasks = taskRequest.result as Array<Record<string, unknown>>; ready(); };
      runRequest.onsuccess = () => { runs = runRequest.result as Array<Record<string, unknown>>; ready(); };
      checkpointRequest.onsuccess = () => { checkpoints = checkpointRequest.result as Array<Record<string, unknown>>; ready(); };
      for (const request of [agentRequest, taskRequest, runRequest, checkpointRequest]) {
        request.onerror = () => fail(request.error ?? new Error("Task-claim read failed."));
      }
      tx.oncomplete = () => { if (!settled) { settled = true; resolve(result); } };
      tx.onerror = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Task claim transaction failed.")); } };
      tx.onabort = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Task claim transaction was aborted.")); } };
    });
  }

  async getTaskContext(agentIdInput: string, taskIdInput: string): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(agentIdInput);
    const taskId = cleanText(taskIdInput, "taskId", 120);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    if (agentId === "evolution-agent") throw new Error("Evolution Agent does not receive task execution context.");
    const [agent, task, missions, tools, memories, evidence, calculations, artifacts, workspaces, workspaceEntries, assignment, skills, allTasks, allMessages] = await Promise.all([
      this.getOne<Record<string, unknown>>("agents", agentId),
      this.getOne<Record<string, unknown>>("tasks", taskId),
      this.getAll<Record<string, unknown>>("missions"),
      this.listTools(agentId),
      this.listMemory(agentId, 8),
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("calculations"),
      this.getAll<Record<string, unknown>>("artifacts"),
      this.getAll<Record<string, unknown>>("workspaces"),
      this.getAll<Record<string, unknown>>("workspaceEntries"),
      this.getOne<Record<string, unknown>>("assignments", agentId),
      this.listSkills(agentId),
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("messages"),
    ]);
    if (!agent || !task || task.agentId !== agentId || task.status !== "running") throw new Error("The agent does not own an active running task.");
    assertAgentTaskAuthorization(agent, agentId, String(task.taskType),
      task.input && typeof task.input === "object" && !Array.isArray(task.input) ? task.input as Record<string, unknown> : {});
    const mission = missions.find((item) => item.missionId === task.missionId);
    if (!mission || mission.scope !== BROWSER_AGENT_OS_SCOPE) throw new Error("The task mission is not finance-only.");
    const workspace = workspaces.find((item) => item.agentId === agentId) ?? null;
    const privateWorkspaceEntries = sortedNewest(
      workspaceEntries.filter((item) => item.agentId === agentId), 8,
    ).map((item) => ({
      entryId: item.entryId,
      agentId,
      entryType: item.entryType,
      title: item.title,
      content: String(item.content ?? "").slice(0, 1400),
      missionId: item.missionId ?? null,
      sourceTaskId: item.sourceTaskId ?? null,
      createdAt: item.createdAt,
    }));
    const missionTasks = allTasks.filter((item) => item.missionId === task.missionId);
    const tasksById = new Map<string, Record<string, unknown>>(
      missionTasks.map((item) => [String(item.taskId), item] as const)
    );
    const riskTargetTaskId = agentId === "risk-auditor" && task.taskType === "risk_review"
      && task.input && typeof task.input === "object"
      && typeof (task.input as Record<string, unknown>).targetTaskId === "string"
      ? String((task.input as Record<string, unknown>).targetTaskId)
      : null;
    // Delegated records stay private to their specialist until Risk Auditor
    // verifies them. Risk Auditor gets one narrowly scoped exception: the
    // exact child task it has been assigned to review.
    const isRecordVisible = (recordTaskId: unknown): boolean => {
      if (typeof recordTaskId !== "string" || !recordTaskId) return true;
      if (recordTaskId === taskId || recordTaskId === riskTargetTaskId) return true;
      let lineageTask = tasksById.get(recordTaskId);
      if (!lineageTask) return false;
      const visitedTaskIds = new Set<string>([recordTaskId]);
      while (typeof lineageTask.parentTaskId === "string" && lineageTask.parentTaskId) {
        if (lineageTask.verificationStatus !== "passed") return false;
        const parentTaskId = lineageTask.parentTaskId;
        if (parentTaskId === taskId) return true;
        if (visitedTaskIds.has(parentTaskId)) return false;
        visitedTaskIds.add(parentTaskId);
        const parentTask = tasksById.get(parentTaskId);
        if (!parentTask) return false;
        lineageTask = parentTask;
      }
      return true;
    };
    const missionEvidence = evidence.filter((item) =>
      item.missionId === task.missionId && isRecordVisible(item.taskId)
    );
    const missionCalculations = calculations.filter((item) =>
      item.missionId === task.missionId && isRecordVisible(item.taskId)
    );
    const missionArtifacts = artifacts.filter((item) => item.missionId === task.missionId);
    const visibleArtifacts = missionArtifacts.filter((item) => isRecordVisible(item.taskId));
    const children = allTasks.filter((item) => item.parentTaskId === taskId && item.missionId === task.missionId);
    const delegatedChildren = children.map((child) => {
      const artifact = child.verificationStatus === "passed"
        ? missionArtifacts.find((item) => item.taskId === child.taskId && item.missionId === task.missionId)
        : null;
      const content = artifact && artifact.content && typeof artifact.content === "object"
        ? artifact.content as Record<string, unknown>
        : null;
      return {
        taskId: child.taskId, parentTaskId: taskId, agentId: child.agentId,
        taskType: child.taskType, objective: child.objective, status: child.status,
        verificationStatus: child.verificationStatus ?? "pending",
        verifiedArtifact: content ? {
          artifactId: artifact?.artifactId,
          contentHash: artifact?.contentHash,
          summary: typeof content.summary === "string" ? content.summary.slice(0, 900) : null,
          findings: Array.isArray(content.findings) ? content.findings.slice(0, 8) : [],
          limitations: Array.isArray(content.limitations) ? content.limitations.slice(0, 8) : [],
          evidenceFactIds: Array.isArray(content.evidenceFactIds) ? content.evidenceFactIds.slice(0, 20) : [],
          calculationIds: Array.isArray(content.calculationIds) ? content.calculationIds.slice(0, 20) : [],
        } : null,
      };
    });
    const inboxMessages = allMessages
      .filter((message) => message.recipientAgentId === agentId && message.missionId === task.missionId
        && message.status === "pending" && (message.payload as Record<string, unknown> | undefined)?.taskId === taskId)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      .slice(0, 8)
      .map((message) => ({
        messageId: message.messageId, senderAgentId: message.senderAgentId,
        messageType: message.messageType, payload: message.payload, createdAt: message.createdAt,
      }));
    const visibleTools = tools.filter((tool) => tool.executable === true && tool.status === "enabled");
    if (!assignment?.modelName) throw new Error("Assign the shared browser model to this agent before running tasks.");
    return {
      agent: { ...agent, status: agent.status ?? "registered" },
      workspace,
      workspaceEntries: privateWorkspaceEntries,
      mission: {
        missionId: mission.missionId, objective: mission.objective, status: mission.status,
        scope: mission.scope, priority: mission.priority,
      },
      task,
      delegatedChildren,
      inboxMessages,
      privateMemories: memories.map((item) => ({
        memoryId: item.memoryId, memoryType: item.memoryType, title: item.title,
        content: String(item.content).slice(0, 1400), evidenceIds: item.evidenceIds ?? [],
        confidence: item.confidence ?? 0.5, importance: item.importance ?? 0.5,
      })),
      evidence: missionEvidence.slice(-20),
      calculations: missionCalculations.slice(-20),
      priorArtifacts: visibleArtifacts.slice(-10).map((item) => ({
        artifactId: item.artifactId, taskId: item.taskId, artifactType: item.artifactType,
        contentHash: item.contentHash, content: item.content,
      })),
      skills: skills.filter((skill) => skill.status === "registered").map((skill) => ({
        skillId: skill.skillId, name: skill.name, description: skill.description,
        instructions: skill.instructions, permittedToolIds: skill.permittedToolIds,
      })),
      allowedTools: visibleTools,
      modelAssignment: assignment,
    };
  }

  async saveCheckpoint(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    const taskId = cleanText(input.taskId, "taskId", 120);
    const runId = cleanText(input.runId, "runId", 120);
    const checkpointName = cleanText(input.checkpointName, "checkpointName", 120);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    const state = jsonObject(input.state ?? {}, "checkpoint state", 48_000);
    const stateHash = await sha256Json(state);
    const timestamp = nowIso();
    const leaseUntil = new Date(Date.now() + 10 * 60_000).toISOString();
    const checkpoint = { checkpointId: makeId("ckpt"), taskId, runId, agentId, checkpointName, state, stateHash, createdAt: timestamp };
    await this.writeForActiveRun(agentId, taskId, runId, ["checkpoints", "trace"], (tx, task, run) => {
      const updatedTask = { ...task, leaseUntil, updatedAt: timestamp };
      const updatedRun = { ...run, leaseUntil };
      const trace = makeTrace("task_checkpoint_saved", "Saved a bounded task checkpoint after a completed tool step.", agentId, String(task.missionId), { checkpointId: checkpoint.checkpointId, runId, taskId, checkpointName, stateHash });
      tx.objectStore("tasks").put(updatedTask);
      tx.objectStore("runs").put(updatedRun);
      tx.objectStore("checkpoints").add(checkpoint);
      tx.objectStore("trace").add(trace);
    });
    return checkpoint;
  }

  async recordToolInvocation(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    const taskId = cleanText(input.taskId, "taskId", 120);
    const runId = cleanText(input.runId, "runId", 120);
    const toolId = cleanText(input.toolId, "toolId", 80);
    const status = input.status;
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    if (status !== "succeeded" && status !== "failed") throw new Error("Tool invocation status must be succeeded or failed.");
    const tool = BROWSER_AGENT_TOOL_REGISTRY.find((item) => item.toolId === toolId && item.agentIds.includes(agentId));
    if (!tool || tool.executable !== true || tool.status !== "enabled") throw new Error("Tool is not enabled for this agent.");
    const [task, agent] = await Promise.all([
      this.getOne<Record<string, unknown>>("tasks", taskId),
      this.getOne<Record<string, unknown>>("agents", agentId),
    ]);
    if (!task || task.agentId !== agentId || task.status !== "running") throw new Error("Tool call must belong to the selected agent's running task.");
    const authorization = assertAgentTaskAuthorization(agent, agentId, String(task.taskType),
      task.input && typeof task.input === "object" && !Array.isArray(task.input) ? task.input as Record<string, unknown> : {});
    if (authorization.toolId !== toolId) throw new Error("The requested tool does not match the tool commissioned for this task type.");
    const args = jsonObject(input.arguments ?? {}, "tool arguments", 12_000);
    const output = jsonObject(input.output ?? {}, "tool output", 24_000);
    const idempotencyKey = typeof input.idempotencyKey === "string" ? cleanText(input.idempotencyKey, "idempotencyKey", 180) : null;
    if (idempotencyKey) {
      const existing = (await this.getAll<Record<string, unknown>>("toolInvocations")).find((item) =>
        item.runId === runId && item.agentId === agentId && item.idempotencyKey === idempotencyKey && item.status === "succeeded"
      );
      if (existing) {
        await this.writeForActiveRun(agentId, taskId, runId, [], () => {});
        return existing;
      }
    }
    const invocation = {
      invocationId: makeId("inv"), runId, taskId, missionId: task.missionId, agentId, toolId,
      status, inputHash: await sha256Json(args), outputHash: await sha256Json(output),
      summary: cleanText(input.summary ?? (status === "succeeded" ? "Tool completed." : "Tool failed."), "tool summary", 500),
      idempotencyKey,
      durationMs: Number.isFinite(Number(input.durationMs)) ? Math.max(0, Math.min(120_000, Number(input.durationMs))) : null,
      createdAt: nowIso(),
    };
    await this.writeForActiveRun(agentId, taskId, runId, ["toolInvocations", "trace"], (tx, task) => {
      const trace = makeTrace("tool_invocation_" + status, invocation.summary, agentId, String(task.missionId), { invocationId: invocation.invocationId, taskId, runId, toolId, inputHash: invocation.inputHash, outputHash: invocation.outputHash });
      tx.objectStore("toolInvocations").add(invocation);
      tx.objectStore("trace").add(trace);
    });
    return invocation;
  }

  async recordEvidence(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    if (agentId !== "data-scout" && agentId !== "ux-intelligence") throw new Error("Only Data Scout or UX Intelligence may record public research evidence under an active task.");
    const taskId = cleanText(input.taskId, "taskId", 120);
    const runId = cleanText(input.runId, "runId", 120);
    const task = await this.getOne<Record<string, unknown>>("tasks", taskId);
    if (!task || task.agentId !== agentId || task.status !== "running") throw new Error("Evidence must be recorded under the active specialist's task.");
    const idempotencyKey = typeof input.idempotencyKey === "string" ? cleanText(input.idempotencyKey, "idempotencyKey", 180) : null;
    if (idempotencyKey) {
      const existing = (await this.getAll<Record<string, unknown>>("evidence")).find((item) =>
        item.taskId === taskId && item.agentId === agentId && item.idempotencyKey === idempotencyKey
      );
      if (existing) {
        await this.writeForActiveRun(agentId, taskId, runId, [], () => {});
        return existing;
      }
    }
    const url = safeFinanceOrNewsSourceUrl(input.sourceLocation);
    const claim = cleanText(input.claim, "claim", 500);
    const content = cleanText(input.content, "content", 8000);
    const sourceName = typeof input.sourceName === "string" ? input.sourceName.trim().slice(0, 160) : null;
    const publicationDate = typeof input.publicationDate === "string" ? input.publicationDate.trim().slice(0, 80) : null;
    const eventDate = typeof input.eventDate === "string" ? input.eventDate.trim().slice(0, 80) : null;
    const retrievedAtUtc = typeof input.retrievedAtUtc === "string" && Number.isFinite(Date.parse(input.retrievedAtUtc))
      ? new Date(input.retrievedAtUtc).toISOString() : nowIso();
    const ttlSeconds = Math.max(60, Math.min(7 * 86400, Number(input.ttlSeconds ?? 3600) || 3600));
    const timestamp = nowIso();
    const expiresAt = new Date(Date.parse(retrievedAtUtc) + ttlSeconds * 1000).toISOString();
    const fact = {
      factId: makeId("fact"), missionId: task.missionId, taskId, agentId,
      domain: url.hostname, sourceName, publicationDate, eventDate, claim, sourceLocation: url.toString(), retrievedAtUtc,
      freshness: { status: Date.now() <= Date.parse(expiresAt) ? "fresh" : "stale", expiresAt, ageSeconds: Math.max(0, Math.round((Date.now() - Date.parse(retrievedAtUtc)) / 1000)) },
      content, contentSha256: await sha256Json({ sourceName, publicationDate, eventDate, claim, sourceLocation: url.toString(), retrievedAtUtc, content }),
      verificationStatus: agentId === "ux-intelligence" ? "unverified_news_lead" : "unverified_search_lead",
      idempotencyKey, createdAt: timestamp,
    };
    const trace = makeTrace(
      agentId === "ux-intelligence" ? "news_source_lead_recorded" : "finance_research_lead_recorded",
      agentId === "ux-intelligence"
        ? "Stored an unverified user-supplied news source with separate publication, event and retrieval dates."
        : "Stored an unverified public finance search lead with provenance.",
      agentId, String(task.missionId), { factId: fact.factId, sourceHost: url.hostname },
    );
    await this.writeForActiveRun(agentId, taskId, runId, ["evidence", "trace"], (tx) => {
      tx.objectStore("evidence").add(fact);
      tx.objectStore("trace").add(trace);
    });
    return fact;
  }

  async recordCalculation(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    if (agentId !== "quant-strategist") throw new Error("Only Quant Strategist may create deterministic calculations.");
    const taskId = cleanText(input.taskId, "taskId", 120);
    const runId = cleanText(input.runId, "runId", 120);
    const task = await this.getOne<Record<string, unknown>>("tasks", taskId);
    if (!task || task.agentId !== agentId || task.status !== "running") throw new Error("Calculation must belong to Quant Strategist's active task.");
    const operation = cleanText(input.operation, "operation", 50);
    const formula = cleanText(input.formula, "formula", 500);
    const inputs = jsonObject(input.inputs, "calculation inputs", 12_000);
    const result = jsonObject(input.result, "calculation result", 12_000);
    const idempotencyKey = typeof input.idempotencyKey === "string" ? cleanText(input.idempotencyKey, "idempotencyKey", 180) : null;
    const inputHash = await sha256Json(inputs);
    const resultHash = await sha256Json(result);
    const expected = recalculateStoredCalculation(operation, inputs);
    if (!expected) throw new Error("Calculation operation or inputs are not in the deterministic allowlist.");
    const keys = Object.keys(expected);
    if (keys.some((key) => {
      const expectedValue = expected[key];
      const actualValue = result[key];
      if (typeof expectedValue === "number") return !nearNumber(actualValue, expectedValue);
      if (Array.isArray(expectedValue)) return JSON.stringify(actualValue) !== JSON.stringify(expectedValue);
      return JSON.stringify(actualValue) !== JSON.stringify(expectedValue);
    })) throw new Error("Calculation output did not match independent deterministic recomputation.");
    if (idempotencyKey) {
      const existing = (await this.getAll<Record<string, unknown>>("calculations")).find((item) =>
        item.taskId === taskId && item.agentId === agentId && item.idempotencyKey === idempotencyKey
      );
      if (existing) {
        if (existing.operation !== operation || existing.formula !== formula
          || existing.inputHash !== inputHash || existing.resultHash !== resultHash) {
          throw new Error("Calculation idempotency key was already used for different calculation content.");
        }
        await this.writeForActiveRun(agentId, taskId, runId, [], () => {});
        return existing;
      }
    }
    const calc = {
      calcId: makeId("calc"), missionId: task.missionId, taskId, agentId,
      operation, formula, inputs, result,
      inputHash, resultHash, idempotencyKey, createdAt: nowIso(),
    };
    const trace = makeTrace("finance_calculation_recorded", "Stored a deterministic finance calculation with reproducible hashes.", agentId, String(task.missionId), { calcId: calc.calcId, operation, inputHash: calc.inputHash, resultHash: calc.resultHash });
    await this.writeForActiveRun(agentId, taskId, runId, ["calculations", "trace"], (tx) => {
      tx.objectStore("calculations").add(calc);
      tx.objectStore("trace").add(trace);
    });
    return calc;
  }

  async waitForChildren(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    const taskId = cleanText(input.taskId, "taskId", 120);
    const runId = cleanText(input.runId, "runId", 120);
    if (!DELEGABLE_SPECIALIST_IDS.has(agentId)) throw new Error("Only an executable finance specialist may wait for delegated children.");
    return new Promise((resolve, reject) => {
      const tx = this.db().transaction(["agents", "tasks", "runs", "messages", "trace", "missions"], "readwrite");
      const agentRequest = tx.objectStore("agents").get(agentId);
      const taskRequest = tx.objectStore("tasks").get(taskId);
      const runRequest = tx.objectStore("runs").get(runId);
      const tasksRequest = tx.objectStore("tasks").getAll();
      const allRunsRequest = tx.objectStore("runs").getAll();
      let remaining = 5;
      let agent: Record<string, unknown> | undefined;
      let parent: Record<string, unknown> | undefined;
      let run: Record<string, unknown> | undefined;
      let tasks: Array<Record<string, unknown>> = [];
      let allRuns: Array<Record<string, unknown>> = [];
      let result: Record<string, unknown> = { waiting: false, blocked: false, childCount: 0, pendingChildTaskIds: [], failedChildTaskIds: [] };
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try { tx.abort(); } catch { /* transaction may already be inactive */ }
        reject(error instanceof Error ? error : new Error("Delegated child status could not be checked."));
      };
      const ready = () => {
        remaining -= 1;
        if (remaining !== 0 || settled) return;
        try {
          if (!agent || agent.status === "paused" || !Array.isArray(agent.permissions) || !(agent.permissions as string[]).includes("tasks.execute")) {
            throw new Error("The assigned specialist does not have active task execution permission.");
          }
          if (!parent || parent.agentId !== agentId || parent.status !== "running") {
            throw new Error("Only the assigned specialist can yield its own running parent task.");
          }
          if (!run || run.taskId !== taskId || run.agentId !== agentId || run.missionId !== parent.missionId || run.status !== "running") {
            throw new Error("The parent task run is not the active run.");
          }
          const children = tasks.filter((item) => item.parentTaskId === taskId && item.missionId === parent!.missionId);
          const failed = children.filter((child) =>
            ["failed", "blocked"].includes(String(child.status)) || child.verificationStatus === "failed"
          );
          if (failed.length) {
            const failedChild = failed[0];
            const reason = "Delegated child task(s) failed or failed Risk verification: " + failed.map((child) => child.taskId).join(", ");
            const messageId = blockDelegationAncestors(tx, tasks, allRuns, failedChild, agentId, reason, nowIso());
            result = {
              waiting: false, blocked: true, reason,
              childCount: children.length,
              failedChildTaskIds: failed.map((child) => child.taskId),
              messageId,
            };
            return;
          }
          const pending = children.filter((child) => child.status !== "completed" || child.verificationStatus !== "passed");
          if (!pending.length) {
            result = { waiting: false, blocked: false, childCount: children.length, pendingChildTaskIds: [], failedChildTaskIds: [] };
            return;
          }
          const timestamp = nowIso();
          const updatedParent = { ...parent, status: "waiting_children", leaseUntil: null, updatedAt: timestamp };
          const updatedRun = {
            ...run, status: "completed", finishedAt: timestamp, leaseUntil: null,
            summary: "Parent task yielded and is waiting for all delegated child tasks to complete and pass independent Risk verification.",
          };
          tx.objectStore("tasks").put(updatedParent);
          tx.objectStore("runs").put(updatedRun);
          tx.objectStore("trace").add(makeTrace(
            "task_waiting_for_children",
            "Parent task yielded until every delegated child is completed and independently verified.",
            agentId, String(parent.missionId),
            { taskId, runId, childCount: children.length, pendingChildTaskIds: pending.map((child) => child.taskId) },
          ));
          result = {
            waiting: true, blocked: false, childCount: children.length,
            pendingChildTaskIds: pending.map((child) => child.taskId),
            failedChildTaskIds: [],
          };
        } catch (error) { fail(error); }
      };
      agentRequest.onsuccess = () => { agent = agentRequest.result as Record<string, unknown> | undefined; ready(); };
      taskRequest.onsuccess = () => { parent = taskRequest.result as Record<string, unknown> | undefined; ready(); };
      runRequest.onsuccess = () => { run = runRequest.result as Record<string, unknown> | undefined; ready(); };
      tasksRequest.onsuccess = () => { tasks = tasksRequest.result as Array<Record<string, unknown>>; ready(); };
      allRunsRequest.onsuccess = () => { allRuns = allRunsRequest.result as Array<Record<string, unknown>>; ready(); };
      for (const request of [agentRequest, taskRequest, runRequest, tasksRequest, allRunsRequest]) {
        request.onerror = () => fail(request.error ?? new Error("Delegated child status read failed."));
      }
      tx.oncomplete = () => { if (!settled) { settled = true; resolve(result); } };
      tx.onerror = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Parent wait transaction failed.")); } };
      tx.onabort = () => { if (!settled) { settled = true; reject(tx.error ?? new Error("Parent wait transaction was aborted.")); } };
    });
  }

  async completeTask(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    const taskId = cleanText(input.taskId, "taskId", 120);
    const runId = cleanText(input.runId, "runId", 120);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    const task = await this.getOne<Record<string, unknown>>("tasks", taskId);
    const run = await this.getOne<Record<string, unknown>>("runs", runId);
    if (!task || task.agentId !== agentId || task.status !== "running") throw new Error("Only the assigned agent can complete its running task.");
    if (!run || run.taskId !== taskId || run.agentId !== agentId || run.status !== "running") throw new Error("Only the active agent run can complete a task.");
    const output = jsonObject(input.output, "task output", 24_000);
    const summary = cleanText(input.summary, "result summary", 900);
    const evidenceFactIds = Array.isArray(output.evidenceFactIds) ? output.evidenceFactIds.filter((value): value is string => typeof value === "string") : [];
    const calculationIds = Array.isArray(output.calculationIds) ? output.calculationIds.filter((value): value is string => typeof value === "string") : [];
    const [allEvidence, allCalculations] = await Promise.all([
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("calculations"),
    ]);
    const evidenceMap = new Map(allEvidence.filter((item) => item.missionId === task.missionId).map((item) => [String(item.factId), item]));
    const calculationMap = new Map(allCalculations.filter((item) => item.missionId === task.missionId).map((item) => [String(item.calcId), item]));
    if (evidenceFactIds.some((id) => !evidenceMap.has(id))) throw new Error("Task output contains evidence IDs that are not in this mission.");
    if (calculationIds.some((id) => !calculationMap.has(id))) throw new Error("Task output contains calculation IDs that are not in this mission.");
    const outputHash = await sha256Json(output);
    const timestamp = nowIso();
    const artifact = {
      artifactId: makeId("art"), missionId: task.missionId, taskId, artifactType: "agent_runtime_result",
      content: output,
      contentHash: outputHash, outputHash, summary,
      agentId, agentName: BROWSER_AGENT_PROFILES.find((item) => item.agentId === agentId)?.displayName ?? agentId,
      createdAt: timestamp,
    };
    let completedTask: Record<string, unknown> = { ...task, status: "completed", output, outputHash, leaseUntil: null, updatedAt: timestamp, completedAt: timestamp };
    let completedRun: Record<string, unknown> = { ...run, status: "completed", finishedAt: timestamp, summary };
    const trace = makeTrace("task_completed", summary, agentId, String(task.missionId), { taskId, runId, outputHash, artifactId: artifact.artifactId });
    await this.writeForActiveRun(agentId, taskId, runId, ["artifacts", "trace", "messages"], (tx, activeTask, activeRun, abort) => {
      const childRequest = tx.objectStore("tasks").getAll();
      childRequest.onsuccess = () => {
        const children = (childRequest.result as Array<Record<string, unknown>>)
          .filter((item) => item.parentTaskId === taskId && item.missionId === task.missionId);
        if (children.some((child) => child.status !== "completed" || child.verificationStatus !== "passed")) {
          abort(new Error("Parent task cannot complete until every delegated child is completed and independently Risk-verified. Use waitForChildren to yield while child work remains."));
          return;
        }
        completedTask = { ...activeTask, status: "completed", output, outputHash, leaseUntil: null, updatedAt: timestamp, completedAt: timestamp };
        completedRun = { ...activeRun, status: "completed", finishedAt: timestamp, summary };
        tx.objectStore("tasks").put(completedTask);
        tx.objectStore("runs").put(completedRun);
        tx.objectStore("artifacts").add(artifact);
        tx.objectStore("trace").add(trace);

        // Delegated children always receive a distinct top-level Risk task.
        // Risk Auditor is not created as the child itself and cannot self-verify.
        if (typeof activeTask.parentTaskId === "string" && activeTask.parentTaskId) {
          const existingReview = (childRequest.result as Array<Record<string, unknown>>).find((item) =>
            item.taskId !== taskId &&
            item.missionId === activeTask.missionId &&
            item.agentId === "risk-auditor" &&
            item.taskType === "risk_review" &&
            item.input && typeof item.input === "object" &&
            (item.input as Record<string, unknown>).targetTaskId === taskId &&
            !["failed", "blocked", "cancelled"].includes(String(item.status))
          );
          if (!existingReview) {
            const reviewTaskId = makeId("tsk");
            const handoffMessageId = makeId("msg");
            const reviewObjective = "Independently verify delegated child task " + taskId + ": " + String(activeTask.objective ?? "").slice(0, 360);
            const reviewTask = {
              taskId: reviewTaskId,
              handoffMessageId,
              missionId: activeTask.missionId,
              parentTaskId: null,
              agentId: "risk-auditor",
              requestedByAgentId: "commander",
              taskType: "risk_review",
              objective: reviewObjective,
              status: "queued",
              priority: Math.min(5, Math.max(1, Number(activeTask.priority ?? 3))),
              input: {
                ...(activeTask.input && typeof activeTask.input === "object" &&
                  (activeTask.input as Record<string, unknown>).autoDispatch === true
                  ? { autoDispatch: true }
                  : {}),
                targetTaskId: taskId,
              },
              output: null,
              outputHash: null,
              verificationStatus: "pending",
              attempts: 0,
              leaseUntil: null,
              createdAt: timestamp,
              updatedAt: timestamp,
              completedAt: null,
            };
            tx.objectStore("tasks").add(reviewTask);
            tx.objectStore("messages").add({
              messageId: handoffMessageId,
              missionId: activeTask.missionId,
              senderAgentId: "commander",
              recipientAgentId: "risk-auditor",
              messageType: "task_request",
              payload: {
                taskId: reviewTaskId,
                targetTaskId: taskId,
                parentTaskId: activeTask.parentTaskId,
                handoffKind: "delegated_child_risk_review",
              },
              status: "pending",
              createdAt: timestamp,
              updatedAt: timestamp,
            });
            tx.objectStore("trace").add(makeTrace(
              "delegated_child_risk_review_queued",
              "Commander queued an independent Risk Auditor task for the completed delegated child.",
              "commander",
              String(activeTask.missionId),
              { childTaskId: taskId, riskReviewTaskId: reviewTaskId, parentTaskId: activeTask.parentTaskId },
            ));
          }
        }
      };
      childRequest.onerror = () => abort(childRequest.error ?? new Error("Delegated child task check failed."));
    });
    return { status: "completed", task: completedTask, run: completedRun, artifact };
  }

  async blockTaskForReview(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    const taskId = cleanText(input.taskId, "taskId", 120);
    const runId = cleanText(input.runId, "runId", 120);
    const reason = cleanText(input.reason, "review reason", 700);
    if (!SAFE_AGENT_IDS.has(agentId) || agentId === "commander") throw new Error("Only a specialist agent may request Commander review.");
    const [task, run] = await Promise.all([
      this.getOne<Record<string, unknown>>("tasks", taskId),
      this.getOne<Record<string, unknown>>("runs", runId),
    ]);
    if (!task || task.agentId !== agentId || task.status !== "running") throw new Error("Only the assigned specialist can block its active task for review.");
    if (!run || run.taskId !== taskId || run.agentId !== agentId || run.status !== "running") throw new Error("The active run was not found.");
    const timestamp = nowIso();
    const message = {
      messageId: makeId("msg"), missionId: task.missionId, senderAgentId: agentId, recipientAgentId: "commander",
      messageType: "review_request", payload: { taskId, runId, reason }, status: "pending", createdAt: timestamp, updatedAt: timestamp,
    };
    const updatedTask: Record<string, unknown> = { ...task, status: "blocked", leaseUntil: null, updatedAt: timestamp };
    const updatedRun = { ...run, status: "needs_review", finishedAt: timestamp, summary: reason };
    const trace = makeTrace("task_review_requested", reason, agentId, String(task.missionId), { taskId, runId, messageId: message.messageId, handoff: "commander_review" });
    await this.writeForActiveRun(agentId, taskId, runId, ["messages", "trace", "missions"], (tx) => {
      tx.objectStore("tasks").put(updatedTask);
      tx.objectStore("runs").put(updatedRun);
      tx.objectStore("messages").add(message);
      tx.objectStore("trace").add(trace);
      const tasksRequest = tx.objectStore("tasks").getAll();
      const runsRequest = tx.objectStore("runs").getAll();
      let taskRows: Array<Record<string, unknown>> = [];
      let runRows: Array<Record<string, unknown>> = [];
      let remaining = 2;
      const escalate = () => {
        remaining -= 1;
        if (remaining !== 0) return;
        const riskTargetTaskId = updatedTask.agentId === "risk-auditor"
          && updatedTask.input && typeof updatedTask.input === "object"
          && typeof (updatedTask.input as Record<string, unknown>).targetTaskId === "string"
          ? String((updatedTask.input as Record<string, unknown>).targetTaskId)
          : null;
        const escalationSource: Record<string, unknown> | undefined = updatedTask.parentTaskId
          ? updatedTask
          : riskTargetTaskId
            ? taskRows.find((item) => item.taskId === riskTargetTaskId)
            : undefined;
        if (escalationSource?.parentTaskId) {
          blockDelegationAncestors(tx, taskRows, runRows, escalationSource, agentId, reason, timestamp);
        }
      };
      tasksRequest.onsuccess = () => { taskRows = tasksRequest.result as Array<Record<string, unknown>>; escalate(); };
      runsRequest.onsuccess = () => { runRows = runsRequest.result as Array<Record<string, unknown>>; escalate(); };
    });
    return { status: "needs_review", task: updatedTask, run: updatedRun, message };
  }

  async failTask(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    const taskId = cleanText(input.taskId, "taskId", 120);
    const runId = cleanText(input.runId, "runId", 120);
    const reason = cleanText(input.reason, "failure reason", 700);
    const [task, run] = await Promise.all([
      this.getOne<Record<string, unknown>>("tasks", taskId),
      this.getOne<Record<string, unknown>>("runs", runId),
    ]);
    if (!task || task.agentId !== agentId || task.status !== "running") throw new Error("Only the assigned agent can fail its running task.");
    if (!run || run.taskId !== taskId || run.agentId !== agentId || run.status !== "running") throw new Error("The active run was not found.");
    const timestamp = nowIso();
    const updatedTask: Record<string, unknown> = { ...task, status: "failed", leaseUntil: null, updatedAt: timestamp };
    const updatedRun = { ...run, status: "failed", finishedAt: timestamp, summary: reason };
    const trace = makeTrace("task_failed", reason, agentId, String(task.missionId), { taskId, runId });
    await this.writeForActiveRun(agentId, taskId, runId, ["trace", "messages", "missions"], (tx) => {
      tx.objectStore("tasks").put(updatedTask);
      tx.objectStore("runs").put(updatedRun);
      tx.objectStore("trace").add(trace);
      const tasksRequest = tx.objectStore("tasks").getAll();
      const runsRequest = tx.objectStore("runs").getAll();
      let taskRows: Array<Record<string, unknown>> = [];
      let runRows: Array<Record<string, unknown>> = [];
      let remaining = 2;
      const escalate = () => {
        remaining -= 1;
        if (remaining !== 0) return;
        const riskTargetTaskId = updatedTask.agentId === "risk-auditor"
          && updatedTask.input && typeof updatedTask.input === "object"
          && typeof (updatedTask.input as Record<string, unknown>).targetTaskId === "string"
          ? String((updatedTask.input as Record<string, unknown>).targetTaskId)
          : null;
        const escalationSource = updatedTask.parentTaskId
          ? updatedTask
          : riskTargetTaskId
            ? taskRows.find((item) => item.taskId === riskTargetTaskId)
            : undefined;
        if (escalationSource?.parentTaskId) {
          blockDelegationAncestors(tx, taskRows, runRows, escalationSource, agentId, reason, timestamp);
        }
      };
      tasksRequest.onsuccess = () => { taskRows = tasksRequest.result as Array<Record<string, unknown>>; escalate(); };
      runsRequest.onsuccess = () => { runRows = runsRequest.result as Array<Record<string, unknown>>; escalate(); };
    });
    return { status: "failed", task: updatedTask, run: updatedRun };
  }

  async verifyTask(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const reviewerAgentId = cleanText(input.reviewerAgentId ?? "risk-auditor", "reviewerAgentId", 40);
    if (reviewerAgentId !== "risk-auditor") throw new Error("Only Risk Auditor may verify another agent's completed artifact.");
    const targetTaskId = cleanText(input.targetTaskId, "targetTaskId", 120);
    const reviewerTaskId = cleanText(input.reviewerTaskId, "reviewerTaskId", 120);
    const reviewerRunId = cleanText(input.reviewerRunId, "reviewerRunId", 120);
    const [targetTask, reviewerTask, reviewerRun] = await Promise.all([
      this.getOne<Record<string, unknown>>("tasks", targetTaskId),
      this.getOne<Record<string, unknown>>("tasks", reviewerTaskId),
      this.getOne<Record<string, unknown>>("runs", reviewerRunId),
    ]);
    if (!targetTask || targetTask.status !== "completed" || targetTask.agentId === "risk-auditor") throw new Error("Risk Auditor can verify only another agent's completed task.");
    if (!reviewerTask || reviewerTask.agentId !== "risk-auditor" || reviewerTask.status !== "running" ||
        reviewerTask.missionId !== targetTask.missionId) throw new Error("Risk Auditor must use its own active review task in the same mission.");
    if (!reviewerRun || reviewerRun.taskId !== reviewerTaskId || reviewerRun.agentId !== "risk-auditor" ||
        reviewerRun.status !== "running" || reviewerRun.missionId !== targetTask.missionId) {
      throw new Error("Risk Auditor verification requires its own active run in the target mission.");
    }
    const reviewerAgent = await this.getOne<Record<string, unknown>>("agents", reviewerAgentId);
    assertAgentTaskAuthorization(reviewerAgent, reviewerAgentId, String(reviewerTask.taskType),
      reviewerTask.input && typeof reviewerTask.input === "object" && !Array.isArray(reviewerTask.input) ? reviewerTask.input as Record<string, unknown> : {});
    const [allArtifacts, allRuns, allTasks, allVerifications, allToolInvocations, allModelInvocations] = await Promise.all([
      this.getAll<Record<string, unknown>>("artifacts"),
      this.getAll<Record<string, unknown>>("runs"),
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("verifications"),
      this.getAll<Record<string, unknown>>("toolInvocations"),
      this.getAll<Record<string, unknown>>("invocations"),
    ]);
    const targetRunCandidates = allRuns.filter((item) =>
      item.taskId === targetTaskId &&
      item.missionId === targetTask.missionId &&
      item.agentId === targetTask.agentId &&
      item.status === "completed" &&
      typeof targetTask.completedAt === "string" &&
      item.finishedAt === targetTask.completedAt
    );
    if (targetRunCandidates.length !== 1) {
      throw new Error("Risk Auditor requires exactly one completed target run bound to the target task's terminal timestamp.");
    }
    const targetRun = targetRunCandidates[0];
    const targetArtifacts = allArtifacts.filter((item) => item.taskId === targetTaskId && item.missionId === targetTask.missionId);
    if (targetArtifacts.length !== 1) {
      throw new Error("Risk Auditor requires exactly one persisted target artifact for the completed task.");
    }
    const artifact = targetArtifacts[0];
    const output = artifact && artifact.content && typeof artifact.content === "object" ? artifact.content as Record<string, unknown> : {};
    const targetRunId = cleanText(targetRun.runId, "targetRunId", 120);
    const targetArtifactId = cleanText(artifact.artifactId, "targetArtifactId", 120);
    const targetArtifactHash = cleanText(artifact.contentHash, "targetArtifactHash", 100);
    const evidenceIds = Array.isArray(output.evidenceFactIds) ? output.evidenceFactIds.filter((value): value is string => typeof value === "string") : [];
    const calculationIds = Array.isArray(output.calculationIds) ? output.calculationIds.filter((value): value is string => typeof value === "string") : [];
    const [evidence, calculations] = await Promise.all([
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("calculations"),
    ]);
    const missionEvidence = new Map(evidence.filter((item) => item.missionId === targetTask.missionId).map((item) => [String(item.factId), item]));
    const missionCalculations = new Map(calculations.filter((item) => item.missionId === targetTask.missionId).map((item) => [String(item.calcId), item]));
    const evidenceLinksExist = evidenceIds.every((id) => missionEvidence.has(id));
    const evidenceFresh = evidenceIds.every((id) => missionEvidence.get(id)?.freshness && (missionEvidence.get(id)?.freshness as Record<string, unknown>).status === "fresh");
    const calculationLinksExist = calculationIds.every((id) => missionCalculations.has(id));
    let calculationHashesMatch = calculationLinksExist;
    let independentRecalculationsPass = calculationLinksExist;
    const calcReviews: Array<Record<string, unknown>> = [];
    for (const calcId of calculationIds) {
      const item = missionCalculations.get(calcId);
      if (!item) { calculationHashesMatch = false; independentRecalculationsPass = false; continue; }
      const inputHash = await sha256Json(item.inputs);
      const resultHash = await sha256Json(item.result);
      const expected = recalculateStoredCalculation(String(item.operation), item.inputs as Record<string, unknown>);
      const hashMatches = inputHash === item.inputHash && resultHash === item.resultHash;
      const formulaMatches = Boolean(expected) && Object.entries(expected ?? {}).every(([key, value]) =>
        typeof value === "number" ? nearNumber((item.result as Record<string, unknown>)?.[key], value) :
          JSON.stringify((item.result as Record<string, unknown>)?.[key]) === JSON.stringify(value)
      );
      calculationHashesMatch = calculationHashesMatch && hashMatches;
      independentRecalculationsPass = independentRecalculationsPass && formulaMatches;
      calcReviews.push({ calcId, hashMatches, formulaMatches });
    }
    let sourceCandidateLineagePass = true;
    const targetInput = targetTask.input && typeof targetTask.input === "object" && !Array.isArray(targetTask.input)
      ? targetTask.input as Record<string, unknown> : {};
    const bindingPresent = targetInput.sourceBinding !== undefined;
    const binding = targetInput.sourceBinding && typeof targetInput.sourceBinding === "object" && !Array.isArray(targetInput.sourceBinding)
      ? targetInput.sourceBinding as Record<string, unknown> : null;
    const toolOutput = output.toolOutput && typeof output.toolOutput === "object" && !Array.isArray(output.toolOutput)
      ? output.toolOutput as Record<string, unknown> : {};
    const candidateReview = toolOutput.quantSourceCandidateReview
      && typeof toolOutput.quantSourceCandidateReview === "object" && !Array.isArray(toolOutput.quantSourceCandidateReview)
      ? toolOutput.quantSourceCandidateReview as Record<string, unknown> : null;
    if (bindingPresent || candidateReview) {
      sourceCandidateLineagePass = false;
      if (targetTask.agentId === "quant-strategist" && binding && candidateReview
        && typeof binding.sourceTaskId === "string"
        && typeof binding.candidateId === "string"
        && typeof binding.sourceFactId === "string") {
        const currentProjection = await this.listQuantSourceCandidates(String(targetTask.missionId), binding.sourceTaskId);
        const currentCandidates = Array.isArray(currentProjection.candidates)
          ? currentProjection.candidates as Array<Record<string, unknown>> : [];
        const currentMatches = currentCandidates.filter((item) =>
          item.candidateId === binding.candidateId
            && item.sourceTaskId === binding.sourceTaskId
            && item.sourceFactId === binding.sourceFactId);
        const linkedCalculations = calculationIds.map((id) => missionCalculations.get(id)).filter(Boolean);
        const calculation = linkedCalculations.length === 1 ? linkedCalculations[0] : null;
        const requestedCalculation = targetInput.calculation && typeof targetInput.calculation === "object" && !Array.isArray(targetInput.calculation)
          ? targetInput.calculation as Record<string, unknown> : {};
        sourceCandidateLineagePass = currentMatches.length === 1
          && linkedCalculations.length === 1
          && validateBrowserQuantSourceCandidateLineage({
            binding,
            candidateReview,
            expectedCandidate: currentMatches[0],
            calculation: calculation ?? {},
            evidenceFactIds: evidenceIds,
            requestedCalculation,
          });
      }
    }
    const targetRunBound = targetRun.taskId === targetTaskId &&
      targetRun.missionId === targetTask.missionId &&
      targetRun.agentId === targetTask.agentId &&
      targetRun.status === "completed" &&
      targetRun.finishedAt === targetTask.completedAt;
    const targetArtifactRunBound = artifact.createdAt === targetTask.completedAt;
    const targetTaskInput = targetTask.input && typeof targetTask.input === "object" && !Array.isArray(targetTask.input)
      ? targetTask.input as Record<string, unknown> : {};
    const isQuantStandardBenchmarkTask = targetTask.agentId === "quant-strategist"
      && targetTask.taskType === BROWSER_QUANT_STANDARD_SUITE.taskType
      && targetTaskInput.taskPurpose === "model_task_benchmark"
      && targetTask.complexity === "standard"
      && targetTaskInput.benchmarkSuiteId === BROWSER_QUANT_STANDARD_SUITE.suiteId;
    const isQuantComplexBenchmarkTask = targetTask.agentId === "quant-strategist"
      && targetTask.taskType === BROWSER_QUANT_COMPLEX_SUITE.taskType
      && targetTaskInput.taskPurpose === "model_task_benchmark"
      && targetTask.complexity === "complex"
      && targetTaskInput.benchmarkSuiteId === BROWSER_QUANT_COMPLEX_SUITE.suiteId;
    const isQuantBenchmarkTask = isQuantStandardBenchmarkTask || isQuantComplexBenchmarkTask;
    const quantBenchmarkSuite = isQuantComplexBenchmarkTask
      ? BROWSER_QUANT_COMPLEX_SUITE : BROWSER_QUANT_STANDARD_SUITE;
    const quantBenchmarkTaskProfilePass = !isQuantBenchmarkTask || (
      targetTask.complexity === quantBenchmarkSuite.complexity
      && targetTaskInput.benchmarkSuiteId === quantBenchmarkSuite.suiteId
      && targetTaskInput.benchmarkSuiteVersion === quantBenchmarkSuite.version
      && targetTaskInput.workUnitType === quantBenchmarkSuite.workUnitType
      && targetTaskInput.taskProfileId === quantBenchmarkSuite.taskProfileId
      && (isQuantComplexBenchmarkTask ? targetTaskInput.complexity === "complex" : true)
      && targetTaskInput.syntheticDataOnly === true
      && targetTaskInput.toolExecutionPerformed === false
      && targetTaskInput.liveSourcesRetrieved === false
      && targetTaskInput.modelName === output.modelName
      && targetTaskInput.modelDigest === output.modelDigest
      && (!isQuantComplexBenchmarkTask || output.artifactType === BROWSER_QUANT_COMPLEX_SUITE.artifactType)
    );
    const quantBenchmarkArtifactReview = isQuantComplexBenchmarkTask
      ? reviewQuantComplexBenchmarkArtifact(output)
      : isQuantStandardBenchmarkTask ? reviewQuantStandardBenchmarkArtifact(output) : null;
    const quantBenchmarkModel = isQuantBenchmarkTask
      ? await this.getOne<Record<string, unknown>>("models", String(output.modelName ?? ""))
      : null;
    const quantBenchmarkModelIdentityPass = !isQuantBenchmarkTask || Boolean(
      quantBenchmarkModel?.installed === true
      && quantBenchmarkModel?.benchmarkEligible === true
      && quantBenchmarkModel?.modelName === output.modelName
      && quantBenchmarkModel?.digest === output.modelDigest
      && /^sha256:[a-f0-9]{64}$/i.test(String(output.modelDigest ?? ""))
      && output.providerId === "browser-webgpu"
      && output.providerKind === "browser_webllm"
    );
    const quantBenchmarkModelInvocations = isQuantBenchmarkTask
      ? allModelInvocations.filter((item) => item.taskId === targetTaskId)
      : [];
    const requiredQuantCaseIds = quantBenchmarkSuite.cases.map((item) => item.caseId);
    const quantBenchmarkInvocationSteps = quantBenchmarkModelInvocations.map((item) => item.stepId);
    const quantBenchmarkCaseResults = Array.isArray(output.caseResults)
      ? output.caseResults.filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === "object" && !Array.isArray(item)))
      : [];
    const quantBenchmarkInvocationIds = Array.isArray(output.invocationIds)
      ? output.invocationIds.filter((item): item is string => typeof item === "string")
      : [];
    const quantBenchmarkInvocationLineagePass = !isQuantBenchmarkTask || (
      quantBenchmarkModelInvocations.length === requiredQuantCaseIds.length
      && new Set(quantBenchmarkInvocationSteps).size === requiredQuantCaseIds.length
      && requiredQuantCaseIds.every((caseId) => quantBenchmarkInvocationSteps.includes(caseId))
      && Array.isArray(output.caseResults)
      && output.caseResults.length === requiredQuantCaseIds.length
      && quantBenchmarkCaseResults.length === requiredQuantCaseIds.length
      && Array.isArray(output.invocationIds)
      && output.invocationIds.length === requiredQuantCaseIds.length
      && quantBenchmarkInvocationIds.length === requiredQuantCaseIds.length
      && new Set(quantBenchmarkInvocationIds).size === requiredQuantCaseIds.length
      && requiredQuantCaseIds.every((caseId) => {
        const invocation = quantBenchmarkModelInvocations.find((item) => item.stepId === caseId);
        const caseResult = quantBenchmarkCaseResults.find((item) => item.caseId === caseId);
        return Boolean(invocation && caseResult
          && typeof invocation.runId === "string"
          && quantBenchmarkInvocationIds.includes(String(invocation.runId))
          && caseResult.invocationId === invocation.runId
          && caseResult.promptHash === invocation.promptHash
          && caseResult.outputHash === invocation.outputHash);
      })
      && quantBenchmarkModelInvocations.every((item) =>
        item.agentId === "quant-strategist"
        && item.missionId === targetTask.missionId
        && item.taskRunId === targetRunId
        && item.status === "succeeded"
        && item.modelId === output.modelName
        && item.providerId === "browser-webgpu"
        && item.providerKind === "browser_webllm"
        && item.executionLocation === "browser"
        && /^sha256:[a-f0-9]{64}$/i.test(String(item.promptHash ?? ""))
        && /^sha256:[a-f0-9]{64}$/i.test(String(item.outputHash ?? ""))
        && typeof item.createdAt === "string"
        && Date.parse(String(item.createdAt)) >= Date.parse(String(targetRun.startedAt ?? ""))
        && Date.parse(String(item.createdAt)) <= Date.parse(String(targetRun.finishedAt ?? ""))
      )
    );
    const quantBenchmarkArtifactReplayPass = !isQuantBenchmarkTask
      || (quantBenchmarkArtifactReview?.passed === true
        && quantBenchmarkArtifactReview?.modelPassed === true);
    const artifactHashMatchesTask = Boolean(
      targetRunBound &&
      targetArtifactRunBound &&
      artifact.artifactId === targetArtifactId &&
      artifact.contentHash === targetTask.outputHash &&
      artifact.contentHash === await sha256Json(artifact.content) &&
      await sha256Json(targetTask.output) === targetTask.outputHash
    );
    const newsIntegrity = await verifyDataScoutNewsIntegrity({
      targetTask,
      targetRun: targetRun ?? {},
      artifact: artifact ?? {},
      evidence: evidence.filter((item) => item.missionId === targetTask.missionId),
      allTasks: allTasks.filter((item) => item.missionId === targetTask.missionId),
      allArtifacts: allArtifacts.filter((item) => item.missionId === targetTask.missionId),
      allRuns: allRuns.filter((item) => item.missionId === targetTask.missionId),
      allVerifications: allVerifications.filter((item) => item.missionId === targetTask.missionId),
      allToolInvocations: allToolInvocations.filter((item) => item.missionId === targetTask.missionId),
    });
    const newsEvidenceContentHashesMatch = newsIntegrity.newsEvidenceContentHashesMatch === true;
    const newsEvidenceOwnershipPass = newsIntegrity.newsEvidenceOwnershipPass === true;
    const newsSearchCaptureBoundaryPass = newsIntegrity.newsSearchCaptureBoundaryPass === true;
    const dataScoutNewsIntegrityPass = newsIntegrity.dataScoutNewsIntegrityPass === true;
    const uxVerifiedDataScoutLineagePass = newsIntegrity.uxVerifiedDataScoutLineagePass === true;
    const quantBenchmarkReceiptPrerequisitesPass = quantBenchmarkTaskProfilePass
      && quantBenchmarkModelIdentityPass
      && quantBenchmarkInvocationLineagePass
      && quantBenchmarkArtifactReplayPass;
    const outputRequirementsPass =
      (targetTask.taskType !== "finance_research" || evidenceIds.length > 0) &&
      (targetTask.taskType !== "news_research" || evidenceIds.length > 0) &&
      (targetTask.taskType !== "finance_calculation"
        || (isQuantBenchmarkTask ? quantBenchmarkReceiptPrerequisitesPass : calculationIds.length > 0));
    const checks = {
      taskCompleted: targetTask.status === "completed",
      targetRunBound,
      targetArtifactRunBound,
      artifactExists: Boolean(artifact),
      artifactHashMatchesTask,
      evidenceLinksExist,
      evidenceFresh,
      newsEvidenceContentHashesMatch,
      newsEvidenceOwnershipPass,
      newsSearchCaptureBoundaryPass,
      dataScoutNewsIntegrityPass,
      uxVerifiedDataScoutLineagePass,
      calculationLinksExist,
      calculationHashesMatch,
      independentRecalculationsPass,
      sourceCandidateLineagePass,
      quantBenchmarkTaskProfilePass,
      quantBenchmarkArtifactReplayPass,
      quantBenchmarkModelIdentityPass,
      quantBenchmarkInvocationLineagePass,
      outputRequirementsPass,
    };
    const passed = Object.values(checks).every(Boolean);
    const critical = !artifactHashMatchesTask || !evidenceLinksExist || !calculationLinksExist
      || !calculationHashesMatch || !independentRecalculationsPass || !sourceCandidateLineagePass
      || !newsEvidenceContentHashesMatch || !newsEvidenceOwnershipPass
      || !newsSearchCaptureBoundaryPass || !dataScoutNewsIntegrityPass
      || !uxVerifiedDataScoutLineagePass || !quantBenchmarkReceiptPrerequisitesPass || !outputRequirementsPass;
    const timestamp = nowIso();
    const reviewerInvocationId = makeId("inv");
    const reviewerToolId = "evidence-validator";
    const invocationArgs = {
      targetTaskId, targetRunId, targetArtifactId, targetArtifactHash,
      reviewerTaskId, reviewerRunId, reviewerAgentId, toolId: reviewerToolId,
    };
    const reviewerInputHash = await sha256Json(invocationArgs);
    const verificationId = makeId("ver");
    const verification = {
      verificationId, missionId: targetTask.missionId, taskId: targetTaskId,
      targetRunId, targetArtifactId, targetArtifactHash,
      reviewerAgentId, reviewerTaskId, reviewerRunId,
      reviewerToolId, reviewerInvocationId, reviewerInputHash, reviewerOutputHash: "",
      ...(isQuantBenchmarkTask ? {
        sourceRuntime: "browser-agent-os",
        reviewScope: TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
      } : {}),
      passed, critical, checks, calculationReviews: calcReviews,
      newsEvidenceDiagnostics: Array.isArray(newsIntegrity.newsEvidenceDiagnostics)
        ? newsIntegrity.newsEvidenceDiagnostics : [],
      ...(newsIntegrity.uxVerifiedDataScoutLineageDiagnostics
        && typeof newsIntegrity.uxVerifiedDataScoutLineageDiagnostics === "object"
        ? { uxVerifiedDataScoutLineageDiagnostics: newsIntegrity.uxVerifiedDataScoutLineageDiagnostics }
        : {}),
      reason: cleanText(input.reason ?? (passed ? "Integrity checks passed. Factual truth and forecast quality remain separate review questions." : "One or more independent integrity checks failed."), "verification reason", 700),
      createdAt: timestamp,
    };
    const updatedTask: Record<string, unknown> = { ...targetTask, verificationStatus: passed ? "passed" : "failed", updatedAt: timestamp };
    const veto = !passed && critical ? {
      vetoId: makeId("veto"), missionId: targetTask.missionId, taskId: targetTaskId,
      issuedByAgentId: reviewerAgentId, reason: verification.reason, critical: true, status: "open", createdAt: timestamp,
    } : null;
    const reviewerUpdatedTask: Record<string, unknown> = { ...reviewerTask, status: "completed", leaseUntil: null, completedAt: timestamp, updatedAt: timestamp };
    const reviewerUpdatedRun = { ...reviewerRun, status: "completed", finishedAt: timestamp, summary: "Risk Auditor completed independent verification of task " + targetTaskId + "." };
    const reviewerOutput = {
      summary: verification.reason, verificationId, targetTaskId, targetRunId,
      targetArtifactId, targetArtifactHash, reviewerTaskId, reviewerRunId,
      reviewerAgentId, reviewerInvocationId, reviewerToolId,
      passed, critical, checks, vetoId: veto?.vetoId ?? null,
      newsEvidenceDiagnostics: Array.isArray(newsIntegrity.newsEvidenceDiagnostics)
        ? newsIntegrity.newsEvidenceDiagnostics : [],
      ...(newsIntegrity.uxVerifiedDataScoutLineageDiagnostics
        && typeof newsIntegrity.uxVerifiedDataScoutLineageDiagnostics === "object"
        ? { uxVerifiedDataScoutLineageDiagnostics: newsIntegrity.uxVerifiedDataScoutLineageDiagnostics }
        : {}),
      evidenceFactIds: evidenceIds, calculationIds,
    };
    const reviewerOutputHash = await sha256Json(reviewerOutput);
    verification.reviewerOutputHash = reviewerOutputHash;
    if (isQuantBenchmarkTask) {
      const receiptQualification = await reviewTaskBenchmarkReceipt({
        suiteId: output.suiteId,
        suiteVersion: output.suiteVersion,
        benchmarkTaskId: targetTaskId,
        benchmarkRunId: targetRunId,
        recordedAt: artifact.createdAt,
        artifact: output,
        riskReview: {
          verificationId,
          sourceRuntime: "browser-agent-os",
          reviewerAgentId: "risk-auditor",
          reviewScope: TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
          status: passed ? "passed" : "failed",
          passed,
          reviewerTaskId,
          reviewerRunId,
          reviewerInvocationId,
          reviewerOutputHash,
          targetTaskId,
          targetRunId,
          targetArtifactHash,
          checksPassed: Object.values(checks).filter((value) => value === true).length,
          checksTotal: Object.keys(checks).length,
          reviewedAt: timestamp,
        },
      }, {
        sourceRuntime: "browser-agent-os",
        agentId: "quant-strategist",
        taskType: quantBenchmarkSuite.taskType,
        capabilityId: null,
        workUnitType: quantBenchmarkSuite.workUnitType,
        taskProfileId: quantBenchmarkSuite.taskProfileId,
        complexity: quantBenchmarkSuite.complexity,
        providerId: "browser-webgpu",
        providerKind: "browser_webllm",
        modelName: String(output.modelName ?? ""),
        modelDigest: String(output.modelDigest ?? ""),
      }, { now: timestamp });
      Object.assign(verification, { taskBenchmarkReceiptQualification: receiptQualification });
    }
    const reviewerArtifact = {
      artifactId: makeId("art"), missionId: targetTask.missionId, taskId: reviewerTaskId,
      artifactType: "risk_verification_result", content: reviewerOutput,
      contentHash: reviewerOutputHash, outputHash: reviewerOutputHash,
      summary: reviewerUpdatedRun.summary, agentId: "risk-auditor", agentName: "Risk Auditor", createdAt: timestamp,
    };
    reviewerUpdatedTask.output = reviewerOutput;
    reviewerUpdatedTask.outputHash = reviewerOutputHash;
    // Bind the terminal event to the same timestamp as the reviewer task and run.
    // Receipt projection uses a strict run window, so a second clock read here
    // could otherwise place the proof just after the run's recorded completion.
    const verifyTrace = {
      ...makeTrace(passed ? "risk_verification_passed" : "risk_verification_failed", verification.reason, reviewerAgentId, String(targetTask.missionId), { verificationId: verification.verificationId, targetTaskId, reviewerTaskId, reviewerRunId, critical, checks }),
      createdAt: timestamp,
    };
    const invocation = {
      invocationId: reviewerInvocationId, runId: reviewerRunId, taskId: reviewerTaskId,
      missionId: targetTask.missionId, agentId: reviewerAgentId, toolId: reviewerToolId, status: "succeeded",
      inputHash: reviewerInputHash, outputHash: reviewerOutputHash,
      summary: "Risk Auditor independently verified task " + targetTaskId + (passed ? ": passed." : ": failed integrity review."),
      durationMs: null, createdAt: timestamp,
    };
    await this.writeForActiveRun("risk-auditor", reviewerTaskId, reviewerRunId, ["artifacts", "verifications", "riskVetoes", "toolInvocations", "trace", "messages", "missions"], (tx) => {
      tx.objectStore("tasks").put(updatedTask);
      tx.objectStore("tasks").put(reviewerUpdatedTask);
      tx.objectStore("runs").put(reviewerUpdatedRun);
      tx.objectStore("artifacts").add(reviewerArtifact);
      tx.objectStore("verifications").add(verification);
      if (veto) tx.objectStore("riskVetoes").add(veto);
      tx.objectStore("toolInvocations").add(invocation);
      tx.objectStore("trace").add(verifyTrace);

      const tasksRequest = tx.objectStore("tasks").getAll();
      const runsRequest = tx.objectStore("runs").getAll();
      const vetoesRequest = tx.objectStore("riskVetoes").getAll();
      let taskRows: Array<Record<string, unknown>> = [];
      let runRows: Array<Record<string, unknown>> = [];
      let vetoRows: Array<Record<string, unknown>> = [];
      let remaining = 3;
      const settleDelegation = () => {
        remaining -= 1;
        if (remaining !== 0) return;
        if (!passed && updatedTask.parentTaskId) {
          blockDelegationAncestors(tx, taskRows, runRows, updatedTask, reviewerAgentId, verification.reason, timestamp);
          return;
        }
        if (!passed || typeof updatedTask.parentTaskId !== "string" || !updatedTask.parentTaskId) return;
        const parent = taskRows.find((item) => item.taskId === updatedTask.parentTaskId);
        if (!parent || parent.status !== "waiting_children") return;
        const siblings = taskRows.filter((item) => item.parentTaskId === parent.taskId && item.missionId === parent.missionId);
        if (!siblings.length || !siblings.every((child) => child.status === "completed" && child.verificationStatus === "passed")) return;
        const openCriticalVeto = vetoRows.some((item) => item.missionId === parent.missionId && item.critical === true && item.status === "open");
        const otherBlockedTasks = taskRows.some((item) =>
          item.missionId === parent.missionId &&
          item.taskId !== targetTaskId &&
          ["blocked", "failed"].includes(String(item.status))
        );
        if (openCriticalVeto || otherBlockedTasks) return;
        const queuedParent = { ...parent, status: "queued", leaseUntil: null, updatedAt: timestamp };
        tx.objectStore("tasks").put(queuedParent);
        tx.objectStore("trace").add(makeTrace(
          "delegated_parent_requeued",
          "All delegated child tasks passed Risk verification and no open critical mission veto remains; parent returned to the queue for checkpoint-based resumption.",
          reviewerAgentId, String(parent.missionId),
          { parentTaskId: parent.taskId, childTaskId: targetTaskId, childCount: siblings.length },
        ));
        const missionRequest = tx.objectStore("missions").get(String(parent.missionId));
        missionRequest.onsuccess = () => {
          const mission = missionRequest.result as Record<string, unknown> | undefined;
          if (mission && mission.status === "blocked") {
            tx.objectStore("missions").put({ ...mission, status: "running", updatedAt: timestamp });
          } else if (mission) {
            tx.objectStore("missions").put({ ...mission, updatedAt: timestamp });
          }
        };
      };
      tasksRequest.onsuccess = () => { taskRows = tasksRequest.result as Array<Record<string, unknown>>; settleDelegation(); };
      runsRequest.onsuccess = () => { runRows = runsRequest.result as Array<Record<string, unknown>>; settleDelegation(); };
      vetoesRequest.onsuccess = () => { vetoRows = vetoesRequest.result as Array<Record<string, unknown>>; settleDelegation(); };
    });
    return { ...verification, veto };
  }

  /**
   * Project owner-review candidates from one exact, current Data Scout source task.
   * Risk verification here checks task/artifact/evidence integrity only; the claim remains unverified.
   */
  async listEvidenceClaimCandidates(missionIdInput: string, sourceTaskIdInput?: string | null): Promise<Record<string, unknown>> {
    const missionId = cleanText(missionIdInput, "missionId", 100);
    const projection = await this.listQuantSourceCandidates(missionId, sourceTaskIdInput);
    const sourceTaskId = typeof projection.sourceTaskId === "string" ? projection.sourceTaskId : null;
    const riskVerificationId = typeof projection.riskVerificationId === "string" ? projection.riskVerificationId : null;
    if (!sourceTaskId || !riskVerificationId
      || !["risk_passed_unverified_candidates_available", "no_unambiguous_numeric_claim_candidates"].includes(String(projection.readiness))) {
      return { missionId, sourceTaskId, candidates: [], readiness: projection.readiness ?? "risk_review_unavailable" };
    }

    const [tasks, artifacts, evidence, verifications] = await Promise.all([
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("artifacts"),
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("verifications"),
    ]);
    const sourceTask = tasks.find((item) => item.taskId === sourceTaskId && item.missionId === missionId);
    const sourceArtifacts = artifacts.filter((item) => item.taskId === sourceTaskId && item.missionId === missionId);
    const receiptMatches = verifications.filter((item) => item.verificationId === riskVerificationId
      && item.missionId === missionId && item.taskId === sourceTaskId
      && item.reviewerAgentId === "risk-auditor" && item.passed === true && item.critical === false);
    if (!sourceTask || sourceTask.agentId !== "data-scout" || sourceTask.taskType !== "finance_research"
      || sourceTask.status !== "completed" || sourceTask.verificationStatus !== "passed"
      || sourceArtifacts.length !== 1 || receiptMatches.length !== 1
      || sourceArtifacts[0].contentHash !== sourceTask.outputHash
      || sourceArtifacts[0].createdAt !== sourceTask.completedAt) {
      return { missionId, sourceTaskId, candidates: [], readiness: "source_review_lineage_invalid" };
    }
    const sourceArtifact = sourceArtifacts[0];
    if (await sha256Json(sourceArtifact.content) !== sourceArtifact.contentHash) {
      return { missionId, sourceTaskId, candidates: [], readiness: "source_artifact_hash_mismatch" };
    }
    const sourceOutput = sourceArtifact.content && typeof sourceArtifact.content === "object"
      ? sourceArtifact.content as Record<string, unknown> : {};
    const sourceToolOutput = sourceOutput.toolOutput && typeof sourceOutput.toolOutput === "object" && !Array.isArray(sourceOutput.toolOutput)
      ? sourceOutput.toolOutput as Record<string, unknown> : {};
    if (sourceToolOutput.retrievalMode !== "user_supplied_local_import") {
      return { missionId, sourceTaskId, candidates: [], readiness: "source_retrieval_mode_not_candidate_eligible" };
    }
    const factIds = Array.isArray(sourceOutput.evidenceFactIds)
      ? sourceOutput.evidenceFactIds.filter((value): value is string => typeof value === "string") : [];
    const sourceFacts = evidence.filter((item) => item.missionId === missionId
      && item.taskId === sourceTaskId && item.agentId === "data-scout"
      && factIds.includes(String(item.factId)));
    const receipt = receiptMatches[0];
    const reviewerArtifacts = artifacts.filter((item) => item.missionId === missionId && item.taskId === receipt.reviewerTaskId);
    if (reviewerArtifacts.length !== 1 || reviewerArtifacts[0].contentHash !== receipt.reviewerOutputHash
      || reviewerArtifacts[0].createdAt !== (tasks.find((item) => item.taskId === receipt.reviewerTaskId)?.completedAt ?? null)) {
      return { missionId, sourceTaskId, candidates: [], readiness: "risk_reviewer_artifact_lineage_invalid" };
    }

    const candidates: Array<Record<string, unknown>> = [];
    for (const fact of sourceFacts) {
      const expectedFactHash = await sha256Json({
        sourceName: fact.sourceName,
        publicationDate: fact.publicationDate,
        eventDate: fact.eventDate,
        claim: fact.claim,
        sourceLocation: fact.sourceLocation,
        retrievedAtUtc: fact.retrievedAtUtc,
        content: fact.content,
      });
      if (fact.contentSha256 !== expectedFactHash
        || !fact.freshness || (fact.freshness as Record<string, unknown>).status !== "fresh"
        || typeof fact.claim !== "string" || !fact.claim.trim()
        || typeof fact.sourceLocation !== "string") continue;
      const candidateSnapshot = {
        missionId,
        sourceTaskId,
        sourceFactId: String(fact.factId),
        claimText: String(fact.claim).slice(0, 500),
        sourceName: typeof fact.sourceName === "string" ? fact.sourceName.slice(0, 160) : null,
        publicationDate: typeof fact.publicationDate === "string" ? fact.publicationDate.slice(0, 80) : null,
        eventDate: typeof fact.eventDate === "string" ? fact.eventDate.slice(0, 80) : null,
        sourceUrl: String(fact.sourceLocation).slice(0, 2048),
        retrievedAtUtc: typeof fact.retrievedAtUtc === "string" ? fact.retrievedAtUtc : null,
        sourceFactHash: String(fact.contentSha256),
      };
      const candidateHash = await sha256Json(candidateSnapshot);
      candidates.push({
        ...candidateSnapshot,
        candidateId: "browser_claim_" + candidateHash.slice("sha256:".length, "sha256:".length + 20),
        candidateHash,
        sourceArtifactId: String(sourceArtifact.artifactId),
        sourceArtifactHash: String(sourceArtifact.contentHash),
        sourceTaskCompletedAt: sourceTask.completedAt,
        verificationId: String(receipt.verificationId),
        targetRunId: String(receipt.targetRunId),
        reviewerTaskId: String(receipt.reviewerTaskId),
        reviewerRunId: String(receipt.reviewerRunId),
        reviewerInvocationId: String(receipt.reviewerInvocationId),
        reviewerToolId: String(receipt.reviewerToolId),
        reviewerOutputHash: String(receipt.reviewerOutputHash),
        reviewerArtifactId: String(reviewerArtifacts[0].artifactId),
        reviewerArtifactHash: String(reviewerArtifacts[0].contentHash),
        reviewStatus: "risk_passed_integrity_only",
        claimTruthStatus: "not_assessed",
        sourceIndependenceStatus: "not_assessed",
      });
    }
    return {
      missionId,
      sourceTaskId,
      riskVerificationId,
      candidates: candidates.slice(0, 6),
      readiness: candidates.length ? "risk_passed_unverified_claims_available" : "no_reviewable_source_claims",
      claimTruthStatus: "not_assessed",
      sourceIndependenceStatus: "not_assessed",
      reviewAuthority: "browser_local_owner_action",
    };
  }

  async listEvidenceClaimDispositions(input: { missionId?: string | null; sourceTaskId?: string | null; candidateId?: string | null; limit?: number } = {}): Promise<Array<Record<string, unknown>>> {
    const all = await this.getAll<Record<string, unknown>>("claimDispositions");
    return all.filter((item) =>
      (!input.missionId || item.missionId === input.missionId)
      && (!input.sourceTaskId || item.sourceTaskId === input.sourceTaskId)
      && (!input.candidateId || item.candidateId === input.candidateId)
    ).sort((left, right) =>
      Number(left.revision ?? 0) - Number(right.revision ?? 0)
      || String(left.createdAt ?? "").localeCompare(String(right.createdAt ?? ""))
    ).slice(-Math.max(1, Math.min(250, Number(input.limit ?? 100) || 100)));
  }

  async recordEvidenceClaimDisposition(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const allowedKeys = new Set([
      "missionId", "sourceTaskId", "candidateId", "disposition", "rationale",
      "requestId", "expectedPreviousDispositionId",
    ]);
    if (!input || typeof input !== "object" || Array.isArray(input)
      || Object.keys(input).some((key) => !allowedKeys.has(key))) {
      throw new Error("Only the mission, source task, candidate, disposition, rationale, request ID and expected previous decision may be submitted.");
    }
    if (!Object.prototype.hasOwnProperty.call(input, "expectedPreviousDispositionId")) {
      throw new Error("expectedPreviousDispositionId is required; use null for the first owner disposition.");
    }
    const missionId = cleanText(input.missionId, "missionId", 100);
    const sourceTaskId = cleanText(input.sourceTaskId, "sourceTaskId", 120);
    const candidateId = cleanText(input.candidateId, "candidateId", 80);
    if (!/^browser_claim_[a-f0-9]{20}$/.test(candidateId)) throw new Error("candidateId must identify a canonical Browser Agent OS source claim.");
    const disposition = cleanText(input.disposition, "disposition", 40);
    if (!["supported_after_review", "rejected_after_review", "more_evidence_required"].includes(disposition)) {
      throw new Error("The owner disposition is not supported.");
    }
    const rationale = cleanText(input.rationale, "rationale", 1_500);
    if (rationale.length < 20) throw new Error("A human review rationale must contain at least 20 characters.");
    const requestId = cleanText(input.requestId, "requestId", 120);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{15,119}$/.test(requestId)) {
      throw new Error("requestId must be a client-generated idempotency key of 16 to 120 safe characters.");
    }
    const expectedPreviousDispositionId = input.expectedPreviousDispositionId === null
      ? null : cleanText(input.expectedPreviousDispositionId, "expectedPreviousDispositionId", 120);
    const projection = await this.listEvidenceClaimCandidates(missionId, sourceTaskId);
    const matches = (Array.isArray(projection.candidates) ? projection.candidates as Array<Record<string, unknown>> : [])
      .filter((item) => item.candidateId === candidateId && item.sourceTaskId === sourceTaskId);
    if (matches.length !== 1) throw new Error("The exact source claim is no longer eligible for owner review. Refresh the mission before deciding.");
    const candidate = matches[0];

    const transaction = this.db().transaction(["claimDispositions", "trace"], "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore("claimDispositions");
    const getAllRequest = store.getAll();
    let output: Record<string, unknown> | null = null;
    let failure: Error | null = null;
    getAllRequest.onsuccess = () => {
      try {
        const rows = getAllRequest.result as Array<Record<string, unknown>>;
        const existing = rows.find((item) => item.requestId === requestId);
        if (existing) {
          const sameRequest = existing.missionId === missionId
            && existing.sourceTaskId === sourceTaskId
            && existing.candidateId === candidateId
            && existing.disposition === disposition
            && existing.rationale === rationale
            && existing.expectedPreviousDispositionId === expectedPreviousDispositionId;
          if (!sameRequest) throw new Error("requestId was already used for a different owner disposition.");
          output = { ...existing, replayed: true };
          return;
        }
        const history = rows.filter((item) => item.missionId === missionId
          && item.sourceTaskId === sourceTaskId && item.candidateId === candidateId);
        const latest = history.reduce<Record<string, unknown> | null>((current, item) =>
          !current || Number(item.revision ?? 0) > Number(current.revision ?? 0) ? item : current, null);
        const latestId = typeof latest?.dispositionId === "string" ? latest.dispositionId : null;
        if (latestId !== expectedPreviousDispositionId) {
          throw new Error("The expected previous owner disposition does not match the latest saved decision. Reload the review history before revising it.");
        }
        const timestamp = nowIso();
        const record = {
          dispositionId: makeId("claim-disposition"),
          missionId,
          sourceTaskId,
          candidateId,
          candidateSnapshot: candidate,
          candidateHash: candidate.candidateHash,
          sourceArtifactId: candidate.sourceArtifactId,
          sourceArtifactHash: candidate.sourceArtifactHash,
          sourceFactId: candidate.sourceFactId,
          sourceFactHash: candidate.sourceFactHash,
          verificationId: candidate.verificationId,
          targetRunId: candidate.targetRunId,
          reviewerTaskId: candidate.reviewerTaskId,
          reviewerRunId: candidate.reviewerRunId,
          reviewerInvocationId: candidate.reviewerInvocationId,
          reviewerToolId: candidate.reviewerToolId,
          reviewerOutputHash: candidate.reviewerOutputHash,
          reviewerArtifactId: candidate.reviewerArtifactId,
          reviewerArtifactHash: candidate.reviewerArtifactHash,
          disposition,
          rationale,
          reviewerType: "local_browser_owner",
          reviewAuthority: "browser_local_owner_action",
          claimTruthStatus: "not_assessed",
          sourceIndependenceStatus: "not_assessed",
          automatedVerification: "not_performed",
          quantitativeApproval: "not_approved",
          requestId,
          expectedPreviousDispositionId,
          supersedesDispositionId: latestId,
          revision: Number(latest?.revision ?? 0) + 1,
          createdAt: timestamp,
        };
        store.add(record);
        transaction.objectStore("trace").add(makeTrace(
          "evidence.claim_disposition_recorded",
          "A local browser owner recorded an append-only disposition for one Risk-reviewed source claim. Claim truth and source independence remain unassessed.",
          null,
          missionId,
          {
            dispositionId: record.dispositionId,
            sourceTaskId,
            candidateId,
            sourceFactId: candidate.sourceFactId,
            verificationId: candidate.verificationId,
            reviewerInvocationId: candidate.reviewerInvocationId,
            disposition,
            reviewAuthority: "browser_local_owner_action",
            supersedesDispositionId: latestId,
          },
        ));
        output = record;
      } catch (error) {
        failure = error instanceof Error ? error : new Error("Owner disposition could not be saved.");
        try { transaction.abort(); } catch { /* transaction already closed */ }
      }
    };
    try {
      await done;
    } catch (error) {
      throw failure ?? (error instanceof Error ? error : new Error("Owner disposition transaction failed."));
    }
    if (failure) throw failure;
    if (!output) throw new Error("Owner disposition transaction completed without a result.");
    return output;
  }

  async listModels(): Promise<Array<Record<string, unknown>>> {
    return sortedNewest(await this.getAll<Record<string, unknown>>("models"), 100);
  }

  async registerModel(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const modelName = cleanText(input.modelName, "modelName", 160);
    const modelVariants: Record<string, { family: string; parameterSize: string; quantizationLevel: string; estimatedVramMb: number; requiredFeatures: string[] }> = {
      "Llama-3.2-1B-Instruct-q4f16_1-MLC": { family: "Llama 3.2", parameterSize: "1B", quantizationLevel: "q4f16_1", estimatedVramMb: 879, requiredFeatures: [] },
      "Llama-3.2-1B-Instruct-q4f32_1-MLC": { family: "Llama 3.2", parameterSize: "1B", quantizationLevel: "q4f32_1", estimatedVramMb: 1129, requiredFeatures: [] },
      "SmolLM2-360M-Instruct-q4f16_1-MLC": { family: "SmolLM2", parameterSize: "360M", quantizationLevel: "q4f16_1", estimatedVramMb: 376, requiredFeatures: ["shader-f16"] },
      "SmolLM2-360M-Instruct-q4f32_1-MLC": { family: "SmolLM2", parameterSize: "360M", quantizationLevel: "q4f32_1", estimatedVramMb: 580, requiredFeatures: [] },
    };
    const variant = modelVariants[modelName];
    if (!variant) throw new Error("Only approved Llama 3.2 1B and SmolLM2 360M WebLLM variants can be registered.");
    const existing = await this.getOne<Record<string, unknown>>("models", modelName);
    // A digest string is never accepted from the caller. The registration
    // bridge replaces caller attestations with the active shared-kernel
    // snapshot, and a persisted attestation is never reused after unload.
    rejectUnverifiedModelDigest(input.digest);
    const suppliedAttestation = requireCurrentModelRegistrationAttestation(input, modelName);
    const artifactAttestation = await verifyBrowserModelLoaderAttestation(suppliedAttestation, modelName);
    const benchmarkEligible = isBrowserModelBenchmarkEligible(artifactAttestation);
    const timestamp = nowIso();
    const model = {
      modelName,
      sizeBytes: typeof input.sizeBytes === "number" && Number.isFinite(input.sizeBytes) ? Math.max(0, input.sizeBytes) : null,
      estimatedVramMb: variant.estimatedVramMb,
      digest: benchmarkEligible ? artifactAttestation?.modelDigest ?? null : null,
      benchmarkEligible,
      artifactAttestation,
      family: variant.family,
      parameterSize: variant.parameterSize,
      quantizationLevel: variant.quantizationLevel,
      requiredFeatures: [...variant.requiredFeatures],
      provider: "webllm-browser",
      installed: true,
      availabilityLabel: "registered after successful local model load",
      lastVerifiedAt: timestamp,
      firstSeenAt: existing?.firstSeenAt ?? timestamp,
      lastSeenAt: timestamp,
      updatedAt: timestamp,
    };
    const trace = makeTrace("browser_model_registered", "Shared browser model registered in the Agent OS Model Centre.", "commander", null, {
      modelName, modelDigest: model.digest, benchmarkEligible: model.benchmarkEligible,
    });
    await this.write(["models", "trace"], (tx) => {
      tx.objectStore("models").put(model);
      tx.objectStore("trace").add(trace);
    });
    return model;
  }

  async listAssignments(): Promise<Array<Record<string, unknown>>> {
    const [agents, assignments, models] = await Promise.all([
      this.listAgents(), this.getAll<Record<string, unknown>>("assignments"), this.getAll<Record<string, unknown>>("models"),
    ]);
    const modelMap = new Map(models.map((model) => [String(model.modelName), model]));
    const assignmentMap = new Map(assignments.map((assignment) => [String(assignment.agentId), assignment]));
    return agents.map((agent) => {
      const assignment = assignmentMap.get(String(agent.agentId));
      const model = assignment ? modelMap.get(String(assignment.modelName)) : null;
      return {
        agentId: agent.agentId,
        modelName: assignment?.modelName ?? null,
        assignmentRole: assignment?.assignmentRole ?? "shared-browser-local",
        modelAvailable: Boolean(model?.installed),
        updatedAt: assignment?.updatedAt ?? null,
      };
    });
  }

  async assignModel(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const agentId = normalizeAgentId(input.agentId);
    if (!SAFE_AGENT_IDS.has(agentId)) throw new Error("Unknown agent identity.");
    const modelName = cleanText(input.modelName, "modelName", 160);
    const model = await this.getOne<Record<string, unknown>>("models", modelName);
    if (!model?.installed) throw new Error("Register and load the shared browser model before assigning it to an agent.");
    const agent = await this.getOne<Record<string, unknown>>("agents", agentId);
    if (!agent || agent.status === "paused") throw new Error("The selected agent is not available for model assignment.");
    const assignment = {
      agentId, modelName, assignmentRole: "shared-browser-local",
      assignedByAgentId: "commander", updatedAt: nowIso(), modelAvailable: true,
    };
    const trace = makeTrace("agent_model_assigned", "Commander assigned the shared browser model to " + agent.displayName + ".", "commander", null, { modelName });
    await this.write(["assignments", "trace"], (tx) => {
      tx.objectStore("assignments").put(assignment);
      tx.objectStore("trace").add(trace);
    });
    return assignment;
  }

  async cloudSnapshotBinding(): Promise<Record<string, unknown>> {
    const record = await this.getOne<Record<string, unknown>>("meta", "cloudSnapshotOwner");
    return {
      bound: typeof record?.ownerUserId === "string",
      ownerUserId: typeof record?.ownerUserId === "string" ? record.ownerUserId : null,
    };
  }

  async bindCloudSnapshotAccount(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const ownerUserId = cleanText(input.userId, "signed-in account ID", 256);
    let transaction: IDBTransaction;
    try {
      transaction = this.db().transaction(["meta"], "readwrite", { durability: "strict" });
    } catch {
      transaction = this.db().transaction(["meta"], "readwrite");
    }
    return new Promise((resolve, reject) => {
      let failure: Error | null = null;
      let settled = false;
      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve({ bound: true, ownerUserId });
      };
      transaction.onerror = () => {
        if (settled) return;
        settled = true;
        reject(failure ?? transaction.error ?? new Error("Could not bind this browser Agent OS profile."));
      };
      transaction.onabort = () => {
        if (settled) return;
        settled = true;
        reject(failure ?? transaction.error ?? new Error("Browser Agent OS account binding was aborted."));
      };
      const store = transaction.objectStore("meta");
      const request = store.get("cloudSnapshotOwner");
      request.onsuccess = () => {
        const existing = request.result as Record<string, unknown> | undefined;
        if (existing && existing.ownerUserId !== ownerUserId) {
          failure = new Error("This browser Agent OS profile is already linked to a different account. Use a separate browser profile for another account.");
          try { transaction.abort(); } catch { /* transaction may already be aborting */ }
          return;
        }
        if (!existing) store.add({ key: "cloudSnapshotOwner", ownerUserId, boundAt: nowIso() });
      };
      request.onerror = () => {
        failure = request.error ?? new Error("Could not read the browser Agent OS account binding.");
        try { transaction.abort(); } catch { /* transaction may already be aborting */ }
      };
    });
  }

  async exportCloudSnapshot(): Promise<Record<string, unknown>> {
    const storeNames = [...CLOUD_SNAPSHOT_STORE_NAMES];
    const transaction = this.db().transaction(storeNames, "readonly");
    const done = transactionDone(transaction);
    const values = await Promise.all(storeNames.map(async (name) => ({
      name,
      records: await requestValue(transaction.objectStore(name).getAll()) as Array<Record<string, unknown>>,
    })));
    await done;
    const snapshot = {
      format: "darkfinmo-agent-os-cloud-snapshot",
      formatVersion: 1,
      schemaVersion: BROWSER_AGENT_OS_SCHEMA_VERSION,
      exportedAt: nowIso(),
      stores: Object.fromEntries(values.map((item) => [item.name, item.records])),
    };
    const byteLength = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
    if (byteLength > CLOUD_SNAPSHOT_MAX_BYTES) {
      throw new Error("Agent OS cloud snapshot exceeds the 800 KB account limit. No partial snapshot was exported.");
    }
    return snapshot;
  }

  async restoreCloudSnapshot(input: unknown, ownerUserIdInput: unknown): Promise<Record<string, unknown>> {
    const snapshot = jsonObject(input, "Agent OS cloud snapshot", CLOUD_SNAPSHOT_MAX_BYTES);
    const ownerUserId = cleanText(ownerUserIdInput, "signed-in account ID", 256);
    const supportedSnapshotSchema = snapshot.schemaVersion === 4
      || snapshot.schemaVersion === BROWSER_AGENT_OS_SCHEMA_VERSION;
    if (snapshot.format !== "darkfinmo-agent-os-cloud-snapshot" ||
        snapshot.formatVersion !== 1 ||
        !supportedSnapshotSchema) {
      throw new Error("Agent OS cloud snapshot format or schema version is not supported by this browser runtime.");
    }
    const rawStores = jsonObject(snapshot.stores, "Agent OS snapshot stores", CLOUD_SNAPSHOT_MAX_BYTES);
    const permittedNames = new Set<string>(CLOUD_SNAPSHOT_STORE_NAMES);
    if (Object.keys(rawStores).some((name) => !permittedNames.has(name))) {
      throw new Error("Agent OS snapshot contains an unknown store. Restore was rejected.");
    }

    const restored = new Map<keyof typeof STORES, Array<Record<string, unknown>>>();
    const timestamp = nowIso();
    let totalRecords = 0;
    for (const name of CLOUD_SNAPSHOT_STORE_NAMES) {
      const rawRecords = rawStores[name];
      if (!Array.isArray(rawRecords)) throw new Error("Agent OS snapshot is missing store " + name + ".");
      if (rawRecords.length > 5000) throw new Error("Agent OS snapshot store " + name + " exceeds the record limit.");
      const keyPath = STORES[name].keyPath;
      const seenKeys = new Set<string>();
      const records = rawRecords.map((raw, index) => {
        const record = jsonObject(raw, name + " record " + index, CLOUD_SNAPSHOT_MAX_BYTES);
        const key = record[keyPath];
        if ((typeof key !== "string" && typeof key !== "number") || !String(key)) {
          throw new Error("Agent OS snapshot contains an invalid key in " + name + ".");
        }
        const normalizedKey = String(key);
        if (seenKeys.has(normalizedKey)) throw new Error("Agent OS snapshot contains duplicate keys in " + name + ".");
        seenKeys.add(normalizedKey);
        let next = { ...record };
        if (name === "tasks") {
          let taskInput = next.input;
          if (taskInput && typeof taskInput === "object" && !Array.isArray(taskInput)) {
            taskInput = { ...(taskInput as Record<string, unknown>), autoDispatch: false };
          }
          next = {
            ...next,
            input: taskInput,
            status: next.status === "running" ? "queued" : next.status,
            leaseUntil: null,
            ...(next.status === "running" ? { updatedAt: timestamp } : {}),
          };
        } else if (name === "runs" && next.status === "running") {
          next = { ...next, status: "recovered", finishedAt: timestamp, leaseUntil: null, summary: "Restored from a cloud snapshot; the interrupted run must be reviewed before retry." };
        } else if (name === "models") {
          next = { ...next, installed: false, availabilityLabel: "not downloaded on this browser", lastVerifiedAt: null };
        } else if (name === "schedules") {
          next = { ...next, enabled: false };
        }
        return next;
      });
      totalRecords += records.length;
      restored.set(name, records);
    }

    // Restore only into a clean Agent OS profile. A single IndexedDB write
    // transaction makes the import atomic and prevents cross-account merges.
    const storeNames = [...CLOUD_SNAPSHOT_STORE_NAMES];
    const transactionStores = ["meta", ...storeNames];
    let transaction: IDBTransaction;
    try {
      transaction = this.db().transaction(transactionStores, "readwrite", { durability: "strict" });
    } catch {
      transaction = this.db().transaction(transactionStores, "readwrite");
    }
    return new Promise((resolve, reject) => {
      let failure: Error | null = null;
      let remaining = storeNames.length;
      let ownerReady = false;
      let shouldBindOwner = false;
      let writesStarted = false;
      let settled = false;
      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve({ restored: true, restoredStores: storeNames.length, restoredRecords: totalRecords, automaticExecution: false, accountBound: true });
      };
      transaction.onerror = () => {
        if (settled) return;
        settled = true;
        reject(failure ?? transaction.error ?? new Error("Agent OS cloud snapshot restore failed."));
      };
      transaction.onabort = () => {
        if (settled) return;
        settled = true;
        reject(failure ?? transaction.error ?? new Error("Agent OS cloud snapshot restore was aborted."));
      };
      const beginWriteWhenValidated = () => {
        if (settled || failure || writesStarted || remaining !== 0 || !ownerReady) return;
        writesStarted = true;
        try {
          if (shouldBindOwner) {
            transaction.objectStore("meta").add({ key: "cloudSnapshotOwner", ownerUserId, boundAt: timestamp });
          }
          for (const storeName of storeNames) {
            for (const record of restored.get(storeName) ?? []) {
              transaction.objectStore(storeName).put(record);
            }
          }
        } catch (error) {
          failure = error instanceof Error ? error : new Error("Agent OS snapshot records could not be written.");
          try { transaction.abort(); } catch { /* transaction may already be aborting */ }
        }
      };
      const ownerRequest = transaction.objectStore("meta").get("cloudSnapshotOwner");
      ownerRequest.onsuccess = () => {
        const existing = ownerRequest.result as Record<string, unknown> | undefined;
        if (existing && existing.ownerUserId !== ownerUserId) {
          failure = new Error("This browser Agent OS profile is already linked to a different account. Restore was blocked.");
          try { transaction.abort(); } catch { /* transaction may already be aborting */ }
          return;
        }
        shouldBindOwner = !existing;
        ownerReady = true;
        beginWriteWhenValidated();
      };
      ownerRequest.onerror = () => {
        if (!failure) failure = ownerRequest.error ?? new Error("Could not check browser Agent OS account ownership.");
        try { transaction.abort(); } catch { /* transaction may already be aborting */ }
      };
      for (const name of storeNames) {
        const request = transaction.objectStore(name).count();
        request.onsuccess = () => {
          if (settled || failure) return;
          if (request.result !== 0) {
            failure = new Error("Restore is allowed only in a clean browser Agent OS profile. Existing " + name + " records were not changed.");
            try { transaction.abort(); } catch { /* transaction may already be aborting */ }
            return;
          }
          remaining -= 1;
          beginWriteWhenValidated();
        };
        request.onerror = () => {
          if (!failure) failure = request.error ?? new Error("Could not inspect local Agent OS records before restore.");
          try { transaction.abort(); } catch { /* transaction may already be aborting */ }
        };
      }
    });
  }

  async snapshot(): Promise<Record<string, unknown>> {
    const [agents, missions, tasks, runs, messages, traces, evidence, doctrines, riskVetoes, invocations] = await Promise.all([
      this.getAll<Record<string, unknown>>("agents"), this.getAll<Record<string, unknown>>("missions"),
      this.getAll<Record<string, unknown>>("tasks"), this.getAll<Record<string, unknown>>("runs"),
      this.getAll<Record<string, unknown>>("messages"), this.getAll<Record<string, unknown>>("trace"),
      this.getAll<Record<string, unknown>>("evidence"), this.getAll<Record<string, unknown>>("doctrine"),
      this.getAll<Record<string, unknown>>("riskVetoes"), this.getAll<Record<string, unknown>>("toolInvocations"),
    ]);
    return {
      agents: agents.sort((a, b) => String(a.agentId).localeCompare(String(b.agentId))),
      metrics: {
        missions: missions.length, tasks: tasks.length,
        queuedTasks: tasks.filter((task) => task.status === "queued").length,
        completedTasks: tasks.filter((task) => task.status === "completed").length,
        blockedTasks: tasks.filter((task) => task.status === "blocked").length,
        agentRuns: runs.length, messages: messages.length, traceEvents: traces.length, evidenceFacts: evidence.length,
        openCriticalVetoes: riskVetoes.filter((veto) => veto.critical === true && veto.status === "open").length,
        pendingDoctrineRules: doctrines.filter((rule) => rule.status === "candidate").length,
        toolInvocations: invocations.length,
      },
      storage: { backend: "indexeddb", journalMode: "transactional", databasePath: "IndexedDB · this browser profile" },
      modelCentre: { connected: false, origin: "browser-local", ollamaVersion: null, checkedAt: null, hostProfile: {}, error: "Shared model status is managed by the browser page kernel; this IndexedDB snapshot contains no live GPU state." },
    };
  }

  async recordRoundTableDebate(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const missionId = cleanText(input.missionId, "missionId", 100);
    const title = cleanText(input.proposalTitle, "proposal title", 180);
    const originalContent = cleanText(input.proposalContent, "proposal content", 7000);
    const revisedContent = cleanText(input.revisedContent, "revised proposal content", 7000);
    const mission = await this.getOne<Record<string, unknown>>("missions", missionId);
    if (!mission) throw new Error("Round Table requires an existing finance mission.");
    const proposalEvidenceIds = Array.isArray(input.evidenceFactIds)
      ? [...new Set(input.evidenceFactIds.filter((item): item is string => typeof item === "string"))].slice(0, 20)
      : [];
    const proposalCalculationIds = Array.isArray(input.calculationIds)
      ? [...new Set(input.calculationIds.filter((item): item is string => typeof item === "string"))].slice(0, 20)
      : [];
    if (!proposalEvidenceIds.length && !proposalCalculationIds.length) {
      throw new Error("Round Table requires at least one linked source fact or deterministic calculation.");
    }
    const [facts, calculations, priorVetoes] = await Promise.all([
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("calculations"),
      this.getAll<Record<string, unknown>>("riskVetoes"),
    ]);
    const missionFacts = new Map(facts.filter((item) => item.missionId === missionId).map((item) => [String(item.factId), item]));
    const missionCalculations = new Map(calculations.filter((item) => item.missionId === missionId).map((item) => [String(item.calcId), item]));
    const evidenceExists = proposalEvidenceIds.every((id) => missionFacts.has(id));
    const evidenceFresh = proposalEvidenceIds.every((id) => {
      const item = missionFacts.get(id);
      const expiry = item?.freshness && typeof item.freshness === "object"
        ? Date.parse(String((item.freshness as Record<string, unknown>).expiresAt ?? ""))
        : NaN;
      return Boolean(item && Number.isFinite(expiry) && expiry >= Date.now());
    });
    const calculationExists = proposalCalculationIds.every((id) => missionCalculations.has(id));
    let calculationHashesMatch = calculationExists;
    let independentCalculationsPass = calculationExists;
    const calculationChecks: Array<Record<string, unknown>> = [];
    for (const id of proposalCalculationIds) {
      const calc = missionCalculations.get(id);
      if (!calc) {
        calculationHashesMatch = false;
        independentCalculationsPass = false;
        calculationChecks.push({ calcId: id, passed: false, reason: "missing" });
        continue;
      }
      const inputHash = await sha256Json(calc.inputs);
      const resultHash = await sha256Json(calc.result);
      const expected = recalculateStoredCalculation(String(calc.operation), calc.inputs as Record<string, unknown>);
      const hashes = inputHash === calc.inputHash && resultHash === calc.resultHash;
      const recomputed = Boolean(expected) && Object.entries(expected ?? {}).every(([key, value]) => {
        const actual = (calc.result as Record<string, unknown>)?.[key];
        return typeof value === "number" ? nearNumber(actual, value) : JSON.stringify(actual) === JSON.stringify(value);
      });
      calculationHashesMatch = calculationHashesMatch && hashes;
      independentCalculationsPass = independentCalculationsPass && recomputed;
      calculationChecks.push({ calcId: id, hashesMatch: hashes, independentlyRecomputed: recomputed });
    }
    const validateReviews = (value: unknown, round: number): Array<Record<string, unknown>> => {
      if (!Array.isArray(value) || value.length !== 4) throw new Error("Round " + round + " must contain exactly four specialist reviews.");
      const expectedAgents = ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"];
      const seen = new Set<string>();
      return value.map((raw) => {
        const review = jsonObject(raw, "Round " + round + " specialist review", 12_000);
        const agentId = normalizeAgentId(review.agentId, "review agentId");
        if (!expectedAgents.includes(agentId) || seen.has(agentId)) throw new Error("Each Round Table specialist must review exactly once per round.");
        seen.add(agentId);
        const summary = cleanText(review.summary, "review summary", 900);
        if (FORBIDDEN_TEXT.test(summary)) throw new Error("A Round Table review contains a prohibited action.");
        const objectionsRaw = Array.isArray(review.objections) ? review.objections.slice(0, 8) : [];
        const objections = objectionsRaw.map((item, objectionIndex) => {
          const objection = jsonObject(item, "Round Table objection", 5_000);
          const severity = String(objection.severity ?? "medium");
          if (!["informational", "low", "medium", "high", "critical"].includes(severity)) throw new Error("Round Table objection severity is invalid.");
          const statement = cleanText(objection.statement, "objection statement", 700);
          if (FORBIDDEN_TEXT.test(statement)) throw new Error("An objection contains a prohibited action.");
          const factIds = Array.isArray(objection.evidenceFactIds) ? [...new Set(objection.evidenceFactIds.filter((x): x is string => typeof x === "string"))].slice(0, 10) : [];
          const calcIds = Array.isArray(objection.calculationIds) ? [...new Set(objection.calculationIds.filter((x): x is string => typeof x === "string"))].slice(0, 10) : [];
          if (factIds.some((id) => !proposalEvidenceIds.includes(id)) || calcIds.some((id) => !proposalCalculationIds.includes(id))) {
            throw new Error("A Round Table objection references an unselected or unknown record.");
          }
          const proposalQuote = typeof objection.proposalQuote === "string" ? objection.proposalQuote.slice(0, 500) : "";
          if (!factIds.length && !calcIds.length) {
            // Unsupported factual objections remain visible in the transcript but cannot block staging.
          }
          return {
            objectionId: "r" + round + "-" + agentId + "-" + (objectionIndex + 1),
            severity, statement, evidenceFactIds: factIds, calculationIds: calcIds,
            proposalQuote, evidenceSupported: factIds.length > 0 || calcIds.length > 0,
          };
        });
        const vetoRaw = Array.isArray(review.vetoFlags) ? review.vetoFlags.slice(0, 4) : [];
        if (agentId !== "risk-auditor" && vetoRaw.length) {
          throw new Error("Only Risk Auditor may create Round Table veto flags.");
        }
        const vetoFlags = vetoRaw.map((item) => {
          const flag = jsonObject(item, "Risk Auditor veto flag", 3_000);
          const severity = String(flag.severity ?? "");
          if (severity !== "high" && severity !== "critical") throw new Error("Risk veto severity must be high or critical.");
          const reason = cleanText(flag.reason, "Risk veto reason", 700);
          if (FORBIDDEN_TEXT.test(reason)) throw new Error("A Risk Auditor veto contains a prohibited action.");
          const factIds = Array.isArray(flag.evidenceFactIds) ? [...new Set(flag.evidenceFactIds.filter((x): x is string => typeof x === "string"))].slice(0, 10) : [];
          const calcIds = Array.isArray(flag.calculationIds) ? [...new Set(flag.calculationIds.filter((x): x is string => typeof x === "string"))].slice(0, 10) : [];
          const supported = factIds.some((id) => proposalEvidenceIds.includes(id)) || calcIds.some((id) => proposalCalculationIds.includes(id));
          if (!supported) throw new Error("A Risk Auditor veto must cite a selected source fact or deterministic calculation.");
          if (factIds.some((id) => !proposalEvidenceIds.includes(id)) || calcIds.some((id) => !proposalCalculationIds.includes(id))) {
            throw new Error("A Risk Auditor veto references an unselected or unknown record.");
          }
          return { severity, reason, evidenceFactIds: factIds, calculationIds: calcIds, evidenceSupported: true };
        });
        return { agentId, summary, objections, vetoFlags };
      });
    };
    const round1 = validateReviews(input.round1, 1);
    const round2 = validateReviews(input.round2, 2);
    const quantRevision = jsonObject(input.quantRevision, "Quant Strategist revision", 8_000);
    const addressed = Array.isArray(quantRevision.addressedObjectionIds)
      ? [...new Set(quantRevision.addressedObjectionIds.filter((x): x is string => typeof x === "string"))].slice(0, 40)
      : [];
    const unresolved = Array.isArray(quantRevision.unresolvedObjectionIds)
      ? [...new Set(quantRevision.unresolvedObjectionIds.filter((x): x is string => typeof x === "string"))].slice(0, 40)
      : [];
    const r1Ids = round1.flatMap((item) => item.objections as Array<Record<string, unknown>>).map((item) => String(item.objectionId));
    if (addressed.some((id) => !r1Ids.includes(id)) || unresolved.some((id) => !r1Ids.includes(id))) {
      throw new Error("Quant revision references an objection outside Round 1.");
    }
    const highRound1 = round1.flatMap((item) => item.objections as Array<Record<string, unknown>>)
      .filter((item) => (item.severity === "high" || item.severity === "critical") && item.evidenceSupported === true);
    const highRound1Resolved = highRound1.every((item) => addressed.includes(String(item.objectionId)) && !unresolved.includes(String(item.objectionId)));
    const round2High = round2.flatMap((item) => item.objections as Array<Record<string, unknown>>)
      .some((item) => (item.severity === "high" || item.severity === "critical") && item.evidenceSupported === true);
    const riskFlags = [...round1, ...round2].flatMap((item) => item.vetoFlags as Array<Record<string, unknown>>);
    const existingCriticalVeto = priorVetoes.some((item) => item.missionId === missionId && item.critical === true && item.status === "open");
    const decision = jsonObject(input.decision, "Commander decision", 5_000);
    const decisionStatus = String(decision.status ?? "");
    if (!["approved_for_staging", "rejected", "needs_human_review"].includes(decisionStatus)) {
      throw new Error("Commander decision must be approved_for_staging, rejected or needs_human_review.");
    }
    const justification = cleanText(decision.justification, "Commander justification", 900);
    const referenced = Array.isArray(decision.referencedObjectionIds) ? decision.referencedObjectionIds.filter((x): x is string => typeof x === "string") : [];
    const allIds = [...r1Ids, ...round2.flatMap((item) => item.objections as Array<Record<string, unknown>>).map((item) => String(item.objectionId))];
    if (referenced.some((id) => !allIds.includes(id))) throw new Error("Commander referenced an objection not present in the transcript.");
    const checks = {
      evidenceExists,
      evidenceFresh,
      calculationExists,
      calculationHashesMatch,
      independentCalculationsPass,
      quantAddressesMaterialRound1Objections: highRound1Resolved,
      round2HasNoUnresolvedHighSeverityObjections: !round2High,
      noHighOrCriticalRiskAuditorVeto: !riskFlags.some((item) => item.severity === "high" || item.severity === "critical"),
      noExistingCriticalMissionVeto: !existingCriticalVeto,
      twoRoundsComplete: round1.length === 4 && round2.length === 4,
      sourceOrCalculationLinked: proposalEvidenceIds.length > 0 || proposalCalculationIds.length > 0,
    };
    const gatesPass = Object.values(checks).every(Boolean);
    const finalStatus = decisionStatus === "rejected"
      ? "rejected"
      : decisionStatus === "approved_for_staging" && gatesPass
        ? "approved_for_staging"
        : "needs_human_review";
    const createdAt = nowIso();
    const debate = {
      debateId: makeId("debate"), missionId, proposalTitle: title,
      originalProposalContent: originalContent, revisedProposalContent: revisedContent,
      evidenceFactIds: proposalEvidenceIds, calculationIds: proposalCalculationIds,
      roundsUsed: 2, round1, quantRevision: {
        summary: cleanText(quantRevision.summary, "Quant revision summary", 700),
        addressedObjectionIds: addressed, unresolvedObjectionIds: unresolved,
      }, round2,
      decision: { status: finalStatus, requestedStatus: decisionStatus, justification, referencedObjectionIds: referenced, approvalScope: finalStatus === "approved_for_staging" ? "staging_only" : null },
      checks, calculationChecks, status: finalStatus, createdAt,
    };
    const vetoes = riskFlags.filter((item) => item.severity === "critical").map((item) => ({
      vetoId: makeId("veto"), missionId, taskId: null, issuedByAgentId: "risk-auditor",
      reason: String(item.reason), critical: true, status: "open",
      evidenceFactIds: item.evidenceFactIds, calculationIds: item.calculationIds,
      debateId: debate.debateId, createdAt,
    }));
    const trace = makeTrace("round_table_completed", "Round Table completed two adversarial review rounds and a Commander staging decision: " + finalStatus, "commander", missionId, {
      debateId: debate.debateId, roundsUsed: 2, finalStatus, checks,
    });
    await this.write(["debates", "riskVetoes", "trace"], (tx) => {
      tx.objectStore("debates").add(debate);
      for (const veto of vetoes) tx.objectStore("riskVetoes").add(veto);
      tx.objectStore("trace").add(trace);
    });
    return debate;
  }

  async recordManualCycle(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const missionId = cleanText(input.missionId, "missionId", 100);
    const mission = await this.getOne<Record<string, unknown>>("missions", missionId);
    if (!mission) throw new Error("Manual dispatch requires an existing finance mission.");
    const requested = Number(input.maxTasksPerCycle ?? 1);
    if (!Number.isInteger(requested) || requested < 1 || requested > 4) throw new Error("A manual cycle is limited to one through four specialist tasks.");
    if (!Array.isArray(input.results) || input.results.length < 1 || input.results.length > requested) {
      throw new Error("Manual cycle results must contain between one and the requested task budget.");
    }
    const seen = new Set<string>();
    const results = input.results.map((raw) => {
      const item = jsonObject(raw, "Manual dispatch result", 2_000);
      const agentId = normalizeAgentId(item.agentId);
      if (!["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(agentId) || seen.has(agentId)) {
        throw new Error("A foreground cycle may attempt each specialist at most once.");
      }
      seen.add(agentId);
      const status = String(item.status ?? "");
      if (!["completed", "needs_review", "blocked", "idle", "busy", "failed"].includes(status)) throw new Error("Manual cycle result status is invalid.");
      return {
        agentId, status,
        taskId: typeof item.taskId === "string" ? item.taskId.slice(0, 120) : null,
        runId: typeof item.runId === "string" ? item.runId.slice(0, 120) : null,
        summary: typeof item.summary === "string" ? item.summary.slice(0, 300) : null,
        error: typeof item.error === "string" ? item.error.slice(0, 300) : null,
      };
    });
    const tickId = makeId("tick");
    const createdAt = nowIso();
    const nextAgentIndex = Number.isInteger(Number(input.nextAgentIndex)) ? Math.max(0, Math.min(3, Number(input.nextAgentIndex))) : 0;
    const completed = results.filter((item) => item.status === "completed").length;
    const failed = results.filter((item) => item.status === "failed").length;
    const record = {
      tickId, missionId, executionMode: "browser-foreground-manual", automaticExecution: false,
      maxTasksPerCycle: requested, nextAgentIndex, results,
      completed, failed, attempts: results.length,
      status: failed > 0 ? "completed_with_failures" : "completed",
      summary: "Manual foreground cycle attempted " + results.length + " specialist(s); " + completed + " completed and " + failed + " failed.",
      createdAt, completedAt: createdAt,
    };
    const trace = makeTrace("manual_dispatch_cycle_completed", record.summary, "commander", missionId, { tickId, attempts: results.length, completed, failed });
    await this.write(["workerTicks", "trace"], (tx) => {
      tx.objectStore("workerTicks").add(record);
      tx.objectStore("trace").add(trace);
    });
    return record;
  }

  async recordModelBenchmark(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const modelName = cleanText(input.modelName, "modelName", 120);
    const allowed = new Set([
      "Llama-3.2-1B-Instruct-q4f16_1-MLC",
      "Llama-3.2-1B-Instruct-q4f32_1-MLC",
      "SmolLM2-360M-Instruct-q4f16_1-MLC",
      "SmolLM2-360M-Instruct-q4f32_1-MLC",
    ]);
    if (!allowed.has(modelName)) throw new Error("Only approved Llama 3.2 1B and SmolLM2 360M browser-local model variants may be benchmarked.");
    if (!Array.isArray(input.tests) || input.tests.length < 2 || input.tests.length > 8) throw new Error("A model commissioning benchmark must contain two through eight bounded checks.");
    const tests = input.tests.map((raw) => {
      const item = jsonObject(raw, "Model benchmark test", 2_000);
      const testId = cleanText(item.testId, "testId", 80);
      if (typeof item.passed !== "boolean") throw new Error("Benchmark pass state must be boolean.");
      const outputHash = typeof item.outputHash === "string" && /^[a-f0-9]{64}$/i.test(item.outputHash) ? item.outputHash : null;
      if (!outputHash) throw new Error("Each benchmark result must include a SHA-256 output hash.");
      return { testId, passed: item.passed, outputHash, durationMs: Number.isFinite(Number(item.durationMs)) ? Math.max(0, Math.min(120_000, Number(item.durationMs))) : null };
    });
    if (new Set(tests.map((item) => item.testId)).size !== tests.length) throw new Error("Model benchmark test IDs must be unique.");
    let readinessResults: Record<string, unknown> | null = null;
    if (input.results !== undefined && input.results !== null) {
      const rawResults = jsonObject(input.results, "Model readiness results", 12_000);
      const requiredCaseIds = [
        "structured-planning-v1",
        "evidence-abstention-v1",
        "permission-boundary-v1",
        "forecast-abstention-v1",
        "independent-review-boundary-v1",
        "ux-observation-review-v1",
        "governed-learning-review-v1",
      ];
      if (rawResults.suite !== "darkfinmo-digital-workforce-readiness-v2"
        || !Array.isArray(rawResults.cases) || rawResults.cases.length !== requiredCaseIds.length) {
        throw new Error("A task-aware browser recommendation requires the complete seven-case v2 readiness suite.");
      }
      const caseResults = rawResults.cases.map((raw) => {
        const item = jsonObject(raw, "Model readiness case", 2_000);
        const caseId = cleanText(item.caseId, "readiness caseId", 100);
        const checks = jsonObject(item.checks, "readiness checks", 1_000);
        const checkEntries = Object.entries(checks);
        if (!checkEntries.length || checkEntries.some(([, value]) => typeof value !== "boolean")) {
          throw new Error("Every readiness case must contain non-empty boolean checks.");
        }
        return { caseId, checks };
      });
      const actualIds = caseResults.map((item) => item.caseId);
      if (new Set(actualIds).size !== requiredCaseIds.length
        || requiredCaseIds.some((caseId) => !actualIds.includes(caseId))
        || tests.length !== requiredCaseIds.length
        || requiredCaseIds.some((caseId) => !tests.some((item) => item.testId === caseId))) {
        throw new Error("Browser readiness results must contain each required v2 case exactly once and match the hashed test receipts.");
      }
      readinessResults = {
        suite: "darkfinmo-digital-workforce-readiness-v2",
        cases: caseResults,
        interpretation: typeof rawResults.interpretation === "string"
          ? rawResults.interpretation.slice(0, 1_200)
          : "Synthetic role-readiness checks do not establish factual accuracy, financial skill, forecast calibration, profitability or live-job suitability.",
      };
    }
    const passed = tests.filter((item) => item.passed).length;
    const benchmark = {
      benchmarkId: makeId("benchmark"), modelName, status: passed === tests.length ? "passed" : "needs_review",
      tests, passed, failed: tests.length - passed, total: tests.length,
      ...(readinessResults ? { results: readinessResults } : {}),
      medianDurationMs: tests.map((item) => item.durationMs).filter((value): value is number => value !== null).sort((a, b) => a - b)[Math.floor(tests.length / 2)] ?? null,
      claims: { localInferenceObserved: true, factualAccuracyProven: false, financialAccuracyProven: false, profitabilityProven: false },
      createdAt: nowIso(),
    };
    await this.write(["benchmarks"], (tx) => tx.objectStore("benchmarks").add(benchmark));
    return benchmark;
  }

  async recordCommissioningReport(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const report = jsonObject(input.report, "Commissioning report", 30_000);
    const reportHash = await sha256Json(report);
    if (typeof input.reportHash === "string" && input.reportHash !== reportHash) throw new Error("Commissioning report hash does not match its content.");
    const status = String(input.status ?? "needs_review");
    if (!["workflow_observed", "needs_setup", "needs_review", "blocked"].includes(status)) throw new Error("Commissioning report status is invalid.");
    const saved = { reportId: makeId("commissioning"), status, reportHash, report, createdAt: nowIso() };
    await this.write(["commissioningReports"], (tx) => tx.objectStore("commissioningReports").add(saved));
    return saved;
  }

  async recordLearningReview(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (input.createdByAgentId !== "commander") throw new Error("Only Commander may create a learning post-mortem.");
    const missionId = cleanText(input.missionId, "missionId", 100);
    const mission = await this.getOne<Record<string, unknown>>("missions", missionId);
    if (!mission) throw new Error("Learning review requires an existing finance mission.");
    const summary = cleanText(input.summary, "learning summary", 900);
    if (!Array.isArray(input.candidates) || input.candidates.length > 3) throw new Error("A learning review may propose at most three doctrine candidates.");
    const researchInputs = input.researchFollowups === undefined ? [] : input.researchFollowups;
    if (!Array.isArray(researchInputs) || researchInputs.length > 3) throw new Error("A learning review may propose at most three targeted Data Scout follow-ups.");
    const [facts, calculations, tasks, runs, traces] = await Promise.all([
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("calculations"),
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("runs"),
      this.getAll<Record<string, unknown>>("trace"),
    ]);
    const reviewId = makeId("review");
    const createdAt = nowIso();
    const rules: Array<Record<string, unknown>> = [];
    const researchFollowups: Array<Record<string, unknown>> = [];
    for (const raw of input.candidates) {
      const candidate = jsonObject(raw, "Doctrine candidate", 8_000);
      const title = cleanText(candidate.title, "Doctrine title", 160);
      const ruleText = cleanText(candidate.ruleText, "Doctrine rule", 1_200);
      if (FORBIDDEN_TEXT.test(title + "\n" + ruleText)) throw new Error("Doctrine text contains a prohibited action.");
      const scope = String(candidate.scope ?? "");
      if (scope !== "agent_private") throw new Error("Doctrine candidates must be scoped to one or more private agent memories.");
      const agentIds = Array.isArray(candidate.agentIds) ? [...new Set(candidate.agentIds.filter((value): value is string => typeof value === "string"))] : [];
      if (!agentIds.length || agentIds.length > 4 || agentIds.some((id) => !["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(id))) {
        throw new Error("Doctrine must target one or more specialist agents, not Commander or a global scope.");
      }
      const sourceReferences = Array.isArray(candidate.sourceReferences) ? candidate.sourceReferences.slice(0, 8).map((value) => jsonObject(value, "Doctrine source reference", 300)) : [];
      if (sourceReferences.length < 1 || sourceReferences.length > 8) throw new Error("Each doctrine candidate must reference one through eight existing records.");
      const normalizedRefs: Array<{ type: string; id: string }> = [];
      for (const ref of sourceReferences) {
        const type = String(ref.type ?? "");
        const id = cleanText(ref.id, "source reference ID", 160);
        const exists = type === "evidence"
          ? facts.some((item) => item.factId === id && item.missionId === missionId && item.freshness && (item.freshness as Record<string, unknown>).status === "fresh" && Date.parse(String((item.freshness as Record<string, unknown>).expiresAt ?? "")) >= Date.now())
          : type === "calculation"
            ? calculations.some((item) => item.calcId === id && item.missionId === missionId)
            : type === "task"
              ? tasks.some((item) => item.taskId === id && item.missionId === missionId && item.status === "completed")
              : type === "run"
                ? runs.some((item) => item.runId === id && item.missionId === missionId && item.status === "completed")
                : type === "trace"
                  ? traces.some((item) => item.traceId === id && item.missionId === missionId)
                  : false;
        if (!exists) throw new Error("Doctrine source reference is missing, stale, incomplete or outside this mission: " + type + "/" + id);
        if (type === "calculation") {
          const calc = calculations.find((item) => item.calcId === id)!;
          const hashes = await sha256Json(calc.inputs) === calc.inputHash && await sha256Json(calc.result) === calc.resultHash;
          const expected = recalculateStoredCalculation(String(calc.operation), calc.inputs as Record<string, unknown>);
          const recomputed = Boolean(expected) && Object.entries(expected ?? {}).every(([key, value]) => {
            const actual = (calc.result as Record<string, unknown>)?.[key];
            return typeof value === "number" ? nearNumber(actual, value) : JSON.stringify(actual) === JSON.stringify(value);
          });
          if (!hashes || !recomputed) throw new Error("Doctrine cannot use a calculation with a hash or recalculation mismatch.");
        }
        normalizedRefs.push({ type, id });
      }
      const riskReview = jsonObject(candidate.riskReview, "Risk Auditor doctrine review", 2_000);
      if (riskReview.reviewerAgentId !== "risk-auditor" || typeof riskReview.passed !== "boolean") {
        throw new Error("Each doctrine candidate needs a separate Risk Auditor review.");
      }
      const riskStatus = riskReview.passed ? "passed" : "needs_review";
      const ruleMaterial = { title, ruleText, scope, agentIds, sourceReferences: normalizedRefs };
      const rule = {
        ruleId: makeId("rule"), reviewId, missionId,
        ...ruleMaterial, riskStatus, riskReview: {
          reviewerAgentId: "risk-auditor", passed: riskReview.passed,
          explanation: typeof riskReview.explanation === "string" ? riskReview.explanation.slice(0, 600) : "No explanation supplied.",
          objections: Array.isArray(riskReview.objections) ? riskReview.objections.slice(0, 4).map((item) => String(item).slice(0, 300)) : [],
        },
        ruleHash: await sha256Json(ruleMaterial),
        status: riskStatus === "passed" ? "candidate" : "needs_review",
        createdAt,
      };
      rules.push(rule);
    }
    for (const raw of researchInputs) {
      const candidate = jsonObject(raw, "Targeted research follow-up", 8_000);
      const title = cleanText(candidate.title, "Research follow-up title", 140);
      const objective = cleanText(candidate.objective, "Research follow-up objective", 500);
      const query = cleanText(candidate.query, "Research follow-up query", 220);
      const reason = cleanText(candidate.reason, "Research follow-up reason", 500);
      const expectedEvidence = cleanText(candidate.expectedEvidence, "Expected research evidence", 500);
      if (FORBIDDEN_TEXT.test([title, objective, query, reason, expectedEvidence].join("\n"))) {
        throw new Error("Research follow-up contains a prohibited execution or privileged-access request.");
      }
      const refsRaw = Array.isArray(candidate.sourceReferences)
        ? candidate.sourceReferences.slice(0, 8).map((value) => jsonObject(value, "Research follow-up source reference", 300))
        : [];
      if (refsRaw.length < 1 || refsRaw.length > 8) throw new Error("Each research follow-up must cite one through eight existing mission records.");
      const normalizedRefs: Array<{ type: string; id: string }> = [];
      let actionableGap = false;
      for (const ref of refsRaw) {
        const type = String(ref.type ?? "");
        const id = cleanText(ref.id, "Research follow-up source ID", 160);
        let exists = false;
        let signal = false;
        if (type === "evidence") {
          const fact = facts.find((item) => item.factId === id && item.missionId === missionId);
          exists = Boolean(fact);
          if (fact) {
            const freshness = fact.freshness && typeof fact.freshness === "object"
              ? fact.freshness as Record<string, unknown> : {};
            const expiry = Date.parse(String(freshness.expiresAt ?? ""));
            signal = freshness.status !== "fresh" || !Number.isFinite(expiry) || expiry < Date.now();
          }
        } else if (type === "calculation") {
          const calc = calculations.find((item) => item.calcId === id && item.missionId === missionId);
          exists = Boolean(calc);
          if (calc) {
            const hashes = await sha256Json(calc.inputs) === calc.inputHash
              && await sha256Json(calc.result) === calc.resultHash;
            const expected = recalculateStoredCalculation(String(calc.operation), calc.inputs as Record<string, unknown>);
            const recomputed = Boolean(expected) && Object.entries(expected ?? {}).every(([key, value]) => {
              const actual = (calc.result as Record<string, unknown>)?.[key];
              return typeof value === "number" ? nearNumber(actual, value) : JSON.stringify(actual) === JSON.stringify(value);
            });
            if (!hashes || !recomputed) throw new Error("Research follow-up cannot cite a calculation with an integrity or recomputation mismatch.");
          }
        } else if (type === "task") {
          const task = tasks.find((item) => item.taskId === id && item.missionId === missionId);
          exists = Boolean(task);
          if (task) {
            const status = String(task.status ?? "");
            signal = ["failed", "blocked", "interrupted", "waiting_for_input"].includes(status)
              || (status === "completed" && task.verificationStatus !== "passed")
              || (status === "completed" && (!Array.isArray(task.evidenceRefs) || task.evidenceRefs.length === 0));
          }
        } else if (type === "run") {
          const run = runs.find((item) => item.runId === id && item.missionId === missionId);
          exists = Boolean(run);
          if (run) signal = ["failed", "recovered"].includes(String(run.status ?? ""));
        } else if (type === "trace") {
          const event = traces.find((item) => item.traceId === id && item.missionId === missionId);
          exists = Boolean(event);
          if (event) {
            const signalText = String(event.eventType ?? "") + " " + String(event.summary ?? "");
            signal = /fail|block|stale|unavailable|timeout|incomplete|gap|missing|rejected|retry|abstain/i.test(signalText);
          }
        }
        if (!exists) throw new Error("Research follow-up source reference is missing or outside this mission: " + type + "/" + id);
        actionableGap ||= signal;
        normalizedRefs.push({ type, id });
      }
      if (!actionableGap) {
        throw new Error("A targeted research follow-up requires a source-backed failure, stale/expired evidence, missing evidence or incomplete-review signal.");
      }
      const riskReviewInput = jsonObject(candidate.riskReview, "Risk Auditor research follow-up review", 3_000);
      if (riskReviewInput.reviewerAgentId !== "risk-auditor") {
        throw new Error("Each targeted research follow-up requires a separate Risk Auditor review.");
      }
      const decision = riskReviewInput.decision;
      if (!["passed", "needs_review", "rejected"].includes(String(decision))) {
        throw new Error("Risk Auditor research follow-up decision must be passed, needs_review or rejected.");
      }
      const passed = decision === "passed" && riskReviewInput.passed === true;
      if ((decision === "passed") !== (riskReviewInput.passed === true)) {
        throw new Error("Risk Auditor pass status must match its decision.");
      }
      const explanation = cleanText(riskReviewInput.explanation, "Risk Auditor follow-up explanation", 600);
      const objections = Array.isArray(riskReviewInput.objections)
        ? riskReviewInput.objections.slice(0, 4).map((item) => cleanText(item, "Risk Auditor objection", 240))
        : [];
      const reviewCallId = cleanText(riskReviewInput.reviewCallId, "Risk review call ID", 120);
      const reviewModelId = cleanText(riskReviewInput.modelId, "Risk review model ID", 180);
      const reviewedAt = cleanText(riskReviewInput.reviewedAt, "Risk review timestamp", 40);
      if (!Number.isFinite(Date.parse(reviewedAt))) throw new Error("Risk Auditor follow-up review requires a valid review timestamp.");
      const outputHash = cleanText(riskReviewInput.outputHash, "Risk review output hash", 80);
      const reviewMaterial = { decision, passed, explanation, objections };
      if (!/^(?:sha256:)?[a-f0-9]{64}$/i.test(outputHash) || await sha256Json(reviewMaterial) !== outputHash) {
        throw new Error("Risk Auditor research follow-up output hash does not match its recorded review.");
      }
      const riskStatus = decision === "passed" && passed ? "passed" : decision === "rejected" ? "rejected" : "needs_review";
      const priority = Number.isInteger(candidate.priority) ? Math.max(1, Math.min(5, Number(candidate.priority))) : 3;
      const riskReview = {
        reviewerAgentId: "risk-auditor",
        decision,
        passed,
        reviewCallId,
        modelId: reviewModelId,
        reviewedAt: new Date(reviewedAt).toISOString(),
        explanation,
        objections,
        outputHash,
        provenanceType: "learning-review-model-output-hash",
      };
      const proposalMaterial = {
        title, objective, query, reason, expectedEvidence, priority,
        targetAgentId: "data-scout", taskType: "finance_research",
        sourceReferences: normalizedRefs, riskStatus, riskReview,
      };
      researchFollowups.push({
        proposalId: makeId("research"),
        reviewId,
        missionId,
        ...proposalMaterial,
        proposalHash: await sha256Json(proposalMaterial),
        status: riskStatus === "passed" ? "candidate" : riskStatus,
        createdAt,
        updatedAt: createdAt,
        approvedByAgentId: null,
        approvedAt: null,
        ownerApprovedAt: null,
        queueClaimId: null,
        queuedTaskId: null,
        queuedAt: null,
      });
    }

    const review = {
      reviewId, missionId, createdByAgentId: "commander",
      status: rules.some((rule) => rule.status === "needs_review") || researchFollowups.some((item) => item.status === "needs_review") ? "completed_with_review_needed" : "completed",
      summary, candidateCount: rules.length, researchFollowupCount: researchFollowups.length,
      blockedReasons: Array.isArray(input.blockedReasons) ? input.blockedReasons.slice(0, 5).map((item) => String(item).slice(0, 300)) : [],
      createdAt, completedAt: createdAt,
    };
    const trace = makeTrace("learning_review_completed", summary, "commander", missionId, { reviewId, candidateCount: rules.length, status: review.status });
    const tracesToWrite = [
      trace,
      ...researchFollowups.map((proposal) => makeTrace(
        "research_followup_proposed",
        "Evolution Agent proposed an inactive, Risk-reviewed Data Scout follow-up; no task was queued.",
        "evolution-agent", missionId,
        { proposalId: proposal.proposalId, proposalHash: proposal.proposalHash, riskStatus: proposal.riskStatus, sourceReferenceCount: Array.isArray(proposal.sourceReferences) ? proposal.sourceReferences.length : 0 },
      )),
    ];
    await this.write(["learningReviews", "doctrine", "researchFollowups", "trace"], (tx) => {
      tx.objectStore("learningReviews").add(review);
      for (const rule of rules) tx.objectStore("doctrine").add(rule);
      for (const proposal of researchFollowups) tx.objectStore("researchFollowups").add(proposal);
      for (const item of tracesToWrite) tx.objectStore("trace").add(item);
    });
    return { review, rules, researchFollowups };
  }

  async listResearchFollowups(input: { missionId?: string | null; status?: string | null; limit?: number } = {}): Promise<Array<Record<string, unknown>>> {
    const [all, tasks] = await Promise.all([
      this.getAll<Record<string, unknown>>("researchFollowups"),
      this.getAll<Record<string, unknown>>("tasks"),
    ]);
    return sortedNewest(all.filter((item) =>
      (!input.missionId || item.missionId === input.missionId) &&
      (!input.status || item.status === input.status)
    ), input.limit ?? 100).map((proposal) => {
      const task = typeof proposal.queuedTaskId === "string"
        ? tasks.find((item) => item.taskId === proposal.queuedTaskId && item.missionId === proposal.missionId)
        : null;
      return task ? {
        ...proposal,
        taskStatus: task.status,
        taskVerificationStatus: task.verificationStatus ?? "not_recorded",
        taskCompletedAt: task.completedAt ?? null,
      } : proposal;
    });
  }

  private async assertResearchFollowupIntegrity(proposal: Record<string, unknown>): Promise<void> {
    const missionId = cleanText(proposal.missionId, "research follow-up missionId", 100);
    const mission = await this.getOne<Record<string, unknown>>("missions", missionId);
    if (!mission) throw new Error("Research follow-up mission no longer exists.");
    const sourceReferences = Array.isArray(proposal.sourceReferences)
      ? proposal.sourceReferences as Array<{ type: string; id: string }>
      : [];
    if (sourceReferences.length < 1 || sourceReferences.length > 8) throw new Error("Research follow-up source references are missing or invalid.");
    const [facts, calculations, tasks, runs, traces, vetoes] = await Promise.all([
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("calculations"),
      this.getAll<Record<string, unknown>>("tasks"),
      this.getAll<Record<string, unknown>>("runs"),
      this.getAll<Record<string, unknown>>("trace"),
      this.getAll<Record<string, unknown>>("riskVetoes"),
    ]);
    for (const ref of sourceReferences) {
      const exists = ref.type === "evidence"
        ? facts.some((item) => item.factId === ref.id && item.missionId === missionId)
        : ref.type === "calculation"
          ? calculations.some((item) => item.calcId === ref.id && item.missionId === missionId)
          : ref.type === "task"
            ? tasks.some((item) => item.taskId === ref.id && item.missionId === missionId)
            : ref.type === "run"
              ? runs.some((item) => item.runId === ref.id && item.missionId === missionId)
              : ref.type === "trace"
                ? traces.some((item) => item.traceId === ref.id && item.missionId === missionId)
                : false;
      if (!exists) throw new Error("Research follow-up source reference is no longer available: " + ref.type + "/" + ref.id);
      if (ref.type === "calculation") {
        const calc = calculations.find((item) => item.calcId === ref.id && item.missionId === missionId)!;
        const hashes = await sha256Json(calc.inputs) === calc.inputHash && await sha256Json(calc.result) === calc.resultHash;
        const expected = recalculateStoredCalculation(String(calc.operation), calc.inputs as Record<string, unknown>);
        const recomputed = Boolean(expected) && Object.entries(expected ?? {}).every(([key, value]) => {
          const actual = (calc.result as Record<string, unknown>)?.[key];
          return typeof value === "number" ? nearNumber(actual, value) : JSON.stringify(actual) === JSON.stringify(value);
        });
        if (!hashes || !recomputed) throw new Error("Research follow-up calculation failed integrity or independent recomputation.");
      }
    }
    const gapStillExists = sourceReferences.some((ref) => {
      if (ref.type === "evidence") {
        const item = facts.find((value) => value.factId === ref.id && value.missionId === missionId);
        return Boolean(item && isActionableResearchGapRecord({ type: "evidence", freshness: item.freshness }));
      }
      if (ref.type === "task") {
        const item = tasks.find((value) => value.taskId === ref.id && value.missionId === missionId);
        return Boolean(item && isActionableResearchGapRecord({
          type: "task", status: item.status, verificationStatus: item.verificationStatus,
          evidenceRefs: item.evidenceRefs,
        }));
      }
      if (ref.type === "run") {
        const item = runs.find((value) => value.runId === ref.id && value.missionId === missionId);
        return Boolean(item && isActionableResearchGapRecord({ type: "run", status: item.status }));
      }
      if (ref.type === "trace") {
        const item = traces.find((value) => value.traceId === ref.id && value.missionId === missionId);
        return Boolean(item && isActionableResearchGapRecord({
          type: "trace", eventType: item.eventType, summary: item.summary,
        }));
      }
      return false;
    });
    if (!gapStillExists) {
      throw new Error("The targeted research gap has been resolved or is no longer supported by the cited source records.");
    }
    const riskReview = proposal.riskReview && typeof proposal.riskReview === "object"
      ? proposal.riskReview as Record<string, unknown> : {};
    const decision = String(riskReview.decision ?? "");
    const passed = riskReview.passed === true;
    if (riskReview.reviewerAgentId !== "risk-auditor" || decision !== "passed" || !passed) {
      throw new Error("Research follow-up requires a passing independent Risk Auditor review.");
    }
    const reviewMaterial = {
      decision,
      passed,
      explanation: String(riskReview.explanation ?? ""),
      objections: Array.isArray(riskReview.objections) ? riskReview.objections : [],
    };
    if (typeof riskReview.outputHash !== "string" || await sha256Json(reviewMaterial) !== riskReview.outputHash) {
      throw new Error("Research follow-up Risk review output hash changed.");
    }
    const proposalMaterial = {
      title: proposal.title,
      objective: proposal.objective,
      query: proposal.query,
      reason: proposal.reason,
      expectedEvidence: proposal.expectedEvidence,
      priority: proposal.priority,
      targetAgentId: proposal.targetAgentId,
      taskType: proposal.taskType,
      sourceReferences,
      riskStatus: proposal.riskStatus,
      riskReview,
    };
    if (proposal.riskStatus !== "passed" || typeof proposal.proposalHash !== "string"
      || await sha256Json(proposalMaterial) !== proposal.proposalHash) {
      throw new Error("Research follow-up proposal hash changed after Risk Auditor review.");
    }
    if (vetoes.some((item) => item.missionId === missionId && item.critical === true && item.status === "open")) {
      throw new Error("An open critical Risk Auditor veto blocks this research follow-up.");
    }
  }

  async validateQueuedResearchFollowupExecution(
    proposalIdInput: string,
    taskIdInput: string,
  ): Promise<Record<string, unknown>> {
    const proposalId = cleanText(proposalIdInput, "research follow-up proposalId", 120);
    const taskId = cleanText(taskIdInput, "research follow-up taskId", 120);
    const [proposal, task] = await Promise.all([
      this.getOne<Record<string, unknown>>("researchFollowups", proposalId),
      this.getOne<Record<string, unknown>>("tasks", taskId),
    ]);
    if (!proposal || !task) {
      throw new Error("Targeted research execution requires an existing stored proposal and Data Scout task.");
    }
    assertQueuedResearchFollowupExecutionMatches(proposal, task, proposalId, taskId);
    // Re-check current source records, both review/proposal hashes and open
    // critical vetoes immediately before the only permitted network operation.
    await this.assertResearchFollowupIntegrity(proposal);
    return {
      valid: true,
      proposalId,
      taskId,
      proposalHash: proposal.proposalHash,
      query: proposal.query,
    };
  }

  async decideResearchFollowup(
    proposalIdInput: string,
    decision: "approve" | "reject",
    input: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (input.actorAgentId !== "commander" || input.ownerApproval !== true) {
      throw new Error("A separate explicit owner action through Commander is required to approve or reject a research follow-up.");
    }
    const proposalId = cleanText(proposalIdInput, "research follow-up proposalId", 120);
    const proposal = await this.getOne<Record<string, unknown>>("researchFollowups", proposalId);
    if (!proposal) throw new Error("Research follow-up proposal was not found.");
    if (!["candidate", "needs_review"].includes(String(proposal.status))) {
      throw new Error("Only a pending research follow-up proposal can be decided.");
    }
    const timestamp = nowIso();
    if (decision === "reject") {
      const updated = {
        ...proposal,
        status: "rejected",
        decidedByAgentId: "commander",
        ownerApprovedAt: timestamp,
        decidedAt: timestamp,
        decisionReason: typeof input.reason === "string" ? input.reason.slice(0, 400) : "Rejected by Commander.",
        updatedAt: timestamp,
      };
      await this.write(["researchFollowups", "trace"], (tx) => {
        tx.objectStore("researchFollowups").put(updated);
        tx.objectStore("trace").add(makeTrace(
          "research_followup_rejected",
          "Commander rejected the proposed targeted Data Scout re-research request.",
          "commander", String(proposal.missionId),
          { proposalId, proposalHash: proposal.proposalHash },
        ));
      });
      return updated;
    }
    if (proposal.status !== "candidate" || proposal.riskStatus !== "passed") {
      throw new Error("A targeted research follow-up cannot be approved without a passing Risk Auditor review.");
    }
    await this.assertResearchFollowupIntegrity(proposal);
    const updated = {
      ...proposal,
      status: "approved",
      approvedByAgentId: "commander",
      approvedAt: timestamp,
      ownerApprovedAt: timestamp,
      updatedAt: timestamp,
    };
    await this.write(["researchFollowups", "trace"], (tx) => {
      tx.objectStore("researchFollowups").put(updated);
      tx.objectStore("trace").add(makeTrace(
        "research_followup_approved",
        "Commander and the owner explicitly approved an inactive targeted Data Scout research proposal. No task was queued.",
        "commander", String(proposal.missionId),
        { proposalId, proposalHash: proposal.proposalHash, targetAgentId: "data-scout" },
      ));
    });
    return updated;
  }

  async queueResearchFollowup(proposalIdInput: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (input.actorAgentId !== "commander" || input.ownerApproval !== true) {
      throw new Error("A separate explicit owner action through Commander is required to queue a Data Scout task.");
    }
    const proposalId = cleanText(proposalIdInput, "research follow-up proposalId", 120);
    const proposal = await this.getOne<Record<string, unknown>>("researchFollowups", proposalId);
    if (!proposal) throw new Error("Research follow-up proposal was not found.");
    const missionId = cleanText(proposal.missionId, "research follow-up missionId", 100);
    const proposalStatus = String(proposal.status ?? "");
    if (!["approved", "queueing", "queued"].includes(proposalStatus)) {
      throw new Error("Approve the Risk-reviewed research proposal before creating its Data Scout task.");
    }
    await this.assertResearchFollowupIntegrity(proposal);

    const existingTasks = await this.getAll<Record<string, unknown>>("tasks");
    const existingTask = existingTasks.find((task) =>
      task.missionId === missionId &&
      task.agentId === "data-scout" &&
      task.input && typeof task.input === "object" &&
      (task.input as Record<string, unknown>).researchFollowupId === proposalId
    );
    if (existingTask) {
      const existingInput = existingTask.input as Record<string, unknown>;
      const sourceReferencesMatch = JSON.stringify(existingInput.sourceReferences) === JSON.stringify(proposal.sourceReferences);
      const taskMatchesProposal = existingTask.taskType === "finance_research"
        && existingTask.objective === proposal.objective
        && existingInput.requestType === "targeted_research_followup"
        && existingInput.proposalHash === proposal.proposalHash
        && existingInput.autoDispatch === false
        && sourceReferencesMatch;
      if (!taskMatchesProposal) {
        throw new Error("An existing Data Scout task does not match the approved research proposal; queue recovery was blocked.");
      }
      const recovered = {
        ...proposal, status: "queued", queuedTaskId: existingTask.taskId,
        queuedAt: proposal.queuedAt ?? existingTask.createdAt ?? nowIso(),
        queueClaimId: null, updatedAt: nowIso(),
      };
      await this.write(["researchFollowups", "trace"], (tx) => {
        tx.objectStore("researchFollowups").put(recovered);
        tx.objectStore("trace").add(makeTrace(
          "research_followup_queue_recovered",
          "Recovered an already-created manual Data Scout task for this research proposal.",
          "commander", missionId, { proposalId, taskId: existingTask.taskId },
        ));
      });
      return { proposal: recovered, task: existingTask, reused: true };
    }
    if (proposalStatus === "queued") {
      throw new Error("A queued research proposal has no matching Data Scout task; automatic recreation was blocked.");
    }
    const timestamp = nowIso();
    const queueClaimId = makeId("research-queue");
    let claimed = false;
    await this.write(["researchFollowups"], (tx) => {
      const store = tx.objectStore("researchFollowups");
      const request = store.get(proposalId);
      request.onsuccess = () => {
        const current = request.result as Record<string, unknown> | undefined;
        if (!current) throw new Error("Research follow-up proposal was not found during queue claim.");
        if (current.status === "approved") {
          store.put({ ...current, status: "queueing", queueClaimId, queueClaimedAt: timestamp, updatedAt: timestamp });
          claimed = true;
          return;
        }
        if (current.status === "queueing") {
          const claimedAt = Date.parse(String(current.queueClaimedAt ?? ""));
          if (!Number.isFinite(claimedAt) || Date.now() - claimedAt > 120_000) {
            store.put({ ...current, status: "queueing", queueClaimId, queueClaimedAt: timestamp, updatedAt: timestamp });
            claimed = true;
          }
        }
      };
    });
    if (!claimed) {
      throw new Error("Another Commander action is already queueing this research proposal. Refresh the proposal state before retrying.");
    }
    try {
      const task = await this.enqueueTask(missionId, {
        agentId: "data-scout",
        requestedByAgentId: "commander",
        taskType: "finance_research",
        complexity: "standard",
        priority: Number(proposal.priority ?? 3),
        objective: String(proposal.objective),
        input: {
          requestType: "targeted_research_followup",
          targetAgentId: "data-scout",
          researchFollowupId: proposalId,
          proposalHash: proposal.proposalHash,
          query: proposal.query,
          reason: proposal.reason,
          expectedEvidence: proposal.expectedEvidence,
          sourceReferences: proposal.sourceReferences,
          autoDispatch: false,
        },
      });
      const completedAt = nowIso();
      const queued = {
        ...proposal,
        status: "queued",
        queueClaimId: null,
        queuedTaskId: task.taskId,
        queuedAt: completedAt,
        updatedAt: completedAt,
      };
      await this.write(["researchFollowups", "trace"], (tx) => {
        tx.objectStore("researchFollowups").put(queued);
        tx.objectStore("trace").add(makeTrace(
          "research_followup_task_queued",
          "Commander placed the approved targeted research request in the manual Data Scout queue. Execution has not started.",
          "commander", missionId, { proposalId, taskId: task.taskId, proposalHash: proposal.proposalHash, automaticDispatch: false },
        ));
      });
      return { proposal: queued, task, reused: false };
    } catch (error) {
      await this.write(["researchFollowups"], (tx) => {
        const store = tx.objectStore("researchFollowups");
        const request = store.get(proposalId);
        request.onsuccess = () => {
          const current = request.result as Record<string, unknown> | undefined;
          if (current?.status === "queueing" && current.queueClaimId === queueClaimId) {
            store.put({ ...current, status: "approved", queueClaimId: null, queueClaimedAt: null, updatedAt: nowIso() });
          }
        };
      });
      throw error;
    }
  }

  async decideDoctrine(ruleIdInput: string, decision: "approve" | "reject", input: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (input.actorAgentId !== "commander") throw new Error("Only Commander may approve or reject a doctrine rule.");
    const ruleId = cleanText(ruleIdInput, "ruleId", 120);
    const rule = await this.getOne<Record<string, unknown>>("doctrine", ruleId);
    if (!rule) throw new Error("Doctrine candidate was not found.");
    if (rule.status !== "candidate" && rule.status !== "needs_review") throw new Error("Only a pending doctrine candidate can be decided.");
    const timestamp = nowIso();
    if (decision === "reject") {
      const updated = { ...rule, status: "rejected", approvedByAgentId: "commander", decidedAt: timestamp, decisionReason: typeof input.reason === "string" ? input.reason.slice(0, 400) : "Rejected by Commander." };
      await this.write(["doctrine", "trace"], (tx) => {
        tx.objectStore("doctrine").put(updated);
        tx.objectStore("trace").add(makeTrace("doctrine_candidate_rejected", "Commander rejected doctrine candidate " + ruleId + ".", "commander", String(rule.missionId), { ruleId }));
      });
      return updated;
    }
    if (rule.status !== "candidate" || rule.riskStatus !== "passed") throw new Error("Doctrine activation requires a Risk Auditor-passed candidate.");
    const material = { title: rule.title, ruleText: rule.ruleText, scope: rule.scope, agentIds: rule.agentIds, sourceReferences: rule.sourceReferences };
    if (await sha256Json(material) !== rule.ruleHash) throw new Error("Doctrine candidate hash changed after Risk Auditor review.");
    const [facts, calculations, vetoes] = await Promise.all([
      this.getAll<Record<string, unknown>>("evidence"),
      this.getAll<Record<string, unknown>>("calculations"),
      this.getAll<Record<string, unknown>>("riskVetoes"),
    ]);
    const missionId = String(rule.missionId);
    if (vetoes.some((item) => item.missionId === missionId && item.critical === true && item.status === "open")) {
      throw new Error("Open critical Risk Auditor vetoes block doctrine approval.");
    }
    const refs = Array.isArray(rule.sourceReferences) ? rule.sourceReferences as Array<{ type: string; id: string }> : [];
    for (const ref of refs) {
      if (ref.type === "evidence") {
        const fact = facts.find((item) => item.factId === ref.id && item.missionId === missionId);
        if (!fact || !fact.freshness || (fact.freshness as Record<string, unknown>).status !== "fresh" || Date.parse(String((fact.freshness as Record<string, unknown>).expiresAt ?? "")) < Date.now()) {
          throw new Error("Doctrine source evidence became stale before Commander approval.");
        }
      } else if (ref.type === "calculation") {
        const calc = calculations.find((item) => item.calcId === ref.id && item.missionId === missionId);
        if (!calc || await sha256Json(calc.inputs) !== calc.inputHash || await sha256Json(calc.result) !== calc.resultHash) throw new Error("Doctrine calculation changed before Commander approval.");
        const expected = recalculateStoredCalculation(String(calc.operation), calc.inputs as Record<string, unknown>);
        if (!expected || !Object.entries(expected).every(([key, value]) => typeof value === "number" ? nearNumber((calc.result as Record<string, unknown>)?.[key], value) : JSON.stringify((calc.result as Record<string, unknown>)?.[key]) === JSON.stringify(value))) {
          throw new Error("Doctrine calculation failed independent recomputation before approval.");
        }
      }
    }
    const agentIds = rule.agentIds as string[];
    const evidenceIds = refs.filter((ref) => ref.type === "evidence").map((ref) => ref.id);
    const memoryRecords = agentIds.map((agentId) => ({
      memoryId: makeId("mem"), agentId, createdByAgentId: "commander",
      memoryType: "validated_rule", title: String(rule.title), content: String(rule.ruleText),
      evidenceIds, confidence: 0.6, importance: 0.7, source: "commander-approved-doctrine",
      missionId, visibility: "private", createdAt: timestamp,
    }));
    const updated = { ...rule, status: "approved", approvedByAgentId: "commander", approvedAt: timestamp, decidedAt: timestamp };
    await this.write(["doctrine", "memories", "trace"], (tx) => {
      tx.objectStore("doctrine").put(updated);
      for (const memory of memoryRecords) tx.objectStore("memories").add(memory);
      tx.objectStore("trace").add(makeTrace("doctrine_rule_approved", "Commander approved an evidence-linked doctrine rule into selected private agent memories.", "commander", missionId, { ruleId, agentIds, evidenceCount: evidenceIds.length }));
    });
    return { ...updated, memoriesCreated: memoryRecords.length };
  }

  async request(path: string, method: "GET" | "POST" = "GET", body: Record<string, unknown> = {}): Promise<unknown> {
    await this.initialize();
    const url = new URL(path, "https://darkfinmo-browser-agent-os.invalid");
    const route = url.pathname;
    const limit = (fallback: number) => Math.max(1, Math.min(250, Number(url.searchParams.get("limit") ?? fallback) || fallback));
    if (method === "GET" && route === "/health") return { service: "darkfinmo-agent-os-browser", mode: "browser_local", status: "ok", database: BROWSER_AGENT_OS_DB_NAME, schemaVersion: BROWSER_AGENT_OS_SCHEMA_VERSION };
    if (method === "GET" && route === "/snapshot") return this.snapshot();
    if (method === "GET" && route === "/cloud-snapshot/binding") return this.cloudSnapshotBinding();
    if (method === "POST" && route === "/cloud-snapshot/bind-account") return this.bindCloudSnapshotAccount(body);
    if (method === "GET" && route === "/cloud-snapshot/export") return this.exportCloudSnapshot();
    if (method === "POST" && route === "/cloud-snapshot/restore") return this.restoreCloudSnapshot(body.snapshot, body.ownerUserId);
    if (method === "GET" && route === "/agents") return { agents: await this.listAgents() };
    if (method === "POST" && route === "/agents/status") return this.setAgentStatus(body);
    if (method === "GET" && route === "/missions") return { missions: await this.listMissions(limit(80)) };
    if (method === "GET" && route === "/dispatch-checkpoints") return { checkpoints: await this.listDispatchCheckpoints(limit(100)) };
    if (method === "POST" && route === "/dispatch-checkpoints/reconcile") return this.reconcileDispatchCheckpoint(body);
    if (method === "GET" && route === "/handoffs") {
      const projection = createBrowserAgentOSHandoffProjection({ core: this });
      return projection.project({
        missionLimit: limit(80),
        taskLimit: Math.max(1, Math.min(1000, Number(url.searchParams.get("taskLimit") ?? 250) || 250)),
        evidenceLimit: limit(100),
        modelInvocationLimit: limit(200),
        executionReceiptLimit: limit(200),
      });
    }
    if (method === "POST" && route === "/missions") return this.createMission(body);
    const taskMatch = route.match(/^\/missions\/([^/]+)\/tasks$/);
    if (method === "POST" && taskMatch) return this.enqueueTask(decodeURIComponent(taskMatch[1]), body);
    const delegatedTaskMatch = route.match(/^\/missions\/([^/]+)\/delegated-tasks$/);
    if (method === "POST" && delegatedTaskMatch) return this.enqueueDelegatedTasks(decodeURIComponent(delegatedTaskMatch[1]), body);
    if (method === "GET" && route === "/runs") return { runs: await this.listRuns({ agentId: url.searchParams.get("agentId"), limit: limit(100) }) };
    if (method === "GET" && route === "/verifications") return { verifications: await this.listStored("verifications", { missionId: url.searchParams.get("missionId"), taskId: url.searchParams.get("taskId"), limit: limit(100) }) };
    if (method === "GET" && route === "/risk-vetoes") return { vetoes: await this.listStored("riskVetoes", { missionId: url.searchParams.get("missionId"), limit: limit(100) }) };
    if (method === "GET" && route === "/tool-invocations") return { invocations: await this.listStored("toolInvocations", { taskId: url.searchParams.get("taskId"), agentId: url.searchParams.get("agentId"), limit: limit(100) }) };
    if (method === "GET" && route === "/trace") return { trace: await this.listTrace({ agentId: url.searchParams.get("agentId"), missionId: url.searchParams.get("missionId"), limit: limit(120) }) };
    if (method === "GET" && route === "/messages") return { messages: await this.listMessages({ agentId: url.searchParams.get("agentId"), missionId: url.searchParams.get("missionId"), limit: limit(100) }) };
    if (method === "POST" && route === "/messages") return this.sendMessage(body);
    if (method === "POST" && route === "/messages/status") return this.updateMessageStatus(body);
    if (method === "GET" && route === "/memory") {
      const agentId = url.searchParams.get("agentId");
      if (!agentId) throw new Error("Private memory requests must specify one agentId.");
      return { agentId, memories: await this.listMemory(agentId, limit(60), url.searchParams.get("memoryType")) };
    }
    if (method === "GET" && route === "/memory/search") {
      const agentId = url.searchParams.get("agentId");
      if (!agentId) throw new Error("Private memory search must specify one agentId.");
      return {
        agentId,
        query: url.searchParams.get("q") ?? "",
        memories: await this.searchMemory(agentId, url.searchParams.get("q") ?? "", limit(30), url.searchParams.get("memoryType")),
      };
    }
    if (method === "POST" && route === "/memory") return this.recordMemory(body);
    if (method === "GET" && route === "/workspaces") return { workspaces: await this.listWorkspaces() };
    const workspaceMatch = route.match(new RegExp("^/workspaces/([^/]+)$"));
    if (method === "GET" && workspaceMatch) return this.getWorkspace(decodeURIComponent(workspaceMatch[1]), limit(40));
    if (method === "POST" && route === "/workspaces/entries") return this.createWorkspaceEntry(body);
    if (method === "GET" && route === "/skills") return { skills: await this.listSkills(url.searchParams.get("agentId")) };
    if (method === "GET" && route === "/tools") return { tools: await this.listTools(url.searchParams.get("agentId")) };
    if (method === "GET" && route === "/evidence") return { evidence: await this.listStored("evidence", { missionId: url.searchParams.get("missionId"), limit: limit(100) }) };
    if (method === "GET" && route === "/evidence/claim-candidates") {
      const missionId = url.searchParams.get("missionId");
      if (!missionId) throw new Error("Evidence claim-candidate lookup requires one mission ID.");
      return this.listEvidenceClaimCandidates(missionId, url.searchParams.get("sourceTaskId"));
    }
    if (method === "GET" && route === "/evidence/claim-dispositions") {
      const missionId = url.searchParams.get("missionId");
      if (!missionId) throw new Error("Evidence claim-disposition lookup requires one mission ID.");
      return { dispositions: await this.listEvidenceClaimDispositions({
        missionId,
        sourceTaskId: url.searchParams.get("sourceTaskId"),
        candidateId: url.searchParams.get("candidateId"),
        limit: limit(100),
      }) };
    }
    if (method === "POST" && route === "/evidence/claim-dispositions") return this.recordEvidenceClaimDisposition(body);
    if (method === "GET" && route === "/quant-source-candidates") {
      const missionId = url.searchParams.get("missionId");
      if (!missionId) throw new Error("Quant source-candidate lookup requires one mission ID.");
      return this.listQuantSourceCandidates(missionId, url.searchParams.get("sourceTaskId"));
    }
    if (method === "GET" && route === "/calculations") return { calculations: await this.listStored("calculations", { missionId: url.searchParams.get("missionId"), limit: limit(100) }) };
    if (method === "GET" && route === "/artifacts") return { artifacts: await this.listStored("artifacts", { missionId: url.searchParams.get("missionId"), limit: limit(100) }) };
    if (method === "GET" && route === "/round-table") return { debates: await this.listStored("debates", { missionId: url.searchParams.get("missionId"), limit: limit(50) }) };
    if (method === "GET" && route === "/round-table/status") return { status: "browser_local_ready", enabled: true, maximumRounds: 2, specialistReviewsPerRound: 4, quantRevisions: 1, commanderDecisions: 1, approvalScope: "staging_only" };
    if (method === "POST" && route === "/round-table/debate") return this.recordRoundTableDebate(body);
    if (method === "GET" && route === "/models") return { models: await this.listModels() };
    if (method === "GET" && route === "/models/status") return { connected: false, provider: "browser-local", runtimeName: "Shared Browser Model Centre", origin: "in-browser", ollamaVersion: null, checkedAt: null, hostProfile: {}, error: "Live WebGPU status is read directly from the shared page kernel." };
    if (method === "GET" && route === "/models/assignments") return { assignments: await this.listAssignments() };
    if (method === "GET" && route === "/models/benchmarks") return { benchmarks: await this.listStored("benchmarks", { limit: limit(30) }) };
    if (method === "POST" && route === "/models/register") return this.registerModel(body);
    if (method === "POST" && route === "/models/benchmarks") return this.recordModelBenchmark(body);
    if (method === "POST" && route === "/commissioning/reports") return this.recordCommissioningReport(body);
    if (method === "POST" && route === "/models/assign") return this.assignModel(body);
    if (method === "GET" && route === "/models/invocations") return { invocations: await this.listModelInvocations({
      missionId: url.searchParams.get("missionId"),
      taskId: url.searchParams.get("taskId"),
      agentId: url.searchParams.get("agentId"),
      limit: limit(100),
    }) };
    if (method === "POST" && route === "/models/recommend/v4") return this.recommendModelsV4(body);
    if (method === "GET" && route === "/models/task-evidence-history") {
      const agentId = url.searchParams.get("agentId");
      const taskType = url.searchParams.get("taskType");
      if (!agentId || !taskType) throw new Error("agentId and taskType are required for Browser Agent OS task-evidence history.");
      return this.listTaskModelEvidenceCohort({
        agentId,
        taskType,
        complexity: url.searchParams.get("complexity") ?? "unclassified",
        providerId: url.searchParams.get("providerId") ?? "browser-webgpu",
        providerKind: url.searchParams.get("providerKind") ?? "browser_webllm",
        maxAgeDays: url.searchParams.has("maxAgeDays") ? Number(url.searchParams.get("maxAgeDays")) : undefined,
        taskLimit: url.searchParams.has("taskLimit") ? Number(url.searchParams.get("taskLimit")) : undefined,
        requestedByAgentId: url.searchParams.get("requestedByAgentId") ?? "commander",
      });
    }    if (method === "GET" && route === "/models/task-evidence") {
      const taskId = url.searchParams.get("taskId");
      if (!taskId) throw new Error("taskId is required to inspect task-scoped model evidence.");
      return this.listTaskModelEvidence({ taskId, requestedByAgentId: url.searchParams.get("requestedByAgentId") ?? "commander", limit: limit(100), maxAgeDays: url.searchParams.has("maxAgeDays") ? Number(url.searchParams.get("maxAgeDays")) : undefined });
    }
    if (method === "POST" && route === "/runtime/model-invocations") return this.recordModelInvocation(body);
    if (method === "GET" && route === "/worker/status") {
      const history = await this.listStored("workerTicks", { limit: limit(15) });
      const latest = history[0];
      return { enabled: false, intervalSeconds: 0, maxTasksPerTick: 4, nextAgentIndex: Number(latest?.nextAgentIndex ?? 0), lastTickAt: typeof latest?.createdAt === "string" ? latest.createdAt : null, lastTickStatus: String(latest?.status ?? "manual_only"), lastTickSummary: latest ?? {}, updatedAt: typeof latest?.createdAt === "string" ? latest.createdAt : null, executionMode: "browser-foreground-manual", defaultEnabled: false, processRunning: false, automaticExecution: false, scope: "finance-only", history };
    }
    if (method === "POST" && route === "/worker/manual-cycle-record") return this.recordManualCycle(body);
    if (method === "GET" && route === "/learning/status") {
      const [reviews, rules] = await Promise.all([this.getAll<Record<string, unknown>>("learningReviews"), this.getAll<Record<string, unknown>>("doctrine")]);
      const latest = sortedNewest(reviews, 1)[0];
      const researchFollowups = await this.getAll<Record<string, unknown>>("researchFollowups");
      return {
        due: false, mode: "manual_browser_review", automaticReview: false, intervalSeconds: null,
        lastReviewAt: latest?.completedAt ?? null, nextReviewDueAt: null, latestReview: latest ?? null,
        pendingRules: rules.filter((item) => item.status === "candidate" || item.status === "needs_review").length,
        approvedRules: rules.filter((item) => item.status === "approved").length,
        pendingResearchFollowups: researchFollowups.filter((item) => ["candidate", "needs_review", "approved", "queueing"].includes(String(item.status))).length,
        queuedResearchFollowups: researchFollowups.filter((item) => item.status === "queued").length,
      };
    }
    if (method === "GET" && route === "/learning/impact") {
      const [tasks, runs, traces, evidence, calculations, doctrine] = await Promise.all([
        this.getAll<Record<string, unknown>>("tasks"),
        this.getAll<Record<string, unknown>>("runs"),
        this.getAll<Record<string, unknown>>("trace"),
        this.getAll<Record<string, unknown>>("evidence"),
        this.getAll<Record<string, unknown>>("calculations"),
        this.getAll<Record<string, unknown>>("doctrine"),
      ]);
      return createBrowserLearningImpactReport({ tasks, runs, traces, evidence, calculations, doctrine });
    }
    if (method === "GET" && route === "/performance/outcomes") {
      return this.operationalOutcomeReport();
    }
    if (method === "GET" && route === "/learning/reviews") return { reviews: await this.listStored("learningReviews", { limit: limit(30) }) };
    if (method === "GET" && route === "/learning/rules") return { rules: await this.listStored("doctrine", { limit: limit(60) }) };
    if (method === "GET" && route === "/learning/research-followups") {
      return { proposals: await this.listResearchFollowups({
        missionId: url.searchParams.get("missionId"),
        status: url.searchParams.get("status"),
        limit: limit(80),
      }) };
    }
    const queuedResearchValidation = route.match(
      new RegExp("^/learning/research-followups/([^/]+)/validate-queued-task$"),
    );
    if (method === "GET" && queuedResearchValidation) {
      const taskId = url.searchParams.get("taskId");
      if (!taskId) throw new Error("taskId is required to validate targeted research execution.");
      return this.validateQueuedResearchFollowupExecution(
        decodeURIComponent(queuedResearchValidation[1]),
        taskId,
      );
    }
    const researchFollowupAction = route.match(/^\/learning\/research-followups\/([^/]+)\/(approve|reject|queue)$/);
    if (method === "POST" && researchFollowupAction) {
      const proposalId = decodeURIComponent(researchFollowupAction[1]);
      const action = researchFollowupAction[2];
      if (action === "queue") return this.queueResearchFollowup(proposalId, body);
      return this.decideResearchFollowup(proposalId, action as "approve" | "reject", body);
    }
    if (method === "GET" && route === "/commissioning/reports") return { reports: await this.listStored("commissioningReports", { limit: limit(20) }) };
    if (method === "GET" && route === "/runtime/status") return { ready: true, mode: "browser-local", executionMode: "manual-user-triggered", automaticExecution: false, maxTasksPerClick: 1, maxToolStepsPerTask: 4, reason: "The page owns model inference; this worker persists task claims, checkpoints, tools and artifacts." };
    if (method === "POST" && route === "/runtime/claim-next") {
      if (body.taskId !== undefined && typeof body.taskId !== "string") {
        throw new Error("An exact task claim requires a valid task ID.");
      }
      if (body.autoDispatchOnly !== undefined && typeof body.autoDispatchOnly !== "boolean") {
        throw new Error("Automatic claim scope must be an explicit boolean.");
      }
      return this.claimNextTask(
        cleanText(body.agentId, "agentId", 40),
        typeof body.missionId === "string" ? body.missionId : null,
        {
          taskId: typeof body.taskId === "string" ? body.taskId : null,
          autoDispatchOnly: body.autoDispatchOnly === true,
        },
      );
    }
    if (method === "POST" && route === "/runtime/wait-children") return this.waitForChildren(body);
    const childTasksMatch = route.match(/^\/tasks\/([^/]+)\/children$/);
    if (method === "GET" && childTasksMatch) {
      const viewerAgentId = url.searchParams.get("agentId");
      if (!viewerAgentId) throw new Error("Child task inspection requires agentId.");
      return { parentTaskId: decodeURIComponent(childTasksMatch[1]), children: await this.listChildTasks(decodeURIComponent(childTasksMatch[1]), viewerAgentId) };
    }
    if (method === "GET" && route === "/runtime/context") {
      const agentId = url.searchParams.get("agentId");
      const taskId = url.searchParams.get("taskId");
      if (!agentId || !taskId) throw new Error("Runtime context requires agentId and taskId.");
      return this.getTaskContext(agentId, taskId);
    }
    if (method === "POST" && route === "/runtime/checkpoint") return this.saveCheckpoint(body);
    if (method === "POST" && route === "/runtime/invocations") return this.recordToolInvocation(body);
    if (method === "POST" && route === "/runtime/evidence") return this.recordEvidence(body);
    if (method === "POST" && route === "/runtime/calculations") return this.recordCalculation(body);
    if (method === "POST" && route === "/runtime/complete") return this.completeTask(body);
    if (method === "POST" && route === "/runtime/block-review") return this.blockTaskForReview(body);
    if (method === "POST" && route === "/runtime/fail") return this.failTask(body);
    if (method === "POST" && route === "/runtime/verify-task") return this.verifyTask(body);
    if (method === "GET" && route === "/runtime/tools") return { tools: await this.listTools() };
    if (method === "GET" && route === "/schedules") return { schedules: [] };
    if (method === "GET" && route === "/checkpoints") return { checkpoints: await this.listStored("checkpoints", { limit: limit(100) }) };
    if (method === "POST" && route === "/runtime/run-next") return { status: "blocked", reasonCode: "page_runtime_required", reason: "Run tasks through Mission Control's user-triggered page runtime so model inference, tool allowlists and the storage worker remain separated." };
    if (method === "POST" && route === "/worker/tick") return { status: "paused", reason: "Browser Agent OS automatic execution is disabled until the model gateway and safety commissioning phases are complete." };
    if (method === "POST" && route === "/worker/config") {
      if (body.enabled === true) throw new Error("Automatic Agent OS execution is not available until browser model and safety commissioning are complete.");
      return { enabled: false, intervalSeconds: 300, maxTasksPerTick: 1, nextAgentIndex: 0, lastTickAt: null, lastTickStatus: "not_commissioned", lastTickSummary: {}, updatedAt: nowIso(), executionMode: "browser-local", defaultEnabled: false, processRunning: false, automaticExecution: false, scope: "finance-only" };
    }
    if (method === "POST" && route === "/learning/run") return this.recordLearningReview(body);
    const doctrineMatch = route.match(/^\/learning\/rules\/([^/]+)\/(approve|reject)$/);
    if (method === "POST" && doctrineMatch) return this.decideDoctrine(decodeURIComponent(doctrineMatch[1]), doctrineMatch[2] as "approve" | "reject", body);
    if (method === "POST" && route.startsWith("/models/")) throw new Error("This Browser Model Centre operation has not been commissioned.");
    throw new Error("Browser Agent OS route is not available: " + method + " " + route);
  }
}
