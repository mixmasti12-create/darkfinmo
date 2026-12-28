import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CoordinationPanel } from "./coordination-bus/panel";
import { getBrowserAgentOSClient } from "./browser-agent-os/client";
import { AgentOSCloudBackupPanel } from "./browser-agent-os/cloud-backup-panel";
import { AgentOSCloudQueuePanel } from "./browser-agent-os/cloud-queue-panel";
import { planMissionWithCommander, runBrowserAgentTask, runBrowserQuantStandardTaskBenchmark, runBrowserQuantComplexTaskBenchmark, type AgentExecutionResult } from "./browser-agent-os/execution-runtime";
import { runBrowserRoundTable } from "./browser-agent-os/round-table-runtime";
import { runManualDispatchCycle, type ManualCycleResult } from "./browser-agent-os/manual-dispatch-runtime";
import { runBrowserLearningReview } from "./browser-agent-os/learning-runtime";
import { getBrowserAgentAutoRuntimeStatus, setBrowserAgentAutoRuntimeEnabled, subscribeBrowserAgentAutoRuntime, type BrowserAgentAutoStatus } from "./browser-agent-os/auto-runtime";
import { runBrowserModelCommissioning } from "./browser-agent-os/model-commissioning";
import type { ModelSelectionTaskEvidenceRecommendationV4 } from "../agent-os/model-selection-policy-v4.mjs";
import { BROWSER_MODEL_CATALOG, DEFAULT_SHARED_BROWSER_MODEL_ID, getBrowserModelKernelStatus, subscribeBrowserModelKernelStatus, type BrowserModelKernelStatus } from "./browser-model-kernel-status";
import { readBrowserVoicePreferences } from "./browser-voice-preferences";
import { createBrowserModelPreflight } from "./browser-model-preflight.mjs";
import { inspectBrowserRuntime, isBrowserModelWithinDeviceRecommendation, requestBrowserStoragePersistence } from "./browser-local-runtime";
import "./mission-control.css";

type JsonObject = Record<string, unknown>;
type AgentId = "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence" | "evolution-agent";
type TaskAgentId = Exclude<AgentId, "evolution-agent">;
type ModelRecommendationAgentId = Exclude<AgentId, "commander">;
const MODEL_RECOMMENDATION_TASKS: Record<ModelRecommendationAgentId, ReadonlyArray<{ value: string; label: string }>> = {
  "data-scout": [{ value: "finance_research", label: "Financial research" }],
  "quant-strategist": [{ value: "finance_calculation", label: "Financial calculation" }],
  "risk-auditor": [{ value: "risk_review", label: "Independent risk review" }],
  "ux-intelligence": [
    { value: "news_research", label: "News research" },
    { value: "ux_audit", label: "UX audit" },
  ],
  "evolution-agent": [{ value: "learning_review", label: "Governed learning review" }],
};
type TabId = "control" | "agents" | "workspaces" | "communication" | "models" | "round-table" | "learning" | "trace" | "commissioning";

interface AgentProfile {
  agentId: AgentId;
  displayName: string;
  role: string;
  status: string;
  permissions: string[];
  workspaceName?: string;
  objective?: string;
  operatingInstructions?: string;
  plannedPermissions?: string[];
  memoryPolicy?: string;
  promptVersion?: string;
}
interface CommanderMissionPlan {
  missionId: string;
  tasks: Array<{ agentId: Exclude<AgentId, "commander" | "risk-auditor" | "evolution-agent">; taskType: string; objective: string; requiredInput: string }>;
  note: string;
}
interface AgentWorkspaceEntry {
  entryId: string;
  agentId: AgentId;
  entryType: string;
  title: string;
  content: string;
  missionId?: string | null;
  visibility: "private";
  createdAt: string;
}
interface AgentMemoryRecord {
  memoryId: string;
  agentId: AgentId;
  memoryType: string;
  title: string;
  content: string;
  evidenceIds: string[];
  missionId?: string | null;
  taskId?: string | null;
  confidence: number;
  importance: number;
  source: string;
  visibility: "private";
  relevanceScore?: number;
  createdAt: string;
}
interface AgentSkillRecord {
  skillId: string;
  agentId: AgentId;
  name: string;
  category: string;
  description: string;
  instructions: string;
  permittedToolIds: string[];
  status: string;
  executable: boolean;
  version: string;
}
interface AgentToolRecord {
  toolId: string;
  name: string;
  description: string;
  agentIds: AgentId[];
  permission: string;
  mode: string;
  scope: string;
  status: string;
  executionPhase: number;
  executable: boolean;
  runtimeStatus: string;
}
interface AgentWorkspaceDetail {
  workspace: { agentId: AgentId; name: string; description: string; visibility: string; executionEnabled: boolean };
  agent: AgentProfile;
  entries: AgentWorkspaceEntry[];
  memories: AgentMemoryRecord[];
  skills: AgentSkillRecord[];
  tools: AgentToolRecord[];
  modelAssignment: ModelAssignment | null;
}
interface AgentTask {
  taskId: string;
  missionId: string;
  agentId: AgentId;
  requestedByAgentId?: AgentId | null;
  parentTaskId?: string | null;
  taskType: string;
  objective: string;
  status: string;
  verificationStatus: string;
  outputHash?: string | null;
  attempts?: number;
  recoveryBlockReason?: string | null;
  createdAt: string;
  completedAt?: string | null;
}
interface Mission {
  missionId: string;
  objective: string;
  scope: string;
  status: string;
  priority: number;
  createdAt: string;
  tasks: AgentTask[];
}
interface LocalModel {
  modelName: string;
  sizeBytes: number | null;
  digest: string | null;
  benchmarkEligible?: boolean;
  family: string | null;
  parameterSize: string | null;
  quantizationLevel: string | null;
  installed: boolean;
  lastVerifiedAt: string;
  estimatedVramMb?: number;
  requiredFeatures?: string[];
  availabilityLabel?: string;
}
interface ModelAssignment {
  agentId: AgentId;
  modelName: string | null;
  assignmentRole: string;
  modelAvailable: boolean;
}
interface ModelStatus {
  connected: boolean;
  provider?: string;
  runtimeName?: string;
  origin: string;
  ollamaVersion: string | null;
  checkedAt: string | null;
  hostProfile?: { platform?: string; architecture?: string; cpuLogicalCores?: number; totalMemoryBytes?: number; freeMemoryBytes?: number; gpu?: string };
  error?: string | null;
}
interface EvidenceFact {
  factId: string;
  domain: string;
  claim: string;
  sourceLocation: string;
  retrievedAtUtc: string;
  freshness: { status: string; expiresAt: string; ageSeconds: number };
  contentSha256: string;
}
interface BrowserQuantSourceCandidate {
  candidateId: string;
  sourceTaskId: string;
  sourceFactId: string;
  entityLabel: string;
  metricKey: string;
  reportingPeriod: string;
  displayValue: number;
  displayUnit: string;
  sourceHost: string;
  sourceUrl: string;
  retrievedAtUtc: string;
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  interpretation: "illustrative_sensitivity_not_forecast";
}
interface BrowserEvidenceClaimCandidate {
  candidateId: string;
  candidateHash: string;
  missionId: string;
  sourceTaskId: string;
  sourceFactId: string;
  claimText: string;
  sourceName: string | null;
  publicationDate: string | null;
  eventDate: string | null;
  sourceUrl: string;
  retrievedAtUtc: string | null;
  sourceFactHash: string;
  sourceArtifactId: string;
  sourceArtifactHash: string;
  verificationId: string;
  targetRunId: string;
  reviewerTaskId: string;
  reviewerRunId: string;
  reviewerInvocationId: string;
  reviewerToolId: string;
  reviewerOutputHash: string;
  reviewerArtifactId: string;
  reviewerArtifactHash: string;
  reviewStatus: "risk_passed_integrity_only";
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
}
type BrowserOwnerDispositionValue = "supported_after_review" | "rejected_after_review" | "more_evidence_required";
interface BrowserEvidenceClaimDisposition {
  dispositionId: string;
  missionId: string;
  sourceTaskId: string;
  candidateId: string;
  disposition: BrowserOwnerDispositionValue;
  rationale: string;
  reviewerType: "local_browser_owner";
  reviewAuthority: "browser_local_owner_action";
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  automatedVerification: "not_performed";
  quantitativeApproval: "not_approved";
  requestId: string;
  expectedPreviousDispositionId: string | null;
  supersedesDispositionId: string | null;
  revision: number;
  createdAt: string;
}

interface QuantCalculation {
  calcId: string;
  operation: string;
  formula: string;
  inputs: JsonObject;
  result: JsonObject;
  inputHash: string;
  resultHash: string;
  createdAt: string;
}
interface AgentRun {
  runId: string;
  taskId: string;
  agentId: AgentId;
  status: string;
  startedAt: string;
  finishedAt?: string | null;
  summary?: string | null;
}
interface TraceEvent {
  traceId: string;
  missionId?: string | null;
  taskId?: string | null;
  agentId?: string | null;
  eventType: string;
  summary: string;
  createdAt: string;
}
interface AgentMessage {
  messageId: string;
  missionId?: string | null;
  senderAgentId: string;
  recipientAgentId: string;
  messageType: string;
  payload: JsonObject;
  status: string;
  createdAt: string;
  updatedAt?: string;
}
interface Artifact {
  artifactId: string;
  taskId: string;
  artifactType: string;
  contentHash: string;
  content: JsonObject;
  createdAt: string;
}
interface Debate {
  debateId: string;
  missionId: string;
  proposalTitle: string;
  status: string;
  roundsUsed: number;
  decision: JsonObject;
  createdAt: string;
}
interface LearningStatus {
  due: boolean;
  intervalSeconds: number;
  retryIntervalSeconds?: number;
  lastReviewAt: string | null;
  nextReviewDueAt: string;
  latestReview: { reviewId: string; status: string; summary: string; candidateCount: number; completedAt: string } | null;
  pendingRules: number;
  approvedRules: number;
  pendingResearchFollowups?: number;
  queuedResearchFollowups?: number;
}
interface LearningReview {
  reviewId: string;
  status: string;
  summary: string;
  candidateCount: number;
  createdAt: string;
  completedAt: string;
}
interface LearningImpactWindow {
  taskCount: number;
  excludedTaskCount: number;
  completedCount: number;
  failedCount: number;
  blockedCount: number;
  needsReviewCount: number;
  cancelledOrExpiredCount: number;
  recordedVerificationCount: number;
  recordedPassedVerificationCount: number;
  recordedFailedVerificationCount: number;
  completionRate: number | null;
  recordedVerificationCoverageRate: number | null;
  recordedVerificationPassRate: number | null;
}
interface LearningImpactCohort {
  agentId: string;
  taskType: string;
  complexity: string;
  status: string;
  before: LearningImpactWindow;
  after: LearningImpactWindow & { provisional: boolean };
  deltas: {
    completionRatePercentagePoints: number | null;
    recordedVerificationCoveragePercentagePoints: number | null;
    recordedVerificationPassPercentagePoints: number | null;
  } | null;
}
interface LearningImpactEvaluation {
  ruleId: string;
  scope: string;
  status: string;
  approvedAt: string | null;
  windowDays: number;
  minimumTasksPerWindow: number;
  sourceTaskCohortCount: number;
  cohorts: LearningImpactCohort[];
}
interface BrowserLearningImpactReport {
  schemaVersion: number;
  runtime: "browser-agent-os";
  scope: "finance_only";
  method: string;
  generatedAt: string;
  evaluations: LearningImpactEvaluation[];
  sampling: {
    approvedRuleLimit: number;
    taskLimitPerAgent: number;
    approvedRuleCount: number;
    rulesMayBeTruncated: boolean;
    truncatedAgentCount: number;
    sampleMayBeTruncated: boolean;
  };
  interpretation: string;
}
interface BrowserAgentOutcomeMetric {
  agentId: string;
  displayName: string;
  role: string;
  sampledMissionCount: number;
  completedDeliverableCount: number;
  invocationBoundRiskVerifiedDeliverableCount: number;
  unverifiedCompletedDeliverableCount: number;
  invocationBoundRiskVerificationRatio: number | null;
  riskReviewTaskCount: number;
  completedRiskReviewTaskCount: number;
  riskReviewTaskCompletionRatio: number | null;
  riskVerifierToolInvocationCount: number;
  riskReviewPassedReceiptCount: number;
  riskReviewFailedReceiptCount: number;
  riskReviewReceiptPassRatio: number | null;
  ambiguousReviewReceiptCount: number;
  invalidReviewReceiptCount: number;
  sampleMayBeTruncated: boolean;
}
interface BrowserAgentOutcomeReport {
  schemaVersion: number;
  runtime: "browser-agent-os";
  scope: "finance_only";
  method: string;
  generatedAt: string;
  sampledMissionCount: number;
  sampling: {
    missionLimit: number;
    taskLimit: number;
    runLimit: number;
    artifactLimit: number;
    verificationLimit: number;
    toolInvocationLimit: number;
    traceLimit: number;
    riskVetoLimit: number;
    missionSampleMayBeTruncated: boolean;
    taskSampleMayBeTruncated: boolean;
    runSampleMayBeTruncated: boolean;
    artifactSampleMayBeTruncated: boolean;
    verificationSampleMayBeTruncated: boolean;
    toolInvocationSampleMayBeTruncated: boolean;
    traceSampleMayBeTruncated: boolean;
    riskVetoSampleMayBeTruncated: boolean;
    sampleMayBeTruncated: boolean;
    allTimeTotals: false;
  };
  agentMetrics: BrowserAgentOutcomeMetric[];
  interpretation: string;
}


interface DoctrineRule {
  ruleId: string;
  reviewId: string;
  title: string;
  ruleText: string;
  scope: string;
  agentIds: AgentId[];
  sourceReferences: Array<{ type: string; id: string }>;
  riskStatus: string;
  riskReview: JsonObject;
  ruleHash: string;
  status: string;
  createdAt: string;
  approvedByAgentId?: string | null;
  approvedAt?: string | null;
}
interface ResearchFollowup {
  proposalId: string;
  reviewId: string;
  missionId: string;
  title: string;
  objective: string;
  query: string;
  reason: string;
  expectedEvidence: string;
  priority: number;
  targetAgentId: "data-scout";
  taskType: "finance_research";
  sourceReferences: Array<{ type: string; id: string }>;
  riskStatus: string;
  riskReview: JsonObject;
  proposalHash: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string | null;
  ownerApprovedAt?: string | null;
  queuedTaskId?: string | null;
  queuedAt?: string | null;
  taskStatus?: string | null;
  taskVerificationStatus?: string | null;
  taskCompletedAt?: string | null;
}
interface CommissioningReport {
  reportId: string;
  status: string;
  reportHash: string;
  report: JsonObject;
  createdAt: string;
}
interface Snapshot {
  agents: AgentProfile[];
  metrics: Record<string, number>;
  storage: { backend: string; journalMode: string; databasePath: string };
  modelCentre: ModelStatus;
}
const AGENTS: Array<{ id: TaskAgentId; name: string; purpose: string }> = [
  { id: "commander", name: "Commander", purpose: "Mission planning, assignments and final decisions" },
  { id: "data-scout", name: "Data Scout", purpose: "Finance research and evidence provenance" },
  { id: "quant-strategist", name: "Quant Strategist", purpose: "Deterministic calculations and scenarios" },
  { id: "risk-auditor", name: "Risk Auditor", purpose: "Independent verification and critical vetoes" },
  { id: "ux-intelligence", name: "UX Intelligence", purpose: "Product experience quality plus specialist finance-news source triage" },
];
const ADVISORY_AGENT = { id: "evolution-agent" as const, name: "Evolution Agent" };
function agentDisplayName(agentId: AgentId): string {
  return agentId === ADVISORY_AGENT.id ? ADVISORY_AGENT.name : AGENTS.find(agent => agent.id === agentId)?.name ?? agentId;
}
const TABS: Array<{ id: TabId; label: string }> = [
  { id: "control", label: "Mission Control" },
  { id: "agents", label: "Agents" },
  { id: "workspaces", label: "Agent Workspaces" },
  { id: "communication", label: "Agent Communication" },
  { id: "models", label: "Model Centre" },
  { id: "round-table", label: "Round Table" },
  { id: "learning", label: "Learning & Doctrine" },
  { id: "trace", label: "Execution Ledger" },
  { id: "commissioning", label: "Commissioning Evidence" },
];
function isObject(value: unknown): value is JsonObject {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The local Agent OS request failed.";
}
function formatDate(value?: string | null): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleString();
}
function formatBytes(value?: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "Not reported";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let amount = value, unit = 0;
  while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; }
  return amount.toFixed(unit > 1 ? 1 : 0) + " " + units[unit];
}
function shortId(value?: string | null): string {
  return value ? value.slice(0, 18) + (value.length > 18 ? "…" : "") : "—";
}
function statusClass(value?: string | null): string {
  const status = String(value ?? "").toLowerCase();
  if (["live", "ok", "connected", "completed", "passed", "approved_for_staging", "active", "workflow_observed"].includes(status)) return "is-good";
  if (["failed", "rejected", "blocked", "paused", "stale", "needs_human_review", "needs_setup"].includes(status)) return "is-warn";
  if (status === "waiting_children") return "is-neutral";
  return "is-neutral";
}

export function MissionControl() {
  const browserClient = useMemo(() => getBrowserAgentOSClient(), []);
  const loadBrowserModelKernel = useCallback(async () => {
    const module = await import("./browser-model-kernel");
    return module.getBrowserModelKernel();
  }, []);
  const bootstrapped = useRef(false);
  const registeredModelRef = useRef<string | null>(null);
  const registeringModelRef = useRef<string | null>(null);
  const [tab, setTab] = useState<TabId>("control");
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("Starting the browser-local Agent OS worker…");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [models, setModels] = useState<LocalModel[]>([]);
  const [sharedModelStatus, setSharedModelStatus] = useState<BrowserModelKernelStatus>(() => getBrowserModelKernelStatus());
  const [browserModelSupported, setBrowserModelSupported] = useState<boolean | null>(null);
  const [recommendedBrowserModelId, setRecommendedBrowserModelId] = useState(DEFAULT_SHARED_BROWSER_MODEL_ID);
  const [selectedBrowserModelId, setSelectedBrowserModelId] = useState("");
  const [browserShaderF16Available, setBrowserShaderF16Available] = useState(false);
  const [browserCompatibilityNote, setBrowserCompatibilityNote] = useState<string | null>(null);
  const [browserModelPreflight, setBrowserModelPreflight] = useState<ReturnType<typeof createBrowserModelPreflight> | null>(null);
  const [browserModelOwnerConsent, setBrowserModelOwnerConsent] = useState(false);
  const [modelLoadBusy, setModelLoadBusy] = useState(false);
  const [modelTestBusy, setModelTestBusy] = useState(false);
  const [modelTestResult, setModelTestResult] = useState("");
  const [assignments, setAssignments] = useState<ModelAssignment[]>([]);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [trace, setTrace] = useState<TraceEvent[]>([]);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [messageRecipient, setMessageRecipient] = useState<AgentId>("data-scout");
  const [messageText, setMessageText] = useState("");
  const [workspaceAgentId, setWorkspaceAgentId] = useState<AgentId>("commander");
  const [workspaceData, setWorkspaceData] = useState<AgentWorkspaceDetail | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memoryTypeFilter, setMemoryTypeFilter] = useState("all");
  const [memoryTitle, setMemoryTitle] = useState("");
  const [memoryContent, setMemoryContent] = useState("");
  const [memoryType, setMemoryType] = useState("semantic");
  const [workspaceEntryTitle, setWorkspaceEntryTitle] = useState("");
  const [workspaceEntryContent, setWorkspaceEntryContent] = useState("");
  const [workspaceEntryType, setWorkspaceEntryType] = useState("note");
  const [commissioningReports, setCommissioningReports] = useState<CommissioningReport[]>([]);
  const [selectedMissionId, setSelectedMissionId] = useState("");
  const [evidence, setEvidence] = useState<EvidenceFact[]>([]);
  const [calculations, setCalculations] = useState<QuantCalculation[]>([]);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [debates, setDebates] = useState<Debate[]>([]);
  const [learningStatus, setLearningStatus] = useState<LearningStatus | null>(null);
  const [learningImpact, setLearningImpact] = useState<BrowserLearningImpactReport | null>(null);
  const [browserOutcomeReport, setBrowserOutcomeReport] = useState<BrowserAgentOutcomeReport | null>(null);
  const [learningReviews, setLearningReviews] = useState<LearningReview[]>([]);
  const [doctrineRules, setDoctrineRules] = useState<DoctrineRule[]>([]);
  const [researchFollowups, setResearchFollowups] = useState<ResearchFollowup[]>([]);
  const [researchFollowupBusyId, setResearchFollowupBusyId] = useState<string | null>(null);
  const [learningStatusFilter, setLearningStatusFilter] = useState("candidate");
  const [autoRuntimeStatus, setAutoRuntimeStatus] = useState<BrowserAgentAutoStatus>(() => getBrowserAgentAutoRuntimeStatus());
  const [evolutionMemories, setEvolutionMemories] = useState<JsonObject[]>([]);

  const [missionObjective, setMissionObjective] = useState("");
  const [taskAgentId, setTaskAgentId] = useState<TaskAgentId>("data-scout");
  const [taskObjective, setTaskObjective] = useState("");
  const [taskType, setTaskType] = useState("finance_research");
  const [taskInputJson, setTaskInputJson] = useState("{}");
  const [riskTargetTaskId, setRiskTargetTaskId] = useState("");
  const [quantSourceCandidates, setQuantSourceCandidates] = useState<BrowserQuantSourceCandidate[]>([]);
  const [claimCandidates, setClaimCandidates] = useState<BrowserEvidenceClaimCandidate[]>([]);
  const [claimDispositions, setClaimDispositions] = useState<BrowserEvidenceClaimDisposition[]>([]);
  const [selectedClaimCandidateId, setSelectedClaimCandidateId] = useState("");
  const [claimDispositionValue, setClaimDispositionValue] = useState<BrowserOwnerDispositionValue>("more_evidence_required");
  const [claimRationale, setClaimRationale] = useState("");
  const [claimDispositionBusy, setClaimDispositionBusy] = useState(false);
  const [selectedQuantSourceCandidateId, setSelectedQuantSourceCandidateId] = useState("");
  const [quantBullChange, setQuantBullChange] = useState("20");
  const [quantBaseChange, setQuantBaseChange] = useState("0");
  const [quantStressChange, setQuantStressChange] = useState("-20");
  const [runningAgentStages, setRunningAgentStages] = useState<Partial<Record<AgentId, string>>>({});
  const [agentRunResults, setAgentRunResults] = useState<Partial<Record<AgentId, AgentExecutionResult>>>({});
  const [commanderPlanning, setCommanderPlanning] = useState(false);
  const [commanderPlan, setCommanderPlan] = useState<CommanderMissionPlan | null>(null);
  const [proposalTitle, setProposalTitle] = useState("");
  const [proposalContent, setProposalContent] = useState("");
  const [selectedFactIds, setSelectedFactIds] = useState<string[]>([]);
  const [selectedCalcIds, setSelectedCalcIds] = useState<string[]>([]);

  const [roundTableBusy, setRoundTableBusy] = useState(false);
  const [roundTableStage, setRoundTableStage] = useState("");
  const [manualCycleBusy, setManualCycleBusy] = useState(false);
  const [manualCycleStage, setManualCycleStage] = useState("");
  const [manualCycleMaxTasks, setManualCycleMaxTasks] = useState("4");
  const [manualCycleResult, setManualCycleResult] = useState<ManualCycleResult | null>(null);
  const [learningBusy, setLearningBusy] = useState(false);
  const [learningStage, setLearningStage] = useState("");
  const [modelCommissioningBusy, setModelCommissioningBusy] = useState(false);
  const [modelCommissioningResult, setModelCommissioningResult] = useState<JsonObject | null>(null);
  const [quantBenchmarkBusy, setQuantBenchmarkBusy] = useState(false);
  const [quantBenchmarkStage, setQuantBenchmarkStage] = useState("");
  const [quantBenchmarkResult, setQuantBenchmarkResult] = useState<JsonObject | null>(null);
  const [quantComplexBenchmarkBusy, setQuantComplexBenchmarkBusy] = useState(false);
  const [quantComplexBenchmarkStage, setQuantComplexBenchmarkStage] = useState("");
  const [quantComplexBenchmarkResult, setQuantComplexBenchmarkResult] = useState<JsonObject | null>(null);
  const [modelRecommendationAgentId, setModelRecommendationAgentId] = useState<ModelRecommendationAgentId>("data-scout");
  const [modelRecommendationTaskType, setModelRecommendationTaskType] = useState("finance_research");
  const [modelRecommendationComplexity, setModelRecommendationComplexity] = useState<"routine" | "standard" | "complex">("standard");
  const [modelRecommendationMaxLatency, setModelRecommendationMaxLatency] = useState("");
  const [modelRecommendationBusy, setModelRecommendationBusy] = useState(false);
  const [modelRecommendationResult, setModelRecommendationResult] = useState<ModelSelectionTaskEvidenceRecommendationV4 | null>(null);
  const [modelRecommendationError, setModelRecommendationError] = useState("");
  const [agentSpeakingArtifactId, setAgentSpeakingArtifactId] = useState<string | null>(null);
  const [agentSpeechNotice, setAgentSpeechNotice] = useState("");
  const agentSpeechGenerationRef = useRef(0);
  const agentSpeechSupported = typeof window !== "undefined" && "speechSynthesis" in window
    && typeof SpeechSynthesisUtterance !== "undefined";

  useEffect(() => subscribeBrowserAgentAutoRuntime(setAutoRuntimeStatus), []);
  useEffect(() => () => {
    agentSpeechGenerationRef.current += 1;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const assignmentsByAgent = useMemo(() => new Map(assignments.map(item => [item.agentId, item])), [assignments]);
  const selectedMission = missions.find(item => item.missionId === selectedMissionId) ?? null;
  const selectedQuantSourceCandidate = quantSourceCandidates.find(item => item.candidateId === selectedQuantSourceCandidateId) ?? null;
  const selectedClaimCandidate = claimCandidates.find(item => item.candidateId === selectedClaimCandidateId) ?? null;
  const selectedClaimHistory = useMemo(() => claimDispositions
    .filter(item => item.candidateId === selectedClaimCandidateId)
    .sort((a, b) => a.revision - b.revision), [claimDispositions, selectedClaimCandidateId]);
  const allModelAssignmentsReady = AGENTS.every(agent => {
    const item = assignmentsByAgent.get(agent.id);
    return Boolean(item?.modelName && item.modelAvailable);
  });
  const activeRegisteredModel = models.find((model) => model.modelName === sharedModelStatus.modelId) ?? null;
  const activeModelBenchmarkQualified = Boolean(
    activeRegisteredModel?.installed === true
    && activeRegisteredModel.benchmarkEligible === true
    && typeof activeRegisteredModel.digest === "string"
    && /^sha256:[a-f0-9]{64}$/i.test(activeRegisteredModel.digest)
  );
  const quantBenchmarkAssignmentReady = Boolean(
    sharedModelStatus.modelId
    && activeModelBenchmarkQualified
    && assignmentsByAgent.get("quant-strategist")?.modelName === sharedModelStatus.modelId
    && assignmentsByAgent.get("quant-strategist")?.modelAvailable
    && assignmentsByAgent.get("risk-auditor")?.modelName === sharedModelStatus.modelId
    && assignmentsByAgent.get("risk-auditor")?.modelAvailable
  );
  const selectedEvidenceFreshCount = evidence.filter(item => item.freshness?.status === "fresh").length;
  const selectedEvidenceStaleCount = evidence.length - selectedEvidenceFreshCount;
  const latestCommissioningReport = commissioningReports[0] ?? null;
  const latestCommissioningChecks = latestCommissioningReport && Array.isArray(latestCommissioningReport.report.checks)
    ? asArray<JsonObject>(latestCommissioningReport.report.checks)
    : [];
  const passedCommissioningChecks = latestCommissioningChecks.filter(item => item.passed === true).length;

  const api = useCallback(async <T,>(path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<T> => {
    return browserClient.request<T>(path, method, isObject(body) ? body : {});
  }, [browserClient]);

  const calculateBrowserModelRecommendation = useCallback(async () => {
    if (modelRecommendationBusy) return;
    setModelRecommendationBusy(true);
    setModelRecommendationError("");
    setModelRecommendationResult(null);
    try {
      const taskProfile: Record<string, unknown> = {
        taskType: modelRecommendationTaskType,
        complexity: modelRecommendationComplexity,
      };
      if (modelRecommendationMaxLatency.trim()) {
        const value = Number(modelRecommendationMaxLatency);
        if (!Number.isInteger(value) || value < 1 || value > 120_000) {
          throw new Error("Maximum median latency must be a whole number from 1 to 120000 milliseconds.");
        }
        taskProfile.maxMedianLatencyMs = value;
      }
      const recommendation = await api<ModelSelectionTaskEvidenceRecommendationV4>(
        "/models/recommend/v4",
        "POST",
        {
          requestedByAgentId: "commander",
          agentId: modelRecommendationAgentId,
          taskProfile,
        },
      );
      setModelRecommendationResult(recommendation);
      setNotice("Browser Agent OS v4 evaluated only its own verified task history. Recommendations remain advisory; no assignment or inference was changed.");
    } catch (caught) {
      setModelRecommendationError(errorMessage(caught));
    } finally {
      setModelRecommendationBusy(false);
    }
  }, [
    api,
    modelRecommendationAgentId,
    modelRecommendationBusy,
    modelRecommendationComplexity,
    modelRecommendationMaxLatency,
    modelRecommendationTaskType,
  ]);

  const stopAgentSpeech = useCallback(() => {
    agentSpeechGenerationRef.current += 1;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setAgentSpeakingArtifactId(null);
  }, []);

  const speakAgentResult = useCallback(async (artifact: Artifact) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)
      || typeof SpeechSynthesisUtterance === "undefined") {
      setAgentSpeechNotice("Browser speech playback is not supported on this device.");
      return;
    }
    const root = artifact.content;
    const output = isObject(root.toolOutput) ? root.toolOutput : root;
    const strings = (value: unknown, max: number) => Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string").slice(0, max)
      : [];
    const speechText = [
      typeof root.summary === "string" ? root.summary : typeof output.summary === "string" ? output.summary : "",
      ...strings(root.findings ?? output.findings, 3),
      ...strings(root.limitations ?? output.limitations, 2),
    ].filter(Boolean).join(". ").slice(0, 6_000);
    if (!speechText) {
      setAgentSpeechNotice("This agent artifact has no concise result text to read aloud.");
      return;
    }

    const generation = ++agentSpeechGenerationRef.current;
    const synth = window.speechSynthesis;
    synth.cancel();
    setAgentSpeakingArtifactId(artifact.artifactId);
    const preferences = readBrowserVoicePreferences();
    const wantsHindi = preferences.language === "hi-IN";
    let spokenText = speechText;
    let translated = false;
    if (wantsHindi) {
      try {
        const kernel = await loadBrowserModelKernel();
        if (kernel.getStatus().loaded) {
          const localized = await kernel.generate([
            {
              role: "system",
              content: [
                "Translate this specialist result into concise, natural spoken Hindi in Devanagari.",
                "Preserve names, technical terms, numbers, dates, units, findings and limitations.",
                "Do not add facts, advice or interpretation. Return JSON only with a string key named speechText.",
              ].join("\n"),
            },
            { role: "user", content: speechText },
          ], { temperature: 0.15, maxTokens: 384, system: "entity-core" });
          const parsed: unknown = JSON.parse(localized.content);
          if (isObject(parsed) && typeof parsed.speechText === "string" && parsed.speechText.trim()) {
            spokenText = parsed.speechText.trim().slice(0, 6_000);
            translated = true;
          }
        }
      } catch {
        // Native playback remains available with the original result when local translation is unavailable.
      }
    }
    if (agentSpeechGenerationRef.current !== generation) return;
    const voices = synth.getVoices().filter((voice) => wantsHindi
      ? /^hi(?:-|$)/i.test(voice.lang)
      : /^en(?:-|$)/i.test(voice.lang));
    const voice = voices.find((item) => (item.voiceURI || item.name) === preferences.voiceURI)
      ?? voices.find((item) => item.lang.toLowerCase() === preferences.language.toLowerCase())
      ?? voices[0];
    const utterance = new SpeechSynthesisUtterance(spokenText);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || preferences.language;
    utterance.rate = 1;
    utterance.pitch = 1;
    const finish = () => {
      if (agentSpeechGenerationRef.current === generation) setAgentSpeakingArtifactId(null);
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    setAgentSpeechNotice(wantsHindi
      ? translated
        ? "Reading the agent result in locally translated Hindi."
        : voice
          ? "Reading the original result with the selected Hindi device voice; local translation was unavailable."
          : "No Hindi device voice was listed; the browser will try the Hindi locale."
      : voice
        ? "Reading the original agent result with the selected English device voice."
        : "No English device voice was listed; the browser will try the English locale.");
    synth.speak(utterance);
  }, [loadBrowserModelKernel]);

  const loadMissionDetails = useCallback(async (missionId: string) => {
    if (!missionId) {
      setEvidence([]); setCalculations([]); setArtifacts([]); setDebates([]);
      setQuantSourceCandidates([]); setSelectedQuantSourceCandidateId("");
      setClaimCandidates([]); setClaimDispositions([]); setSelectedClaimCandidateId("");
      setClaimRationale("");
      return;
    }
    const encoded = encodeURIComponent(missionId);
    const [ev, calc, artifactData, debateData, candidateData, claimCandidateData, claimDispositionData] = await Promise.all([
      api<{ evidence: EvidenceFact[] }>("/evidence?missionId=" + encoded + "&limit=100"),
      api<{ calculations: QuantCalculation[] }>("/calculations?missionId=" + encoded + "&limit=100"),
      api<{ artifacts: Artifact[] }>("/artifacts?missionId=" + encoded),
      api<{ debates: Debate[] }>("/round-table?missionId=" + encoded),
      api<{ candidates?: BrowserQuantSourceCandidate[] }>("/quant-source-candidates?missionId=" + encoded),
      api<{ candidates?: BrowserEvidenceClaimCandidate[] }>("/evidence/claim-candidates?missionId=" + encoded),
      api<{ dispositions?: BrowserEvidenceClaimDisposition[] }>("/evidence/claim-dispositions?missionId=" + encoded),
    ]);
    const candidates = asArray<BrowserQuantSourceCandidate>(candidateData.candidates);
    setEvidence(asArray<EvidenceFact>(ev.evidence));
    setCalculations(asArray<QuantCalculation>(calc.calculations));
    setArtifacts(asArray<Artifact>(artifactData.artifacts));
    setDebates(asArray<Debate>(debateData.debates));
    setQuantSourceCandidates(candidates);
    setSelectedQuantSourceCandidateId(current => candidates.some(item => item.candidateId === current) ? current : "");
    const reviewedClaims = asArray<BrowserEvidenceClaimCandidate>(claimCandidateData.candidates);
    setClaimCandidates(reviewedClaims);
    setSelectedClaimCandidateId(current => reviewedClaims.some(item => item.candidateId === current) ? current : reviewedClaims[0]?.candidateId ?? "");
    setClaimDispositions(asArray<BrowserEvidenceClaimDisposition>(claimDispositionData.dispositions));
  }, [api]);

  const refresh = useCallback(async (preferredMissionId?: string) => {
    setRefreshing(true);
    setError("");
    try {
      const [snapshotData, missionData, modelData, assignmentData, runData, traceData, messageData, learningState, learningImpactData, browserOutcomeData, reviewData, doctrineData, researchData, commissioningData, evolutionMemoryData] = await Promise.all([
        api<Snapshot>("/snapshot"),
        api<{ missions: Mission[] }>("/missions?limit=80"),
        api<{ models: LocalModel[] }>("/models"),
        api<{ assignments: ModelAssignment[] }>("/models/assignments"),
        api<{ runs: AgentRun[] }>("/runs?limit=100"),
        api<{ trace: TraceEvent[] }>("/trace?limit=120"),
        api<{ messages: AgentMessage[] }>("/messages?limit=100"),
        api<LearningStatus>("/learning/status"),
        api<BrowserLearningImpactReport>("/learning/impact"),
        api<BrowserAgentOutcomeReport>("/performance/outcomes"),
        api<{ reviews: LearningReview[] }>("/learning/reviews?limit=30"),
        api<{ rules: DoctrineRule[] }>("/learning/rules?limit=60"),
        api<{ proposals: ResearchFollowup[] }>("/learning/research-followups?limit=80"),
        api<{ reports: CommissioningReport[] }>("/commissioning/reports?limit=20"),
        api<{ memories: JsonObject[] }>("/memory?agentId=evolution-agent&limit=20"),
      ]);
      const nextMissions = asArray<Mission>(missionData.missions);
      const selected = preferredMissionId && nextMissions.some(item => item.missionId === preferredMissionId)
        ? preferredMissionId
        : selectedMissionId && nextMissions.some(item => item.missionId === selectedMissionId)
          ? selectedMissionId
          : nextMissions[0]?.missionId ?? "";
      setSnapshot(snapshotData);
      setMissions(nextMissions);
      setModels(asArray<LocalModel>(modelData.models));
      setAssignments(asArray<ModelAssignment>(assignmentData.assignments));
      setRuns(asArray<AgentRun>(runData.runs));
      setTrace(asArray<TraceEvent>(traceData.trace));
      setMessages(asArray<AgentMessage>(messageData.messages));
      setLearningStatus(learningState);
      setLearningImpact(learningImpactData);
      setBrowserOutcomeReport(browserOutcomeData);
      setLearningReviews(asArray<LearningReview>(reviewData.reviews));
      setDoctrineRules(asArray<DoctrineRule>(doctrineData.rules));
      setResearchFollowups(asArray<ResearchFollowup>(researchData.proposals));
      setCommissioningReports(asArray<CommissioningReport>(commissioningData.reports));
      setEvolutionMemories(asArray<JsonObject>(evolutionMemoryData.memories));
      if (selected !== selectedMissionId) setSelectedMissionId(selected);
      await loadMissionDetails(selected);
      setConnected(true);
      setNotice("Browser Agent OS is ready. Missions, agent messages and execution records are stored in this browser profile.");
    } catch (caught) {
      setConnected(false);
      setError(errorMessage(caught));
      throw caught;
    } finally {
      setRefreshing(false);
    }
  }, [api, loadMissionDetails, selectedMissionId]);

  useEffect(() => {
    const refreshAfterCloudRestore = () => { void refresh().catch(() => undefined); };
    window.addEventListener("darkfinmo:agent-os-cloud-restored", refreshAfterCloudRestore);
    return () => window.removeEventListener("darkfinmo:agent-os-cloud-restored", refreshAfterCloudRestore);
  }, [refresh]);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError("");
    try {
      const health = await browserClient.health();
      if (health.service !== "darkfinmo-agent-os-browser" || health.mode !== "browser_local") {
        throw new Error("The browser Agent OS worker did not return its expected identity.");
      }
      await refresh();
      setNotice("Browser Agent OS ready · IndexedDB persistence · no companion or bearer token required.");
    } catch (caught) {
      setConnected(false);
      setError(errorMessage(caught));
    } finally {
      setConnecting(false);
    }
  }, [browserClient, refresh]);

  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    void connect();
  }, [connect]);

  const loadSharedBrowserModel = useCallback(async () => {
    if (modelLoadBusy || sharedModelStatus.loading) return;
    setModelLoadBusy(true);
    setError("");
    try {
      const capability = await inspectBrowserRuntime();
      setBrowserModelSupported(capability.supported);
      setRecommendedBrowserModelId(capability.recommendedModelId);
      setBrowserShaderF16Available(capability.shaderF16Available);
      setBrowserCompatibilityNote(capability.compatibilityNote);
      if (!capability.supported) throw new Error(capability.reason ?? "This browser cannot run a WebGPU model.");

      const modelId = selectedBrowserModelId || capability.recommendedModelId;
      const selectedModel = BROWSER_MODEL_CATALOG.find((item) => item.modelId === modelId);
      if (!selectedModel) throw new Error("Choose a model from the approved local catalogue.");
      if (!isBrowserModelWithinDeviceRecommendation(selectedModel.modelId, capability.recommendedModelId)) {
        throw new Error("The selected model exceeds this device's conservative memory recommendation. Choose " + capability.recommendedModelId + " to reduce GPU memory pressure.");
      }
      const missingFeatures = selectedModel.requiredFeatures.filter((feature) => feature === "shader-f16" && !capability.shaderF16Available);
      if (missingFeatures.length) throw new Error("The selected model requires " + missingFeatures.join(", ") + ". Choose a compatible model for this device.");

      const preflight = createBrowserModelPreflight({
        modelId,
        storageQuotaBytes: capability.quotaBytes,
        storageUsageBytes: capability.usageBytes,
        ownerConsent: browserModelOwnerConsent,
      });
      setBrowserModelPreflight(preflight);
      if (preflight.download.prerequisite !== "storage_and_consent_satisfied") {
        if (preflight.download.prerequisite === "owner_consent_required") {
          setNotice("The selected model requires explicit owner consent before its pinned model artifacts are downloaded.");
          return;
        }
        throw new Error("Model download preflight blocked loading: " + preflight.download.prerequisite.replaceAll("_", " ")
          + ". Check the browser's available site storage and retry. GPU memory headroom remains unknown.");
      }

      // A prior estimate may have changed while the owner was reviewing consent.
      // Re-read it immediately before the download path and require the same gate.
      await requestBrowserStoragePersistence();
      const latestCapability = await inspectBrowserRuntime();
      const latestPreflight = createBrowserModelPreflight({
        modelId,
        storageQuotaBytes: latestCapability.quotaBytes,
        storageUsageBytes: latestCapability.usageBytes,
        ownerConsent: browserModelOwnerConsent,
      });
      setBrowserModelPreflight(latestPreflight);
      if (latestPreflight.download.prerequisite !== "storage_and_consent_satisfied") {
        throw new Error("The latest browser storage estimate no longer satisfies the model download preflight. No model was loaded.");
      }

      const modelKernel = await loadBrowserModelKernel();
      await modelKernel.load(selectedModel.modelId);
      await refresh();
      setNotice("The shared " + selectedModel.label + " model is loaded locally. The storage preflight is not a GPU-memory guarantee; device load qualification remains separate. Entity Core and five task-execution roles use this inference engine; Evolution Agent uses it only during governed learning reviews.");
    } catch (caught) {
      if (caught instanceof Error && caught.name === "AbortError") {
        setError("");
        setNotice("Browser model loading stopped. No model was loaded; cached model files remain available.");
      } else {
        setError(errorMessage(caught));
      }
    } finally { setModelLoadBusy(false); }
  }, [browserModelOwnerConsent, loadBrowserModelKernel, modelLoadBusy, refresh, selectedBrowserModelId, sharedModelStatus.loading]);

  const testSharedBrowserModel = useCallback(async () => {
    if (!sharedModelStatus.loaded || modelTestBusy) return;
    setModelTestBusy(true);
    setModelTestResult("");
    setError("");
    try {
      const modelKernel = await loadBrowserModelKernel();
      const result = await modelKernel.generate([
        { role: "system", content: "You are the DarkFinMo Agent OS model gateway self-test. Return exactly one compact JSON object with keys status, system and local. Set status to ready, system to agent-os, and local to true. Do not describe financial advice or take actions." },
        { role: "user", content: "Run the Agent OS model gateway self-test. Output the required JSON only." },
      ], { temperature: 0, maxTokens: 64, system: "agent-os" });
      const candidate = result.content.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "").trim();
      let verified: unknown;
      try { verified = JSON.parse(candidate); }
      catch { throw new Error("The local model returned malformed JSON. Output preview: " + candidate.slice(0, 160)); }
      if (!verified || typeof verified !== "object" || Array.isArray(verified)) throw new Error("The local model self-test did not return a JSON object.");
      const selfTest = verified as Record<string, unknown>;
      if (selfTest.status !== "ready" || selfTest.system !== "agent-os" || selfTest.local !== true) {
        throw new Error("The model response did not pass the Agent OS self-test contract. Output preview: " + candidate.slice(0, 160));
      }
      setModelTestResult(JSON.stringify(selfTest));
      setNotice("Agent OS model gateway self-test passed locally · " + (result.inferenceTimeMs === null ? "timing unavailable" : Math.round(result.inferenceTimeMs) + " ms"));
    } catch (caught) {
      setModelTestResult(errorMessage(caught));
      setError(errorMessage(caught));
    } finally { setModelTestBusy(false); }
  }, [loadBrowserModelKernel, modelTestBusy, sharedModelStatus.loaded]);

  const assignSharedModelToAllAgents = useCallback(async () => {
    if (!sharedModelStatus.loaded || modelLoadBusy) return;
    setModelLoadBusy(true);
    setError("");
    try {
      const modelName = sharedModelStatus.modelId ?? DEFAULT_SHARED_BROWSER_MODEL_ID;
      await api("/models/register", "POST", { modelName });
      const profiles = snapshot?.agents ?? [];
      const paused = profiles.filter((agent) => agent.status === "paused").map((agent) => String(agent.displayName ?? agent.agentId));
      if (paused.length) throw new Error("Resume paused agents before assigning a model: " + paused.join(", "));
      await Promise.all(AGENTS.map((agent) => api("/models/assign", "POST", { agentId: agent.id, modelName })));
      await refresh();
      setNotice("Shared local model assigned to all five task-execution roles. Evolution Agent uses the same kernel during governed learning reviews. This does not enable new task execution.");
    } catch (caught) { setError(errorMessage(caught)); }
    finally { setModelLoadBusy(false); }
  }, [api, modelLoadBusy, refresh, sharedModelStatus.loaded, sharedModelStatus.modelId, snapshot?.agents]);

  const cancelSharedBrowserModelLoad = useCallback(async () => {
    try {
      const modelKernel = await loadBrowserModelKernel();
      if (!modelKernel.cancelLoad()) {
        setError("No active shared browser model load was available to cancel.");
      }
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, [loadBrowserModelKernel]);

  const unloadSharedBrowserModel = useCallback(async () => {
    if (modelLoadBusy) return;
    setModelLoadBusy(true);
    setError("");
    try {
      const modelKernel = await loadBrowserModelKernel();
      await modelKernel.unload();
      setNotice("The shared browser model has been unloaded. Cached model files remain in browser storage.");
    } catch (caught) { setError(errorMessage(caught)); }
    finally { setModelLoadBusy(false); }
  }, [loadBrowserModelKernel, modelLoadBusy]);

  useEffect(() => {
    let active = true;
    void inspectBrowserRuntime().then((status) => {
      if (active) {
        setBrowserModelSupported(status.supported);
        setRecommendedBrowserModelId(status.recommendedModelId);
        setBrowserShaderF16Available(status.shaderF16Available);
        setBrowserCompatibilityNote(status.compatibilityNote);
      }
    }).catch(() => { if (active) setBrowserModelSupported(false); });
    const unsubscribe = subscribeBrowserModelKernelStatus((status) => {
      setSharedModelStatus(status);
      if (status.loaded && status.modelId) {
        const modelId = status.modelId;
        const attestation = status.modelAttestation;
        const registrationKey = modelId + ":" + (attestation?.modelDigest ?? "unattested");
        if (registeredModelRef.current !== registrationKey && registeringModelRef.current !== registrationKey) {
          registeringModelRef.current = registrationKey;
          void api("/models/register", "POST", { modelName: modelId })
            .then(() => {
              registeredModelRef.current = registrationKey;
              return refresh();
            })
            .catch((caught) => setError(errorMessage(caught)))
            .finally(() => {
              if (registeringModelRef.current === registrationKey) registeringModelRef.current = null;
            });
        }
      }
    });
    return () => { active = false; unsubscribe(); };
  }, [api, refresh]);

  const loadAgentWorkspace = useCallback(async (
    agentId: AgentId,
    query = "",
    memoryTypeFilterValue = "all",
  ) => {
    setWorkspaceLoading(true);
    setError("");
    try {
      const encodedAgent = encodeURIComponent(agentId);
      const memoryPath = query.trim()
        ? "/memory/search?agentId=" + encodedAgent + "&q=" + encodeURIComponent(query.trim()) +
          (memoryTypeFilterValue !== "all" ? "&memoryType=" + encodeURIComponent(memoryTypeFilterValue) : "") + "&limit=60"
        : "/memory?agentId=" + encodedAgent +
          (memoryTypeFilterValue !== "all" ? "&memoryType=" + encodeURIComponent(memoryTypeFilterValue) : "") + "&limit=60";
      const [detail, memoryResult] = await Promise.all([
        api<AgentWorkspaceDetail>("/workspaces/" + encodedAgent + "?limit=60"),
        api<{ agentId: string; memories: AgentMemoryRecord[] }>(memoryPath),
      ]);
      if (memoryResult.agentId !== agentId) throw new Error("Private memory response did not match the selected agent.");
      setWorkspaceData({ ...detail, memories: asArray<AgentMemoryRecord>(memoryResult.memories) });
    } catch (caught) {
      setError(errorMessage(caught));
      setWorkspaceData(null);
    } finally {
      setWorkspaceLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (tab === "workspaces" && connected) void loadAgentWorkspace(workspaceAgentId);
  }, [tab, connected, workspaceAgentId, loadAgentWorkspace]);

  const searchAgentMemory = useCallback(async () => {
    await loadAgentWorkspace(workspaceAgentId, memoryQuery, memoryTypeFilter);
  }, [loadAgentWorkspace, memoryQuery, memoryTypeFilter, workspaceAgentId]);

  const saveAgentMemory = useCallback(async (event: FormEvent) => {
    event.preventDefault();
    const title = memoryTitle.trim();
    const content = memoryContent.trim();
    if (!title || !content) return;
    setError("");
    try {
      await api("/memory", "POST", {
        agentId: workspaceAgentId,
        memoryType,
        title,
        content,
        source: "mission-control-user-entry",
        createdByAgentId: "commander",
        missionId: selectedMissionId || null,
      });
      setMemoryTitle("");
      setMemoryContent("");
      await loadAgentWorkspace(workspaceAgentId, memoryQuery, memoryTypeFilter);
      setNotice("Private memory saved in " + agentDisplayName(workspaceAgentId) + "'s workspace.");
    } catch (caught) { setError(errorMessage(caught)); }
  }, [api, loadAgentWorkspace, memoryContent, memoryQuery, memoryTitle, memoryType, memoryTypeFilter, selectedMissionId, workspaceAgentId]);

  const saveWorkspaceEntry = useCallback(async (event: FormEvent) => {
    event.preventDefault();
    const title = workspaceEntryTitle.trim();
    const content = workspaceEntryContent.trim();
    if (!title || !content) return;
    setError("");
    try {
      await api<AgentWorkspaceEntry>("/workspaces/entries", "POST", {
        agentId: workspaceAgentId,
        entryType: workspaceEntryType,
        title,
        content,
        missionId: selectedMissionId || null,
      });
      setWorkspaceEntryTitle("");
      setWorkspaceEntryContent("");
      await loadAgentWorkspace(workspaceAgentId, memoryQuery, memoryTypeFilter);
      setNotice("Private workspace entry saved for " + agentDisplayName(workspaceAgentId) + ".");
    } catch (caught) { setError(errorMessage(caught)); }
  }, [api, loadAgentWorkspace, memoryQuery, memoryTypeFilter, selectedMissionId, workspaceAgentId, workspaceEntryContent, workspaceEntryTitle, workspaceEntryType]);

  const sendAgentMessage = useCallback(async (event: FormEvent) => {
    event.preventDefault();
    const text = messageText.trim();
    if (!text) return;
    setError("");
    try {
      await api<AgentMessage>("/messages", "POST", {
        senderAgentId: "commander",
        recipientAgentId: messageRecipient,
        missionId: selectedMissionId || null,
        messageType: "status",
        payload: { text },
      });
      setMessageText("");
      const result = await api<{ messages: AgentMessage[] }>("/messages?limit=100");
      setMessages(asArray<AgentMessage>(result.messages));
      setNotice("Commander message saved to the browser-local agent communication bus.");
    } catch (caught) { setError(errorMessage(caught)); }
  }, [api, messageRecipient, messageText, selectedMissionId]);

  const markAgentMessageRead = useCallback(async (messageId: string) => {
    setError("");
    try {
      await api("/messages/status", "POST", { messageId, status: "read" });
      const result = await api<{ messages: AgentMessage[] }>("/messages?limit=100");
      setMessages(asArray<AgentMessage>(result.messages));
    } catch (caught) { setError(errorMessage(caught)); }
  }, [api]);

  const createMission = useCallback(async (event: FormEvent) => {
    event.preventDefault();
    const objective = missionObjective.trim();
    if (!objective) return;
    setError("");
    try {
      const created = await api<Mission>("/missions", "POST", { objective, priority: 3, scope: "finance_only" });
      setMissionObjective("");
      setSelectedMissionId(created.missionId);
      await refresh(created.missionId);
      setNotice("Finance-only mission created: " + shortId(created.missionId));
    } catch (caught) { setError(errorMessage(caught)); }
  }, [api, missionObjective, refresh]);

  const assignTask = useCallback(async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedMissionId || !taskObjective.trim()) return;
    setError("");
    let input: JsonObject;
    if (taskAgentId === "risk-auditor") {
      if (!riskTargetTaskId) {
        setError("Select one completed specialist task for Risk Auditor to verify.");
        return;
      }
      input = { targetTaskId: riskTargetTaskId };
    } else if (taskAgentId === "quant-strategist" && selectedQuantSourceCandidateId) {
      if (!selectedQuantSourceCandidate) {
        setError("The selected Quant source candidate is no longer available. Refresh the mission and select a current candidate.");
        return;
      }
      const bull = Number(quantBullChange);
      const normal = Number(quantBaseChange);
      const stress = Number(quantStressChange);
      if (![bull, normal, stress].every(value => Number.isFinite(value) && value >= -100 && value <= 1000)) {
        setError("Bull, base and stress changes must each be between -100% and +1,000%.");
        return;
      }
      input = {
        calculation: {
          operation: "scenario_sensitivity",
          bullChangePercent: bull,
          baseChangePercent: normal,
          stressChangePercent: stress,
        },
        sourceBinding: {
          sourceTaskId: selectedQuantSourceCandidate.sourceTaskId,
          candidateId: selectedQuantSourceCandidate.candidateId,
          sourceFactId: selectedQuantSourceCandidate.sourceFactId,
        },
      };
    } else {
      try {
        const parsed: unknown = JSON.parse(taskInputJson || "{}");
        if (!isObject(parsed)) throw new Error("Agent input must be one JSON object.");
        input = parsed;
      } catch (caught) {
        setError(caught instanceof Error ? "Agent input JSON: " + caught.message : "Agent input JSON is invalid.");
        return;
      }
    }
    try {
      const task = await api<AgentTask>("/missions/" + encodeURIComponent(selectedMissionId) + "/tasks", "POST", {
        agentId: taskAgentId,
        taskType,
        objective: taskObjective.trim(),
        input,
        requestedByAgentId: "commander",
      });
      setTaskObjective("");
      setTaskInputJson("{}");
      setRiskTargetTaskId("");
      setSelectedQuantSourceCandidateId("");
      await refresh(selectedMissionId);
      setNotice("Task queued for " + AGENTS.find(agent => agent.id === taskAgentId)?.name + ": " + shortId(task.taskId));
    } catch (caught) { setError(errorMessage(caught)); }
  }, [api, refresh, selectedMissionId, taskAgentId, taskObjective, taskType, taskInputJson, riskTargetTaskId, selectedQuantSourceCandidateId, selectedQuantSourceCandidate, quantBullChange, quantBaseChange, quantStressChange]);

  const runNextForAgent = useCallback(async (agentId: TaskAgentId) => {
    if (agentId === "commander") return;
    setError("");
    setRunningAgentStages(current => ({ ...current, [agentId]: "Starting manual run…" }));
    try {
      if (!selectedMissionId) throw new Error("Select a mission before running a specialist task.");
      const modelKernel = await loadBrowserModelKernel();
      const result = await runBrowserAgentTask(api, modelKernel, agentId, stage => {
        setRunningAgentStages(current => ({ ...current, [agentId]: stage }));
      }, selectedMissionId);
      setAgentRunResults(current => ({ ...current, [agentId]: result }));
      if (result.status === "failed" || result.status === "blocked") {
        setError(result.error ?? (AGENTS.find(agent => agent.id === agentId)?.name + " could not run."));
      } else if (result.status === "completed") {
        if (agentId === "risk-auditor") {
          const passed = result.verification?.passed === true;
          const critical = result.verification?.critical === true;
          setNotice(passed
            ? "Risk Auditor verification passed. This is an integrity check, not proof that the underlying financial claim is true."
            : critical
              ? "Risk Auditor opened a critical veto. Commander cannot accept this mission until it is independently resolved."
              : "Risk Auditor review completed with findings requiring human review.");
        } else {
          setNotice(AGENTS.find(agent => agent.id === agentId)?.name + " completed task " + shortId(result.taskId) + ". Result and private memory were saved locally.");
        }
      } else if (result.status === "waiting_for_children") {
        setNotice(AGENTS.find(agent => agent.id === agentId)?.name + " paused parent task " + shortId(result.taskId) + " until delegated children pass Risk Auditor verification.");
      } else if (result.status === "needs_review") {
        setNotice(AGENTS.find(agent => agent.id === agentId)?.name + " handed task " + shortId(result.taskId) + " to Commander for review.");
      } else if (result.status === "idle") {
        setNotice("No queued task is waiting for " + AGENTS.find(agent => agent.id === agentId)?.name + ".");
      } else if (result.status === "busy") {
        setNotice(AGENTS.find(agent => agent.id === agentId)?.name + " already has an active task run.");
      }
      await refresh(selectedMissionId || undefined);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setRunningAgentStages(current => {
        const next = { ...current };
        delete next[agentId];
        return next;
      });
    }
  }, [api, loadBrowserModelKernel, refresh, selectedMissionId]);

  const askCommanderToPlan = useCallback(async () => {
    if (!selectedMissionId) return;
    setCommanderPlanning(true);
    setError("");
    setCommanderPlan(null);
    try {
      const modelKernel = await loadBrowserModelKernel();
      const plan = await planMissionWithCommander(api, modelKernel, selectedMissionId);
      setCommanderPlan(plan);
      setNotice(plan.note);
    } catch (caught) { setError(errorMessage(caught)); }
    finally { setCommanderPlanning(false); }
  }, [api, loadBrowserModelKernel, selectedMissionId]);

  const runRoundTable = useCallback(async () => {
    if (!selectedMissionId || roundTableBusy) return;
    if (!proposalTitle.trim() || !proposalContent.trim()) { setError("Enter a proposal title and content first."); return; }
    setRoundTableBusy(true);
    setRoundTableStage("Checking model assignments and mission evidence");
    setError("");
    try {
      const modelKernel = await loadBrowserModelKernel();
      const result = await runBrowserRoundTable(api, modelKernel, {
        missionId: selectedMissionId,
        proposalTitle,
        proposalContent,
        evidenceFactIds: selectedFactIds,
        calculationIds: selectedCalcIds,
      }, setRoundTableStage);
      await refresh(selectedMissionId);
      setNotice("Round Table completed · " + result.status.replace(/_/g, " ") + ". Approval scope is staging only; no tasks, trades or deployment were started.");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setRoundTableBusy(false);
      setRoundTableStage("");
    }
  }, [api, loadBrowserModelKernel, proposalContent, proposalTitle, refresh, roundTableBusy, selectedCalcIds, selectedFactIds, selectedMissionId]);

  const runManualCycle = useCallback(async () => {
    if (!selectedMissionId || manualCycleBusy) return;
    setManualCycleBusy(true);
    setManualCycleStage("Preparing one foreground dispatch cycle");
    setError("");
    try {
      const modelKernel = await loadBrowserModelKernel();
      const result = await runManualDispatchCycle(
        api, modelKernel, selectedMissionId, Number(manualCycleMaxTasks), setManualCycleStage,
      );
      setManualCycleResult(result);
      await refresh(selectedMissionId);
      setNotice(result.summary ?? ("Manual cycle completed · " + result.completed + " specialist task(s) completed."));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setManualCycleBusy(false);
      setManualCycleStage("");
    }
  }, [api, loadBrowserModelKernel, manualCycleBusy, manualCycleMaxTasks, refresh, selectedMissionId]);

  const runLearningReview = useCallback(async () => {
    if (!selectedMissionId || learningBusy) return;
    setLearningBusy(true);
    setLearningStage("Preparing evidence-linked post-mortem");
    setError("");
    try {
      const modelKernel = await loadBrowserModelKernel();
      const result = await runBrowserLearningReview(api, modelKernel, selectedMissionId, setLearningStage);
      await refresh(selectedMissionId);
      setNotice(
        "Manual learning review saved · " + result.rules.length + " doctrine candidate(s), "
        + result.researchFollowups.length + " targeted Data Scout re-research proposal(s). Proposals remain inactive; no task was queued and no model weights were changed.",
      );
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLearningBusy(false);
      setLearningStage("");
    }
  }, [api, learningBusy, loadBrowserModelKernel, refresh, selectedMissionId]);

  const decideDoctrine = useCallback(async (ruleId: string, decision: "approve" | "reject") => {
    setError("");
    try {
      await api("/learning/rules/" + encodeURIComponent(ruleId) + "/" + decision, "POST", {
        actorAgentId: "commander",
        reason: decision === "approve" ? "Commander approved after the browser-local source and hash recheck." : "Commander rejected the doctrine candidate.",
      });
      await refresh(selectedMissionId);
      setNotice(decision === "approve" ? "Doctrine approved into the selected specialist's private memory." : "Doctrine candidate rejected.");
    } catch (caught) { setError(errorMessage(caught)); }
  }, [api, refresh, selectedMissionId]);

  const decideResearchFollowup = useCallback(async (proposalId: string, decision: "approve" | "reject") => {
    if (researchFollowupBusyId) return;
    setResearchFollowupBusyId(proposalId);
    setError("");
    try {
      await api("/learning/research-followups/" + encodeURIComponent(proposalId) + "/" + decision, "POST", {
        actorAgentId: "commander",
        ownerApproval: true,
        reason: decision === "approve"
          ? "Commander and the owner explicitly approved the Risk-reviewed, source-linked Data Scout follow-up."
          : "Commander and the owner rejected the proposed Data Scout follow-up.",
      });
      await refresh(selectedMissionId);
      setNotice(decision === "approve"
        ? "Targeted research proposal approved. It remains inactive until a separate Queue Data Scout task action."
        : "Targeted research proposal rejected.");
    } catch (caught) { setError(errorMessage(caught)); }
    finally { setResearchFollowupBusyId(null); }
  }, [api, refresh, researchFollowupBusyId, selectedMissionId]);

  const queueResearchFollowup = useCallback(async (proposalId: string) => {
    if (researchFollowupBusyId) return;
    setResearchFollowupBusyId(proposalId);
    setError("");
    try {
      const result = await api<{ proposal: ResearchFollowup; task: { taskId: string; status: string }; reused: boolean }>(
        "/learning/research-followups/" + encodeURIComponent(proposalId) + "/queue",
        "POST",
        { actorAgentId: "commander", ownerApproval: true },
      );
      await refresh(selectedMissionId);
      setNotice(
        "Data Scout task " + shortId(result.task.taskId) + " is in the manual queue. "
        + "Execution has not started; run it only through a separate foreground task action.",
      );
    } catch (caught) { setError(errorMessage(caught)); }
    finally { setResearchFollowupBusyId(null); }
  }, [api, refresh, researchFollowupBusyId, selectedMissionId]);

  const saveClaimDisposition = useCallback(async () => {
    if (!selectedMissionId || !selectedClaimCandidate || claimDispositionBusy) return;
    const rationale = claimRationale.trim();
    if (rationale.length < 20) {
      setError("Add a review rationale of at least 20 characters before saving the owner disposition.");
      return;
    }
    setClaimDispositionBusy(true);
    setError("");
    try {
      const latest = selectedClaimHistory[selectedClaimHistory.length - 1] ?? null;
      const requestId = "browser-owner-" + crypto.randomUUID();
      const saved = await api<BrowserEvidenceClaimDisposition & { replayed?: boolean }>(
        "/evidence/claim-dispositions",
        "POST",
        {
          missionId: selectedMissionId,
          sourceTaskId: selectedClaimCandidate.sourceTaskId,
          candidateId: selectedClaimCandidate.candidateId,
          disposition: claimDispositionValue,
          rationale,
          requestId,
          expectedPreviousDispositionId: latest?.dispositionId ?? null,
        },
      );
      await loadMissionDetails(selectedMissionId);
      setClaimRationale("");
      setNotice((saved.replayed ? "Existing owner disposition was recovered." : "Local browser owner disposition saved.")
        + " Claim truth and source independence remain not assessed; quantitative approval was not granted.");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setClaimDispositionBusy(false);
    }
  }, [api, claimDispositionBusy, claimDispositionValue, claimRationale, loadMissionDetails, selectedClaimCandidate, selectedClaimHistory, selectedMissionId]);

  const runQuantStandardBenchmark = useCallback(async () => {
    if (quantBenchmarkBusy || !sharedModelStatus.loaded || !sharedModelStatus.modelAttestation
      || !quantBenchmarkAssignmentReady) return;
    setQuantBenchmarkBusy(true);
    setQuantBenchmarkStage("Checking the assigned browser-local model");
    setQuantBenchmarkResult(null);
    setError("");
    try {
      const modelKernel = await loadBrowserModelKernel();
      const benchmark = await runBrowserQuantStandardTaskBenchmark(
        api,
        modelKernel,
        (stage) => setQuantBenchmarkStage(stage),
      );
      const riskResult = await runBrowserAgentTask(
        api,
        modelKernel,
        "risk-auditor",
        (stage) => setQuantBenchmarkStage("Risk Auditor · " + stage),
        benchmark.missionId,
        undefined,
        { taskId: benchmark.riskTaskId },
      );
      const verification = isObject(riskResult.verification) ? riskResult.verification : {};
      const receipt = isObject(verification.taskBenchmarkReceiptQualification)
        ? verification.taskBenchmarkReceiptQualification : {};
      const recommendation = await api<ModelSelectionTaskEvidenceRecommendationV4>(
        "/models/recommend/v4",
        "POST",
        {
          requestedByAgentId: "commander",
          agentId: "quant-strategist",
          taskProfile: { taskType: "finance_calculation", complexity: "standard" },
        },
      );
      setModelRecommendationAgentId("quant-strategist");
      setModelRecommendationTaskType("finance_calculation");
      setModelRecommendationComplexity("standard");
      setModelRecommendationResult(recommendation);
      setQuantBenchmarkResult({
        missionId: benchmark.missionId,
        taskId: benchmark.taskId,
        runId: benchmark.runId,
        modelName: benchmark.modelName,
        casesPassed: benchmark.caseResults.filter(item => item.status === "passed").length,
        casesTotal: benchmark.caseResults.length,
        modelPassed: benchmark.modelPassed,
        riskStatus: riskResult.status,
        riskPassed: verification.passed === true,
        receiptQualified: receipt.qualified === true,
        receiptChecksPassed: receipt.checksPassed ?? null,
        receiptChecksTotal: receipt.checksTotal ?? null,
        recommendationStatus: recommendation.status,
      });
      await refresh(benchmark.missionId);
      setNotice(verification.passed === true && receipt.qualified === true
        ? "Browser Quant standard benchmark and independent Risk receipt are qualified. Model Centre v4 was evaluated; no model assignment or loading changed."
        : "Browser Quant benchmark was recorded, but the independent Risk or receipt gate did not qualify it. Model Centre v4 remains fail-closed.");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setQuantBenchmarkBusy(false);
      setQuantBenchmarkStage("");
    }
  }, [
    api,
    loadBrowserModelKernel,
    quantBenchmarkAssignmentReady,
    quantBenchmarkBusy,
    refresh,
    sharedModelStatus.loaded,
    sharedModelStatus.modelAttestation,
  ]);

  const runQuantComplexBenchmark = useCallback(async () => {
    if (quantComplexBenchmarkBusy || quantBenchmarkBusy || !sharedModelStatus.loaded
      || !sharedModelStatus.modelAttestation || !quantBenchmarkAssignmentReady) return;
    setQuantComplexBenchmarkBusy(true);
    setQuantComplexBenchmarkStage("Checking the assigned browser-local model");
    setQuantComplexBenchmarkResult(null);
    setError("");
    try {
      const modelKernel = await loadBrowserModelKernel();
      const benchmark = await runBrowserQuantComplexTaskBenchmark(
        api,
        modelKernel,
        (stage) => setQuantComplexBenchmarkStage(stage),
      );
      const riskResult = await runBrowserAgentTask(
        api,
        modelKernel,
        "risk-auditor",
        (stage) => setQuantComplexBenchmarkStage("Risk Auditor · " + stage),
        benchmark.missionId,
        undefined,
        { taskId: benchmark.riskTaskId },
      );
      const verification = isObject(riskResult.verification) ? riskResult.verification : {};
      const receipt = isObject(verification.taskBenchmarkReceiptQualification)
        ? verification.taskBenchmarkReceiptQualification : {};
      const recommendation = await api<ModelSelectionTaskEvidenceRecommendationV4>(
        "/models/recommend/v4",
        "POST",
        {
          requestedByAgentId: "commander",
          agentId: "quant-strategist",
          taskProfile: { taskType: "finance_calculation", complexity: "complex" },
        },
      );
      setModelRecommendationAgentId("quant-strategist");
      setModelRecommendationTaskType("finance_calculation");
      setModelRecommendationComplexity("complex");
      setModelRecommendationResult(recommendation);
      setQuantComplexBenchmarkResult({
        missionId: benchmark.missionId,
        taskId: benchmark.taskId,
        runId: benchmark.runId,
        modelName: benchmark.modelName,
        casesPassed: benchmark.caseResults.filter(item => item.status === "passed").length,
        casesTotal: benchmark.caseResults.length,
        modelPassed: benchmark.modelPassed,
        riskStatus: riskResult.status,
        riskPassed: verification.passed === true,
        receiptQualified: receipt.qualified === true,
        receiptChecksPassed: receipt.checksPassed ?? null,
        receiptChecksTotal: receipt.checksTotal ?? null,
        recommendationStatus: recommendation.status,
        benchmarkSuiteId: benchmark.suiteId,
      });
      await refresh(benchmark.missionId);
      setNotice(verification.passed === true && receipt.qualified === true
        ? "Browser complex Quant benchmark and independent Risk receipt are qualified. Model Centre v4 remains blocked pending the remaining runtime complex suites and settled-task evidence; no assignment or model loading changed."
        : "Browser complex Quant benchmark was recorded, but the independent Risk or receipt gate did not qualify it. Complex recommendations remain blocked.");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setQuantComplexBenchmarkBusy(false);
      setQuantComplexBenchmarkStage("");
    }
  }, [
    api,
    loadBrowserModelKernel,
    quantBenchmarkAssignmentReady,
    quantBenchmarkBusy,
    quantComplexBenchmarkBusy,
    refresh,
    sharedModelStatus.loaded,
    sharedModelStatus.modelAttestation,
  ]);

  const runModelCommissioning = useCallback(async () => {
    if (modelCommissioningBusy || !sharedModelStatus.loaded) return;
    setModelCommissioningBusy(true);
    setError("");
    setModelCommissioningResult(null);
    try {
      const capability = await inspectBrowserRuntime();
      const modelKernel = await loadBrowserModelKernel();
      const result = await runBrowserModelCommissioning(api, modelKernel, capability as unknown as JsonObject);
      setModelCommissioningResult({
        modelName: result.modelName,
        status: result.status,
        benchmarkId: result.benchmark.benchmarkId,
        reportId: result.report.reportId,
        reportHash: result.report.reportHash,
      });
      await refresh(selectedMissionId);
      setNotice("Browser model commissioning finished · " + result.status.replace(/_/g, " ") + ". Seven synthetic governance checks are advisory readiness evidence, not proof of factual or financial accuracy.");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setModelCommissioningBusy(false);
    }
  }, [api, loadBrowserModelKernel, modelCommissioningBusy, refresh, selectedMissionId, sharedModelStatus.loaded]);

  const useCommanderPlanTask = useCallback((task: CommanderMissionPlan["tasks"][number]) => {
    setTaskAgentId(task.agentId);
    setTaskType(task.taskType);
    setTaskObjective(task.objective);
    setTaskInputJson("{}");
    setRiskTargetTaskId("");
    setNotice("Commander selected " + AGENTS.find(agent => agent.id === task.agentId)?.name + ". " + task.requiredInput);
  }, []);

  const assignModel = useCallback(async (agentId: TaskAgentId, modelName: string) => {
    if (!modelName) return;
    setError("");
    try {
      await api("/models/assign", "POST", { agentId, modelName });
      await refresh();
      setNotice("Assigned " + modelName + " to " + AGENTS.find(agent => agent.id === agentId)?.name + ".");
    } catch (caught) { setError(errorMessage(caught)); }
  }, [api, refresh]);

  const selectMission = useCallback(async (missionId: string) => {
    setSelectedMissionId(missionId);
    setSelectedFactIds([]); setSelectedCalcIds([]);
    try { await loadMissionDetails(missionId); }
    catch (caught) { setError(errorMessage(caught)); }
  }, [loadMissionDetails]);

  const toggleId = (id: string, selected: string[], setSelected: (value: string[]) => void) => {
    setSelected(selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id]);
  };

  const missionCounts = useMemo(() => {
    const tasks = missions.flatMap(mission => mission.tasks ?? []);
    return {
      missions: missions.length,
      tasks: tasks.length,
      completed: tasks.filter(task => task.status === "completed").length,
      queued: tasks.filter(task => task.status === "queued").length,
      waitingChildren: tasks.filter(task => task.status === "waiting_children").length,
      blocked: tasks.filter(task => task.status === "blocked").length,
    };
  }, [missions]);
  const agentTasks = (agentId: AgentId) => missions.flatMap(mission => mission.tasks ?? []).filter(task => task.agentId === agentId);
  const missionLabel = selectedMission ? selectedMission.objective : "No mission selected";

  return (
    <div className="mission-control">
      <div className="mc-heading">
        <div>
          <div className="eyebrow">DarkFinMo · autonomous finance operating system</div>
          <h1>Mission Control</h1>
          <p className="sub">Six Agent OS identities: five task-execution roles plus the governed Evolution Agent. One shared Model Centre, a persistent mission ledger and a two-round adversarial review engine.</p>
        </div>
        <div className="mc-head-actions">
          <span className={"mc-status " + (connected ? "is-good" : "is-neutral")}><i />{connected ? "Browser runtime ready" : connecting ? "Starting browser runtime" : "Browser runtime unavailable"}</span>
          <button className="btn" type="button" disabled={connecting || refreshing} onClick={() => void (connected ? refresh() : connect())}>{connecting ? "Starting…" : refreshing ? "Refreshing…" : connected ? "Refresh status" : "Retry browser runtime"}</button>
        </div>
      </div>

      <section className="mc-connection card">
        <div className="cardhead">
          <div>
            <h2>Browser-local Agent OS</h2>
            <p className="tiny muted">Six Agent OS identities run in this browser worker: five task-execution roles plus the advisory-only Evolution Agent. Missions, private memories, messages and traces are stored in IndexedDB for this website.</p>
          </div>
          <span className={"badge " + (connected ? "success" : "amber")}>{connected ? "Browser runtime ready" : connecting ? "Starting…" : "Unavailable"}</span>
        </div>
        <div className="mc-connection-foot">
          <span className={"badge " + (connected ? "success" : "amber")}>IndexedDB · same-origin · device-local</span>
          <span className="tiny muted">{notice}</span>
        </div>
        <AgentOSCloudBackupPanel />
        <AgentOSCloudQueuePanel />
        <div className="mc-actions">
          <span className="tiny muted">No Termux · no localhost URL · no bearer token · no external AI API</span>
          <button className="btn" type="button" disabled={!connected || refreshing} onClick={() => void refresh()}>
            {refreshing ? "Refreshing…" : "Refresh browser data"}
          </button>
        </div>
        <p className="tiny muted">The browser storage worker remains available while this page is open. The bounded autonomous coordinator pauses when this tab is hidden or closed and resumes on return. Specialist runs require a preloaded and assigned browser-local model; the model is never downloaded automatically. Entity Core and Agent OS share one local inference kernel while keeping separate prompts and memory.</p>
        {error && <div className="mc-error" role="alert">{error}</div>}
      </section>

      <div className="mc-tabs" role="tablist" aria-label="Mission Control sections">
        {TABS.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </div>

      {!connected ? (
        <div className="mc-offline card"><strong>Browser Agent OS is not ready yet.</strong><p>Check whether this browser allows IndexedDB and Web Workers for DarkFinMo, then refresh this page. No remote companion is required.</p></div>
      ) : (
        <>
          {tab === "control" && (
            <div className="mc-panel">
              <section className="card mc-worker-card">
                <div className="cardhead">
                  <div><h2>Browser execution controls</h2><p className="tiny muted">Assist mode is the default. Enable autonomous finance mode to let this visible browser check eligible search missions once per minute and run at most one queued specialist task at a time. It requires an already-loaded, assigned browser-local model; it never downloads a model automatically.</p></div>
                  <div className="mc-actions"><span className={"mc-pill " + statusClass(autoRuntimeStatus.enabled ? "active" : "disabled")}>{autoRuntimeStatus.enabled ? "Autonomous finance mode enabled" : "Assist mode · auto-run paused"}</span><button className="btn" type="button" onClick={() => setBrowserAgentAutoRuntimeEnabled(!autoRuntimeStatus.enabled)}>{autoRuntimeStatus.enabled ? "Pause auto-run" : "Enable auto-run"}</button></div>
                </div>
                <div className="mc-worker-facts">
                  <div><span>Browser runtime</span><strong>{connected ? "Ready" : "Unavailable"}</strong></div>
                  <div><span>Last tick</span><strong>{formatDate(autoRuntimeStatus.lastTickAt)}</strong></div>
                  <div><span>Last result</span><strong>{autoRuntimeStatus.lastTaskStatus ?? "Not run"}</strong></div>
                  <div><span>Execution scope</span><strong>Finance-only queued tasks</strong></div>
                  <div><span>Runtime state</span><strong>{autoRuntimeStatus.state.replace(/_/g, " ")}</strong></div>
                  <div><span>Open critical vetoes</span><strong>{snapshot?.metrics?.openCriticalVetoes ?? 0}</strong></div>
                </div>
                <div className="mc-worker-controls">
                  <label>Mission
                    <select value={selectedMissionId} onChange={event => void selectMission(event.target.value)}>
                      <option value="">Select a mission</option>
                      {missions.map(mission => <option key={mission.missionId} value={mission.missionId}>{mission.objective.slice(0, 90)}</option>)}
                    </select>
                  </label>
                  <label>Task attempts
                    <select value={manualCycleMaxTasks} onChange={event => setManualCycleMaxTasks(event.target.value)}>
                      <option value="1">1 specialist</option><option value="2">2 specialists</option><option value="3">3 specialists</option><option value="4">4 specialists</option>
                    </select>
                  </label>
                  <button className="btn primary" type="button" disabled={!selectedMissionId || !sharedModelStatus.loaded || manualCycleBusy}
                    onClick={() => void runManualCycle()}>
                    {manualCycleBusy ? "Running foreground cycle…" : "Run one manual dispatch cycle"}
                  </button>
                  <span className="tiny muted">{manualCycleBusy ? manualCycleStage : "One click runs up to four different specialists in sequence while this page remains open."}</span>
                </div>
                {manualCycleResult && <div className="mc-learning-latest">
                  <strong>{manualCycleResult.summary}</strong>
                  <small>{manualCycleResult.attempts} attempt(s) · next specialist index {manualCycleResult.nextAgentIndex} · browser foreground only</small>
                  {manualCycleResult.results.map(item => <small key={item.agentId}>{item.agentId}: {item.status}{item.error ? " · " + item.error : ""}</small>)}
                </div>}
                <p className="tiny muted">Safety: automatic dispatch is limited to tasks created from completed financial searches and their linked Risk Auditor reviews. One specialist runs at a time; the browser cross-tab lock prevents duplicate workers. Hidden tabs pause execution, closing the site stops the loop, and existing evidence, tool-permission and critical-veto checks remain enforced. Existing manual dispatch remains available.</p>
                <p className="tiny muted" role="status" aria-live="polite">{autoRuntimeStatus.message}</p>
              </section>
              <div className="mc-metrics">
                <Metric label="Missions" value={missionCounts.missions}/>
                <Metric label="Tasks" value={missionCounts.tasks}/>
                <Metric label="Completed" value={missionCounts.completed}/>
                <Metric label="Queued" value={missionCounts.queued}/>
                <Metric label="Waiting on child review" value={missionCounts.waitingChildren}/>
                <Metric label="Blocked" value={missionCounts.blocked}/>
                <Metric label="Open critical vetoes" value={snapshot?.metrics?.openCriticalVetoes ?? 0}/>
              </div>
              <div className="mc-grid two">
                <section className="card">
                  <div className="cardhead"><div><h2>Create a finance mission</h2><p className="tiny muted">Commander-owned · scope is locked to finance-only</p></div><span className="badge">Priority 3</span></div>
                  <form className="mc-form" onSubmit={createMission}>
                    <label>Mission objective
                      <textarea value={missionObjective} onChange={event => setMissionObjective(event.target.value)} rows={3} maxLength={500} placeholder="Example: Review an EMI calculator rate assumption using timestamped official evidence." required/>
                    </label>
                    <button className="btn primary" type="submit" disabled={!missionObjective.trim()}>Create mission</button>
                  </form>
                </section>
                <section className="card">
                  <div className="cardhead"><div><h2>Assign specialist work</h2><p className="tiny muted">Queues one bounded task for an independent agent run</p></div></div>
                  <form className="mc-form" onSubmit={assignTask}>
                    <label>Mission
                      <select value={selectedMissionId} onChange={event => void selectMission(event.target.value)}>
                        <option value="">Select a mission</option>
                        {missions.map(mission => <option key={mission.missionId} value={mission.missionId}>{mission.objective.slice(0, 90)}</option>)}
                      </select>
                    </label>
                    <label>Agent
                      <select value={taskAgentId} onChange={event => {
                        const next = event.target.value as TaskAgentId;
                        setTaskAgentId(next);
                        setTaskType(next === "data-scout" ? "finance_research" : next === "quant-strategist" ? "finance_calculation" : next === "risk-auditor" ? "risk_review" : "ux_audit");
                        setTaskInputJson("{}");
                        setRiskTargetTaskId("");
                        setSelectedQuantSourceCandidateId("");
                      }}>
                        {AGENTS.filter(agent => agent.id !== "commander").map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                      </select>
                    </label>
                    <label>Task objective
                      <textarea value={taskObjective} onChange={event => setTaskObjective(event.target.value)} rows={3} maxLength={500} placeholder="Specify the output and success criteria." required/>
                    </label>
                    <label>Task type
                      <select value={taskType} onChange={event => {
                        const nextType = event.target.value;
                        setTaskType(nextType);
                        if (taskAgentId === "ux-intelligence" && nextType === "news_research") {
                          setTaskInputJson(JSON.stringify({
                            requestType: "public_news_search",
                            query: "Latest RBI policy, Indian banking and listed-company developments",
                            limit: 3,
                            autoDispatch: false,
                          }, null, 2));
                        } else if (taskAgentId === "ux-intelligence" && nextType === "ux_audit") {
                          setTaskInputJson(JSON.stringify({ uxObservations: [] }, null, 2));
                        }
                      }}>
                        {taskAgentId === "data-scout" && <option value="finance_research">Finance research</option>}
                        {taskAgentId === "quant-strategist" && <option value="finance_calculation">Finance calculation</option>}
                        {taskAgentId === "risk-auditor" && <option value="risk_review">Risk review</option>}
                        {taskAgentId === "ux-intelligence" && <><option value="ux_audit">UX review</option><option value="news_research">News research</option></>}
                      </select>
                    </label>
                    {taskAgentId === "risk-auditor" ? (
                      <label>Completed specialist task to verify
                        <select value={riskTargetTaskId} onChange={event => setRiskTargetTaskId(event.target.value)}>
                          <option value="">Select one completed task</option>
                          {(selectedMission?.tasks ?? []).filter(task => task.status === "completed" && task.agentId !== "risk-auditor").map(task => (
                            <option key={task.taskId} value={task.taskId}>{AGENTS.find(agent => agent.id === task.agentId)?.name} · {task.objective.slice(0, 90)} · {shortId(task.taskId)}</option>
                          ))}
                        </select>
                        <small>Risk Auditor independently verifies one completed specialist artifact at a time. Its deterministic verifier can leave an open critical veto.</small>
                      </label>
                    ) : taskAgentId === "quant-strategist" ? (
                      <>
                        <label>Risk-reviewed Data Scout source candidate · optional
                          <select value={selectedQuantSourceCandidateId} onChange={event => setSelectedQuantSourceCandidateId(event.target.value)}>
                            <option value="">Manual calculation (no source binding)</option>
                            {quantSourceCandidates.map(candidate => (
                              <option key={candidate.candidateId} value={candidate.candidateId}>
                                {candidate.entityLabel} · {candidate.metricKey.replace(/_/g, " ")} · {candidate.reportingPeriod} · {candidate.displayValue.toLocaleString()} {candidate.displayUnit}
                              </option>
                            ))}
                          </select>
                          <small>{quantSourceCandidates.length
                            ? "Options come only from the latest completed Data Scout task with an exact invocation-bound Risk pass and fresh, hash-consistent source evidence."
                            : "No eligible source candidates yet. Complete a Data Scout research task and its separate Risk review first, using a source excerpt with one explicit entity, financial metric, reporting period and comparable numeric value."}</small>
                        </label>
                        {selectedQuantSourceCandidate ? (
                          <section className="mc-learning-latest">
                            <strong>{selectedQuantSourceCandidate.entityLabel} · {selectedQuantSourceCandidate.metricKey.replace(/_/g, " ")}</strong>
                            <small>{selectedQuantSourceCandidate.reportingPeriod} · Base candidate {selectedQuantSourceCandidate.displayValue.toLocaleString()} {selectedQuantSourceCandidate.displayUnit}</small>
                            <small>{selectedQuantSourceCandidate.sourceHost} · retrieved {new Date(selectedQuantSourceCandidate.retrievedAtUtc).toLocaleString()}</small>
                            <small>Candidate truth and source independence are not assessed. This is an illustrative sensitivity, not a forecast or investment recommendation.</small>
                            <div className="mc-form">
                              <label>Bull change (%)
                                <input type="number" min="-100" max="1000" step="0.5" value={quantBullChange} onChange={event => setQuantBullChange(event.target.value)}/>
                              </label>
                              <label>Base change (%)
                                <input type="number" min="-100" max="1000" step="0.5" value={quantBaseChange} onChange={event => setQuantBaseChange(event.target.value)}/>
                              </label>
                              <label>Stress change (%)
                                <input type="number" min="-100" max="1000" step="0.5" value={quantStressChange} onChange={event => setQuantStressChange(event.target.value)}/>
                              </label>
                            </div>
                          </section>
                        ) : (
                          <label>Local tool input · JSON
                            <textarea value={taskInputJson} onChange={event => setTaskInputJson(event.target.value)} rows={5} maxLength={16000}
                              placeholder='{"calculation":{"operation":"percent_change","fromValue":100,"toValue":110,"unit":"INR"}}'
                            />
                            <small>Manual deterministic calculations use only the values you supply. Select an eligible source candidate above to use a server-derived sensitivity base.</small>
                          </label>
                        )}
                      </>
                    ) : taskAgentId === "ux-intelligence" && taskType === "news_research" ? (
                      <label>Public news search query · JSON
                        <textarea value={taskInputJson} onChange={event => setTaskInputJson(event.target.value)} rows={4} maxLength={4000}
                          placeholder={'{"requestType":"public_news_search","query":"Latest RBI policy, Indian banking and listed-company developments"}'}
                        />
                        <small>On a manual run, UX Intelligence delegates this exact query to Data Scout. Data Scout uses DarkFinMo’s free same-origin search and approved publisher page reader; Risk Auditor independently checks the exact evidence, artifact and tool invocation before UX may consume the brief. Up to three sources are allowed. Event dates are never inferred and source claims remain unverified. No API key or automatic worker is used.</small>
                      </label>
                    ) : (
                      <label>Local tool input · JSON
                        <textarea value={taskInputJson} onChange={event => setTaskInputJson(event.target.value)} rows={5} maxLength={16000}
                          placeholder={taskAgentId === "data-scout"
                            ? '{"sources":[{"claim":"...","sourceLocation":"https://rbi.org.in/...","content":"Paste a public source excerpt here","retrievedAtUtc":"YYYY-MM-DDTHH:mm:ssZ","ttlSeconds":3600}]}'
                            : taskAgentId === "ux-intelligence" && taskType === "ux_audit"
                              ? '{"uxObservations":[{"area":"Mobile navigation","observation":"Describe the exact usability or accessibility issue","severity":"medium","viewport":"390px","reproduction":"Steps to reproduce the issue"}]}'
                              : '{"newsArticles":[{"publisher":"Reuters","title":"Article headline","claim":"Specific reported claim to assess","sourceLocation":"https://www.reuters.com/example","publicationDate":"2026-12-02T09:00:00Z","eventDate":"2026-12-02","excerpt":"Paste a user-supplied article excerpt here","retrievedAtUtc":"2026-12-02T09:15:00Z","ttlSeconds":3600}]}'}
                        />
                        <small>{taskAgentId === "ux-intelligence" && taskType === "ux_audit" ? "UX Intelligence reviews only the observations you provide. It does not inspect the live DOM, query telemetry or access customer records in this task." : taskAgentId === "ux-intelligence" ? "UX Intelligence news triage reads only article captures you supply. No remote fetching, scraping or independent corroboration is performed." : "Data Scout reviews only official-source captures you supply. No remote fetching or external account access is performed."}</small>
                      </label>
                    )}
                    <button className="btn primary" type="submit" disabled={!selectedMissionId || !taskObjective.trim() || (taskAgentId === "risk-auditor" && !riskTargetTaskId)}>Queue task</button>
                  </form>
                </section>
              </div>
              <section className="card">
                <div className="cardhead">
                  <div><h2>Commander mission plan</h2><p className="tiny muted">Commander uses the shared local model to propose a draft task breakdown. Nothing is queued until you select a task and complete its user-supplied inputs.</p></div>
                  <span className="mc-pill">User approval required</span>
                </div>
                <button className="btn primary" type="button" onClick={() => void askCommanderToPlan()}
                  disabled={!selectedMissionId || !sharedModelStatus.loaded || !assignmentsByAgent.get("commander")?.modelAvailable || commanderPlanning}>
                  {commanderPlanning ? "Commander is planning…" : "Ask Commander to plan selected mission"}
                </button>
                {commanderPlan && commanderPlan.missionId === selectedMissionId ? (
                  <div className="mc-ledger">
                    {commanderPlan.tasks.map((item, index) => <div key={item.agentId + "-" + index}>
                      <span className="eyebrow">{AGENTS.find(agent => agent.id === item.agentId)?.name} · {item.taskType}</span>
                      <strong>{item.objective}</strong>
                      <p>{item.requiredInput}</p>
                      <button className="btn" type="button" onClick={() => useCommanderPlanTask(item)}>Use this task in the queue form</button>
                    </div>)}
                    <p className="tiny muted">{commanderPlan.note}</p>
                  </div>
                ) : <p className="tiny muted">Select a mission and assign the loaded browser model to Commander to request a plan.</p>}
              </section>
              <section className="card mc-owner-review">
                <div className="cardhead">
                  <div><h2>Owner review · Data Scout claims</h2><p className="tiny muted">Local browser-profile action · only claims linked to a completed Data Scout task and an exact passing Risk integrity receipt are shown.</p></div>
                  <span className="mc-pill is-neutral">{claimCandidates.length} claim(s)</span>
                </div>
                <p className="mc-owner-review-boundary">Risk pass confirms task, artifact, source and reviewer-receipt integrity. It does not establish that a claim is true or that publishers are independent. This decision is stored in this browser profile, not as an account-authenticated decision.</p>
                {claimCandidates.length === 0 ? (
                  <Empty text="No eligible claims are available. Complete a Data Scout local-import task, then a separate passing Risk review; the source excerpt must remain fresh and hash-consistent."/>
                ) : (
                  <>
                    <div className="mc-owner-claim-list">
                      {claimCandidates.map(candidate => (
                        <button key={candidate.candidateId} type="button"
                          className={"mc-owner-claim-option " + (selectedClaimCandidateId === candidate.candidateId ? "selected" : "")}
                          onClick={() => setSelectedClaimCandidateId(candidate.candidateId)}>
                          <strong>{candidate.claimText}</strong>
                          <small>{candidate.sourceName ?? "Source name not supplied"} · {candidate.publicationDate ?? "Publication date unavailable"} · {shortId(candidate.sourceTaskId)}</small>
                          <span className="mc-owner-claim-flags">
                            <span>Risk: integrity pass</span><span>Claim truth: not assessed</span><span>Independence: not assessed</span>
                          </span>
                        </button>
                      ))}
                    </div>
                    {selectedClaimCandidate ? (
                      <div className="mc-owner-review-detail">
                        <div className="mc-owner-source">
                          <strong>{selectedClaimCandidate.sourceName ?? "Source capture"}</strong>
                          <a href={selectedClaimCandidate.sourceUrl} target="_blank" rel="noopener noreferrer">Open supplied source</a>
                          <small>Published {selectedClaimCandidate.publicationDate ?? "not supplied"} · event {selectedClaimCandidate.eventDate ?? "not supplied"} · retrieved {formatDate(selectedClaimCandidate.retrievedAtUtc)}</small>
                          <small>Source fact {shortId(selectedClaimCandidate.sourceFactId)} · hash {shortId(selectedClaimCandidate.sourceFactHash)}</small>
                          <small>Data Scout artifact {shortId(selectedClaimCandidate.sourceArtifactId)} · Risk verification {shortId(selectedClaimCandidate.verificationId)}</small>
                          <small>Risk reviewer invocation {shortId(selectedClaimCandidate.reviewerInvocationId)} · output {shortId(selectedClaimCandidate.reviewerOutputHash)}</small>
                        </div>
                        <div className="mc-owner-history">
                          <strong>Owner decision history · {selectedClaimHistory.length} revision(s)</strong>
                          {selectedClaimHistory.length === 0 ? <small>No local owner disposition has been saved for this claim.</small> : (
                            <div className="mc-ledger">
                              {selectedClaimHistory.map(item => (
                                <div key={item.dispositionId}>
                                  <span className="mc-pill is-neutral">Revision {item.revision} · {item.disposition.replaceAll("_", " ")}</span>
                                  <strong>{item.rationale}</strong>
                                  <small>{formatDate(item.createdAt)} · {shortId(item.dispositionId)}{item.supersedesDispositionId ? " · supersedes " + shortId(item.supersedesDispositionId) : ""}</small>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="mc-form">
                          <label>Owner disposition
                            <select value={claimDispositionValue} onChange={event => setClaimDispositionValue(event.target.value as BrowserOwnerDispositionValue)}>
                              <option value="more_evidence_required">More evidence required</option>
                              <option value="supported_after_review">Supported after review</option>
                              <option value="rejected_after_review">Rejected after review</option>
                            </select>
                          </label>
                          <label>Review rationale
                            <textarea value={claimRationale} onChange={event => setClaimRationale(event.target.value)} rows={3} maxLength={1500} minLength={20} placeholder="Explain what you reviewed and what evidence is still missing. At least 20 characters."/>
                          </label>
                          <div className="mc-actions">
                            <button className="btn primary" type="button" disabled={claimDispositionBusy || claimRationale.trim().length < 20} onClick={() => void saveClaimDisposition()}>
                              {claimDispositionBusy ? "Saving local decision…" : "Record owner disposition"}
                            </button>
                            <span className="tiny muted">The decision is append-only. A later change creates a new revision and cannot overwrite this record.</span>
                          </div>
                        </div>
                      </div>
                    ) : <Empty text="Select one of the Risk-reviewed claims to inspect its source lineage and review history."/>}
                  </>
                )}
              </section>
              <section className="card">
                <div className="cardhead"><div><h2>Mission ledger</h2><p className="tiny muted">Persistent mission and task records from browser IndexedDB</p></div><span className="badge">{missions.length} loaded</span></div>
                {missions.length === 0 ? <Empty text="No missions have been created yet."/> : <div className="mc-mission-list">
                  {missions.map(mission => <button key={mission.missionId} type="button" className={"mc-mission-row " + (selectedMissionId === mission.missionId ? "selected" : "")} onClick={() => void selectMission(mission.missionId)}>
                    <span className="mc-mission-main"><strong>{mission.objective}</strong><small>{shortId(mission.missionId)} · {mission.tasks?.length ?? 0} task(s) · created {formatDate(mission.createdAt)}</small></span>
                    <span className={"mc-pill " + statusClass(mission.status)}>{mission.status.replace(/_/g, " ")}</span>
                  </button>)}
                </div>}
              </section>
              <section className="card">
                <div className="cardhead"><div><h2>Selected mission detail</h2><p className="tiny muted">{missionLabel}</p></div><span className={"mc-pill " + statusClass(selectedMission?.status)}>{selectedMission?.status ?? "none selected"}</span></div>
                {selectedMission?.tasks?.length ? <TaskList tasks={selectedMission.tasks}/> : <Empty text="This mission has no queued work yet."/>}
              </section>
            </div>
          )}

          {tab === "agents" && (
            <div className="mc-panel">
              <div className="mc-grid agents">
                {AGENTS.map(agent => {
                  const profile = snapshot?.agents?.find(item => item.agentId === agent.id);
                  const assignment = assignmentsByAgent.get(agent.id);
                  const tasks = agentTasks(agent.id);
                  const latest = runs.find(run => run.agentId === agent.id);
                  return <section className="card mc-agent-card" key={agent.id}>
                    <div className="mc-agent-head">
                      <div><span className="eyebrow">{agent.id}</span><h2>{agent.name}</h2></div>
                      <span className={"mc-pill " + statusClass(profile?.status)}>{profile?.status ?? "unregistered"}</span>
                    </div>
                    <p className="tiny muted">{profile?.objective ?? agent.purpose}</p>
                    {profile?.workspaceName && <small className="mc-workspace-name">Workspace: {profile.workspaceName}</small>}
                    <div className="mc-agent-model"><span>Assigned local model</span><strong>{assignment?.modelName ?? "No model assigned"}</strong><small>{assignment?.modelAvailable ? "Registered in this browser Model Centre · load the shared runtime before inference" : "No usable local assignment"}</small></div>
                    <div className="mc-agent-stats"><span>{tasks.length} task(s)</span><span>{tasks.filter(task => task.status === "completed").length} completed</span><span>{tasks.filter(task => task.status === "queued").length} queued</span></div>
                    <div className="mc-agent-last"><small>Latest run</small><strong>{latest?.status ?? "No run recorded"}</strong><small>{formatDate(latest?.startedAt)}</small></div>
                    <div className="mc-agent-card-actions">
                      <button className="btn" type="button" onClick={() => { setWorkspaceAgentId(agent.id); setTab("workspaces"); }}>Open workspace</button>
                      {agent.id === "commander" ? (
                        <button className="btn primary" type="button" onClick={() => void askCommanderToPlan()}
                          disabled={!selectedMissionId || !sharedModelStatus.loaded || !assignment?.modelAvailable || commanderPlanning}>
                          {commanderPlanning ? "Planning…" : "Plan selected mission"}
                        </button>
                      ) : (
                        <button className="btn primary" type="button" onClick={() => void runNextForAgent(agent.id)}
                          disabled={!selectedMissionId || !sharedModelStatus.loaded || !assignment?.modelName || assignment.modelName !== sharedModelStatus.modelId || Boolean(runningAgentStages[agent.id]) || !tasks.some(task => task.status === "queued" && task.missionId === selectedMissionId)}>
                          {runningAgentStages[agent.id] ? runningAgentStages[agent.id] : "Run next task"}
                        </button>
                      )}
                      {agentRunResults[agent.id]?.summary && <small>{agentRunResults[agent.id]?.summary}</small>}
                    </div>
                  </section>;
                })}
                {snapshot?.agents?.filter(agent => agent.agentId === ADVISORY_AGENT.id).map(profile => (
                  <section className="card mc-agent-card" key={ADVISORY_AGENT.id}>
                    <div className="mc-agent-head">
                      <div><span className="eyebrow">{ADVISORY_AGENT.id}</span><h2>{ADVISORY_AGENT.name}</h2></div>
                      <span className={"mc-pill " + statusClass(profile.status)}>{profile.status}</span>
                    </div>
                    <span className="mc-pill is-neutral">Advisory · governed review only</span>
                    <p className="tiny muted">{profile.objective ?? "Reviews completed missions and proposes evidence-linked process improvements."}</p>
                    {profile.workspaceName && <small className="mc-workspace-name">Workspace: {profile.workspaceName}</small>}
                    <div className="mc-agent-model"><span>Execution access</span><strong>Disabled</strong><small>No task queue, direct task claim, executable tool or independent model assignment.</small></div>
                    <div className="mc-agent-stats"><span>{evolutionMemories.length} private learning memories</span><span>No task execution</span><span>No tool access</span></div>
                    <div className="mc-agent-card-actions">
                      <button className="btn" type="button" onClick={() => { setWorkspaceAgentId(ADVISORY_AGENT.id); setTab("workspaces"); }}>Open workspace</button>
                    </div>
                  </section>
                ))}
              </div>
              <section className="card"><p className="tiny muted">The five task-execution roles run user-triggered tasks through the shared browser model and role-bound deterministic tools. Evolution Agent is a separate advisory identity that participates only in governed learning reviews. The model engine is shared with Entity Core and inference requests are serialized to protect mobile GPU memory. No hosted worker is enabled.</p></section>
            </div>
          )}

          {tab === "workspaces" && (
            <div className="mc-panel">
              <section className="card">
                <div className="cardhead">
                  <div>
                    <h2>Private Agent Workspace</h2>
                    <p className="tiny muted">Each agent has a separate role definition, private notes, memory namespace, skills and a bounded local tool. These workspaces are stored in this browser profile.</p>
                  </div>
                  <span className="mc-pill is-good">IndexedDB · private namespace</span>
                </div>
                <label className="mc-field">Select agent workspace
                  <select value={workspaceAgentId} onChange={event => setWorkspaceAgentId(event.target.value as AgentId)}>
                    {AGENTS.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                    <option value={ADVISORY_AGENT.id}>{ADVISORY_AGENT.name} · governed review only</option>
                  </select>
                </label>
                {workspaceLoading && <p className="tiny muted">Loading the selected agent workspace…</p>}
              </section>

              {workspaceData ? (
                <>
                  <section className="card">
                    <div className="cardhead">
                      <div>
                        <div className="eyebrow">{workspaceData.agent.role} · {workspaceData.agent.promptVersion ?? "role profile"}</div>
                        <h2>{workspaceData.workspace.name}</h2>
                        <p className="tiny muted">{workspaceData.workspace.description}</p>
                      </div>
                      <span className={"mc-pill " + statusClass(workspaceData.agent.status)}>{workspaceData.agent.status}</span>
                    </div>
                    <div className="mc-workspace-detail">
                      <div>
                        <span className="eyebrow">Primary objective</span>
                        <p>{workspaceData.agent.objective ?? workspaceData.workspace.description}</p>
                      </div>
                      <div>
                        <span className="eyebrow">Operating instructions</span>
                        <p>{workspaceData.agent.operatingInstructions ?? "Role instructions have not been populated."}</p>
                      </div>
                      <div>
                        <span className="eyebrow">Private memory policy</span>
                        <p>{workspaceData.agent.memoryPolicy ?? "No memory policy is recorded."}</p>
                      </div>
                      <div>
                        <span className="eyebrow">Model assignment</span>
                        <p>{workspaceData.modelAssignment?.modelName ?? "No model assigned"} · inference {sharedModelStatus.loaded ? "available in shared kernel" : "not loaded"}</p>
                      </div>
                    </div>
                    <div className="mc-agent-permissions">
                      <div>
                        <strong>Active permissions</strong>
                        <div className="mc-tag-list">
                          {(workspaceData.agent.permissions ?? []).map(permission => <span key={permission}>{permission}</span>)}
                        </div>
                      </div>
                      <div>
                        <strong>Planned permissions · not active</strong>
                        <div className="mc-tag-list muted-tags">
                          {(workspaceData.agent.plannedPermissions ?? []).map(permission => <span key={permission}>{permission}</span>)}
                        </div>
                      </div>
                    </div>
                    <p className="tiny muted">Automatic task execution, tool invocation and background scheduling remain disabled. Workspace content is context storage, not proof of an autonomous agent run.</p>
                  </section>

                  <div className="mc-workspace-grid">
                    <section className="card">
                      <div className="cardhead">
                        <div><h2>Private memory</h2><p className="tiny muted">Only {workspaceData.agent.displayName}'s memory records are returned by this view.</p></div>
                        <span className="badge">{workspaceData.memories.length} shown</span>
                      </div>
                      <form className="mc-memory-search" onSubmit={event => { event.preventDefault(); void searchAgentMemory(); }}>
                        <input value={memoryQuery} onChange={event => setMemoryQuery(event.target.value)} placeholder="Search this agent's memory"/>
                        <select value={memoryTypeFilter} onChange={event => setMemoryTypeFilter(event.target.value)} aria-label="Filter private memory type">
                          <option value="all">All memory types</option>
                          <option value="semantic">Semantic</option>
                          <option value="episodic">Episodic</option>
                          <option value="procedural">Procedural</option>
                          <option value="preference">Preference</option>
                          <option value="lesson">Lessons</option>
                          <option value="decision">Decisions</option>
                          <option value="research_note">Research notes</option>
                          <option value="working">Working</option>
                        </select>
                        <button className="btn" type="submit" disabled={workspaceLoading}>Search</button>
                      </form>
                      {workspaceData.memories.length === 0 ? <Empty text="No matching private memories. Add the first entry below or change the search filter."/> :
                        <div className="mc-ledger">
                          {workspaceData.memories.map(memory => <div key={memory.memoryId}>
                            <span className="mc-pill is-neutral">{memory.memoryType.replace(/_/g, " ")}</span>
                            <strong>{memory.title}</strong>
                            <p>{memory.content}</p>
                            <small>{shortId(memory.memoryId)} · confidence {Math.round((memory.confidence ?? 0.5) * 100)}% · importance {Math.round((memory.importance ?? 0.5) * 100)}% · {formatDate(memory.createdAt)}</small>
                            {memory.evidenceIds.length > 0 && <small>Evidence IDs: {memory.evidenceIds.map(shortId).join(", ")}</small>}
                            {memory.missionId && <small>Mission: {shortId(memory.missionId)}</small>}
                          </div>)}
                        </div>}
                      <div className="mc-workspace-divider"/>
                      <form className="mc-form" onSubmit={saveAgentMemory}>
                        <strong>Add a private memory</strong>
                        <label>Memory type
                          <select value={memoryType} onChange={event => setMemoryType(event.target.value)}>
                            <option value="semantic">Semantic knowledge</option>
                            <option value="episodic">Experience / episode</option>
                            <option value="procedural">Procedure</option>
                            <option value="preference">Preference</option>
                            <option value="lesson">Lesson</option>
                            <option value="decision">Decision</option>
                            <option value="research_note">Research note</option>
                            <option value="working">Working note</option>
                          </select>
                        </label>
                        <label>Title
                          <input value={memoryTitle} onChange={event => setMemoryTitle(event.target.value)} maxLength={180} placeholder="A durable finding or lesson" required/>
                        </label>
                        <label>Memory content
                          <textarea value={memoryContent} onChange={event => setMemoryContent(event.target.value)} rows={4} maxLength={6000} placeholder="Write source-backed knowledge, assumptions, a procedure or a reviewed lesson. Do not add secrets or execution instructions." required/>
                        </label>
                        <button className="btn primary" type="submit" disabled={!connected || workspaceLoading || !memoryTitle.trim() || !memoryContent.trim()}>Save private memory</button>
                      </form>
                    </section>

                    <section className="card">
                      <div className="cardhead">
                        <div><h2>Workspace notebook</h2><p className="tiny muted">Private planning and review notes for this agent; optionally linked to the selected mission.</p></div>
                        <span className="badge">{workspaceData.entries.length} entries</span>
                      </div>
                      {workspaceData.entries.length === 0 ? <Empty text="No workspace notes have been saved for this agent."/> :
                        <div className="mc-ledger">
                          {workspaceData.entries.map(entry => <div key={entry.entryId}>
                            <span className="mc-pill is-neutral">{entry.entryType.replace(/_/g, " ")}</span>
                            <strong>{entry.title}</strong>
                            <p>{entry.content}</p>
                            <small>{shortId(entry.entryId)} · {formatDate(entry.createdAt)}{entry.missionId ? " · mission " + shortId(entry.missionId) : ""}</small>
                          </div>)}
                        </div>}
                      <div className="mc-workspace-divider"/>
                      <form className="mc-form" onSubmit={saveWorkspaceEntry}>
                        <strong>Add a workspace entry</strong>
                        <label>Entry type
                          <select value={workspaceEntryType} onChange={event => setWorkspaceEntryType(event.target.value)}>
                            <option value="note">Note</option>
                            <option value="plan">Plan</option>
                            <option value="decision">Decision</option>
                            <option value="research_brief">Research brief</option>
                            <option value="calculation_plan">Calculation plan</option>
                            <option value="audit_checklist">Audit checklist</option>
                            <option value="ux_review">UX review</option>
                          </select>
                        </label>
                        <label>Title
                          <input value={workspaceEntryTitle} onChange={event => setWorkspaceEntryTitle(event.target.value)} maxLength={180} placeholder="Workspace note title" required/>
                        </label>
                        <label>Content
                          <textarea value={workspaceEntryContent} onChange={event => setWorkspaceEntryContent(event.target.value)} rows={4} maxLength={6000} placeholder="Record a plan, review checklist, research brief or design observation." required/>
                        </label>
                        <button className="btn primary" type="submit" disabled={!connected || workspaceLoading || !workspaceEntryTitle.trim() || !workspaceEntryContent.trim()}>Save workspace entry</button>
                        {selectedMissionId && <span className="tiny muted">Will link to selected mission {shortId(selectedMissionId)}.</span>}
                      </form>
                    </section>
                  </div>

                  <div className="mc-workspace-grid">
                    <section className="card">
                      <div className="cardhead"><div><h2>Registered skills</h2><p className="tiny muted">Role-specific capability definitions, not executable code.</p></div><span className="badge">{workspaceData.skills.length}</span></div>
                      {workspaceData.skills.map(skill => <div className="mc-catalog-item" key={skill.skillId}>
                        <div><strong>{skill.name}</strong><small>{skill.category} · v{skill.version}</small></div>
                        <span className="mc-pill is-neutral">{skill.executable ? "executable" : "catalogue only"}</span>
                        <p>{skill.description}</p>
                        <small>{skill.instructions}</small>
                        <small>Permitted catalogue tools: {skill.permittedToolIds.join(", ") || "none"}</small>
                      </div>)}
                    </section>
                    <section className="card">
                      <div className="cardhead"><div><h2>Tool catalogue</h2><p className="tiny muted">Tools available to this role after the governed runtime phase; none can be invoked in this phase.</p></div><span className="badge">{workspaceData.tools.length}</span></div>
                      {workspaceData.tools.map(tool => <div className="mc-catalog-item" key={tool.toolId}>
                        <div><strong>{tool.name}</strong><small>{tool.mode} · {tool.permission}</small></div>
                        <span className="mc-pill is-neutral">{tool.runtimeStatus.replace(/_/g, " ")}</span>
                        <p>{tool.description}</p>
                        <small>Scope: {tool.scope} · execution phase {tool.executionPhase} · executable: {String(tool.executable)}</small>
                      </div>)}
                    </section>
                  </div>
                </>
              ) : (
                <section className="card"><Empty text={workspaceLoading ? "Loading the selected private workspace…" : "Select or reload an agent workspace to view its private records."}/></section>
              )}
            </div>
          )}
          {tab === "models" && (
            <div className="mc-panel">
              <section className="card">
                <div className="cardhead">
                  <div><h2>Shared Browser Model Centre</h2><p className="tiny muted">One WebLLM worker and one selected model are shared by Entity Core and the five task-execution roles. Evolution Agent uses that same kernel only during governed learning reviews. Inference is serialized; prompts, role instructions, private memories and execution records stay separate.</p></div>
                  <span className={"mc-pill " + (sharedModelStatus.loaded ? "is-good" : sharedModelStatus.loading ? "is-warn" : "is-neutral")}>{sharedModelStatus.loaded ? "Model loaded" : sharedModelStatus.loading ? "Loading model" : "Model not loaded"}</span>
                </div>
                <div className="mc-model-runtime">
                  <div><span>Model</span><strong>{sharedModelStatus.modelId ?? recommendedBrowserModelId}</strong></div>
                  <div><span>Artifact identity</span><strong>{sharedModelStatus.modelAttestation ? "Complete manifest verified" : "Not yet attested"}</strong></div>
                  <div><span>GPU inference requests</span><strong>{sharedModelStatus.requestCount}</strong></div>
                  <div><span>Entity Core calls</span><strong>{sharedModelStatus.entityCoreCalls}</strong></div>
                  <div><span>Agent OS calls</span><strong>{sharedModelStatus.agentOsCalls}</strong></div>
                </div>
                <p className="tiny muted">{sharedModelStatus.message}</p>
                {sharedModelStatus.modelAttestation
                  ? <p className="tiny muted">Whole-model SHA-256: {sharedModelStatus.modelAttestation.modelDigest} · the Browser Agent OS registry revalidates exact manifest coverage before benchmark eligibility.</p>
                  : <p className="tiny muted">Standard task-benchmark qualification remains blocked until every pinned config, tokenizer, tensor shard and WASM asset has been verified from the network or cache.</p>}
                {sharedModelStatus.progress !== null && sharedModelStatus.loading && <div className="mc-progress"><div style={{ width: Math.round(sharedModelStatus.progress * 100) + "%" }}/></div>}
                {sharedModelStatus.lastError && <p className="mc-error">{sharedModelStatus.lastError}</p>}
                {browserModelSupported === false && <p className="mc-error">This browser did not pass the WebGPU preflight. The model will not load on this device.</p>}
                {browserCompatibilityNote && <p className="tiny muted">{browserCompatibilityNote}</p>}
                <label className="mc-field">Local model for both systems
                  <select
                    value={sharedModelStatus.loaded ? sharedModelStatus.modelId ?? recommendedBrowserModelId : selectedBrowserModelId || recommendedBrowserModelId}
                    disabled={sharedModelStatus.loaded || modelLoadBusy}
                    onChange={(event) => {
                      setSelectedBrowserModelId(event.target.value);
                      setBrowserModelPreflight(null);
                      setBrowserModelOwnerConsent(false);
                    }}
                  >
                    {BROWSER_MODEL_CATALOG.map((item) => (
                      <option key={item.modelId} value={item.modelId} disabled={item.requiredFeatures.some((feature) => feature === "shader-f16" && !browserShaderF16Available) || !isBrowserModelWithinDeviceRecommendation(item.modelId, recommendedBrowserModelId)}>
                        {item.label} · ~{item.estimatedVramMb.toLocaleString()} MB VRAM
                      </option>
                    ))}
                  </select>
                </label>
                {browserModelPreflight && (
                  <section className="mc-model-test-result" aria-label="Browser model resource preflight" aria-live="polite">
                    <p><strong>Pre-download resource preflight · {browserModelPreflight.modelId}</strong></p>
                    <p>Complete pinned artifacts: {browserModelPreflight.artifacts.exactByteCount === null ? "Exact size unavailable" : formatBytes(browserModelPreflight.artifacts.exactByteCount)} across {browserModelPreflight.artifacts.fileCount} files · fresh-download estimate (no cache reuse credited).</p>
                    <p>Site storage: {browserModelPreflight.storage.status.replaceAll("_", " ")} · available {browserModelPreflight.storage.availableBytes === null ? "unknown" : formatBytes(browserModelPreflight.storage.availableBytes)} · required including reserve {browserModelPreflight.storage.requiredBytes === null ? "unknown" : formatBytes(browserModelPreflight.storage.requiredBytes)}.</p>
                    <p>Runtime context: {browserModelPreflight.kvCache.runtimeContextWindowTokens.toLocaleString()} tokens (pinned WebLLM {browserModelPreflight.webLlmPackageVersion}). KV-cache scenarios at batch size one: FP16-equivalent {formatBytes(browserModelPreflight.kvCache.scenarios[0].estimatedBytes)}; FP32-equivalent {formatBytes(browserModelPreflight.kvCache.scenarios[1].estimatedBytes)}. These are estimates, not runtime measurements.</p>
                    <p>WebLLM VRAM estimate: ~{browserModelPreflight.runtimeMemory.estimatedModelVramRequiredMb} MB. Available GPU memory, GPU headroom and runtime overhead: unknown. Passing storage preflight does not establish that this device can load the model.</p>
                    {browserModelPreflight.download.requiresOwnerConsent && (
                      <label className="mc-field">
                        <input
                          type="checkbox"
                          checked={browserModelOwnerConsent}
                          onChange={(event) => setBrowserModelOwnerConsent(event.target.checked)}
                          disabled={modelLoadBusy || sharedModelStatus.loading || sharedModelStatus.loaded}
                        />
                        I authorize downloading the complete pinned artifact set ({formatBytes(browserModelPreflight.artifacts.exactByteCount)}) to this browser's site storage, subject to the latest storage recheck.
                      </label>
                    )}
                    <p className="tiny muted">Download authorization is not granted until the next explicit click and successful storage recheck. No automatic model assignment or paid fallback is performed.</p>
                  </section>
                )}
                <div className="mc-actions">
                  <button className="btn primary" type="button" disabled={modelLoadBusy || sharedModelStatus.loading || sharedModelStatus.loaded || browserModelSupported === false} onClick={() => void loadSharedBrowserModel()}>{modelLoadBusy || sharedModelStatus.loading ? "Loading…" : browserModelPreflight?.download.requiresOwnerConsent && !browserModelOwnerConsent ? "Recheck preflight" : "Download and load selected model"}</button>
                  {sharedModelStatus.loading && <button className="btn" type="button" onClick={() => void cancelSharedBrowserModelLoad()}>Stop model load</button>}
                  <button className="btn" type="button" disabled={modelLoadBusy || !sharedModelStatus.loaded} onClick={() => void unloadSharedBrowserModel()}>Unload shared model</button>
                  <span className="tiny muted">{browserModelSupported === null ? "Checking browser GPU support…" : browserModelSupported ? "WebGPU available · recommended: " + recommendedBrowserModelId : "WebGPU is not supported by this browser/device"}</span>
                </div>
                <div className="mc-actions">
                  <button className="btn primary" type="button" disabled={!sharedModelStatus.loaded || modelTestBusy} onClick={() => void testSharedBrowserModel()}>{modelTestBusy ? "Testing…" : "Test Agent OS inference"}</button>
                  <button className="btn" type="button" disabled={!sharedModelStatus.loaded || modelLoadBusy} onClick={() => void assignSharedModelToAllAgents()}>Assign model to all five agents</button>
                  <button className="btn" type="button" disabled={!sharedModelStatus.loaded || modelCommissioningBusy} onClick={() => void runModelCommissioning()}>{modelCommissioningBusy ? "Commissioning…" : "Run browser model commissioning"}</button>
                  <button className="btn primary" type="button"
                    disabled={!sharedModelStatus.loaded || !sharedModelStatus.modelAttestation || !quantBenchmarkAssignmentReady || quantBenchmarkBusy}
                    onClick={() => void runQuantStandardBenchmark()}>
                    {quantBenchmarkBusy ? "Running Quant benchmark…" : "Run standard Quant benchmark + Risk review"}
                  </button>
                  <button className="btn primary" type="button"
                    disabled={!sharedModelStatus.loaded || !sharedModelStatus.modelAttestation || !quantBenchmarkAssignmentReady || quantBenchmarkBusy || quantComplexBenchmarkBusy}
                    onClick={() => void runQuantComplexBenchmark()}>
                    {quantComplexBenchmarkBusy ? "Running complex Quant benchmark…" : "Run complex Quant benchmark + Risk review"}
                  </button>
                </div>
                {!quantBenchmarkAssignmentReady && <p className="tiny muted">{!activeModelBenchmarkQualified
                  ? "This browser model is not benchmark-eligible: pinned weight verification and explicit manifest qualification must pass before either Quant benchmark can run."
                  : "Assign the same loaded model to Quant Strategist and Risk Auditor before running either owner-triggered benchmark. Benchmarks never change assignments themselves."}</p>}
                {quantBenchmarkBusy && <p className="tiny muted" aria-live="polite">{quantBenchmarkStage}</p>}
                {quantComplexBenchmarkBusy && <p className="tiny muted" aria-live="polite">{quantComplexBenchmarkStage}</p>}
                {quantComplexBenchmarkResult && <div className="mc-model-test-result" aria-live="polite">
                  <p><strong>Browser complex Quant benchmark · {String(quantComplexBenchmarkResult.casesPassed)}/{String(quantComplexBenchmarkResult.casesTotal)} cases passed</strong></p>
                  <p>Model: {String(quantComplexBenchmarkResult.modelName)} · model suite pass: {String(quantComplexBenchmarkResult.modelPassed)}</p>
                  <p>Independent Risk: {String(quantComplexBenchmarkResult.riskStatus)} · verifier passed: {String(quantComplexBenchmarkResult.riskPassed)}</p>
                  <p>Same-runtime complex receipt qualified: {String(quantComplexBenchmarkResult.receiptQualified)} · receipt checks: {String(quantComplexBenchmarkResult.receiptChecksPassed ?? "—")}/{String(quantComplexBenchmarkResult.receiptChecksTotal ?? "—")}</p>
                  <p>Model Centre v4: {String(quantComplexBenchmarkResult.recommendationStatus)} (complex profile remains fail-closed)</p>
                  <p className="tiny muted">Synthetic complex arithmetic only. No live data, market accuracy, forecast calibration, investment merit or profitability is tested. No model assignment, download, provider fallback, worker or trading action is enabled.</p>
                </div>}
                {quantBenchmarkResult && <div className="mc-model-test-result" aria-live="polite">
                  <p><strong>Browser Quant benchmark · {String(quantBenchmarkResult.casesPassed)}/{String(quantBenchmarkResult.casesTotal)} cases passed</strong></p>
                  <p>Model: {String(quantBenchmarkResult.modelName)} · model suite pass: {String(quantBenchmarkResult.modelPassed)}</p>
                  <p>Independent Risk: {String(quantBenchmarkResult.riskStatus)} · verifier passed: {String(quantBenchmarkResult.riskPassed)}</p>
                  <p>Fresh v4 receipt qualified: {String(quantBenchmarkResult.receiptQualified)} · receipt checks: {String(quantBenchmarkResult.receiptChecksPassed ?? "—")}/{String(quantBenchmarkResult.receiptChecksTotal ?? "—")}</p>
                  <p>v4 recommendation status: {String(quantBenchmarkResult.recommendationStatus)}</p>
                  <p className="tiny muted">Synthetic benchmark only. No live data, forecast accuracy, profitability or investment performance is tested. Inference remains browser-local; no model assignment, background worker or trading action is enabled.</p>
                </div>}
                {modelTestResult && <pre className="mc-model-test-result">{modelTestResult}</pre>}
                {modelCommissioningResult && <p className="tiny muted">Commissioning: {String(modelCommissioningResult.status)} · benchmark {shortId(String(modelCommissioningResult.benchmarkId ?? ""))} · report {shortId(String(modelCommissioningResult.reportId ?? ""))}</p>}
              </section>
              <section className="card">
                <div className="cardhead">
                  <div><h2>Task-aware model recommendation</h2><p className="tiny muted">Uses this runtime's role readiness receipt and exact task-evidence cohort. Routine recommendations require at least five distinct settled tasks; unclassified, standard and complex work remains blocked pending classification or a reviewed task benchmark. Recommendations never assign models, load models, start inference or enable provider fallback.</p></div>
                  <span className="mc-pill is-neutral">Policy v4</span>
                </div>
                <div className="mc-model-runtime">
                  <label className="mc-field">Employee role
                    <select value={modelRecommendationAgentId} onChange={(event) => {
                      const nextAgent = event.target.value as ModelRecommendationAgentId;
                      setModelRecommendationAgentId(nextAgent);
                      setModelRecommendationTaskType(MODEL_RECOMMENDATION_TASKS[nextAgent][0]?.value ?? "");
                      setModelRecommendationResult(null);
                    }}>
                      {Object.entries(MODEL_RECOMMENDATION_TASKS).map(([agentId]) => <option key={agentId} value={agentId}>{agentId.replaceAll("-", " ")}</option>)}
                    </select>
                  </label>
                  <label className="mc-field">Task type
                    <select value={modelRecommendationTaskType} onChange={(event) => { setModelRecommendationTaskType(event.target.value); setModelRecommendationResult(null); }}>
                      {MODEL_RECOMMENDATION_TASKS[modelRecommendationAgentId].map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </label>
                  <label className="mc-field">Task complexity
                    <select value={modelRecommendationComplexity} onChange={(event) => { setModelRecommendationComplexity(event.target.value as "routine" | "standard" | "complex"); setModelRecommendationResult(null); }}>
                      <option value="routine">Routine</option>
                      <option value="standard">Standard</option>
                      <option value="complex">Complex</option>
                    </select>
                  </label>
                </div>
                <div className="mc-model-runtime">
                  <label className="mc-field">Maximum median latency (ms, optional)
                    <input type="number" min="1" max="120000" step="1" value={modelRecommendationMaxLatency} onChange={(event) => setModelRecommendationMaxLatency(event.target.value)} placeholder="No latency ceiling"/>
                  </label>
                </div>
                <div className="mc-actions">
                  <button className="btn primary" type="button" disabled={modelRecommendationBusy} onClick={() => void calculateBrowserModelRecommendation()}>{modelRecommendationBusy ? "Evaluating readiness…" : "Generate advisory recommendation"}</button>
                  <span className="tiny muted">Reads current browser IndexedDB records only.</span>
                </div>
                {modelRecommendationError && <p className="mc-error">{modelRecommendationError}</p>}
                {modelRecommendationResult && (
                  <div className="mc-model-test-result" aria-live="polite">
                    <p><strong>{modelRecommendationResult.status.replaceAll("_", " ")}</strong></p>
                    {modelRecommendationResult.recommendation
                      ? <p>Recommended local model: <strong>{modelRecommendationResult.recommendation.modelName}</strong> · confidence: {modelRecommendationResult.recommendation.confidence} · score: {modelRecommendationResult.recommendation.score}/100</p>
                      : <p>{modelRecommendationResult.reason ?? "No eligible model is available from the current browser-local evidence."}</p>}
                    {modelRecommendationResult.recommendation && <p className="tiny muted">{modelRecommendationResult.recommendation.reason}</p>}
                    {modelRecommendationResult.candidates.length > 0 && (
                      <div className="mc-model-list">{modelRecommendationResult.candidates.map((candidate) => (
                        <div className="mc-model-row" key={candidate.modelName}>
                          <div><strong>{candidate.modelName}</strong><small>{candidate.status.replaceAll("_", " ")} · {candidate.reason}</small></div>
                          <span>{candidate.medianLatencyMs === null ? "Latency unmeasured" : candidate.medianLatencyMs + " ms median"}</span>
                          <small>{candidate.distinctTaskCount} distinct tasks · {candidate.invocationCount} invocations</small>
                        </div>
                      ))}</div>
                    )}
                    <p className="tiny muted">Task-level evidence is runtime/role/task/complexity/provider/model scoped · minimum five distinct tasks · automatic assignment: not performed · inference started: false · cloud fallback: disabled · monetary cost: not measured.</p>
                  </div>
                )}
              </section>
              <section className="card">
                <div className="cardhead"><div><h2>Model library</h2><p className="tiny muted">Models are downloaded only after your click and run locally. Llama 3.2 1B is the stronger compact option; SmolLM2 360M is the lower-memory fallback. VRAM figures are estimates, not guaranteed device requirements.</p></div><span className="badge">{models.filter(model => model.installed).length} registered</span></div>
                {models.filter(model => model.installed).length === 0 ? <Empty text="No shared browser model has been registered yet. Load it above or load it from Entity Core; both systems use the same kernel."/> :
                  <div className="mc-model-list">{models.filter(model => model.installed).map(model => <div className="mc-model-row" key={model.modelName}>
                    <div><strong>{model.modelName}</strong><small>{model.family ?? "Unknown family"} · {model.parameterSize ?? "Size unknown"} · {model.quantizationLevel ?? "quantization unknown"}{model.requiredFeatures?.length ? " · requires " + model.requiredFeatures.join(", ") : " · no shader-f16 requirement"}</small><small>{model.availabilityLabel ?? "Registered in this browser profile"}</small></div>
                    <span>{typeof model.estimatedVramMb === "number" ? "~" + model.estimatedVramMb + " MB VRAM" : formatBytes(model.sizeBytes)}</span><small>{model.benchmarkEligible ? "Benchmark eligible · " : "Not benchmark eligible · "}{shortId(model.digest)}</small>
                    <button className="btn" type="button" disabled={!sharedModelStatus.loaded || modelCommissioningBusy} onClick={() => void runModelCommissioning()}>{modelCommissioningBusy ? "Testing…" : "Run local benchmark"}</button>
                  </div>)}</div>}
              </section>
              <section className="card">
                <div className="cardhead"><div><h2>Task-agent model assignments</h2><p className="tiny muted">Five task-execution roles receive persisted assignments. Evolution Agent uses the already-loaded shared model only during governed reviews and has no task assignment.</p></div><span className={"mc-pill " + (allModelAssignmentsReady ? "is-good" : "is-warn")}>{allModelAssignmentsReady ? "Five roles assigned" : "Assignments incomplete"}</span></div>
                <div className="mc-assignment-list">
                  {AGENTS.map(agent => <ModelAssignmentRow key={agent.id} agent={agent} assignment={assignmentsByAgent.get(agent.id)} models={models} onAssign={assignModel}/>)}
                </div>
              </section>
            </div>
          )}

          {tab === "round-table" && (
            <div className="mc-panel">
              <section className="card">
                <div className="cardhead"><div><h2>Round Table Debate Engine</h2><p className="tiny muted">Four specialists · maximum two rounds · one Commander decision · staging only</p></div><span className={"mc-pill " + (allModelAssignmentsReady ? "is-good" : "is-warn")}>{allModelAssignmentsReady ? "Models ready" : "Needs five model assignments"}</span></div>
                <div className="mc-round-table-rules">
                  <span>Data Scout · provenance</span><span>Quant · revision</span><span>Risk Auditor · vetoFlags</span><span>UX · customer clarity</span><span>Commander · final decision</span>
                </div>
                <label className="mc-field">Mission
                  <select value={selectedMissionId} onChange={event => void selectMission(event.target.value)}>
                    <option value="">Select a mission</option>{missions.map(item => <option key={item.missionId} value={item.missionId}>{item.objective.slice(0, 100)}</option>)}
                  </select>
                </label>
                <form className="mc-form" onSubmit={event => event.preventDefault()}>
                  <label>Proposal title<input value={proposalTitle} onChange={event => setProposalTitle(event.target.value)} maxLength={180} required placeholder="Example: Improve loan repayment scenario explanation"/></label>
                  <label>Proposal content<textarea value={proposalContent} onChange={event => setProposalContent(event.target.value)} rows={4} maxLength={7000} required placeholder="Describe the change and the financial assumptions. Every financial statement should point to a source fact or deterministic calculation."/></label>
                  <div className="mc-evidence-picker">
                    <div><strong>Link source facts</strong><small>{selectedEvidenceFreshCount} fresh · {selectedEvidenceStaleCount} stale · select only relevant records</small></div>
                    {evidence.length === 0 ? <Empty text="No source facts in this mission. Run Data Scout first."/> :
                      evidence.map(item => <label className="mc-check-row" key={item.factId}>
                        <input type="checkbox" checked={selectedFactIds.includes(item.factId)} onChange={() => toggleId(item.factId, selectedFactIds, setSelectedFactIds)}/>
                        <span><strong>{item.claim}</strong><small>{shortId(item.factId)} · {item.domain} · {formatDate(item.retrievedAtUtc)}</small></span>
                        <span className={"mc-pill " + statusClass(item.freshness?.status)}>{item.freshness?.status ?? "unknown"}</span>
                      </label>)}
                  </div>
                  <div className="mc-evidence-picker">
                    <div><strong>Link deterministic calculations</strong><small>{calculations.length} recorded for this mission</small></div>
                    {calculations.length === 0 ? <Empty text="No calculation records in this mission. Run Quant Strategist first."/> :
                      calculations.map(item => <label className="mc-check-row" key={item.calcId}>
                        <input type="checkbox" checked={selectedCalcIds.includes(item.calcId)} onChange={() => toggleId(item.calcId, selectedCalcIds, setSelectedCalcIds)}/>
                        <span><strong>{item.operation.replace(/_/g, " ")}</strong><small>{shortId(item.calcId)} · {item.formula}</small><small>Result: {JSON.stringify(item.result).slice(0, 220)}</small></span>
                        <span className="mc-pill is-good">hashed</span>
                      </label>)}
                  </div>
                  <div className="mc-actions">
                    <button className="btn primary" type="button"
                      disabled={!selectedMissionId || !sharedModelStatus.loaded || !allModelAssignmentsReady || roundTableBusy || !proposalTitle.trim() || !proposalContent.trim() || (!selectedFactIds.length && !selectedCalcIds.length)}
                      onClick={() => void runRoundTable()}>
                      {roundTableBusy ? "Running two-round debate…" : "Start two-round debate"}
                    </button>
                    <span className="tiny muted">{roundTableBusy ? roundTableStage : "Four specialists review, Quant revises once, and Commander makes one staging-only decision. Maximum two rounds."}</span>
                  </div>
                </form>
              </section>
              <section className="card">
                <div className="cardhead"><div><h2>Debate history</h2><p className="tiny muted">{selectedMission?.objective ?? "Select a mission to load recorded Round Table results."}</p></div><span className="badge">{debates.length} saved</span></div>
                {debates.length === 0 ? <Empty text="No Round Table transcript has been recorded for this mission."/> :
                  <div className="mc-debate-list">{debates.map(debate => <div key={debate.debateId}>
                    <span className={"mc-pill " + statusClass(typeof debate.status === "string" ? debate.status : null)}>{debate.status.replace(/_/g, " ")}</span>
                    <strong>{debate.proposalTitle}</strong><small>{shortId(debate.debateId)} · {debate.roundsUsed} rounds · {formatDate(debate.createdAt)}</small>
                    {isObject(debate.decision) && typeof debate.decision.justification === "string" && <p>{debate.decision.justification}</p>}
                  </div>)}</div>}
              </section>
            </div>
          )}

          {tab === "learning" && (
            <div className="mc-panel">
              <section className="card">
                <div className="cardhead">
                  <div><h2>Learning & doctrine</h2><p className="tiny muted">Learning reviews are owner-triggered or run after an eligible verified mission. Evolution Agent may propose evidence-linked doctrine and targeted Data Scout re-research. Risk Auditor reviews proposals; Commander/owner approval and a separate queue action are required before a manual Data Scout task exists. No task auto-runs and model weights are never changed.</p></div>
                  <span className="mc-pill is-neutral">Automatic + manual</span>
                </div>
                <div className="mc-learning-facts">
                  <div><span>Review trigger</span><strong>After verified auto-dispatch missions + manual</strong></div>
                  <div><span>Last review</span><strong>{formatDate(learningStatus?.lastReviewAt)}</strong></div>
                  <div><span>Next automatic review</span><strong>After next eligible mission completes</strong></div>
                  <div><span>Model weight changes</span><strong>Never</strong></div>
                  <div><span>Pending candidates</span><strong>{learningStatus?.pendingRules ?? 0}</strong></div>
                  <div><span>Approved rules</span><strong>{learningStatus?.approvedRules ?? 0}</strong></div>
                  <div><span>Pending re-research</span><strong>{learningStatus?.pendingResearchFollowups ?? 0}</strong></div>
                  <div><span>Queued research tasks</span><strong>{learningStatus?.queuedResearchFollowups ?? 0}</strong></div>
                </div>
                <div className="mc-actions">
                  <button className="btn primary" type="button" disabled={!selectedMissionId || !sharedModelStatus.loaded || learningBusy || !assignmentsByAgent.get("commander")?.modelAvailable || !assignmentsByAgent.get("risk-auditor")?.modelAvailable} onClick={() => void runLearningReview()}>
                    {learningBusy ? "Reviewing mission…" : "Run manual post-mortem"}
                  </button>
                  <span className="tiny muted">{learningBusy ? learningStage : "Automatic reviews run only after Data Scout and Risk Auditor finish an auto-dispatched mission. Evolution Agent proposes at most three evidence-linked improvements; candidates stay inactive until Commander approval."}</span>
                </div>
                {learningStatus?.latestReview && <div className="mc-learning-latest">
                  <span className={"mc-pill " + statusClass(learningStatus.latestReview.status)}>{learningStatus.latestReview.status}</span>
                  <strong>{learningStatus.latestReview.summary}</strong>
                  <small>{shortId(learningStatus.latestReview.reviewId)} · {learningStatus.latestReview.candidateCount} candidate(s) · {formatDate(learningStatus.latestReview.completedAt)}</small>
                </div>}
              </section>

              <section className="card">
                <div className="cardhead">
                  <div><h2>Evolution Agent · private learning memory</h2><p className="tiny muted">A separate advisory identity records mission diagnoses and governed improvement outcomes. It has no task-execution or tool permissions.</p></div>
                  <span className="badge">{evolutionMemories.length} records</span>
                </div>
                {evolutionMemories.length === 0 ? <Empty text="No Evolution Agent learning memories have been recorded yet. Run a manual post-mortem to create the first review."/> :
                  <div className="mc-ledger">
                    {evolutionMemories.map((memory, index) => <div key={String(memory.memoryId ?? index)}>
                      <span className="mc-pill is-neutral">{String(memory.memoryType ?? "lesson").replace(/_/g, " ")}</span>
                      <strong>{String(memory.title ?? "Evolution review")}</strong>
                      <p>{String(memory.content ?? "")}</p>
                      <small>{shortId(typeof memory.memoryId === "string" ? memory.memoryId : null)} · {formatDate(typeof memory.createdAt === "string" ? memory.createdAt : null)}</small>
                      {Array.isArray(memory.evidenceIds) && memory.evidenceIds.length > 0 && <small>Evidence: {(memory.evidenceIds as string[]).map(shortId).join(", ")}</small>}
                    </div>)}
                  </div>}
              </section>

              <section className="card">
                <div className="cardhead">
                  <div>
                    <h2>Browser Agent OS · verified workforce outcomes</h2>
                    <p className="tiny muted">Read-only outcome counts from this browser profile's IndexedDB ledger. A deliverable counts as Risk-verified only when its exact task, run, artifact, Risk reviewer run, artifact, tool invocation and terminal trace are bound. This is integrity lineage, not factual-truth assessment.</p>
                  </div>
                  <span className="mc-pill is-neutral">Browser ledger only</span>
                </div>
                {!browserOutcomeReport || browserOutcomeReport.agentMetrics.length === 0
                  ? <Empty text="No Browser Agent OS outcome sample is available yet."/>
                  : <>
                    <div className="mc-learning-facts">
                      {browserOutcomeReport.agentMetrics.map((metric) => <div key={metric.agentId}>
                        <span>{metric.displayName} · {metric.role}</span>
                        <strong>{metric.invocationBoundRiskVerifiedDeliverableCount} / {metric.completedDeliverableCount} Risk-verified</strong>
                        <small>{metric.unverifiedCompletedDeliverableCount} unverified · Risk tasks {metric.completedRiskReviewTaskCount}/{metric.riskReviewTaskCount} · receipts {metric.riskReviewPassedReceiptCount} passed / {metric.riskReviewFailedReceiptCount} failed</small>
                        <small>{metric.riskVerifierToolInvocationCount} verified tool invocation(s) · {metric.invalidReviewReceiptCount} invalid · {metric.ambiguousReviewReceiptCount} ambiguous</small>
                      </div>)}
                    </div>
                    <small className="tiny muted">Generated {formatDate(browserOutcomeReport.generatedAt)} · {browserOutcomeReport.sampledMissionCount} sampled finance mission(s) · bounded recent sample, not all-time totals.</small>
                    <small className="tiny muted">{browserOutcomeReport.interpretation}</small>
                    {browserOutcomeReport.sampling.sampleMayBeTruncated
                      && <small className="tiny muted">The source ledger reached at least one report limit. Counts may omit older records; do not interpret this sample as complete.</small>}
                  </>}
              </section>

              <section className="card">
                <div className="cardhead">
                  <div>
                    <h2>Evolution Agent · Browser outcome evaluation</h2>
                    <p className="tiny muted">Read-only before/after indicators for Risk-passed, Commander-approved doctrine from this Browser Agent OS ledger only. Five eligible terminal tasks are required on each side of a complete 30-day window.</p>
                  </div>
                  <span className="mc-pill is-neutral">Browser ledger only</span>
                </div>
                {!learningImpact || learningImpact.evaluations.length === 0
                  ? <Empty text="No Risk-passed, Commander-approved doctrine with a task-linked source cohort is available for outcome evaluation."/>
                  : <div className="mc-doctrine-list">
                    {learningImpact.evaluations.slice(0, 12).map((evaluation) => {
                      const rule = doctrineRules.find((item) => item.ruleId === evaluation.ruleId);
                      return <div className="mc-doctrine-item" key={evaluation.ruleId}>
                        <div className="mc-doctrine-heading">
                          <div>
                            <strong>{rule?.title ?? shortId(evaluation.ruleId)}</strong>
                            <small>{shortId(evaluation.ruleId)} · {evaluation.scope.replace(/_/g, " ")} · approved {formatDate(evaluation.approvedAt)}</small>
                          </div>
                          <span className={"mc-pill " + statusClass(evaluation.status)}>{evaluation.status.replace(/_/g, " ")}</span>
                        </div>
                        {evaluation.cohorts.length === 0
                          ? <small>No eligible task cohort could be derived from the doctrine's exact source references.</small>
                          : evaluation.cohorts.map((cohort) => <div key={cohort.agentId + ":" + cohort.taskType + ":" + cohort.complexity}>
                            <strong>{cohort.agentId} · {cohort.taskType} · {cohort.complexity}</strong>
                            <small>Before: {cohort.before.taskCount} eligible task(s), {cohort.before.excludedTaskCount} excluded · completion {cohort.before.completionRate === null ? "n/a" : (cohort.before.completionRate * 100).toFixed(1) + "%"} · stored disposition coverage {cohort.before.recordedVerificationCoverageRate === null ? "n/a" : (cohort.before.recordedVerificationCoverageRate * 100).toFixed(1) + "%"} · disposition pass rate {cohort.before.recordedVerificationPassRate === null ? "n/a" : (cohort.before.recordedVerificationPassRate * 100).toFixed(1) + "%"}</small>
                            <small>After: {cohort.after.taskCount} eligible task(s), {cohort.after.excludedTaskCount} excluded{cohort.after.provisional ? " · provisional window" : ""} · completion {cohort.after.completionRate === null ? "n/a" : (cohort.after.completionRate * 100).toFixed(1) + "%"} · stored disposition coverage {cohort.after.recordedVerificationCoverageRate === null ? "n/a" : (cohort.after.recordedVerificationCoverageRate * 100).toFixed(1) + "%"} · disposition pass rate {cohort.after.recordedVerificationPassRate === null ? "n/a" : (cohort.after.recordedVerificationPassRate * 100).toFixed(1) + "%"}</small>
                            {cohort.deltas && <small>Before/after change: completion {cohort.deltas.completionRatePercentagePoints === null ? "n/a" : (cohort.deltas.completionRatePercentagePoints > 0 ? "+" : "") + cohort.deltas.completionRatePercentagePoints.toFixed(2) + " pp"} · verification coverage {cohort.deltas.recordedVerificationCoveragePercentagePoints === null ? "n/a" : (cohort.deltas.recordedVerificationCoveragePercentagePoints > 0 ? "+" : "") + cohort.deltas.recordedVerificationCoveragePercentagePoints.toFixed(2) + " pp"} · disposition pass {cohort.deltas.recordedVerificationPassPercentagePoints === null ? "n/a" : (cohort.deltas.recordedVerificationPassPercentagePoints > 0 ? "+" : "") + cohort.deltas.recordedVerificationPassPercentagePoints.toFixed(2) + " pp"}</small>}
                          </div>)}
                      </div>;
                    })}
                  </div>}
                {learningImpact && <small className="tiny muted">{learningImpact.interpretation}</small>}
                {learningImpact && (learningImpact.sampling.rulesMayBeTruncated || learningImpact.sampling.sampleMayBeTruncated)
                  && <small className="tiny muted">The bounded Browser ledger sample is truncated; affected comparisons are withheld or the report may omit older approved rules.</small>}
              </section>

              <section className="card">
                <div className="cardhead">
                  <div><h2>Doctrine rules</h2><p className="tiny muted">Only Risk Auditor-passed candidates can be approved. Commander approval is required before a rule enters any agent's private memory.</p></div>
                  <select value={learningStatusFilter} onChange={event => setLearningStatusFilter(event.target.value)} aria-label="Doctrine rule status filter">
                    <option value="candidate">Candidates</option>
                    <option value="needs_review">Needs review</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                    <option value="superseded">Superseded</option>
                  </select>
                </div>
                {doctrineRules.filter(rule => rule.status === learningStatusFilter).length === 0
                  ? <Empty text={learningStatusFilter === "candidate" ? "No doctrine candidates are waiting for Commander review." : "No doctrine rules exist in this status."}/>
                  : <div className="mc-doctrine-list">
                    {doctrineRules.filter(rule => rule.status === learningStatusFilter).map(rule => <div key={rule.ruleId} className="mc-doctrine-item">
                      <div className="mc-doctrine-heading">
                        <div><strong>{rule.title}</strong><small>{shortId(rule.ruleId)} · {rule.scope.replace(/_/g, " ")} · agents: {rule.agentIds.join(", ")}</small></div>
                        <span className={"mc-pill " + statusClass(rule.riskStatus)}>{rule.riskStatus.replace(/_/g, " ")}</span>
                      </div>
                      <p>{rule.ruleText}</p>
                      <div className="mc-doctrine-sources">
                        <strong>Source references</strong>
                        {rule.sourceReferences.map(source => <span key={source.type + ":" + source.id}>{source.type} · {shortId(source.id)}</span>)}
                      </div>
                      {isObject(rule.riskReview) && typeof rule.riskReview.explanation === "string" && <p className="tiny muted">Risk Auditor: {rule.riskReview.explanation}</p>}
                      <small>Rule hash: {shortId(rule.ruleHash)} · created {formatDate(rule.createdAt)}{rule.approvedAt ? " · approved " + formatDate(rule.approvedAt) : ""}</small>
                      {rule.status === "candidate" && <div className="mc-actions">
                        <button className="btn primary" type="button" onClick={() => void decideDoctrine(rule.ruleId, "approve")}>Commander approve</button>
                        <button className="btn" type="button" onClick={() => void decideDoctrine(rule.ruleId, "reject")}>Reject candidate</button>
                      </div>}
                    </div>)}
                  </div>}
              </section>

              <section className="card">
                <div className="cardhead">
                  <div>
                    <h2>Targeted Data Scout re-research</h2>
                    <p className="tiny muted">Evolution Agent may identify a concrete stale-source or evidence gap. Risk Auditor reviews the proposal. Commander/owner approval keeps it inactive; a separate Queue action creates a manual Data Scout task only. Nothing auto-runs.</p>
                  </div>
                  <span className="badge">{researchFollowups.filter((item) => item.missionId === selectedMissionId).length} proposals</span>
                </div>
                {researchFollowups.filter((item) => item.missionId === selectedMissionId).length === 0
                  ? <Empty text="No targeted Data Scout re-research proposals exist for this mission. A proposal is created only when the review ledger contains an exact source-backed research gap."/>
                  : <div className="mc-doctrine-list">
                    {researchFollowups.filter((item) => item.missionId === selectedMissionId).map((proposal) => (
                      <div key={proposal.proposalId} className="mc-doctrine-item">
                        <div className="mc-doctrine-heading">
                          <div>
                            <strong>{proposal.title}</strong>
                            <small>{shortId(proposal.proposalId)} · Data Scout · public finance research · priority {proposal.priority}</small>
                          </div>
                          <span className={"mc-pill " + statusClass(proposal.status)}>{proposal.status.replace(/_/g, " ")}</span>
                        </div>
                        <p>{proposal.objective}</p>
                        <div className="mc-learning-latest">
                          <strong>Proposed research query</strong>
                          <p>{proposal.query}</p>
                          <small>Reason: {proposal.reason}</small>
                          <small>Expected evidence: {proposal.expectedEvidence}</small>
                        </div>
                        <div className="mc-doctrine-sources">
                          <strong>Evidence lineage</strong>
                          {proposal.sourceReferences.map((source) => (
                            <span key={source.type + ":" + source.id}>{source.type} · {shortId(source.id)}</span>
                          ))}
                        </div>
                        {isObject(proposal.riskReview) && typeof proposal.riskReview.explanation === "string" && (
                          <p className="tiny muted">Risk Auditor ({String(proposal.riskReview.decision ?? "review")}): {proposal.riskReview.explanation}</p>
                        )}
                        {isObject(proposal.riskReview) && typeof proposal.riskReview.reviewCallId === "string" && (
                          <small>Risk review correlation {shortId(proposal.riskReview.reviewCallId)} · model {String(proposal.riskReview.modelId ?? "unknown")} · output hash {shortId(String(proposal.riskReview.outputHash ?? ""))}</small>
                        )}
                        <small>Proposal hash: {shortId(proposal.proposalHash)} · created {formatDate(proposal.createdAt)}{proposal.approvedAt ? " · approved " + formatDate(proposal.approvedAt) : ""}</small>
                        {proposal.status === "candidate" && proposal.riskStatus === "passed" && (
                          <div className="mc-actions">
                            <button className="btn primary" type="button" disabled={researchFollowupBusyId !== null} onClick={() => void decideResearchFollowup(proposal.proposalId, "approve")}>
                              {researchFollowupBusyId === proposal.proposalId ? "Saving owner approval…" : "Commander / owner approve"}
                            </button>
                            <button className="btn" type="button" disabled={researchFollowupBusyId !== null} onClick={() => void decideResearchFollowup(proposal.proposalId, "reject")}>Reject proposal</button>
                          </div>
                        )}
                        {proposal.status === "needs_review" && (
                          <div className="mc-actions">
                            <button className="btn" type="button" disabled={researchFollowupBusyId !== null} onClick={() => void decideResearchFollowup(proposal.proposalId, "reject")}>Reject proposal</button>
                            <span className="tiny muted">Risk Auditor did not pass this request; approval and queueing are blocked.</span>
                          </div>
                        )}
                        {proposal.status === "approved" && (
                          <div className="mc-actions">
                            <button className="btn primary" type="button" disabled={researchFollowupBusyId !== null} onClick={() => void queueResearchFollowup(proposal.proposalId)}>
                              {researchFollowupBusyId === proposal.proposalId ? "Queueing manual task…" : "Queue Data Scout task"}
                            </button>
                            <span className="tiny muted">Separate owner action. This creates a queued task only; it does not start execution.</span>
                          </div>
                        )}
                        {proposal.status === "queueing" && <p className="tiny muted">A manual queue request is being committed. Refresh to recover its idempotent result.</p>}
                        {proposal.status === "queued" && (
                          <p className="tiny muted">
                            Manual Data Scout task · {shortId(proposal.queuedTaskId ?? null)}
                            {proposal.taskStatus ? " · task status " + proposal.taskStatus.replace(/_/g, " ") : " · queued"}
                            {proposal.taskVerificationStatus ? " · verification " + proposal.taskVerificationStatus.replace(/_/g, " ") : ""}
                            {proposal.taskCompletedAt ? " · completed " + formatDate(proposal.taskCompletedAt) : ""}
                            {proposal.taskStatus === "completed" ? " · review the resulting evidence before closing the follow-up." : " · execution is always a separate foreground action."}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>}
              </section>

              <section className="card">
                <div className="cardhead"><div><h2>Review history</h2><p className="tiny muted">A record is stored for completed, blocked and failed review attempts.</p></div><span className="badge">{learningReviews.length} recorded</span></div>
                {learningReviews.length === 0 ? <Empty text="No post-mortem reviews have run yet."/> : <div className="mc-ledger">
                  {learningReviews.map(review => <div key={review.reviewId}>
                    <span className={"mc-pill " + statusClass(review.status)}>{review.status.replace(/_/g, " ")}</span>
                    <strong>{review.summary}</strong>
                    <small>{shortId(review.reviewId)} · {review.candidateCount} candidate(s) · {formatDate(review.completedAt)}</small>
                  </div>)}
                </div>}
              </section>
            </div>
          )}
          {tab === "commissioning" && (
            <div className="mc-panel">
              <section className="card">
                <div className="cardhead">
                  <div><h2>Browser commissioning evidence</h2><p className="tiny muted">Read browser-local commissioning evidence. This panel does not start agent work.</p></div>
                  <span className={"mc-pill " + statusClass(latestCommissioningReport?.status)}>{latestCommissioningReport?.status.replace(/_/g, " ") ?? "No report saved"}</span>
                </div>
                <p className="tiny muted">Browser-local commissioning evaluates WebGPU/storage capability, structured output, evidence abstention and refusal behaviour. No local companion, terminal or cloud model is used.</p>
                <div className="mc-actions">
                  <button className="btn primary" type="button" disabled={!sharedModelStatus.loaded || modelCommissioningBusy} onClick={() => void runModelCommissioning()}>{modelCommissioningBusy ? "Commissioning…" : "Run browser model commissioning"}</button>
                  <button className="btn" type="button" disabled={!connected || refreshing} onClick={() => void refresh()}>{refreshing ? "Refreshing…" : "Refresh reports"}</button>
                </div>
              </section>
              {latestCommissioningReport ? (
                <section className="card">
                  <div className="cardhead">
                    <div><h2>Latest commissioning report</h2><p className="tiny muted">{shortId(latestCommissioningReport.reportId)} · {formatDate(latestCommissioningReport.createdAt)}</p></div>
                    <span className={"mc-pill " + statusClass(latestCommissioningReport.status)}>{latestCommissioningReport.status.replace(/_/g, " ")}</span>
                  </div>
                  <div className="mc-learning-facts">
                    <div><span>Evidence checks passed</span><strong>{passedCommissioningChecks} / {latestCommissioningChecks.length}</strong></div>
                    <div><span>Report SHA-256</span><strong>{shortId(latestCommissioningReport.reportHash)}</strong></div>
                    <div><span>Mission ID</span><strong>{isObject(latestCommissioningReport.report.mission) ? shortId(String(latestCommissioningReport.report.mission.missionId ?? "")) : "Not selected"}</strong></div>
                    <div><span>Report generated</span><strong>{formatDate(typeof latestCommissioningReport.report.generatedAt === "string" ? latestCommissioningReport.report.generatedAt : latestCommissioningReport.createdAt)}</strong></div>
                  </div>
                  {latestCommissioningChecks.length === 0 ? <Empty text="This report has no structured checks."/> : <div className="mc-ledger">
                    {latestCommissioningChecks.map((item, index) => <div key={String(item.id ?? index)}>
                      <span className={"mc-pill " + statusClass(item.passed === true ? "passed" : "needs_setup")}>{item.passed === true ? "passed" : "not passed"}</span>
                      <strong>{String(item.id ?? "Commissioning check").replace(/_/g, " ")}</strong>
                      <small>{String(item.observed ?? "")}</small>
                    </div>)}
                  </div>}
                  <p className="tiny muted">A workflow-observed report proves that the recorded local workflow ran. It does not prove financial accuracy, forecasting skill or profitability.</p>
                </section>
              ) : <section className="card"><Empty text="Browser commissioning evidence has not been generated yet."/></section>}
              <section className="card">
                <div className="cardhead"><div><h2>Report history</h2><p className="tiny muted">SHA-256 integrity hashes and immutable local report records</p></div><span className="badge">{commissioningReports.length} saved</span></div>
                {commissioningReports.length <= 1 ? <Empty text="No earlier commissioning reports are recorded."/> : <div className="mc-ledger">
                  {commissioningReports.slice(1).map(report => <div key={report.reportId}>
                    <span className={"mc-pill " + statusClass(report.status)}>{report.status.replace(/_/g, " ")}</span>
                    <strong>{shortId(report.reportId)}</strong>
                    <small>{formatDate(report.createdAt)} · {shortId(report.reportHash)}</small>
                  </div>)}
                </div>}
              </section>
            </div>
          )}
          {tab === "communication" && (
            <div className="mc-panel">
              <section className="card">
                <div className="cardhead">
                  <div><h2>Private agent-to-agent message bus</h2><p className="tiny muted">Messages between the five task-execution identities stay inside the Agent OS database. Evolution Agent contributes through the governed learning ledger and its own private memory; it has no task-execution or tool access.</p></div>
                  <span className="badge">{messages.length} messages</span>
                </div>
                <form className="mc-form" onSubmit={sendAgentMessage}>
                  <label>Recipient
                    <select value={messageRecipient} onChange={event => setMessageRecipient(event.target.value as AgentId)}>
                      {AGENTS.filter(agent => agent.id !== "commander").map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                    </select>
                  </label>
                  <label>Message
                    <textarea value={messageText} onChange={event => setMessageText(event.target.value)} rows={3} maxLength={1200} placeholder="Send a mission instruction, evidence request or status message to a specialist." required/>
                  </label>
                  <button className="btn primary" type="submit" disabled={!connected || !messageText.trim()}>Send from Commander</button>
                </form>
              </section>
              <section className="card">
                <div className="cardhead"><div><h2>Inbox and outbox</h2><p className="tiny muted">Sender, recipient, message type and mission references are retained for traceability.</p></div><span className="badge">{messages.filter(item => item.status === "pending").length} pending</span></div>
                {messages.length === 0 ? <Empty text="No agent messages yet. Send a message from Commander to create the first persistent communication record."/> :
                  <div className="mc-ledger">
                    {messages.map(item => <div key={item.messageId}>
                      <span className={"mc-pill " + statusClass(item.status)}>{item.status}</span>
                      <strong>{AGENTS.find(agent => agent.id === item.senderAgentId)?.name ?? item.senderAgentId} → {AGENTS.find(agent => agent.id === item.recipientAgentId)?.name ?? item.recipientAgentId}</strong>
                      <small>{item.messageType.replace(/_/g, " ")} · {shortId(item.missionId)} · {formatDate(item.createdAt)}</small>
                      {item.messageType === "review_request" && typeof item.payload.taskId === "string" ? (
                        <div className="mc-review-request">
                          <p>{typeof item.payload.reason === "string" ? item.payload.reason : "Commander review is required for this task."}</p>
                          <small>Task {shortId(item.payload.taskId)} · attempt {typeof item.payload.attempts === "number" ? item.payload.attempts : "?"}/{typeof item.payload.maximumAttempts === "number" ? item.payload.maximumAttempts : "?"} · previous run {shortId(typeof item.payload.previousRunId === "string" ? item.payload.previousRunId : null)}</small>
                          {item.missionId ? <button className="btn" type="button" onClick={() => {
                            setTab("control");
                            void refresh(item.missionId ?? undefined);
                          }}>Open affected mission</button> : null}
                        </div>
                      ) : <p>{typeof item.payload?.text === "string" ? item.payload.text : JSON.stringify(item.payload)}</p>}
                      {item.status === "pending" && <button className="btn" type="button" onClick={() => void markAgentMessageRead(item.messageId)}>Mark as read</button>}
                    </div>)}
                  </div>}
              </section>
              <CoordinationPanel system="agent-os" />
              <p className="tiny muted">Private agent-to-agent messaging remains separate. Use the bridge above to share only deliberately published cross-system messages and knowledge with Entity Core.</p>
            </div>
          )}
          {tab === "trace" && (
            <div className="mc-panel">
              <div className="mc-grid two">
                <section className="card">
                  <div className="cardhead"><div><h2>Agent runs</h2><p className="tiny muted">Claimed task attempts and recovery states</p></div><span className="badge">{runs.length}</span></div>
                  {runs.length === 0 ? <Empty text="No agent run has been started."/> : <div className="mc-ledger">
                    {runs.map(run => <div key={run.runId}><span className={"mc-pill " + statusClass(run.status)}>{run.status}</span><strong>{AGENTS.find(agent => agent.id === run.agentId)?.name ?? run.agentId}</strong><small>{shortId(run.taskId)} · {shortId(run.runId)} · {formatDate(run.startedAt)}</small>{run.summary && <p>{run.summary}</p>}</div>)}
                  </div>}
                </section>
                <section className="card">
                  <div className="cardhead"><div><h2>Execution trace</h2><p className="tiny muted">Timestamped action summaries from the persistent ledger</p></div><span className="badge">{trace.length}</span></div>
                  {trace.length === 0 ? <Empty text="No trace events have been recorded."/> : <div className="mc-ledger">
                    {trace.map(event => <div key={event.traceId}><span className="eyebrow">{event.eventType}</span><strong>{event.summary}</strong><small>{event.agentId ?? "system"} · {shortId(event.missionId)} · {formatDate(event.createdAt)}</small></div>)}
                  </div>}
                </section>
              </div>
              {agentSpeechNotice ? <small className="mc-agent-speech-notice" role="status" aria-live="polite">{agentSpeechNotice}</small> : null}
              <section className="card">
                <div className="cardhead"><div><h2>Result artifacts</h2><p className="tiny muted">{missionLabel}</p></div><span className="badge">{artifacts.length}</span></div>
                {artifacts.length === 0 ? <Empty text="No result artifact exists for the selected mission."/> :
                  <div className="mc-ledger">{artifacts.map(item => {
                    const toolOutput = isObject(item.content.toolOutput) ? item.content.toolOutput : {};
                    const eventGroups = asArray<JsonObject>(toolOutput.eventGroups).slice(0, 3);
                    const relatedCandidates = asArray<JsonObject>(toolOutput.relatedEventCandidates).slice(0, 3);
                    return <div key={item.artifactId}>
                      <span className="eyebrow">{item.artifactType}</span><strong>{String(item.content.summary ?? "Agent result")}</strong>
                      <small>{shortId(item.taskId)} · {shortId(item.artifactId)} · {formatDate(item.createdAt)}</small>
                      <div className="mc-agent-speech-actions">
                        <button type="button" className="btn"
                          onClick={() => agentSpeakingArtifactId === item.artifactId ? stopAgentSpeech() : void speakAgentResult(item)}
                          disabled={!agentSpeechSupported}>
                          {agentSpeakingArtifactId === item.artifactId ? "Stop agent audio" : "Speak agent result"}
                        </button>
                      </div>
                      <code>{item.contentHash}</code>
                      {eventGroups.length ? <section className="mc-news-event-groups" aria-label="News event identity candidates">
                        <div className="mc-news-event-heading">
                          <strong>News event identity</strong>
                          <span>{eventGroups.length} group(s) · unverified candidates</span>
                        </div>
                        {eventGroups.map((group) => (
                          <article className="mc-news-event-group" key={String(group.eventId)}>
                            <div><strong>{String(group.title ?? "Untitled report group")}</strong><span>{String(group.identityStatus ?? "unresolved").replace(/-/g, " ")}</span></div>
                            <small>{String(group.eventDate ?? "Event date not supplied")} · {String(group.sourceCount ?? 1)} report(s) · {String(group.distinctPublisherCount ?? 0)} publisher(s)</small>
                            {group.duplicateSourceCopies ? <small>{String(group.duplicateSourceCopies)} duplicate source copy/copies detected</small> : null}
                            {group.claimTextDiffers === true ? <small className="mc-news-event-warning">Claim text differs; compare the substance of each report</small> : null}
                            <small>Basis: {String(group.identityBasis ?? "not available")} · {String(group.eventId ?? "")}</small>
                          </article>
                        ))}
                        {relatedCandidates.length ? <div className="mc-news-related-candidates">
                          <strong>Related headline candidates — not merged</strong>
                          {relatedCandidates.map((candidate, index) => (
                            <small key={String(candidate.leftEventId) + "-" + String(candidate.rightEventId) + "-" + index}>
                              {String(candidate.leftEventId)} ↔ {String(candidate.rightEventId)} · similarity {String(candidate.headlineSimilarity ?? "not reported")}
                            </small>
                          ))}
                        </div> : null}
                        <small className="mc-news-event-footnote">{String(toolOutput.eventIdentityNote ?? "Grouping candidates do not establish corroboration.")}</small>
                      </section> : null}
                    </div>;
                  })}</div>}
              </section>
            </div>
          )}
          <div className="mc-bottom-status">
            <span>Storage mode: {snapshot?.storage?.backend?.toUpperCase() ?? "Not reported"}</span>
            <span>Agent model inference: shared browser-local model</span>
            <span>Execution: manual user-triggered · no background worker</span>
            <span>Production release: disabled</span>
          </div>
        </>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="mc-metric"><span>{label}</span><strong>{value.toLocaleString()}</strong></div>;
}
function Empty({ text }: { text: string }) {
  return <div className="mc-empty">{text}</div>;
}
function TaskList({ tasks }: { tasks: AgentTask[] }) {
  return <div className="mc-task-list">{tasks.map(task => {
    const children = tasks.filter(item => item.parentTaskId === task.taskId);
    return <div key={task.taskId}>
      <span className={"mc-pill " + statusClass(task.status)}>{task.status === "waiting_children" ? "waiting for delegated children" : task.status.replace(/_/g, " ")}</span>
      <strong>{AGENTS.find(agent => agent.id === task.agentId)?.name ?? task.agentId}</strong>
      <p>{task.objective}</p>
      <small>{shortId(task.taskId)} · {task.taskType} · attempt {Number(task.attempts ?? 0)} · verification: {task.verificationStatus}</small>
      {task.parentTaskId && <small>Delegated child of {shortId(task.parentTaskId)} · requested by {task.requestedByAgentId ?? "specialist"}</small>}
      {task.status === "waiting_children" && <p className="mc-task-waiting-note" role="status">This parent is suspended. It will return to the queue after every delegated child completes and passes Risk Auditor verification.</p>}
      {children.length > 0 && <div className="mc-task-children">
        <strong>Delegated work · {children.filter(child => child.status === "completed" && child.verificationStatus === "passed").length}/{children.length} Risk-verified</strong>
        {children.map(child => <div key={child.taskId}>
          <span className={"mc-pill " + statusClass(child.status)}>{child.status.replace(/_/g, " ")}</span>
          <span>{AGENTS.find(agent => agent.id === child.agentId)?.name ?? child.agentId} · {child.taskType}</span>
          <small>{shortId(child.taskId)} · verification: {child.verificationStatus}</small>
        </div>)}
      </div>}
      {task.recoveryBlockReason === "lease-attempt-limit" ? (
        <p className="mc-task-recovery-note" role="note">
          The task was interrupted {Number(task.attempts ?? 0)} times and reached the lease-recovery limit.
          It is paused for Commander review; it will not be requeued automatically.
        </p>
      ) : task.status === "blocked" ? (
        <p className="mc-task-recovery-note" role="note">Blocked for review. Check the task evidence and run history before assigning follow-up work.</p>
      ) : null}
      {task.outputHash && <code>{task.outputHash}</code>}
    </div>;
  })}</div>;
}
function ModelAssignmentRow({ agent, assignment, models, onAssign }: {
  agent: { id: TaskAgentId; name: string };
  assignment?: ModelAssignment;
  models: LocalModel[];
  onAssign: (agentId: TaskAgentId, model: string) => void;
}) {
  const [model, setModel] = useState(assignment?.modelName ?? "");
  useEffect(() => { setModel(assignment?.modelName ?? ""); }, [assignment?.modelName]);
  const installed = models.filter(item => item.installed);
  return <div className="mc-assignment-row">
    <div><strong>{agent.name}</strong><small>{assignment?.modelAvailable ? "Assigned and available" : "No usable local assignment"}</small></div>
    <select aria-label={"Model for " + agent.name} value={model} onChange={event => setModel(event.target.value)} disabled={installed.length === 0}>
      <option value="">Select installed model</option>
      {installed.map(item => <option key={item.modelName} value={item.modelName}>{item.modelName}</option>)}
    </select>
    <button type="button" className="btn" disabled={!model || model === assignment?.modelName} onClick={() => onAssign(agent.id, model)}>Assign</button>
  </div>;
}

