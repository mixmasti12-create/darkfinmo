export const ENTITY_SCHEMA_VERSION = 1 as const;
export const ENTITY_MAX_GOALS = 60;
export const ENTITY_MAX_MEMORIES = 160;
export const ENTITY_RESEARCH_COOLDOWN_MS = 15 * 60 * 1000;

export type EntityStatus = "paused" | "running";
export type EntityGoalAction =
  | "audit-platform"
  | "check-local-model"
  | "search-public-web"
  | "reflect-memory";
export type EntityGoalStatus = "queued" | "in-progress" | "completed" | "blocked";
export type EntityMemoryKind = "observation" | "research" | "reflection";
export type EntityTaskDomain = "general" | "finance-news";
export type EntityCoreAgentId = "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence" | "evolution-agent";
const ENTITY_CAPABILITY_CHECKPOINT_AGENT_IDS: ReadonlySet<EntityCoreAgentId> = new Set([
  "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
]);
export interface EntityResearchMemoryDraft {
  title: string;
  content: string;
  source: string;
  sourceUrl?: string | null;
}
export type EntityTaskStatus =
  | "created" | "running" | "waiting-for-input" | "waiting-for-approval" | "delegated"
  | "completed" | "failed" | "interrupted";
export type EntityTaskCapabilityId =
  | "general.conversation-assistance"
  | "general.coding-assistance"
  | "general.public-web-research"
  | "general.local-document-analysis"
  | "general.first-party-experience-review"
  | "general.local-evidence-memory"
  | "general.github-readonly"
  | "general.render-readonly"
  | "general.connected-app-review"
  | "finance-news.direct-research"
  | "finance-news.commander-handoff";
export type EntityExecutionApprovalGate = "user-action" | "commander-human-review" | "local-model-opt-in";
export interface EntityExecutionPlanStep {
  stepId: string;
  instruction: string;
  expectedOutcome: string;
  agentId?: EntityCoreAgentId;
  executorId?: string;
  dependsOn?: string[];
}
export interface EntityExecutionPlan {
  version: 1;
  route: string;
  capabilityId: EntityTaskCapabilityId;
  approvalGate: EntityExecutionApprovalGate;
  createdAt: string;
  selectedAgentIds?: EntityCoreAgentId[];
  steps: EntityExecutionPlanStep[];
}
export interface EntityTaskBrief {
  summary: string;
  keyPoints: Array<{ text: string; sourceMemoryIds: string[] }>;
  uncertainties: string[];
  modelId: string;
  generatedAt: string;
}
export interface EntityTaskBriefDraft {
  summary: string;
  keyPoints: Array<{ text: string; sourceMemoryIds: readonly string[] }>;
  uncertainties: readonly string[];
  modelId: string;
}
export type EntityTaskTraceEventType = "task_created" | "status_changed" | "handoff_decision" | "handoff_mission_linked" | "brief_saved" | "mission_progress" | "execution_event";
export interface EntityTaskTraceEvent {
  eventId: string;
  taskId: string;
  traceId: string;
  eventType: EntityTaskTraceEventType;
  executionRunId?: string | null;
  fromStatus: EntityTaskStatus | null;
  status: EntityTaskStatus;
  occurredAt: string;
  summary: string;
  evidenceMemoryIds: string[];
  sequence?: number;
  orchestrationEventType?: string;
  agentId?: EntityCoreAgentId | null;
  stepId?: string | null;
  toolId?: string | null;
}
export interface EntityLinkedMissionExecutionReceipt {
  targetTaskId: string;
  receiptId: string;
  runId: string;
  agentId: Exclude<EntityCoreAgentId, "commander" | "evolution-agent">;
  outcome: "completed" | "failed" | "blocked" | "interrupted" | "waiting_for_input"
    | "waiting_for_approval" | "waiting_for_children" | "needs_review" | "cancelled" | "expired";
  verificationStatus: "passed" | "failed" | "pending" | "not_required" | "not_recorded";
  endedAtUtc: string;
  recordedAtUtc: string;
  resultHash: string | null;
  resultArtifactId: string | null;
}
export interface EntityLinkedMissionReceiptSummary {
  version: 1;
  sourceTaskId: string;
  coordinationMessageId: string;
  missionId: string;
  targetTaskCount: number;
  correlatedTaskCount: number;
  taskCoverage: "complete" | "partial";
  receiptCoverage: "complete" | "partial";
  receiptCount: number;
  receipts: readonly EntityLinkedMissionExecutionReceipt[];
  projectedAt: string;
}
export interface EntityLinkedMissionProgress {
  missionStatus: string;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  activeTasks: number;
  latestSummary: string | null;
  updatedAt: string;
  receiptSummary?: EntityLinkedMissionReceiptSummary;
}
export type EntityCapabilityCheckpointStatus = "started" | "completed" | "waiting" | "failed";

export interface EntityCapabilityCheckpointSource {
  title: string;
  url: string;
  snippet: string;
  publishedAt: string | null;
  retrievedAt: string;
  pageTitle?: string | null;
  pagePublishedAt?: string | null;
  pageRetrievedAt?: string | null;
  pageExcerpt?: string | null;
  pageStatus?: "search-snippet-only" | "retrieved-unverified" | null;
}

export interface EntityCapabilityCheckpointOutput {
  sources?: EntityCapabilityCheckpointSource[];
  warning?: string | null;
  analysis?: string | null;
  evidenceMemoryIds?: string[];
  /** Whitelisted Quant metadata used for deterministic integrity review; excludes raw source text and prices. */
  quantitativeReviewMaterial?: Record<string, unknown> | null;
  audit?: {
    reviewedSourceCount: number;
    acceptedSourceCount: number;
    rejectedSourceCount: number;
    sourceClaimsIndependentlyVerified: false;
  };
}

export interface EntityCapabilityCheckpoint {
  stageId: string;
  stageIndex: number;
  status: EntityCapabilityCheckpointStatus;
  inputFingerprint: string;
  agentId: EntityCoreAgentId | null;
  executorId: string;
  summary: string;
  evidenceMemoryIds: string[];
  output?: EntityCapabilityCheckpointOutput | null;
  attempt: number;
  recordedAt: string;
}

export interface EntityCanonicalPendingTaskEvent {
  idempotencyKey: string;
  eventType: string;
  status: string;
  summary: string | null;
  details: Record<string, unknown>;
}

export interface EntityCanonicalPendingTaskCheckpoint {
  idempotencyKey: string;
  sourceSequence: number;
  agentId: EntityCoreAgentId;
  stepId: string;
  phase: "started" | "progress" | "completed" | "waiting" | "failed";
  progress: number;
  state: Record<string, unknown>;
}

export interface EntityTaskRecord {
  taskId: string;
  traceId: string;
  conversationId?: string | null;
  query: string;
  domain: EntityTaskDomain;
  capabilityId: EntityTaskCapabilityId;
  status: EntityTaskStatus;
  summary: string | null;
  evidenceMemoryIds: string[];
  modelBrief?: EntityTaskBrief | null;
  coordinationMessageId?: string | null;
  handoffDecisionReceipt?: EntityHandoffDecisionReceipt | null;
  handoffMissionLinkReceipt?: EntityHandoffMissionLinkReceipt | null;
  linkedMissionId?: string | null;
  linkedMissionProgress?: EntityLinkedMissionProgress | null;
  executionPlan?: EntityExecutionPlan | null;
  executionRunId?: string | null;
  resumeAttempts?: number;
  lastResumedAt?: string | null;
  executionSessionId?: string | null;
  executionHeartbeatAt?: string | null;
  capabilityCheckpoints?: EntityCapabilityCheckpoint[];
  capabilityInputFingerprint?: string | null;
  canonicalTaskId?: string | null;
  canonicalAccountId?: string | null;
  canonicalCreateIdempotencyKey?: string | null;
  canonicalTaskVersion?: number;
  canonicalCheckpointSequence?: number;
  canonicalPendingEvents?: EntityCanonicalPendingTaskEvent[];
  canonicalPendingCheckpoints?: EntityCanonicalPendingTaskCheckpoint[];
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}
export interface EntityTaskDraft {
  taskId?: string;
  traceId?: string;
  conversationId?: string | null;
  executionSessionId?: string | null;
  query: string;
  domain: EntityTaskDomain;
  capabilityId: EntityTaskCapabilityId;
  executionPlan?: EntityExecutionPlan | null;
}

/** Source-owned, immutable decision receipt for one Entity Core → Commander handoff. */
export interface EntityHandoffDecisionReceipt {
  version: 1;
  receiptId: string;
  sourceTaskId: string;
  coordinationMessageId: string;
  outcome: "accepted" | "rejected" | "expired";
  missionId: string | null;
  recordedAtUtc: string;
  expiresAtUtc: string | null;
  reasonCode: "commander_accepted" | "commander_rejected" | "approval_window_expired";
}

/** Separate immutable proof that the accepted decision was linked to one target mission. */
export interface EntityHandoffMissionLinkReceipt {
  version: 1;
  receiptId: string;
  sourceTaskId: string;
  coordinationMessageId: string;
  missionId: string;
  linkedAtUtc: string;
}

/**
 * Derive one terminal handoff decision from the exact addressed Coordination Bus
 * message. The function is read-only and does not trust the subject/body as IDs.
 */
export function createEntityHandoffDecisionReceipt(
  task: EntityTaskRecord,
  message: Record<string, unknown>,
): EntityHandoffDecisionReceipt | null {
  if (!task || task.status !== "waiting-for-approval"
    || task.domain !== "finance-news"
    || task.capabilityId !== "finance-news.commander-handoff") return null;
  const messageId = typeof message.messageId === "string" ? message.messageId.trim() : "";
  const sourceTaskId = typeof message.entityTaskRef === "string" ? message.entityTaskRef.trim() : "";
  if (!messageId || messageId !== task.coordinationMessageId || sourceTaskId !== task.taskId
    || message.senderSystem !== "entity-core" || message.senderId !== "entity-core"
    || message.recipientSystem !== "agent-os" || message.recipientId !== "commander"
    || message.messageType !== "handoff") return null;
  const updatedAt = typeof message.updatedAt === "string" ? Date.parse(message.updatedAt) : Number.NaN;
  if (!Number.isFinite(updatedAt)) return null;
  const decisionTimestamp = typeof message.decisionRecordedAtUtc === "string"
    ? Date.parse(message.decisionRecordedAtUtc) : updatedAt;
  if (!Number.isFinite(decisionTimestamp) || decisionTimestamp > updatedAt) return null;
  const recordedAtUtc = new Date(decisionTimestamp).toISOString();
  const expiryValue = typeof message.expiresAtUtc === "string" ? message.expiresAtUtc : null;
  const expiryTime = expiryValue ? Date.parse(expiryValue) : Number.NaN;
  const expiresAtUtc = Number.isFinite(expiryTime) ? new Date(expiryTime).toISOString() : null;
  let outcome: EntityHandoffDecisionReceipt["outcome"];
  let missionId: string | null = null;
  let reasonCode: EntityHandoffDecisionReceipt["reasonCode"];
  if (message.status === "accepted" || message.status === "completed") {
    if (message.status === "completed") {
      const reference = typeof message.missionRef === "string" ? message.missionRef.trim() : "";
      if (!reference) return null;
    }
    if (expiresAtUtc && Date.parse(expiresAtUtc) <= decisionTimestamp) return null;
    outcome = "accepted";
    // This receipt records the immutable human decision. The target mission
    // link is a separate field on EntityTaskRecord and is committed later.
    missionId = null;
    reasonCode = "commander_accepted";
  } else if (message.status === "rejected") {
    if (expiresAtUtc && Date.parse(expiresAtUtc) <= decisionTimestamp) return null;
    outcome = "rejected";
    reasonCode = "commander_rejected";
  } else if (message.status === "expired") {
    if (!expiresAtUtc || Date.parse(expiresAtUtc) > decisionTimestamp) return null;
    outcome = "expired";
    reasonCode = "approval_window_expired";
  } else {
    return null;
  }
  return Object.freeze({
    version: 1,
    receiptId: "handoff-decision:" + cleanText(messageId, 180),
    sourceTaskId: task.taskId,
    coordinationMessageId: messageId,
    outcome,
    missionId,
    recordedAtUtc,
    expiresAtUtc,
    reasonCode,
  });
}

/**
 * Create a distinct immutable receipt for the later mission link. The decision
 * receipt remains unchanged, so a restart between approval and mission creation
 * can persist/recover the two steps independently.
 */
export function createEntityHandoffMissionLinkReceipt(
  task: EntityTaskRecord,
  message: Record<string, unknown>,
  targetMission: {
    missionId: string;
    scope?: string;
    sourceEntityTaskId?: string | null;
    sourceCoordinationMessageId?: string | null;
  },
  decisionReceipt: EntityHandoffDecisionReceipt | null = task.handoffDecisionReceipt ?? null,
): EntityHandoffMissionLinkReceipt | null {
  if (!task || task.status !== "waiting-for-approval"
    || task.domain !== "finance-news"
    || task.capabilityId !== "finance-news.commander-handoff"
    || !decisionReceipt || decisionReceipt.outcome !== "accepted"
    || decisionReceipt.sourceTaskId !== task.taskId
    || decisionReceipt.coordinationMessageId !== task.coordinationMessageId
    || decisionReceipt.missionId !== null) return null;
  const messageId = typeof message.messageId === "string" ? message.messageId.trim() : "";
  const sourceTaskId = typeof message.entityTaskRef === "string" ? message.entityTaskRef.trim() : "";
  const missionId = typeof message.missionRef === "string" ? message.missionRef.trim() : "";
  const linkedAt = typeof message.updatedAt === "string" ? Date.parse(message.updatedAt) : Number.NaN;
  const decisionAt = typeof message.decisionRecordedAtUtc === "string"
    ? Date.parse(message.decisionRecordedAtUtc) : Number.NaN;
  if (message.status !== "completed"
    || message.senderSystem !== "entity-core" || message.senderId !== "entity-core"
    || message.recipientSystem !== "agent-os" || message.recipientId !== "commander"
    || message.messageType !== "handoff"
    || !messageId || messageId !== task.coordinationMessageId
    || sourceTaskId !== task.taskId
    || !missionId || missionId.length > 120
    || !targetMission || targetMission.scope !== "finance_only"
    || targetMission.missionId !== missionId
    || targetMission.sourceEntityTaskId !== task.taskId
    || targetMission.sourceCoordinationMessageId !== messageId
    || !Number.isFinite(linkedAt) || !Number.isFinite(decisionAt)
    || decisionAt !== Date.parse(decisionReceipt.recordedAtUtc)
    || linkedAt < decisionAt) return null;
  return Object.freeze({
    version: 1,
    receiptId: "handoff-mission-link:" + cleanText(messageId, 180),
    sourceTaskId: task.taskId,
    coordinationMessageId: messageId,
    missionId: cleanText(missionId, 120),
    linkedAtUtc: new Date(linkedAt).toISOString(),
  });
}


export interface EntityGoalProposal {
  title: string;
  rationale: string;
  action: EntityGoalAction;
  query?: string;
  priority: 1 | 2 | 3;
}
export interface EntityGoal extends EntityGoalProposal {
  id: string;
  status: EntityGoalStatus;
  origin: "local-model" | "fallback-policy";
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  outcome: string | null;
}
export interface EntityMemoryItem {
  id: string;
  kind: EntityMemoryKind;
  title: string;
  content: string;
  source: string;
  sourceUrl: string | null;
  confidence: number;
  verification: "system-observation" | "unverified-source" | "internal-reflection";
  recordedAt: string;
}
export interface EntityAgentMemoryItem extends EntityMemoryItem {
  evidenceRefs: string[];
}
export interface EntityAgentMemoryDraft {
  title: string;
  content: string;
  source?: string;
  evidenceRefs?: string[];
}
export interface EntityAgentCheckpoint {
  /** Stable source-owned checkpoint reference, reused across its lifecycle updates. */
  checkpointId?: string;
  /** The exact Entity Core execution attempt that owns this checkpoint. */
  executionRunId?: string | null;
  agentId: EntityCoreAgentId;
  taskId: string;
  traceId: string;
  stepId: string;
  phase: "started" | "completed" | "failed";
  attempt: number;
  recordedAt: string;
  state: Record<string, unknown>;
}

export type EntityCoreToolInvocationStatus = "started" | "succeeded" | "failed" | "interrupted";
export interface EntityCoreToolInvocation {
  invocationId: string;
  taskId: string;
  traceId: string;
  executionRunId: string;
  stepId: string;
  agentId: EntityCoreAgentId;
  toolId: string;
  capabilityId: string;
  contractId?: string | null;
  permissionKeys: string[];
  inputHash: string;
  outputHash?: string | null;
  status: EntityCoreToolInvocationStatus;
  startedAtUtc: string;
  endedAtUtc?: string | null;
  durationMs?: number;
  resultDisposition?: "completed" | "blocked" | "waiting_for_input" | "waiting_for_approval" | "failed";
  errorCode?: string | null;
}

export interface EntityCoreExecutionVerificationCheck {
  checkId: string;
  status: "passed" | "failed" | "not_applicable";
}

export interface EntityCoreExecutionVerification {
  verificationId: string;
  taskId: string;
  traceId: string;
  executionRunId: string;
  reviewerAgentId: "risk-auditor";
  reviewedAgentId: EntityCoreAgentId;
  reviewedStepId: string;
  reviewScope: "source-provenance" | "quantitative-output-integrity";
  verificationStatus: "passed" | "failed";
  reviewedOutputHash: string;
  reviewOutputHash: string;
  reviewChecks?: EntityCoreExecutionVerificationCheck[];
  /** Neither provenance nor structural integrity checks establish the truth of underlying publisher or market claims. */
  claimsIndependentlyVerified: false;
  evidenceRefs: string[];
  recordedAtUtc: string;
}

export interface EntityAgentWorkspaceArtifact {
  id: string;
  stepId: string;
  title: string;
  content: string;
  evidenceRefs: string[];
  recordedAt: string;
}
export interface EntityAgentWorkspaceArtifactDraft {
  title: string;
  content: string;
  evidenceRefs?: string[];
}
export interface EntityAgentWorkspace {
  agentId: EntityCoreAgentId;
  taskId: string;
  traceId: string;
  artifacts: EntityAgentWorkspaceArtifact[];
  updatedAt: string;
}
export interface EntityMemoryRetrievalResult {
  memory: EntityMemoryItem;
  relevanceScore: number;
  matchedTerms: string[];
}
export interface EntityObservation {
  title: string;
  content: string;
  source: string;
  sourceUrl?: string;
}
export type EntityHypothesisStatus = "needs-corroboration" | "contested";
export interface EntityHypothesisProposal {
  statement: string;
  rationale: string;
  supportingMemoryIds: string[];
  contradictingMemoryIds: string[];
  confidence: number;
}
export interface EntityHypothesis extends EntityHypothesisProposal {
  id: string;
  status: EntityHypothesisStatus;
  createdAt: string;
  updatedAt: string;
}
export interface EntityLearningRecord {
  id: string;
  goalId: string;
  action: EntityGoalAction;
  outcome: "useful-progress" | "limited-progress" | "blocked";
  operationalYield: number;
  evidenceCount: number;
  newMemoryCount: number;
  independentSourceCount: number;
  acceptedHypothesisCount: number;
  evidenceMemoryIds: string[];
  note: string;
  recordedAt: string;
}
export interface EntityActionLearningProfile {
  action: EntityGoalAction;
  sampleCount: number;
  meanOperationalYield: number;
  blockedRate: number;
}
export interface EntityModelUsage {
  goalCalls: number;
  hypothesisCalls: number;
  briefCalls: number;
  successfulCalls: number;
  failedCalls: number;
  promptTokens: number;
  generatedTokens: number;
  inferenceTimeMs: number;
  usageReports: number;
  modelAssistedCycles: number;
  deterministicFallbackCycles: number;
  lastCallAt: string | null;
  lastModelName: string | null;
}
export interface EntityModelInvocationRecord {
  invocationId: string;
  agentId: EntityCoreAgentId;
  providerId: string;
  providerKind: "browser_webllm";
  modelId: string;
  executionLocation: "browser";
  taskId?: string | null;
  stepId?: string | null;
  promptTemplateId: string;
  promptHash: string;
  inputContractId: string;
  outputContractId?: string | null;
  status: "succeeded" | "failed";
  outputHash?: string | null;
  durationMs: number;
  usage: { promptTokens?: number; generatedTokens?: number };
  safetyDisposition: "permitted" | "blocked" | "requires_review" | "not_evaluated";
  recordedAt: string;
}
export function createInitialEntityModelUsage(): EntityModelUsage {
  return {
    goalCalls: 0, hypothesisCalls: 0, briefCalls: 0, successfulCalls: 0, failedCalls: 0,
    promptTokens: 0, generatedTokens: 0, inferenceTimeMs: 0, usageReports: 0,
    modelAssistedCycles: 0, deterministicFallbackCycles: 0,
    lastCallAt: null, lastModelName: null,
  };
}
export interface EntityState {
  schemaVersion: typeof ENTITY_SCHEMA_VERSION;
  tasks?: EntityTaskRecord[];
  taskTrace?: EntityTaskTraceEvent[];
  entityId: "darkfinmo-autonomous-entity";
  status: EntityStatus;
  cycleCount: number;
  goals: EntityGoal[];
  memories: EntityMemoryItem[];
  /** Private namespaces; these records are never added to shared Entity memory. */
  agentMemories?: Partial<Record<EntityCoreAgentId, EntityAgentMemoryItem[]>>;
  /** Per-agent, per-task, per-run checkpoints with stable local references. */
  agentCheckpoints?: EntityAgentCheckpoint[];
  /** Metadata-only source ledger for actual Entity Core capability executor calls. */
  executionToolInvocations?: EntityCoreToolInvocation[];
  /** Independent Risk Auditor decisions linked to a different worker's exact step output. */
  executionVerifications?: EntityCoreExecutionVerification[];
  /** Bounded, task-scoped virtual artifacts isolated by agent identity. */
  agentWorkspaces?: EntityAgentWorkspace[];
  hypotheses?: EntityHypothesis[];
  learningRecords?: EntityLearningRecord[];
  modelUsage?: EntityModelUsage;
  lastCycleAt: string | null;
  lastResearchAt: string | null;
  lastAuditFingerprint: string | null;
  lastModelCheckAt: string | null;
  lastReflectionAt: string | null;
  lastDecision: "not-started" | "paused" | "executed-goal" | "idle" | "error";
  reasoningMode: "local-model" | "deterministic-fallback";
  selectedModel: string | null;
  lastError: string | null;
}
export interface EntityExecutionResult {
  summary: string;
  memories?: Array<Omit<EntityMemoryItem, "id" | "recordedAt">>;
}
export interface EntityCycleContext {
  cycleCount: number;
  now: string;
  observations: EntityObservation[];
  recentGoals: Array<Pick<EntityGoal, "title" | "action" | "status" | "outcome">>;
  recentMemories: Array<Pick<EntityMemoryItem, "id" | "kind" | "title" | "content" | "source" | "sourceUrl" | "confidence" | "verification">>;
  evidenceMemories?: Array<Pick<EntityMemoryItem, "id" | "kind" | "title" | "content" | "source" | "sourceUrl" | "confidence" | "verification">>;
  recentLearning?: Array<Pick<EntityLearningRecord, "action" | "outcome" | "operationalYield" | "evidenceCount" | "independentSourceCount" | "note" | "recordedAt">>;
  actionProfiles?: EntityActionLearningProfile[];
  recentHypotheses?: Array<Pick<EntityHypothesis, "id" | "statement" | "status" | "supportingMemoryIds" | "contradictingMemoryIds">>;
  lastResearchAt: string | null;
}
export interface EntityCyclePorts {
  observe: () => Promise<EntityObservation[]>;
  proposeGoals?: (context: EntityCycleContext) => Promise<EntityGoalProposal[]>;
  proposeHypotheses?: (context: EntityCycleContext) => Promise<unknown>;
  execute: (goal: EntityGoal) => Promise<EntityExecutionResult>;
  now?: () => Date;
  makeId?: (prefix: string) => string;
}
export interface EntityCycleResult {
  state: EntityState;
  outcome: "paused" | "executed" | "idle";
  goal: EntityGoal | null;
  modelProposalError: string | null;
}

const ALLOWED_ACTIONS = new Set<EntityGoalAction>([
  "audit-platform", "check-local-model", "search-public-web", "reflect-memory",
]);
const AI_RESEARCH_TERMS = /\b(ai|artificial intelligence|agent|autonom|memory|reasoning|learning|planning|cognition|world model|knowledge|evaluation|safety|alignment|neural|language model|llm|continual learning|self-directed)\b/i;
const DISALLOWED_QUERY_TERMS = /\b(password|secret|api key|credential|account number|personal data|private data|user data|trade|trades|trading|buy|sell|stock|stocks|crypto|investment|portfolio)\b/i;
const FINANCE_NEWS_QUERY_TERMS = /\b(financ(?:e|ial)|markets?|equities?|stocks?|shares?|tickers?|indices|index funds|etfs?|bonds?|yields?|interest rates?|forex|foreign exchange|currenc(?:y|ies)|commodit(?:y|ies)|crypto(?:currency)?|bitcoin|ethereum|options?|futures?|derivatives?|earnings|revenue|profit|inflation|gdp|central banks?|reserve banks?|rbi|federal reserve|the fed|monetary policy|economic(?:s| data)?|economy|macroeconomic|macro|gold prices?|silver prices?|crude oil|oil prices?|natural gas|copper prices?|energy markets?|banking|banks?|companies|company|corporate|business|businesses|institutions?|issuer|securities|regulators?|regulation|filings?|dividends?|mergers?|acquisitions?|m\s*&\s*a|fiscal|budget deficit|geopolitic(?:al)?|news|headlines?|breaking|press releases?|market outlook)\b/i;
const FINANCE_TICKER_TOKEN_STOP_WORDS = new Set([
  "US", "USA", "USD", "INR", "EUR", "GBP", "GDP", "CPI", "PCE", "RBI", "SEBI",
  "NSE", "BSE", "NYSE", "NASDAQ", "ETF", "CEO", "IPO", "API", "AI",
  // Common interface, browser and developer acronyms are not stock symbols.
  "UX", "UI", "URL", "URI", "HTTP", "HTTPS", "HTML", "CSS", "JS", "TS",
  "SQL", "CSV", "JSON", "PDF", "DOCX", "XLSX", "XML", "YAML", "YML", "DOM",
  "CI", "CD", "DB", "OS", "ID", "QA", "PR", "MR", "CLI", "IDE", "CPU", "GPU", "RAM", "SSD"
]);
function containsFinanceTickerToken(query: string): boolean {
  if (/^[A-Z][A-Z0-9.^-]{1,11}$/.test(query)) return !FINANCE_TICKER_TOKEN_STOP_WORDS.has(query);
  return (query.match(/\b[A-Z][A-Z0-9.^-]{1,11}\b/g) ?? [])
    .some((token) => !FINANCE_TICKER_TOKEN_STOP_WORDS.has(token));
}

const DISALLOWED_USER_QUERY_TERMS = /\b(passwords?|passphrases?|api[ -]?keys?|credentials?|account numbers?|personal data|private data|user data|aadhaar|pan numbers?|(?:run|execute)\s+(?:a\s+)?shell|(?:place|submit|execute|route)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)|deploy\s+(?:to\s+)?production)\b/i;

function defaultId(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return prefix + "-" + random;
}
function cleanText(value: unknown, max = 360): string {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ").trim().slice(0, max)
    : "";
}
function safeSourceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
}
function addUniqueMemories(
  current: EntityMemoryItem[],
  incoming: Array<Omit<EntityMemoryItem, "id" | "recordedAt">>,
  now: string,
  makeId: (prefix: string) => string,
): EntityMemoryItem[] {
  const result = [...current];
  for (const item of incoming.slice(0, 12)) {
    const title = cleanText(item.title, 120);
    const content = cleanText(item.content, 1800);
    const source = cleanText(item.source, 120);
    if (!title || !content || !source) continue;
    const fingerprint = [item.kind, title.toLowerCase(), content.toLowerCase().slice(0, 160), source].join("|");
    const exists = result.some((saved) =>
      [saved.kind, saved.title.toLowerCase(), saved.content.toLowerCase().slice(0, 160), saved.source].join("|") === fingerprint,
    );
    if (exists) continue;
    result.push({
      id: makeId("memory"), kind: item.kind, title, content, source,
      sourceUrl: safeSourceUrl(item.sourceUrl),
      confidence: Math.max(0, Math.min(1, Number.isFinite(item.confidence) ? item.confidence : 0.25)),
      verification: item.verification, recordedAt: now,
    });
  }
  return result.slice(-ENTITY_MAX_MEMORIES);
}
function proposalFingerprint(proposal: EntityGoalProposal): string {
  return [proposal.action, cleanText(proposal.title, 120).toLowerCase(), cleanText(proposal.query, 180).toLowerCase()].join("|");
}

export function isAllowedEntityResearchQuery(value: unknown): value is string {
  const query = cleanText(value, 180);
  return query.length >= 12 && AI_RESEARCH_TERMS.test(query) && !DISALLOWED_QUERY_TERMS.test(query);
}

/**
 * User-initiated requests are broader than the autonomous loop's AI-only policy.
 * Finance and news requests are classified for handoff to the specialist Agent OS.
 */
export function isAllowedEntityUserQuery(value: unknown): value is string {
  const query = cleanText(value, 220);
  return query.length >= 2 && !DISALLOWED_USER_QUERY_TERMS.test(query);
}

export function classifyEntityTaskDomain(value: unknown): EntityTaskDomain {
  const query = cleanText(value, 220);
  const explicitRepositoryReview = /\b(?:repository|repositories|repo|codebase|source code|software module|pull request|branch)\b/i.test(query)
    && /\b(?:inspect|review|analy[sz]e|understand|read|audit|debug)\b/i.test(query);
  if (explicitRepositoryReview) return "general";
  return FINANCE_NEWS_QUERY_TERMS.test(query) || containsFinanceTickerToken(query) ? "finance-news" : "general";
}

export function validateEntityGoalProposals(
  values: unknown,
  existingGoals: readonly EntityGoal[] = [],
  now = new Date(),
): EntityGoalProposal[] {
  if (!Array.isArray(values)) return [];
  const nowMs = now.getTime();
  const activeHistory = existingGoals.filter((goal) => {
    if (goal.action !== "search-public-web" || (goal.status !== "completed" && goal.status !== "blocked")) return true;
    const terminalAt = Date.parse(goal.completedAt ?? goal.updatedAt);
    return !Number.isFinite(terminalAt) || nowMs - terminalAt < ENTITY_RESEARCH_COOLDOWN_MS;
  });
  const seen = new Set(activeHistory.map((goal) => proposalFingerprint(goal)));
  const result: EntityGoalProposal[] = [];
  for (const raw of values.slice(0, ENTITY_MAX_GOALS)) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = raw as Record<string, unknown>;
    const title = cleanText(candidate.title, 100);
    const rationale = cleanText(candidate.rationale, 240);
    const action = candidate.action;
    if (!title || title.length < 8 || !rationale || !ALLOWED_ACTIONS.has(action as EntityGoalAction)) continue;
    const proposal: EntityGoalProposal = {
      title, rationale, action: action as EntityGoalAction,
      priority: candidate.priority === 3 ? 3 : candidate.priority === 2 ? 2 : 1,
    };
    if (proposal.action === "search-public-web") {
      if (!isAllowedEntityResearchQuery(candidate.query)) continue;
      proposal.query = cleanText(candidate.query, 180);
    } else if (typeof candidate.query === "string" && candidate.query.trim()) {
      continue;
    }
    const fingerprint = proposalFingerprint(proposal);
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    result.push(proposal);
    if (result.length >= 3) break;
  }
  return result;
}

function isEligibleHypothesisEvidence(memory: Pick<EntityMemoryItem, "kind" | "verification">): boolean {
  return memory.kind !== "reflection" && memory.verification !== "internal-reflection";
}

export function validateEntityHypothesisProposals(
  values: unknown,
  evidenceMemories: readonly EntityMemoryItem[],
): EntityHypothesisProposal[] {
  if (!Array.isArray(values)) return [];
  const evidenceIds = new Set(evidenceMemories.filter(isEligibleHypothesisEvidence).map((memory) => memory.id));
  const result: EntityHypothesisProposal[] = [];
  const seen = new Set<string>();
  for (const raw of values.slice(0, 8)) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = raw as Record<string, unknown>;
    const statement = cleanText(candidate.statement, 420);
    const rationale = cleanText(candidate.rationale, 260);
    if (statement.length < 24 || !rationale || !AI_RESEARCH_TERMS.test(statement) || DISALLOWED_QUERY_TERMS.test(statement)) continue;
    const supportRaw = Array.isArray(candidate.supportingMemoryIds) ? candidate.supportingMemoryIds.slice(0, 6) : [];
    const contradictRaw = Array.isArray(candidate.contradictingMemoryIds) ? candidate.contradictingMemoryIds.slice(0, 6) : [];
    const supportingMemoryIds = [...new Set(supportRaw.filter((id): id is string => typeof id === "string" && evidenceIds.has(id)))];
    const contradictingMemoryIds = [...new Set(contradictRaw.filter((id): id is string => typeof id === "string" && evidenceIds.has(id)))];
    const allIds = [...supportingMemoryIds, ...contradictingMemoryIds];
    if (!allIds.length) continue;
    // One saved memory cannot support and contradict the same claim at once.
    if (supportingMemoryIds.some((id) => contradictingMemoryIds.includes(id))) continue;
    // Reject unsupported IDs instead of silently treating an invented citation as evidence.
    if (supportRaw.some((id) => typeof id !== "string" || !evidenceIds.has(id))
      || contradictRaw.some((id) => typeof id !== "string" || !evidenceIds.has(id))) continue;
    const fingerprint = statement.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    const proposedConfidence = typeof candidate.confidence === "number" && Number.isFinite(candidate.confidence)
      ? candidate.confidence : 0.25;
    result.push({
      statement,
      rationale,
      supportingMemoryIds,
      contradictingMemoryIds,
      // A model's self-reported confidence is not a truth score.
      confidence: Math.min(0.65, Math.max(0, proposedConfidence)),
    });
    if (result.length >= 5) break;
  }
  return result;
}

export function mergeEntityHypotheses(
  existing: readonly EntityHypothesis[],
  proposals: readonly EntityHypothesisProposal[],
  now: string,
  makeId: (prefix: string) => string = defaultId,
): EntityHypothesis[] {
  const result = [...existing];
  for (const proposal of proposals) {
    const proposedSupportingMemoryIds = [...new Set(proposal.supportingMemoryIds)].slice(0, 12);
    const proposedContradictingMemoryIds = [...new Set(proposal.contradictingMemoryIds)].slice(0, 12);
    // Defend this boundary even when callers bypass validateEntityHypothesisProposals().
    if (proposedSupportingMemoryIds.some((id) => proposedContradictingMemoryIds.includes(id))) continue;
    const fingerprint = proposal.statement.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const index = result.findIndex((item) =>
      item.statement.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === fingerprint);
    if (index < 0) {
      result.push({
        ...proposal,
        supportingMemoryIds: proposedSupportingMemoryIds,
        contradictingMemoryIds: proposedContradictingMemoryIds,
        id: makeId("hypothesis"),
        status: proposedContradictingMemoryIds.length ? "contested" : "needs-corroboration",
        createdAt: now,
        updatedAt: now,
      });
      continue;
    }
    const prior = result[index];
    const priorSupportingIds = new Set(prior.supportingMemoryIds);
    const priorContradictingIds = new Set(prior.contradictingMemoryIds);
    // Keep an evidence ID's original role. A model disagreement must not silently relabel it.
    if (proposedSupportingMemoryIds.some((id) => priorContradictingIds.has(id))
      || proposedContradictingMemoryIds.some((id) => priorSupportingIds.has(id))) continue;
    const supportingMemoryIds = [...new Set([...prior.supportingMemoryIds, ...proposedSupportingMemoryIds])].slice(0, 12);
    const contradictingMemoryIds = [...new Set([...prior.contradictingMemoryIds, ...proposedContradictingMemoryIds])].slice(0, 12);
    result[index] = {
      ...prior,
      rationale: proposal.rationale,
      supportingMemoryIds,
      contradictingMemoryIds,
      confidence: Math.min(0.65, Math.max(0, (prior.confidence + proposal.confidence) / 2)),
      status: contradictingMemoryIds.length ? "contested" : "needs-corroboration",
      updatedAt: now,
    };
  }
  return result.slice(-80);
}

function countAcceptedHypothesisUpdates(
  existing: readonly EntityHypothesis[],
  merged: readonly EntityHypothesis[],
): number {
  const fingerprint = (statement: string) => statement.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const previousByStatement = new Map(existing.map((item) => [fingerprint(item.statement), item]));
  return merged.filter((item) => {
    const prior = previousByStatement.get(fingerprint(item.statement));
    if (!prior) return true;
    const priorSupporting = new Set(prior.supportingMemoryIds);
    const priorContradicting = new Set(prior.contradictingMemoryIds);
    return item.supportingMemoryIds.some((id) => !priorSupporting.has(id))
      || item.contradictingMemoryIds.some((id) => !priorContradicting.has(id));
  }).length;
}

export function createInitialEntityState(): EntityState {
  return {
    schemaVersion: ENTITY_SCHEMA_VERSION,
    tasks: [],
    taskTrace: [],
    entityId: "darkfinmo-autonomous-entity",
    status: "paused",
    cycleCount: 0,
    goals: [],
    memories: [],
    agentMemories: {},
    agentCheckpoints: [],
    executionToolInvocations: [],
    executionVerifications: [],
    agentWorkspaces: [],
    hypotheses: [],
    learningRecords: [],
    modelUsage: createInitialEntityModelUsage(),
    lastCycleAt: null,
    lastResearchAt: null,
    lastAuditFingerprint: null,
    lastModelCheckAt: null,
    lastReflectionAt: null,
    lastDecision: "not-started",
    reasoningMode: "deterministic-fallback",
    selectedModel: null,
    lastError: null,
  };
}
export const ENTITY_MAX_TASKS = 80;
export const ENTITY_MAX_TASK_TRACE_EVENTS = 400;
export const ENTITY_MAX_TASK_RESUMES = 3;
const ENTITY_RESUMABLE_READ_ONLY_CAPABILITIES = new Set<EntityTaskCapabilityId>([
  "general.conversation-assistance",
  "general.coding-assistance",
  "general.public-web-research",
  "general.local-document-analysis",
  "general.first-party-experience-review",
  "general.local-evidence-memory",
  "general.github-readonly",
  "general.render-readonly",
  "general.connected-app-review",
  "finance-news.direct-research",
]);

export function createEntityTaskRecord(
  state: EntityState,
  draft: EntityTaskDraft,
  now = new Date(),
  makeId: (prefix: string) => string = defaultId,
): { state: EntityState; task: EntityTaskRecord } {
  const query = cleanText(draft.query, 220);
  if (!isAllowedEntityUserQuery(query)) throw new Error("Entity Core task query is not allowed.");
  const inferredDomain = classifyEntityTaskDomain(query);
  if (inferredDomain !== draft.domain) {
    throw new Error("Entity Core task domain does not match the query's Finance & News classification.");
  }
  const capabilityMatches = draft.domain === "finance-news"
    ? ["finance-news.direct-research", "finance-news.commander-handoff"].includes(draft.capabilityId)
    : !["finance-news.direct-research", "finance-news.commander-handoff"].includes(draft.capabilityId) && [
        "general.conversation-assistance", "general.coding-assistance", "general.public-web-research", "general.local-document-analysis",
        "general.first-party-experience-review", "general.local-evidence-memory", "general.github-readonly",
        "general.render-readonly", "general.connected-app-review",
      ].includes(draft.capabilityId);
  if (!capabilityMatches) {
    throw new Error("Entity Core task capability does not match its explicitly selected execution domain.");
  }
  const executionPlan = draft.executionPlan ?? null;
  if (executionPlan && (
    executionPlan.version !== 1
    || executionPlan.capabilityId !== draft.capabilityId
    || !["user-action", "commander-human-review", "local-model-opt-in"].includes(executionPlan.approvalGate)
    || !Array.isArray(executionPlan.steps) || executionPlan.steps.length < 1 || executionPlan.steps.length > 8
  )) {
    throw new Error("Entity Core execution plan is invalid or does not match the selected task capability.");
  }
  const timestamp = now.toISOString();
  const taskId = draft.taskId === undefined ? makeId("task") : cleanText(draft.taskId, 120);
  const traceId = draft.traceId === undefined ? makeId("trace") : cleanText(draft.traceId, 120);
  if ((state.tasks ?? []).some((item) => item.taskId === taskId)) throw new Error("Entity Core task ID already exists.");
  if ((state.tasks ?? []).some((item) => item.traceId === traceId)) throw new Error("Entity Core trace ID already exists.");
  if (executionPlan?.selectedAgentIds && (
    executionPlan.selectedAgentIds.length < 1
    || executionPlan.selectedAgentIds.length > 6
    || new Set(executionPlan.selectedAgentIds).size !== executionPlan.selectedAgentIds.length
    || executionPlan.selectedAgentIds.some((agentId) => !["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"].includes(agentId))
  )) throw new Error("Entity Core execution plan contains invalid agent assignments.");
  if (executionPlan?.steps.some((step) => step.agentId && !["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"].includes(step.agentId))) {
    throw new Error("Entity Core execution plan contains an unknown agent assignment.");
  }
  const task: EntityTaskRecord = {
    taskId,
    traceId,
    conversationId: draft.conversationId == null ? null : cleanText(draft.conversationId, 160),
    query,
    domain: draft.domain,
    capabilityId: draft.capabilityId,
    status: "created",
    summary: null,
    evidenceMemoryIds: [],
    modelBrief: null,
    executionPlan,
    resumeAttempts: 0,
    lastResumedAt: null,
    executionSessionId: draft.executionSessionId == null ? null : cleanText(draft.executionSessionId, 120),
    executionHeartbeatAt: draft.executionSessionId == null ? null : timestamp,
    capabilityCheckpoints: [],
    capabilityInputFingerprint: null,
    canonicalTaskId: null,
    canonicalAccountId: null,
    canonicalCreateIdempotencyKey: null,
    canonicalTaskVersion: undefined,
    canonicalCheckpointSequence: 0,
    canonicalPendingEvents: [],
    canonicalPendingCheckpoints: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
  };
  const taskTrace = [
    ...(state.taskTrace ?? []),
    {
      eventId: makeId("task-event"),
      taskId: task.taskId,
      traceId: task.traceId,
      eventType: "task_created" as const,
      fromStatus: null,
      status: "created" as const,
      occurredAt: timestamp,
      summary: "Task created through the user-initiated Entity Core intake.",
      evidenceMemoryIds: [],
    },
  ].slice(-ENTITY_MAX_TASK_TRACE_EVENTS);
  return {
    task,
    state: {
      ...state,
      tasks: [...(state.tasks ?? []), task].slice(-ENTITY_MAX_TASKS),
      taskTrace,
    },
  };
}

const ENTITY_TASK_TRANSITIONS: Readonly<Record<EntityTaskStatus, readonly EntityTaskStatus[]>> = Object.freeze({
  created: ["running", "waiting-for-input", "failed", "interrupted"],
  running: ["waiting-for-input", "waiting-for-approval", "completed", "failed", "interrupted"],
  "waiting-for-input": ["running", "failed", "interrupted"],
  "waiting-for-approval": ["delegated", "running", "failed", "interrupted"],
  delegated: ["running", "completed", "failed", "interrupted"],
  completed: [],
  failed: [],
  interrupted: [],
});

export function transitionEntityTaskRecord(
  state: EntityState,
  taskId: string,
  nextStatus: EntityTaskStatus,
  updates: { summary?: string | null; evidenceMemoryIds?: readonly string[]; coordinationMessageId?: string | null; handoffDecisionReceipt?: EntityHandoffDecisionReceipt | null; handoffMissionLinkReceipt?: EntityHandoffMissionLinkReceipt | null; linkedMissionId?: string | null; executionRunId?: string | null } = {},
  now = new Date(),
  makeId: (prefix: string) => string = defaultId,
): EntityState {
  const tasks = [...(state.tasks ?? [])];
  const index = tasks.findIndex((task) => task.taskId === taskId);
  if (index < 0) throw new Error("Entity Core task was not found.");
  const current = tasks[index];
  if (current.handoffMissionLinkReceipt && updates.handoffMissionLinkReceipt !== undefined
    && JSON.stringify(current.handoffMissionLinkReceipt) !== JSON.stringify(updates.handoffMissionLinkReceipt)) {
    throw new Error("A recorded Entity Core handoff mission-link receipt is immutable.");
  }
  if (current.handoffDecisionReceipt && updates.handoffDecisionReceipt !== undefined) {
    if (JSON.stringify(current.handoffDecisionReceipt) !== JSON.stringify(updates.handoffDecisionReceipt)) {
      throw new Error("A recorded Entity Core handoff decision receipt is immutable.");
    }
    if (current.status === nextStatus
      && current.coordinationMessageId === updates.coordinationMessageId
      && current.linkedMissionId === updates.linkedMissionId) return state;
  }
  const initialFinanceApproval = current.status === "created"
    && current.domain === "finance-news"
    && current.capabilityId === "finance-news.commander-handoff"
    && nextStatus === "waiting-for-approval";
  const acceptedDecisionCheckpoint = current.status === "waiting-for-approval"
    && nextStatus === "waiting-for-approval"
    && !current.handoffDecisionReceipt
    && updates.handoffDecisionReceipt?.outcome === "accepted";
  if (!ENTITY_TASK_TRANSITIONS[current.status].includes(nextStatus)
    && !initialFinanceApproval && !acceptedDecisionCheckpoint) {
    throw new Error("Invalid Entity Core task transition: " + current.status + " → " + nextStatus + ".");
  }
  const terminal = nextStatus === "completed" || nextStatus === "failed" || nextStatus === "interrupted";
  const summary = updates.summary === undefined
    ? current.summary
    : updates.summary === null ? null : cleanText(updates.summary, 500);
  const evidenceMemoryIds = updates.evidenceMemoryIds === undefined
    ? current.evidenceMemoryIds
    : [...new Set(updates.evidenceMemoryIds.filter((id): id is string => typeof id === "string").map((id) => cleanText(id, 140)).filter(Boolean))].slice(0, 8);
  const timestamp = now.toISOString();
  const executionRunId = nextStatus === "running" && current.status !== "running"
    ? updates.executionRunId == null ? makeId("task-run") : cleanText(updates.executionRunId, 180)
    : current.executionRunId ?? null;
  const handoffDecisionReceipt = updates.handoffDecisionReceipt === undefined
    ? current.handoffDecisionReceipt ?? null
    : updates.handoffDecisionReceipt;
  const handoffMissionLinkReceipt = updates.handoffMissionLinkReceipt === undefined
    ? current.handoffMissionLinkReceipt ?? null
    : updates.handoffMissionLinkReceipt;
  if (handoffDecisionReceipt) {
    const expectedReceiptId = "handoff-decision:" + cleanText(handoffDecisionReceipt.coordinationMessageId, 180);
    if (handoffDecisionReceipt.version !== 1
      || handoffDecisionReceipt.receiptId !== expectedReceiptId
      || handoffDecisionReceipt.sourceTaskId !== current.taskId
      || handoffDecisionReceipt.coordinationMessageId !== (updates.coordinationMessageId ?? current.coordinationMessageId)
      || !Number.isFinite(Date.parse(handoffDecisionReceipt.recordedAtUtc))
      || (handoffDecisionReceipt.expiresAtUtc !== null && !Number.isFinite(Date.parse(handoffDecisionReceipt.expiresAtUtc)))
      || !["accepted", "rejected", "expired"].includes(handoffDecisionReceipt.outcome)
      || (handoffDecisionReceipt.outcome === "accepted" && handoffDecisionReceipt.reasonCode !== "commander_accepted")
      || (handoffDecisionReceipt.outcome === "rejected" && handoffDecisionReceipt.reasonCode !== "commander_rejected")
      || (handoffDecisionReceipt.outcome === "expired" && handoffDecisionReceipt.reasonCode !== "approval_window_expired")) {
      throw new Error("Entity Core handoff decision receipt failed source-task and message correlation.");
    }
    if (handoffDecisionReceipt.outcome === "accepted"
      ? (handoffDecisionReceipt.missionId !== null
        || (nextStatus === "waiting-for-approval"
          ? (updates.linkedMissionId ?? current.linkedMissionId ?? null) !== null
          : nextStatus !== "delegated" || !(updates.linkedMissionId ?? current.linkedMissionId)))
      : handoffDecisionReceipt.missionId !== null || nextStatus !== "failed") {
      throw new Error("Entity Core handoff decision receipt outcome does not match the task transition.");
    }
  }
  if (handoffMissionLinkReceipt) {
    const expectedLinkReceiptId = "handoff-mission-link:" + cleanText(handoffMissionLinkReceipt.coordinationMessageId, 180);
    if (handoffMissionLinkReceipt.version !== 1
      || handoffMissionLinkReceipt.receiptId !== expectedLinkReceiptId
      || handoffMissionLinkReceipt.sourceTaskId !== current.taskId
      || handoffMissionLinkReceipt.coordinationMessageId !== (updates.coordinationMessageId ?? current.coordinationMessageId)
      || !handoffMissionLinkReceipt.missionId
      || handoffMissionLinkReceipt.missionId !== (updates.linkedMissionId ?? current.linkedMissionId)
      || !Number.isFinite(Date.parse(handoffMissionLinkReceipt.linkedAtUtc))
      || !handoffDecisionReceipt
      || handoffDecisionReceipt.outcome !== "accepted"
      || handoffDecisionReceipt.coordinationMessageId !== handoffMissionLinkReceipt.coordinationMessageId
      || nextStatus !== "delegated") {
      throw new Error("Entity Core handoff mission-link receipt failed source decision and mission correlation.");
    }
  }
  if (handoffDecisionReceipt?.outcome === "accepted" && nextStatus === "delegated" && !handoffMissionLinkReceipt) {
    throw new Error("An accepted Entity Core handoff requires a separately correlated mission-link receipt.");
  }
  tasks[index] = {
    ...current,
    executionRunId,
    status: nextStatus,
    summary,
    evidenceMemoryIds,
    coordinationMessageId: updates.coordinationMessageId === undefined
      ? current.coordinationMessageId
      : updates.coordinationMessageId === null ? null : cleanText(updates.coordinationMessageId, 120),
    linkedMissionId: updates.linkedMissionId === undefined
      ? current.linkedMissionId
      : updates.linkedMissionId === null ? null : cleanText(updates.linkedMissionId, 120),
    ...(handoffDecisionReceipt ? { handoffDecisionReceipt } : {}),
    ...(handoffMissionLinkReceipt ? { handoffMissionLinkReceipt } : {}),
    updatedAt: timestamp,
    completedAt: terminal ? timestamp : nextStatus === "running" ? null : current.completedAt,
  };
  const taskTrace = [
    ...(state.taskTrace ?? []),
    {
      eventId: makeId("task-event"),
      taskId: current.taskId,
      traceId: current.traceId,
      eventType: "status_changed" as const,
      executionRunId,
      fromStatus: current.status,
      status: nextStatus,
      occurredAt: timestamp,
      summary: summary ?? ("Task status changed from " + current.status + " to " + nextStatus + "."),
      evidenceMemoryIds: [...evidenceMemoryIds],
    },
    ...(handoffDecisionReceipt && !current.handoffDecisionReceipt ? [{
      eventId: handoffDecisionReceipt.receiptId,
      taskId: current.taskId,
      traceId: current.traceId,
      eventType: "handoff_decision" as const,
      fromStatus: current.status,
      status: nextStatus,
      occurredAt: handoffDecisionReceipt.recordedAtUtc,
      summary: "Commander handoff decision recorded as " + handoffDecisionReceipt.outcome + ".",
      evidenceMemoryIds: [...evidenceMemoryIds],
    }] : []),
    ...(handoffMissionLinkReceipt && !current.handoffMissionLinkReceipt ? [{
      eventId: handoffMissionLinkReceipt.receiptId,
      taskId: current.taskId,
      traceId: current.traceId,
      eventType: "handoff_mission_linked" as const,
      fromStatus: current.status,
      status: nextStatus,
      occurredAt: handoffMissionLinkReceipt.linkedAtUtc,
      summary: "Accepted Finance & News handoff was linked to mission " + handoffMissionLinkReceipt.missionId + ".",
      evidenceMemoryIds: [...evidenceMemoryIds],
    }] : []),
  ].slice(-ENTITY_MAX_TASK_TRACE_EVENTS);
  return { ...state, tasks, taskTrace };
}

/**
 * Resume an interrupted task only from its originating conversation and only
 * for capabilities whose execution is read-only or local. A Commander handoff
 * is deliberately excluded because the POST outcome may be uncertain.
 */
export function resumeInterruptedEntityTask(
  state: EntityState,
  taskId: string,
  conversationId: string,
  now = new Date(),
  makeId: (prefix: string) => string = defaultId,
  executionSessionId?: string | null,
): EntityState {
  const task = (state.tasks ?? []).find((item) => item.taskId === taskId);
  if (!task) throw new Error("Interrupted Entity Core task was not found.");
  if (task.status !== "interrupted") throw new Error("Only interrupted tasks can be resumed through recovery.");
  const ownerConversationId = cleanText(conversationId, 160);
  if (!task.conversationId || task.conversationId !== ownerConversationId) {
    throw new Error("This task can only be resumed from its originating conversation.");
  }
  if (!task.executionPlan || task.executionPlan.version !== 1
    || task.executionPlan.capabilityId !== task.capabilityId) {
    throw new Error("This task has no validated execution plan to resume.");
  }
  if (task.capabilityId === "finance-news.commander-handoff"
    || task.coordinationMessageId
    || task.linkedMissionId) {
    throw new Error("This handoff may already have reached the Commander inbox. Review Mission Control before taking another action.");
  }
  if (!ENTITY_RESUMABLE_READ_ONLY_CAPABILITIES.has(task.capabilityId)) {
    throw new Error("This capability is not approved for automatic recovery.");
  }
  const resumeAttempts = Number.isInteger(task.resumeAttempts) ? task.resumeAttempts! : 0;
  if (resumeAttempts >= ENTITY_MAX_TASK_RESUMES) {
    throw new Error("This task reached its safe resume limit. Start a new task after reviewing its saved evidence.");
  }

  const timestamp = now.toISOString();
  const executionRunId = makeId("task-run");
  const resumeSummary = "Resumed explicitly by the user from saved task history. Earlier evidence and trace events were retained.";
  const resumedState: EntityState = {
    ...state,
    tasks: (state.tasks ?? []).map((item) => item.taskId === taskId
      ? {
        ...item,
        status: "running" as const,
        summary: resumeSummary,
        executionRunId,
        resumeAttempts: resumeAttempts + 1,
        lastResumedAt: timestamp,
        executionSessionId: executionSessionId == null ? item.executionSessionId ?? null : cleanText(executionSessionId, 120),
        executionHeartbeatAt: timestamp,
        updatedAt: timestamp,
        completedAt: null,
      }
      : item),
    taskTrace: [
      ...(state.taskTrace ?? []),
      {
        eventId: makeId("task-event"),
        taskId: task.taskId,
        traceId: task.traceId,
        eventType: "status_changed" as const,
        executionRunId,
        fromStatus: "interrupted" as const,
        status: "running" as const,
        occurredAt: timestamp,
        summary: resumeSummary,
        evidenceMemoryIds: [...task.evidenceMemoryIds],
      },
    ].slice(-ENTITY_MAX_TASK_TRACE_EVENTS),
  };
  return appendEntityTaskExecutionEvents(resumedState, taskId, [{
    eventId: makeId("task-event"),
    taskId: task.taskId,
    traceId: task.traceId,
    type: "task_resumed",
    occurredAt: timestamp,
    summary: "User explicitly resumed this interrupted task from its saved conversation and evidence history.",
    agentId: "commander",
    stepId: "resume-interrupted-task",
    toolId: "entity-core-chat",
  }], makeId);
}

const ENTITY_MAX_CAPABILITY_CHECKPOINTS = 32;
const ENTITY_MAX_CHECKPOINT_SOURCES = 6;

function sanitizeCapabilityCheckpointOutput(
  value: EntityCapabilityCheckpointOutput | null | undefined,
): EntityCapabilityCheckpointOutput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const sources = Array.isArray(value.sources)
    ? value.sources.slice(0, ENTITY_MAX_CHECKPOINT_SOURCES).flatMap((item): EntityCapabilityCheckpointSource[] => {
      if (!item || typeof item !== "object") return [];
      let url: URL;
      try { url = new URL(item.url); } catch { return []; }
      if (url.protocol !== "https:" || url.username || url.password) return [];
      const pageStatus: EntityCapabilityCheckpointSource["pageStatus"] = item.pageStatus === "retrieved-unverified" ? "retrieved-unverified" : "search-snippet-only";
      return [{
        title: cleanText(item.title, 220),
        url: url.toString().slice(0, 500),
        snippet: cleanText(item.snippet, 900),
        publishedAt: item.publishedAt ? cleanText(item.publishedAt, 100) : null,
        retrievedAt: Number.isFinite(Date.parse(item.retrievedAt)) ? new Date(item.retrievedAt).toISOString() : "",
        pageTitle: item.pageTitle ? cleanText(item.pageTitle, 220) : null,
        pagePublishedAt: item.pagePublishedAt ? cleanText(item.pagePublishedAt, 100) : null,
        pageRetrievedAt: item.pageRetrievedAt && Number.isFinite(Date.parse(item.pageRetrievedAt))
          ? new Date(item.pageRetrievedAt).toISOString() : null,
        pageExcerpt: item.pageExcerpt ? cleanText(item.pageExcerpt, 2_200) : null,
        pageStatus,
      }].filter((source) => Boolean(source.title && source.retrievedAt));
    })
    : [];
  const evidenceMemoryIds = Array.isArray(value.evidenceMemoryIds)
    ? [...new Set(value.evidenceMemoryIds.slice(0, 40)
      .filter((item): item is string => typeof item === "string")
      .map((item) => cleanText(item, 140)))]
    : [];
  const rawAudit = value.audit && typeof value.audit === "object" && !Array.isArray(value.audit)
    ? value.audit
    : null;
  const audit = rawAudit
    && Number.isInteger(rawAudit.reviewedSourceCount)
    && rawAudit.reviewedSourceCount >= 0
    && rawAudit.reviewedSourceCount <= 100
    && Number.isInteger(rawAudit.acceptedSourceCount)
    && rawAudit.acceptedSourceCount >= 0
    && rawAudit.acceptedSourceCount <= rawAudit.reviewedSourceCount
    && Number.isInteger(rawAudit.rejectedSourceCount)
    && rawAudit.rejectedSourceCount >= 0
    && rawAudit.rejectedSourceCount <= rawAudit.reviewedSourceCount
    && rawAudit.acceptedSourceCount + rawAudit.rejectedSourceCount === rawAudit.reviewedSourceCount
    && rawAudit.sourceClaimsIndependentlyVerified === false
    ? {
        reviewedSourceCount: rawAudit.reviewedSourceCount,
        acceptedSourceCount: rawAudit.acceptedSourceCount,
        rejectedSourceCount: rawAudit.rejectedSourceCount,
        sourceClaimsIndependentlyVerified: false as const,
      }
    : null;
  return {
    ...(sources.length ? { sources } : {}),
    ...(value.warning === null || typeof value.warning === "string" ? { warning: value.warning === null ? null : cleanText(value.warning, 500) } : {}),
    ...(value.analysis === null || typeof value.analysis === "string" ? { analysis: value.analysis === null ? null : cleanText(value.analysis, 1_200) } : {}),
    ...(evidenceMemoryIds.length ? { evidenceMemoryIds } : {}),
    ...(audit ? { audit } : {}),
  };
}

/**
 * Persist a bounded, typed capability checkpoint on the originating task.
 * Only source metadata/excerpts and evidence references are retained; secrets,
 * local file contents and unbounded model output are never accepted here.
 */
export function recordEntityTaskCapabilityCheckpoint(
  state: EntityState,
  taskId: string,
  input: Omit<EntityCapabilityCheckpoint, "attempt" | "recordedAt">,
  now = new Date(),
): EntityState {
  const task = (state.tasks ?? []).find((item) => item.taskId === taskId);
  if (!task) throw new Error("Entity Core task was not found for capability checkpoint.");
  const stageId = cleanText(input.stageId, 80);
  const executorId = cleanText(input.executorId, 120);
  const summary = cleanText(input.summary, 500);
  const fingerprint = cleanText(input.inputFingerprint, 32);
  if (!/^[a-z0-9][a-z0-9:_-]{0,79}$/i.test(stageId)
    || !executorId || !summary || !/^[a-f0-9]{8}$/i.test(fingerprint)
    || !Number.isInteger(input.stageIndex) || input.stageIndex < 0 || input.stageIndex > 200
    || !["started", "completed", "waiting", "failed"].includes(input.status)) {
    throw new Error("Capability checkpoint failed schema validation.");
  }
  const timestamp = now.toISOString();
  const inputChanged = Boolean(task.capabilityInputFingerprint && task.capabilityInputFingerprint !== fingerprint);
  const priorCheckpoints = inputChanged ? [] : [...(task.capabilityCheckpoints ?? [])];
  const existing = priorCheckpoints.find((item) => item.stageId === stageId && item.inputFingerprint === fingerprint);
  // A completed stage is immutable within the same input version. Later
  // progress notifications cannot accidentally downgrade it to 'started'.
  const status = existing?.status === "completed" && input.status === "started"
    ? "completed"
    : input.status;
  const evidenceMemoryIds = [...new Set([
    ...(existing?.evidenceMemoryIds ?? []),
    ...(input.evidenceMemoryIds ?? []).filter((id) => typeof id === "string").map((id) => cleanText(id, 140)).filter(Boolean),
  ])].slice(0, 40);
  const output = sanitizeCapabilityCheckpointOutput(input.output);
  const checkpoint: EntityCapabilityCheckpoint = {
    stageId,
    stageIndex: input.stageIndex,
    status,
    inputFingerprint: fingerprint,
    agentId: input.agentId && ENTITY_CAPABILITY_CHECKPOINT_AGENT_IDS.has(input.agentId) ? input.agentId : null,
    executorId,
    summary,
    evidenceMemoryIds,
    output: output ?? existing?.output ?? null,
    attempt: existing
      ? existing.attempt + (input.status === "started" && existing.status !== "completed" ? 1 : 0)
      : 1,
    recordedAt: timestamp,
  };
  const checkpoints = [
    ...priorCheckpoints.filter((item) => item.stageId !== stageId),
    checkpoint,
  ].sort((left, right) => left.stageIndex - right.stageIndex || left.recordedAt.localeCompare(right.recordedAt))
    .slice(-ENTITY_MAX_CAPABILITY_CHECKPOINTS);
  const tasks = (state.tasks ?? []).map((item) => item.taskId === taskId
    ? {
      ...item,
      capabilityInputFingerprint: fingerprint,
      capabilityCheckpoints: checkpoints,
      evidenceMemoryIds: [...new Set([
        ...item.evidenceMemoryIds,
        ...evidenceMemoryIds,
      ])].slice(0, 40),
      updatedAt: new Date(Math.max(Date.parse(item.updatedAt) || 0, now.getTime())).toISOString(),
      executionHeartbeatAt: item.status === "running"
        ? new Date(Math.max(Date.parse(item.executionHeartbeatAt ?? "") || 0, now.getTime())).toISOString()
        : item.executionHeartbeatAt,
    }
    : item);
  return { ...state, tasks };
}

export function getEntityTaskCapabilityCheckpoint(
  state: EntityState,
  taskId: string,
  stageId: string,
  inputFingerprint: string,
): EntityCapabilityCheckpoint | null {
  const task = (state.tasks ?? []).find((item) => item.taskId === taskId);
  if (!task || task.capabilityInputFingerprint !== inputFingerprint) return null;
  return (task.capabilityCheckpoints ?? []).find((item) =>
    item.stageId === stageId && item.inputFingerprint === inputFingerprint,
  ) ?? null;
}

export function appendEntityTaskExecutionEvents(
  state: EntityState,
  taskId: string,
  events: readonly {
    eventId: string;
    taskId: string;
    traceId: string;
    sequence?: number;
    type: string;
    occurredAt: string;
    summary: string;
    agentId?: string | null;
    stepId?: string | null;
    toolId?: string | null;
    executionRunId?: string | null;
    evidenceRefs?: readonly string[];
  }[],
  makeId: (prefix: string) => string = defaultId,
): EntityState {
  const task = (state.tasks ?? []).find((item) => item.taskId === taskId);
  if (!task) throw new Error("Entity Core task was not found for orchestration event persistence.");
  const existing = new Set((state.taskTrace ?? []).map((item) => item.eventId));
  const incoming = events.slice(0, 100).flatMap((event): EntityTaskTraceEvent[] => {
    if (event.taskId !== task.taskId || event.traceId !== task.traceId || existing.has(event.eventId)) return [];
    if (!Number.isFinite(Date.parse(event.occurredAt)) || !event.summary.trim()) return [];
    existing.add(event.eventId);
    const status: EntityTaskStatus = event.type === "task_planned"
      ? "created"
      : event.type === "task_completed"
        ? "completed"
      : event.type === "task_waiting"
        ? task.status
        : event.type === "step_failed" || event.type === "task_failed"
          ? "failed"
          : event.type === "task_cancelled"
            ? "interrupted"
            : event.type === "task_blocked"
              ? "waiting-for-input"
              : event.type === "capability_progress"
                ? task.status
                : "running";
    return [{
      eventId: event.eventId || makeId("task-event"),
      taskId: task.taskId,
      traceId: task.traceId,
      eventType: "execution_event",
      executionRunId: event.executionRunId ?? task.executionRunId ?? null,
      fromStatus: null,
      status,
      occurredAt: new Date(event.occurredAt).toISOString(),
      summary: cleanText(event.summary, 500),
      evidenceMemoryIds: Array.isArray(event.evidenceRefs)
        ? [...new Set(event.evidenceRefs.filter((id): id is string => typeof id === "string").map((id) => cleanText(id, 140)).filter(Boolean))].slice(0, 8)
        : [],
      sequence: Number.isInteger(event.sequence) ? event.sequence : undefined,
      orchestrationEventType: cleanText(event.type, 80),
      agentId: event.agentId && ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"].includes(event.agentId)
        ? event.agentId as EntityCoreAgentId : null,
      stepId: event.stepId ? cleanText(event.stepId, 100) : null,
      toolId: event.toolId ? cleanText(event.toolId, 120) : null,
    }];
  });
  if (!incoming.length) return state;
  const latestEventAt = incoming
    .map((event) => Date.parse(event.occurredAt))
    .filter(Number.isFinite)
    .reduce((maximum, value) => Math.max(maximum, value), 0);
  const tasks = latestEventAt > 0 && task.status === "running"
    ? (state.tasks ?? []).map((item) => item.taskId === taskId
      ? {
        ...item,
        updatedAt: new Date(Math.max(Date.parse(item.updatedAt) || 0, latestEventAt)).toISOString(),
        executionHeartbeatAt: new Date(Math.max(Date.parse(item.executionHeartbeatAt ?? "") || 0, latestEventAt)).toISOString(),
      }
      : item)
    : state.tasks;
  return {
    ...state,
    ...(tasks ? { tasks } : {}),
    taskTrace: [...(state.taskTrace ?? []), ...incoming].slice(-ENTITY_MAX_TASK_TRACE_EVENTS),
  };
}

export function updateEntityTaskMissionProgress(
  state: EntityState,
  taskId: string,
  missionId: string,
  draft: Omit<EntityLinkedMissionProgress, "updatedAt"> & { updatedAt: string },
  makeId: (prefix: string) => string = defaultId,
): EntityState {
  const tasks = [...(state.tasks ?? [])];
  const index = tasks.findIndex((task) => task.taskId === taskId);
  if (index < 0) throw new Error("Entity Core task was not found.");
  const current = tasks[index];
  if (current.status !== "delegated" || current.linkedMissionId !== cleanText(missionId, 120)) {
    throw new Error("Mission progress can update only the matching delegated Entity Core task.");
  }
  const count = (value: number, field: string) => {
    if (!Number.isInteger(value) || value < 0 || value > 500) throw new Error(field + " must be an integer between 0 and 500.");
    return value;
  };
  const totalTasks = count(draft.totalTasks, "Total mission tasks");
  const completedTasks = count(draft.completedTasks, "Completed mission tasks");
  const failedTasks = count(draft.failedTasks, "Failed mission tasks");
  const activeTasks = count(draft.activeTasks, "Active mission tasks");
  if (completedTasks + failedTasks + activeTasks > totalTasks) {
    throw new Error("Mission task counts cannot exceed the total number of tasks.");
  }
  const updatedAt = cleanText(draft.updatedAt, 80);
  if (!Number.isFinite(Date.parse(updatedAt))) throw new Error("Mission progress timestamp is invalid.");
  const latestSummary = draft.latestSummary === null ? null : cleanText(draft.latestSummary, 500);
  let receiptSummary = current.linkedMissionProgress?.receiptSummary;
  if (Object.hasOwn(draft, "receiptSummary")) {
    const candidate = draft.receiptSummary;
    if (candidate === null || candidate === undefined) {
      receiptSummary = undefined;
    } else {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
        throw new Error("Mission receipt summary must be a structured metadata record.");
      }
      const sourceTaskId = cleanText(candidate.sourceTaskId, 180);
      const coordinationMessageId = cleanText(candidate.coordinationMessageId, 180);
      const linkedReceiptMissionId = cleanText(candidate.missionId, 180);
      if (sourceTaskId !== current.taskId
        || coordinationMessageId !== current.coordinationMessageId
        || linkedReceiptMissionId !== cleanText(missionId, 120)) {
        throw new Error("Mission receipt summary must match the originating task, accepted coordination message and linked mission.");
      }
      const receiptCountValue = (value: number, field: string, maximum = 1_000) => {
        if (!Number.isSafeInteger(value) || value < 0 || value > maximum) {
          throw new Error(field + " must be an integer between 0 and " + maximum + ".");
        }
        return value;
      };
      const targetTaskCount = receiptCountValue(candidate.targetTaskCount, "Target task count");
      const correlatedTaskCount = receiptCountValue(candidate.correlatedTaskCount, "Correlated target task count");
      const summaryReceiptCount = receiptCountValue(candidate.receiptCount, "Execution receipt count", 250);
      if (correlatedTaskCount > targetTaskCount) throw new Error("Correlated target tasks cannot exceed the target mission task count.");
      if (!["complete", "partial"].includes(candidate.taskCoverage)
        || !["complete", "partial"].includes(candidate.receiptCoverage)) {
        throw new Error("Mission receipt coverage state is unsupported.");
      }
      if (candidate.taskCoverage === "complete" && correlatedTaskCount !== targetTaskCount) {
        throw new Error("Complete target task coverage must account for every mission task.");
      }
      if (!Array.isArray(candidate.receipts) || candidate.receipts.length !== summaryReceiptCount
        || candidate.receipts.length > 250) {
        throw new Error("Mission execution receipts must match the bounded declared receipt count.");
      }
      const receiptIds = new Set<string>();
      const runIds = new Set<string>();
      const receipts: EntityLinkedMissionExecutionReceipt[] = candidate.receipts.map((item: unknown) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          throw new Error("Mission execution receipt must be a structured metadata record.");
        }
        const row = item as Record<string, unknown>;
        const targetTaskId = cleanText(row.targetTaskId, 180);
        const receiptId = cleanText(row.receiptId, 180);
        const runId = cleanText(row.runId, 180);
        const agentIdText = cleanText(row.agentId, 80);
        if (!["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(agentIdText)) {
          throw new Error("Mission execution receipt must identify an executable finance specialist.");
        }
        const agentId = agentIdText as Exclude<EntityCoreAgentId, "commander" | "evolution-agent">;
        if (receiptIds.has(receiptId) || runIds.has(runId)) {
          throw new Error("Mission execution receipts cannot repeat a receipt or run reference.");
        }
        receiptIds.add(receiptId);
        runIds.add(runId);
        const outcome = cleanText(row.outcome, 40) as EntityLinkedMissionExecutionReceipt["outcome"];
        if (!["completed", "failed", "blocked", "interrupted", "waiting_for_input",
          "waiting_for_approval", "waiting_for_children", "needs_review", "cancelled", "expired"].includes(outcome)) {
          throw new Error("Mission execution receipt outcome is unsupported.");
        }
        const verificationStatus = cleanText(row.verificationStatus, 40) as EntityLinkedMissionExecutionReceipt["verificationStatus"];
        if (!["passed", "failed", "pending", "not_required", "not_recorded"].includes(verificationStatus)) {
          throw new Error("Mission execution receipt verification state is unsupported.");
        }
        const endedAtUtc = cleanText(row.endedAtUtc, 80);
        const recordedAtUtc = cleanText(row.recordedAtUtc, 80);
        if (!Number.isFinite(Date.parse(endedAtUtc)) || !Number.isFinite(Date.parse(recordedAtUtc))
          || Date.parse(recordedAtUtc) < Date.parse(endedAtUtc)) {
          throw new Error("Mission execution receipt timestamps are invalid or out of order.");
        }
        const resultHash = row.resultHash === null ? null : cleanText(row.resultHash, 80);
        if (resultHash !== null && !/^(?:sha256:)?[a-f0-9]{64}$/i.test(resultHash)) {
          throw new Error("Mission execution receipt result hash must be SHA-256.");
        }
        const resultArtifactId = row.resultArtifactId === null ? null : cleanText(row.resultArtifactId, 180);
        return {
          targetTaskId, receiptId, runId, agentId, outcome, verificationStatus,
          endedAtUtc: new Date(endedAtUtc).toISOString(),
          recordedAtUtc: new Date(recordedAtUtc).toISOString(),
          resultHash, resultArtifactId,
        };
      });
      const projectedAt = cleanText(candidate.projectedAt, 80);
      if (!Number.isFinite(Date.parse(projectedAt))) throw new Error("Mission receipt projection timestamp is invalid.");
      receiptSummary = {
        version: 1,
        sourceTaskId,
        coordinationMessageId,
        missionId: linkedReceiptMissionId,
        targetTaskCount,
        correlatedTaskCount,
        taskCoverage: candidate.taskCoverage,
        receiptCoverage: candidate.receiptCoverage,
        receiptCount: summaryReceiptCount,
        receipts,
        projectedAt: new Date(projectedAt).toISOString(),
      };
    }
  }
  const progress: EntityLinkedMissionProgress = {
    missionStatus: cleanText(draft.missionStatus, 60),
    totalTasks, completedTasks, failedTasks, activeTasks,
    latestSummary, updatedAt: new Date(updatedAt).toISOString(),
    ...(receiptSummary ? { receiptSummary } : {}),
  };
  if (JSON.stringify(current.linkedMissionProgress ?? null) === JSON.stringify(progress)) return state;
  tasks[index] = { ...current, linkedMissionProgress: progress };
  const eventSummary = "Linked Finance & News mission " + progress.missionStatus + " · "
    + completedTasks + "/" + totalTasks + " completed · " + failedTasks + " failed/blocked · " + activeTasks + " pending/active.";
  const taskTrace = [
    ...(state.taskTrace ?? []),
    {
      eventId: makeId("task-event"),
      taskId: current.taskId,
      traceId: current.traceId,
      eventType: "mission_progress" as const,
      fromStatus: current.status,
      status: current.status,
      occurredAt: new Date(updatedAt).toISOString(),
      summary: eventSummary,
      evidenceMemoryIds: [...current.evidenceMemoryIds],
    },
  ].slice(-ENTITY_MAX_TASK_TRACE_EVENTS);
  return { ...state, tasks, taskTrace };
}

export const ENTITY_TASK_HEARTBEAT_STALE_MS = 5 * 60 * 1000;

/**
 * Mark work left by this tab's previous page instance as interrupted. Work in
 * another tab keeps its lease while heartbeats are fresh; a stale lease can be
 * recovered after the owning tab stops updating it.
 */
export function heartbeatEntityTaskExecution(
  state: EntityState,
  taskId: string,
  executionSessionId: string,
  now = new Date(),
  allowTakeover = false,
): EntityState {
  const sessionId = cleanText(executionSessionId, 120);
  if (!sessionId) throw new Error("Entity Core execution session ID is required.");
  const current = (state.tasks ?? []).find((task) => task.taskId === taskId);
  if (!current || current.status !== "running"
    || (current.executionSessionId !== sessionId && !allowTakeover)) return state;
  const timestampMs = Math.max(Date.parse(current.executionHeartbeatAt ?? "") || 0, Date.parse(current.updatedAt) || 0, now.getTime());
  const timestamp = new Date(timestampMs).toISOString();
  return {
    ...state,
    tasks: (state.tasks ?? []).map((task) => task.taskId === taskId
      ? {
        ...task,
        ...(allowTakeover ? { executionSessionId: sessionId } : {}),
        executionHeartbeatAt: timestamp,
        updatedAt: timestamp,
      }
      : task),
  };
}

export function interruptUnfinishedEntityTasks(
  state: EntityState,
  now = new Date(),
  makeId: (prefix: string) => string = defaultId,
  currentSessionId?: string,
  interruptOwnedSessionImmediately = true,
): EntityState {
  const nowMs = now.getTime();
  const pending = (state.tasks ?? []).filter((task) => {
    if (task.status !== "created" && task.status !== "running") return false;
    if (!currentSessionId) return true;
    if (task.executionSessionId === currentSessionId && interruptOwnedSessionImmediately) return true;
    const heartbeatValue = task.executionHeartbeatAt ?? task.updatedAt;
    const heartbeatAt = typeof heartbeatValue === "string" ? Date.parse(heartbeatValue) : Number.NaN;
    return !Number.isFinite(heartbeatAt) || nowMs - heartbeatAt > ENTITY_TASK_HEARTBEAT_STALE_MS;
  });
  if (!pending.length) return state;
  let next = state;
  for (const task of pending) {
    next = transitionEntityTaskRecord(
      next,
      task.taskId,
      "interrupted",
      { summary: "Task was interrupted when the previous Entity Core page session ended. Review the source and retry manually." },
      now,
      makeId,
    );
  }
  return next;
}

export function saveEntityTaskBrief(
  state: EntityState,
  taskId: string,
  draft: EntityTaskBriefDraft,
  now = new Date(),
): EntityState {
  const tasks = [...(state.tasks ?? [])];
  const index = tasks.findIndex((task) => task.taskId === taskId);
  if (index < 0) throw new Error("Entity Core task was not found.");
  const current = tasks[index];
  if (current.status !== "completed"
    || (current.capabilityId !== "general.public-web-research" && current.capabilityId !== "general.local-document-analysis")) {
    throw new Error("A local brief can be attached only to a completed general research or local document task.");
  }
  const allowedMemoryIds = new Set(current.evidenceMemoryIds);
  const keyPoints = draft.keyPoints.slice(0, 6).flatMap((point) => {
    const text = cleanText(point.text, 320);
    const sourceMemoryIds = [...new Set(point.sourceMemoryIds
      .filter((id): id is string => typeof id === "string" && allowedMemoryIds.has(id)))]
      .slice(0, 5);
    return text && sourceMemoryIds.length ? [{ text, sourceMemoryIds }] : [];
  });
  const summary = cleanText(draft.summary, 700);
  if (!summary || keyPoints.length === 0) throw new Error("The local model brief needs a summary and at least one source-linked key point.");
  const uncertainties = draft.uncertainties
    .slice(0, 5)
    .map((item) => cleanText(item, 240))
    .filter(Boolean);
  const brief: EntityTaskBrief = {
    summary,
    keyPoints,
    uncertainties,
    modelId: cleanText(draft.modelId, 120) || "unknown-local-model",
    generatedAt: now.toISOString(),
  };
  tasks[index] = { ...current, modelBrief: brief, updatedAt: brief.generatedAt };
  const taskTrace = [
    ...(state.taskTrace ?? []),
    {
      eventId: defaultId("task-event"),
      taskId: current.taskId,
      traceId: current.traceId,
      eventType: "brief_saved" as const,
      fromStatus: current.status,
      status: current.status,
      occurredAt: brief.generatedAt,
      summary: "Local model brief saved with " + keyPoints.length + " source-linked key point(s).",
      evidenceMemoryIds: [...new Set(keyPoints.flatMap((item) => item.sourceMemoryIds))].slice(0, 8),
    },
  ].slice(-ENTITY_MAX_TASK_TRACE_EVENTS);
  return { ...state, tasks, taskTrace };
}

export function appendEntityResearchMemories(
  state: EntityState,
  drafts: readonly EntityResearchMemoryDraft[],
  retrievedAt: string,
  makeId: (prefix: string) => string = defaultId,
): EntityState {
  const parsedTime = Date.parse(retrievedAt);
  const recordedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date().toISOString();
  const incoming = drafts.slice(0, 8).map((item) => ({
    kind: "research" as const,
    title: item.title,
    content: item.content,
    source: item.source,
    sourceUrl: item.sourceUrl ?? null,
    confidence: 0.3,
    verification: "unverified-source" as const,
  }));
  return { ...state, memories: addUniqueMemories(state.memories, incoming, recordedAt, makeId) };
}

export const ENTITY_MAX_AGENT_MEMORIES = 80;
export const ENTITY_MAX_AGENT_CHECKPOINTS = 480;
const ENTITY_AGENT_IDS = new Set<EntityCoreAgentId>([
  "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
]);

function requireEntityAgentId(agentId: EntityCoreAgentId): EntityCoreAgentId {
  if (!ENTITY_AGENT_IDS.has(agentId)) throw new Error("Unknown Entity Core agent memory namespace.");
  return agentId;
}

export const ENTITY_MAX_AGENT_WORKSPACES = 80;
export const ENTITY_MAX_AGENT_WORKSPACE_ARTIFACTS = 12;
export const ENTITY_AGENT_WORKSPACE_MAX_BYTES = 20_000;
const ENTITY_AGENT_WORKSPACE_SECRET_PATTERN = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----)/i;

function normalizeAgentWorkspaceArtifact(value: unknown): EntityAgentWorkspaceArtifact {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Agent workspace artifact must be a structured object.");
  }
  const input = value as Record<string, unknown>;
  const id = cleanText(input.id, 120);
  const stepId = cleanText(input.stepId, 100);
  const title = cleanText(input.title, 120);
  const content = cleanText(input.content, 800);
  if (!id || !stepId || !title || !content
    || id.length > 120 || stepId.length > 100 || title.length > 120 || content.length > 800
    || ENTITY_AGENT_WORKSPACE_SECRET_PATTERN.test(title + "\n" + content)) {
    throw new Error("Agent workspace artifact failed text or sensitive-value validation.");
  }
  const rawRefs = input.evidenceRefs === undefined ? [] : input.evidenceRefs;
  if (!Array.isArray(rawRefs) || rawRefs.length > 6) {
    throw new Error("Agent workspace artifacts may reference no more than six evidence records.");
  }
  const evidenceRefs = [...new Set(rawRefs.map((item) => cleanText(item, 180)))];
  if (evidenceRefs.some((item) => !item || item.length > 180 || ENTITY_AGENT_WORKSPACE_SECRET_PATTERN.test(item))) {
    throw new Error("Agent workspace evidence reference is invalid or contains a sensitive value.");
  }
  const recordedAt = typeof input.recordedAt === "string" && Number.isFinite(Date.parse(input.recordedAt))
    ? new Date(input.recordedAt).toISOString()
    : new Date().toISOString();
  return { id, stepId, title, content, evidenceRefs, recordedAt };
}

export function normalizeEntityAgentWorkspaces(value: unknown): EntityAgentWorkspace[] {
  if (!Array.isArray(value)) return [];
  const workspaces: EntityAgentWorkspace[] = [];
  for (const raw of value) {
    try {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const item = raw as Record<string, unknown>;
      const agentId = requireEntityAgentId(item.agentId as EntityCoreAgentId);
      const taskId = cleanText(item.taskId, 120);
      const traceId = cleanText(item.traceId, 120);
      const artifactsInput = Array.isArray(item.artifacts) ? item.artifacts : [];
      if (!taskId || !traceId || taskId.length > 120 || traceId.length > 120
        || artifactsInput.length > ENTITY_MAX_AGENT_WORKSPACE_ARTIFACTS) continue;
      const artifacts = artifactsInput.map(normalizeAgentWorkspaceArtifact);
      const updatedAt = typeof item.updatedAt === "string" && Number.isFinite(Date.parse(item.updatedAt))
        ? new Date(item.updatedAt).toISOString()
        : new Date().toISOString();
      const workspace: EntityAgentWorkspace = { agentId, taskId, traceId, artifacts, updatedAt };
      if (new TextEncoder().encode(JSON.stringify(workspace)).byteLength <= ENTITY_AGENT_WORKSPACE_MAX_BYTES) {
        workspaces.push(workspace);
      }
    } catch {
      // Ignore malformed legacy or partially written workspace records during hydration.
    }
  }
  return workspaces.slice(-ENTITY_MAX_AGENT_WORKSPACES);
}

export function getEntityAgentWorkspace(
  state: EntityState,
  agentId: EntityCoreAgentId,
  taskId: string,
  traceId?: string,
): EntityAgentWorkspace | null {
  const owner = requireEntityAgentId(agentId);
  const task = cleanText(taskId, 120);
  const workspace = (state.agentWorkspaces ?? []).find((item) => item.agentId === owner && item.taskId === task);
  if (!workspace || (traceId !== undefined && workspace.traceId !== cleanText(traceId, 120))) return null;
  return workspace;
}

export function recordEntityAgentWorkspaceArtifacts(
  state: EntityState,
  input: {
    agentId: EntityCoreAgentId;
    taskId: string;
    traceId: string;
    stepId: string;
    entries: readonly EntityAgentWorkspaceArtifactDraft[];
  },
  now = new Date(),
  makeId: (prefix: string) => string = defaultId,
): EntityState {
  const agentId = requireEntityAgentId(input.agentId);
  const taskId = cleanText(input.taskId, 120);
  const traceId = cleanText(input.traceId, 120);
  const stepId = cleanText(input.stepId, 100);
  if (!taskId || !traceId || !stepId
    || taskId.length > 120 || traceId.length > 120 || stepId.length > 100) {
    throw new Error("Agent workspace requires valid task, trace and step identifiers.");
  }
  if (!Array.isArray(input.entries) || input.entries.length < 1 || input.entries.length > 4) {
    throw new Error("An agent workspace write must contain one to four bounded artifacts.");
  }
  const recordedAt = now.toISOString();
  const current = state.agentWorkspaces ?? [];
  const prior = current.find((item) => item.agentId === agentId && item.taskId === taskId);
  if (prior && prior.traceId !== traceId) {
    throw new Error("Agent workspace task trace does not match the existing workspace.");
  }
  const artifacts = [...(prior?.artifacts ?? [])];
  for (const draft of input.entries) {
    if (!draft || typeof draft !== "object" || Array.isArray(draft)) {
      throw new Error("Agent workspace artifact draft must be a structured object.");
    }
    const title = cleanText(draft.title, 120);
    const content = cleanText(draft.content, 800);
    const rawRefs = draft.evidenceRefs ?? [];
    if (!title || title.length > 120 || !content || content.length > 800
      || ENTITY_AGENT_WORKSPACE_SECRET_PATTERN.test(title + "\n" + content)) {
      throw new Error("Agent workspace artifact failed text or sensitive-value validation.");
    }
    if (!Array.isArray(rawRefs) || rawRefs.length > 6) {
      throw new Error("Agent workspace artifacts may reference no more than six evidence records.");
    }
    const evidenceRefs = [...new Set(rawRefs.map((item) => cleanText(item, 180)))];
    if (evidenceRefs.some((item) => !item || item.length > 180 || ENTITY_AGENT_WORKSPACE_SECRET_PATTERN.test(item))) {
      throw new Error("Agent workspace evidence reference is invalid or contains a sensitive value.");
    }
    const existingIndex = artifacts.findIndex((item) => item.stepId === stepId && item.title.toLowerCase() === title.toLowerCase());
    const artifact: EntityAgentWorkspaceArtifact = {
      id: existingIndex >= 0 ? artifacts[existingIndex].id : makeId("agent-workspace-artifact"),
      stepId,
      title,
      content,
      evidenceRefs,
      recordedAt,
    };
    if (existingIndex >= 0) artifacts[existingIndex] = artifact;
    else artifacts.push(artifact);
  }
  const workspace: EntityAgentWorkspace = {
    agentId,
    taskId,
    traceId,
    artifacts: artifacts.slice(-ENTITY_MAX_AGENT_WORKSPACE_ARTIFACTS),
    updatedAt: recordedAt,
  };
  if (new TextEncoder().encode(JSON.stringify(workspace)).byteLength > ENTITY_AGENT_WORKSPACE_MAX_BYTES) {
    throw new Error("Agent workspace exceeds the 20 KB task-local storage limit.");
  }
  return {
    ...state,
    agentWorkspaces: [
      ...current.filter((item) => !(item.agentId === agentId && item.taskId === taskId)),
      workspace,
    ].slice(-ENTITY_MAX_AGENT_WORKSPACES),
  };
}


export function appendEntityAgentMemories(
  state: EntityState,
  agentId: EntityCoreAgentId,
  drafts: readonly EntityAgentMemoryDraft[],
  retrievedAt: string,
  makeId: (prefix: string) => string = defaultId,
): EntityState {
  const owner = requireEntityAgentId(agentId);
  if (!Array.isArray(drafts) || drafts.length > 6) {
    throw new Error("An agent may append no more than six private memory records at once.");
  }
  const parsedTime = Date.parse(retrievedAt);
  const recordedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date().toISOString();
  const current = [...(state.agentMemories?.[owner] ?? [])];
  for (const draft of drafts) {
    const title = cleanText(draft.title, 120);
    const content = cleanText(draft.content, 1_800);
    const source = cleanText(draft.source ?? "agent-reflection", 120);
    const evidenceRefs: string[] = Array.isArray(draft.evidenceRefs)
      ? draft.evidenceRefs.length > 20
        ? (() => { throw new Error("Private agent memory may reference no more than twenty evidence records."); })()
        : [...new Set<string>((draft.evidenceRefs as string[]).map((item: string) => cleanText(item, 180)))]
      : [];
    const fingerprint = [title.toLowerCase(), content.toLowerCase().slice(0, 160), source].join("|");
    if (current.some((item) =>
      [item.title.toLowerCase(), item.content.toLowerCase().slice(0, 160), item.source].join("|") === fingerprint,
    )) continue;
    current.push({
      id: makeId("agent-memory"),
      kind: "reflection",
      title,
      content,
      source,
      sourceUrl: null,
      confidence: 0.4,
      verification: "internal-reflection",
      recordedAt,
      evidenceRefs,
    });
  }
  const agentMemories = {
    ...(state.agentMemories ?? {}),
    [owner]: current.slice(-ENTITY_MAX_AGENT_MEMORIES),
  };
  return { ...state, agentMemories };
}

export function retrieveEntityAgentMemories(
  state: EntityState,
  agentId: EntityCoreAgentId,
  query: string,
  limit = 6,
  now = new Date(),
): EntityMemoryRetrievalResult[] {
  const owner = requireEntityAgentId(agentId);
  const privateRecords = state.agentMemories?.[owner] ?? [];
  return retrieveEntityRelevantMemories({ ...state, memories: privateRecords }, query, limit, now);
}

function normalizeAgentCheckpointState(value: Record<string, unknown>): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Agent checkpoint state must be a structured object.");
  }
  let encoded: string;
  try { encoded = JSON.stringify(value); } catch {
    throw new Error("Agent checkpoint state must be serialisable JSON.");
  }
  if (new TextEncoder().encode(encoded).length > 40_000) {
    throw new Error("Agent checkpoint state exceeds the 40 KB limit.");
  }
  return JSON.parse(encoded) as Record<string, unknown>;
}

export function recordEntityAgentCheckpoint(
  state: EntityState,
  input: Omit<EntityAgentCheckpoint, "attempt" | "recordedAt" | "checkpointId"> & {
    recordedAt?: string;
    checkpointId?: string;
  },
  now = new Date(),
  makeId: (prefix: string) => string = defaultId,
): EntityState {
  const agentId = requireEntityAgentId(input.agentId);
  const taskId = cleanText(input.taskId, 120);
  const traceId = cleanText(input.traceId, 120);
  const stepId = cleanText(input.stepId, 100);
  const executionRunId = input.executionRunId == null ? null : cleanText(input.executionRunId, 180);
  if (!["started", "completed", "failed"].includes(input.phase)) {
    throw new Error("Agent checkpoint phase is invalid.");
  }
  const checkpointState = normalizeAgentCheckpointState(input.state);
  const current = state.agentCheckpoints ?? [];
  const sameRun = (item: EntityAgentCheckpoint) =>
    item.agentId === agentId && item.taskId === taskId && item.stepId === stepId
    && (item.executionRunId ?? null) === executionRunId;
  const existing = current.find(sameRun);
  if (existing?.phase === "completed") return state;
  const attempt = existing
    ? existing.attempt + (input.phase === "started" && existing.phase !== "started" ? 1 : 0)
    : 1;
  const checkpoint: EntityAgentCheckpoint = {
    checkpointId: existing?.checkpointId ?? (input.checkpointId
      ? cleanText(input.checkpointId, 180) : makeId("agent-checkpoint")),
    executionRunId,
    agentId,
    taskId,
    traceId,
    stepId,
    phase: input.phase,
    attempt,
    recordedAt: Number.isFinite(Date.parse(input.recordedAt ?? ""))
      ? new Date(input.recordedAt as string).toISOString()
      : now.toISOString(),
    state: checkpointState,
  };
  const checkpoints = [
    ...current.filter((item) => !sameRun(item)),
    checkpoint,
  ].slice(-ENTITY_MAX_AGENT_CHECKPOINTS);
  return { ...state, agentCheckpoints: checkpoints };
}

export function getEntityAgentCheckpoint(
  state: EntityState,
  agentId: EntityCoreAgentId,
  taskId: string,
  stepId: string,
  executionRunId?: string | null,
): EntityAgentCheckpoint | null {
  const owner = requireEntityAgentId(agentId);
  const task = cleanText(taskId, 120);
  const step = cleanText(stepId, 100);
  const matches = (state.agentCheckpoints ?? []).filter((item) =>
    item.agentId === owner && item.taskId === task && item.stepId === step,
  );
  if (executionRunId !== undefined && executionRunId !== null) {
    const requestedRunId = executionRunId.trim();
    if (!requestedRunId) return null;
    // A supplied run ID is an isolation boundary, not a preference.
    // Never resume from another execution attempt when the exact record is absent.
    return matches.find((item) => item.executionRunId === requestedRunId) ?? null;
  }
  // Preserve the historical latest-checkpoint behavior only for callers that
  // explicitly use the legacy no-run-ID API.
  return matches.at(-1) ?? null;
}

const ENTITY_MEMORY_STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "what", "when", "where",
  "which", "have", "has", "had", "was", "were", "are", "you", "your", "about",
  "into", "onto", "how", "why", "can", "could", "would", "should", "please",
]);

export function retrieveEntityRelevantMemories(
  state: EntityState,
  query: string,
  limit = 5,
  now = new Date(),
): EntityMemoryRetrievalResult[] {
  const normalizedQuery = cleanText(query, 4_000).toLowerCase();
  const queryTerms = [...new Set(normalizedQuery.match(/[a-z0-9][a-z0-9._-]{2,}/g) ?? [])]
    .filter((term) => !ENTITY_MEMORY_STOP_WORDS.has(term))
    .slice(0, 40);
  if (!queryTerms.length) return [];
  const safeLimit = Math.max(1, Math.min(12, Math.trunc(Number.isFinite(limit) ? limit : 5)));
  const results = (state.memories ?? []).flatMap((memory): EntityMemoryRetrievalResult[] => {
    const text = [memory.title, memory.content, memory.source].join(" ").toLowerCase();
    const memoryTerms = new Set(text.match(/[a-z0-9][a-z0-9._-]{2,}/g) ?? []);
    const matchedTerms = queryTerms.filter((term) => memoryTerms.has(term));
    if (!matchedTerms.length) return [];
    const coverage = matchedTerms.length / queryTerms.length;
    const confidence = Math.max(0, Math.min(1, Number.isFinite(memory.confidence) ? memory.confidence : 0));
    const verificationWeight = memory.verification === "system-observation" ? 0.65
      : memory.verification === "internal-reflection" ? 0.3 : 0;
    const recordedAt = Date.parse(memory.recordedAt);
    const ageDays = Number.isFinite(recordedAt) ? Math.max(0, (now.getTime() - recordedAt) / 86_400_000) : 365;
    const recencyWeight = 0.35 * Math.max(0, 1 - ageDays / 365);
    const relevanceScore = Number((matchedTerms.length * 0.4 + coverage * 3 + confidence * 0.45
      + verificationWeight + recencyWeight).toFixed(4));
    return [{ memory, relevanceScore, matchedTerms }];
  });
  return results.sort((a, b) => b.relevanceScore - a.relevanceScore
    || b.memory.recordedAt.localeCompare(a.memory.recordedAt)).slice(0, safeLimit);
}

export function setEntityStatus(state: EntityState, status: EntityStatus) {
  return { ...state, status, lastDecision: status === "paused" ? "paused" : state.lastDecision, lastError: null };
}
function observationFingerprint(observations: EntityObservation[]): string {
  return JSON.stringify(observations
    .map((item) => [cleanText(item.source, 120), cleanText(item.title, 120), cleanText(item.content, 500)])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}
function fallbackProposals(state: EntityState, observations: EntityObservation[], now: Date): EntityGoalProposal[] {
  const results: EntityGoalProposal[] = [];
  const fingerprint = observationFingerprint(observations);
  if (fingerprint !== state.lastAuditFingerprint) {
    results.push({
      title: "Refresh platform audit after environment change " + state.cycleCount,
      rationale: "A fresh system observation is available; refresh the entity's internal picture of its environment.",
      action: "audit-platform", priority: 3,
    });
  }
  const modelDue = !state.lastModelCheckAt || now.getTime() - Date.parse(state.lastModelCheckAt) >= 24 * 60 * 60 * 1000;
  if (modelDue) {
    results.push({
      title: "Check local reasoning runtime on day " + Math.floor(now.getTime() / 86400000),
      rationale: "Confirm whether a private on-device reasoning model is available without contacting a paid service.",
      action: "check-local-model", priority: 2,
    });
  }
  const researchPending = state.goals.some((goal) =>
    goal.action === "search-public-web" && (goal.status === "queued" || goal.status === "in-progress"));
  const researchDue = !researchPending && (!state.lastResearchAt
    || now.getTime() - Date.parse(state.lastResearchAt) >= ENTITY_RESEARCH_COOLDOWN_MS);
  if (researchDue) {
    const queries = [
      "autonomous AI agents persistent memory self-generated goals world models evaluation",
      "continual learning and reflection methods for self-directed artificial intelligence agents",
      "safe autonomy planning and evidence-grounded reasoning for AI agents",
      "AI world models for long-horizon planning and prediction",
      "agent memory retrieval and provenance for grounded language models",
      "calibration and uncertainty estimation in autonomous AI systems",
      "benchmarking long-running AI agents for reliability and useful progress",
      "continual learning without catastrophic forgetting in AI agents",
      "human oversight and corrigibility for increasingly autonomous AI systems",
      "multi-step reasoning and planning benchmarks for language-model agents",
      "causal world models and counterfactual reasoning in artificial intelligence",
    ];
    const researchCount = state.goals.filter((goal) => goal.action === "search-public-web").length;
    results.push({
      title: "Research a new question about autonomous intelligence",
      rationale: "Expand the entity's evidence base using free public research results and keep source provenance.",
      action: "search-public-web", query: queries[researchCount % queries.length], priority: 2,
    });
  }
  const newMemories = state.memories.filter((memory) =>
    !state.lastReflectionAt || Date.parse(memory.recordedAt) > Date.parse(state.lastReflectionAt));
  const reflectionPending = state.goals.some((goal) =>
    goal.action === "reflect-memory" && (goal.status === "queued" || goal.status === "in-progress"));
  if (newMemories.length >= 3 && !reflectionPending) {
    results.push({
      title: "Reflect on new evidence batch " + (newMemories[0]?.recordedAt ?? state.cycleCount),
      rationale: "Review recent observations and sources for gaps, contradictions and the next useful question.",
      action: "reflect-memory", priority: 1,
    });
  }
  return results.slice(0, 3);
}
export function summarizeEntityLearning(records: readonly EntityLearningRecord[]): EntityActionLearningProfile[] {
  const actions: EntityGoalAction[] = ["audit-platform", "check-local-model", "search-public-web", "reflect-memory"];
  return actions.map((action) => {
    const recent = records.filter((record) => record.action === action).slice(-12);
    const meanOperationalYield = recent.length
      ? recent.reduce((sum, record) => sum + Math.max(0, Math.min(1, record.operationalYield)), 0) / recent.length
      : 0;
    const blockedRate = recent.length
      ? recent.filter((record) => record.outcome === "blocked").length / recent.length
      : 0;
    return { action, sampleCount: recent.length, meanOperationalYield, blockedRate };
  });
}

function createLearningRecord(
  goal: EntityGoal,
  candidates: Array<Omit<EntityMemoryItem, "id" | "recordedAt">>,
  newMemories: readonly EntityMemoryItem[],
  acceptedHypothesisCount: number,
  blockedReason: string | null,
  now: string,
  makeId: (prefix: string) => string,
): EntityLearningRecord {
  const research = candidates.filter((item) => item.kind === "research" && safeSourceUrl(item.sourceUrl));
  const sourceHosts = new Set(research.flatMap((item) => {
    const safe = safeSourceUrl(item.sourceUrl);
    if (!safe) return [];
    try { return [new URL(safe).hostname.toLowerCase()]; } catch { return []; }
  }));
  const observations = candidates.filter((item) => item.kind === "observation");
  const reachableObservations = observations.filter((item) => !/^(unavailable|error):/i.test(item.content.trim()));
  let operationalYield = 0;
  let note = "";
  if (blockedReason) {
    note = "The permitted operation was blocked; no positive result is inferred.";
  } else if (goal.action === "audit-platform") {
    operationalYield = observations.length ? reachableObservations.length / observations.length : 0;
    note = reachableObservations.length + " of " + observations.length + " read-only capability checks returned a response.";
  } else if (goal.action === "check-local-model") {
    const detail = candidates.find((item) => item.title === "Local reasoning runtime check")?.content ?? "";
    operationalYield = /available; installed models:/i.test(detail) ? 1 : /probe failed|unavailable/i.test(detail) ? 0.35 : 0.55;
    note = "Runtime availability was checked; this measures diagnostic completion, not model intelligence.";
  } else if (goal.action === "search-public-web") {
    operationalYield = research.length
      ? Math.min(1, (Math.min(research.length, 5) / 5) * 0.8 + (Math.min(sourceHosts.size, 4) / 4) * 0.2)
      : 0;
    note = research.length + " source lead(s) from " + sourceHosts.size + " distinct host(s) were collected; source truth was not evaluated.";
  } else if (goal.action === "reflect-memory") {
    const reflectionCount = candidates.filter((item) => item.kind === "reflection").length;
    operationalYield = Math.min(1, (reflectionCount ? 0.35 : 0) + Math.min(0.65, acceptedHypothesisCount * 0.13));
    note = reflectionCount + " reflection note(s) and " + acceptedHypothesisCount + " accepted provisional hypothesis proposal(s); no claim was verified.";
  }
  operationalYield = Math.max(0, Math.min(1, operationalYield));
  const outcome = blockedReason ? "blocked" : operationalYield >= 0.5 ? "useful-progress" : "limited-progress";
  return {
    id: makeId("learning"),
    goalId: goal.id,
    action: goal.action,
    outcome,
    operationalYield,
    evidenceCount: candidates.length,
    newMemoryCount: newMemories.length,
    independentSourceCount: sourceHosts.size,
    acceptedHypothesisCount,
    evidenceMemoryIds: newMemories.map((memory) => memory.id).slice(0, 12),
    note: cleanText(note, 260),
    recordedAt: now,
  };
}

export function scoreEntityGoalForLearning(
  goal: EntityGoal,
  records: readonly EntityLearningRecord[],
): number {
  const profile = summarizeEntityLearning(records).find((item) => item.action === goal.action);
  if (!profile || profile.sampleCount === 0) return goal.priority * 10 + 0.5;
  const explorationBonus = profile.sampleCount < 3 ? 0.5 : 0;
  const yieldBonus = (profile.meanOperationalYield - 0.5) * 2;
  const blockedPenalty = profile.blockedRate * 3;
  return goal.priority * 10 + explorationBonus + yieldBonus - blockedPenalty;
}

function buildContext(state: EntityState, observations: EntityObservation[], now: string): EntityCycleContext {
  return {
    cycleCount: state.cycleCount, now,
    observations: observations.slice(0, 12).map((item) => ({
      title: cleanText(item.title, 120), content: cleanText(item.content, 500), source: cleanText(item.source, 120),
      ...(safeSourceUrl(item.sourceUrl) ? { sourceUrl: safeSourceUrl(item.sourceUrl)! } : {}),
    })),
    recentGoals: state.goals.slice(-12).map(({ title, action, status, outcome }) => ({ title, action, status, outcome })),
    recentMemories: state.memories.slice(-12).map(({ id, kind, title, content, source, sourceUrl, confidence, verification }) => ({
      id, kind, title, content: content.slice(0, 650), source, sourceUrl, confidence, verification,
    })),
    evidenceMemories: state.memories.filter(isEligibleHypothesisEvidence).slice(-12).map(({ id, kind, title, content, source, sourceUrl, confidence, verification }) => ({
      id, kind, title, content: content.slice(0, 650), source, sourceUrl, confidence, verification,
    })),
    recentLearning: (state.learningRecords ?? []).slice(-12).map(({ action, outcome, operationalYield, evidenceCount, independentSourceCount, note, recordedAt }) => ({
      action, outcome, operationalYield, evidenceCount, independentSourceCount, note, recordedAt,
    })),
    actionProfiles: summarizeEntityLearning(state.learningRecords ?? []),
    recentHypotheses: (state.hypotheses ?? []).slice(-8).map(({ id, statement, status, supportingMemoryIds, contradictingMemoryIds }) => ({
      id, statement, status, supportingMemoryIds, contradictingMemoryIds,
    })),
    lastResearchAt: state.lastResearchAt,
  };
}

export async function runAutonomousEntityCycle(
  originalState: EntityState,
  ports: EntityCyclePorts,
): Promise<EntityCycleResult> {
  if (originalState.status !== "running") {
    return { state: originalState, outcome: "paused", goal: null, modelProposalError: null };
  }
  const nowDate = (ports.now ?? (() => new Date()))();
  const now = nowDate.toISOString();
  const makeId = ports.makeId ?? defaultId;
  let observations: EntityObservation[] = [];
  let state: EntityState = { ...originalState, lastError: null };
  try {
    observations = (await ports.observe()).slice(0, 12).map((item) => ({
      title: cleanText(item.title, 120), content: cleanText(item.content, 500), source: cleanText(item.source, 120),
      ...(safeSourceUrl(item.sourceUrl) ? { sourceUrl: safeSourceUrl(item.sourceUrl)! } : {}),
    })).filter((item) => item.title && item.content && item.source);
  } catch (error) {
    state = { ...state, lastError: cleanText(error instanceof Error ? error.message : "Observation failed.", 220) };
  }
  state = {
    ...state,
    memories: addUniqueMemories(state.memories, observations.map((item) => ({
      kind: "observation" as const, title: item.title, content: item.content, source: item.source,
      sourceUrl: item.sourceUrl ?? null, confidence: 0.8, verification: "system-observation" as const,
    })), now, makeId),
  };

  const context = buildContext(state, observations, now);
  let proposals: EntityGoalProposal[] = [];
  let modelProposalError: string | null = null;
  // Reuse queued work before spending another expensive on-device inference call.
  const hasQueuedGoals = state.goals.some((goal) => goal.status === "queued");
  if (!hasQueuedGoals && ports.proposeGoals) {
    try {
      proposals = validateEntityGoalProposals(await ports.proposeGoals(context), state.goals, nowDate);
      if (proposals.length) state = { ...state, reasoningMode: "local-model" };
    } catch (error) {
      modelProposalError = cleanText(error instanceof Error ? error.message : "Local model goal generation failed.", 220);
    }
  }
  const hasPendingResearch = state.goals.some((goal) =>
    goal.action === "search-public-web" && (goal.status === "queued" || goal.status === "in-progress"));
  if (hasPendingResearch) proposals = proposals.filter((proposal) => proposal.action !== "search-public-web");
  if (!hasQueuedGoals && !proposals.length) {
    proposals = validateEntityGoalProposals(fallbackProposals(state, observations, nowDate), state.goals, nowDate);
    state = { ...state, reasoningMode: "deterministic-fallback" };
  }
  const existing = new Set(state.goals.filter((goal) => {
    if (goal.action !== "search-public-web" || (goal.status !== "completed" && goal.status !== "blocked")) return true;
    const terminalAt = Date.parse(goal.completedAt ?? goal.updatedAt);
    return !Number.isFinite(terminalAt) || nowDate.getTime() - terminalAt < ENTITY_RESEARCH_COOLDOWN_MS;
  }).map((goal) => proposalFingerprint(goal)));
  const additions = proposals.filter((proposal) => !existing.has(proposalFingerprint(proposal))).slice(0, 3);
  const newGoals: EntityGoal[] = additions.map((proposal) => ({
    ...proposal, id: makeId("goal"), status: "queued",
    origin: state.reasoningMode === "local-model" ? "local-model" : "fallback-policy",
    createdAt: now, updatedAt: now, completedAt: null, outcome: null,
  }));
  state = { ...state, goals: [...state.goals, ...newGoals].slice(-ENTITY_MAX_GOALS) };

  const eligible = state.goals
    .filter((goal) => goal.status === "queued")
    .filter((goal) => goal.action !== "search-public-web" || !state.lastResearchAt
      || nowDate.getTime() - Date.parse(state.lastResearchAt) >= ENTITY_RESEARCH_COOLDOWN_MS)
    .sort((a, b) => scoreEntityGoalForLearning(b, state.learningRecords ?? [])
      - scoreEntityGoalForLearning(a, state.learningRecords ?? [])
      || Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const selected = eligible[0] ?? null;
  if (!selected) {
    state = { ...state, cycleCount: state.cycleCount + 1, lastCycleAt: now, lastDecision: "idle" };
    return { state, outcome: "idle", goal: null, modelProposalError };
  }

  const inProgress: EntityGoal = { ...selected, status: "in-progress", updatedAt: now };
  state = { ...state, goals: state.goals.map((goal) => goal.id === inProgress.id ? inProgress : goal) };
  let completedGoal: EntityGoal;
  let learningRecord: EntityLearningRecord;
  try {
    const execution = await ports.execute(inProgress);
    const memories = (execution.memories ?? []).map((memory) => ({
      ...memory, confidence: Math.max(0, Math.min(1, memory.confidence)),
    }));
    const priorMemoryIds = new Set(state.memories.map((memory) => memory.id));
    state = { ...state, memories: addUniqueMemories(state.memories, memories, now, makeId) };
    const newMemories = state.memories.filter((memory) => !priorMemoryIds.has(memory.id));
    let executionSummary = cleanText(execution.summary, 280);
    let acceptedHypotheses = 0;
    if (inProgress.action === "reflect-memory" && ports.proposeHypotheses) {
      try {
        const rawHypotheses = await ports.proposeHypotheses(buildContext(state, observations, now));
        const validHypotheses = validateEntityHypothesisProposals(rawHypotheses, state.memories);
        const previousHypotheses = state.hypotheses ?? [];
        const merged = mergeEntityHypotheses(previousHypotheses, validHypotheses, now, makeId);
        acceptedHypotheses = countAcceptedHypothesisUpdates(previousHypotheses, merged);
        state = { ...state, hypotheses: merged };
        if (acceptedHypotheses) {
          executionSummary += " The local model added " + acceptedHypotheses + " provisional hypothesis change(s) with new evidence. All remain unverified.";
        }
      } catch (error) {
        modelProposalError = cleanText(error instanceof Error ? error.message : "World-model reflection failed.", 220);
      }
    }
    completedGoal = {
      ...inProgress, status: "completed", updatedAt: now, completedAt: now,
      outcome: cleanText(executionSummary, 360),
    };
    if (completedGoal.action === "search-public-web") state.lastResearchAt = now;
    if (completedGoal.action === "audit-platform") state.lastAuditFingerprint = observationFingerprint(observations);
    if (completedGoal.action === "check-local-model") state.lastModelCheckAt = now;
    if (completedGoal.action === "reflect-memory") state.lastReflectionAt = now;
    learningRecord = createLearningRecord(inProgress, memories, newMemories, acceptedHypotheses, null, now, makeId);
  } catch (error) {
    const blockedReason = cleanText(error instanceof Error ? error.message : "The action could not be completed.", 360);
    completedGoal = {
      ...inProgress, status: "blocked", updatedAt: now, completedAt: null,
      outcome: blockedReason,
    };
    learningRecord = createLearningRecord(inProgress, [], [], 0, blockedReason, now, makeId);
  }
  state = {
    ...state,
    learningRecords: [...(state.learningRecords ?? []), learningRecord].slice(-80),
    goals: state.goals.map((goal) => goal.id === completedGoal.id ? completedGoal : goal),
    cycleCount: state.cycleCount + 1, lastCycleAt: now, lastDecision: "executed-goal",
    lastError: completedGoal.status === "blocked" ? completedGoal.outcome : null,
  };
  return { state, outcome: "executed", goal: completedGoal, modelProposalError };
}
