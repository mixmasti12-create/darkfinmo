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
export interface EntityObservation {
  title: string;
  content: string;
  source: string;
  sourceUrl?: string;
}
export interface EntityState {
  schemaVersion: typeof ENTITY_SCHEMA_VERSION;
  entityId: "darkfinmo-autonomous-entity";
  status: EntityStatus;
  cycleCount: number;
  goals: EntityGoal[];
  memories: EntityMemoryItem[];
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
  recentMemories: Array<Pick<EntityMemoryItem, "kind" | "title" | "content" | "source">>;
  lastResearchAt: string | null;
}
export interface EntityCyclePorts {
  observe: () => Promise<EntityObservation[]>;
  proposeGoals?: (context: EntityCycleContext) => Promise<EntityGoalProposal[]>;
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
    return url.protocol === "https:" ? url.toString().slice(0, 500) : null;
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

export function createInitialEntityState(): EntityState {
  return {
    schemaVersion: ENTITY_SCHEMA_VERSION,
    entityId: "darkfinmo-autonomous-entity",
    status: "paused",
    cycleCount: 0,
    goals: [],
    memories: [],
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
export function setEntityStatus(state: EntityState, status: EntityStatus): EntityState {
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
function buildContext(state: EntityState, observations: EntityObservation[], now: string): EntityCycleContext {
  return {
    cycleCount: state.cycleCount, now,
    observations: observations.slice(0, 12).map((item) => ({
      title: cleanText(item.title, 120), content: cleanText(item.content, 500), source: cleanText(item.source, 120),
      ...(safeSourceUrl(item.sourceUrl) ? { sourceUrl: safeSourceUrl(item.sourceUrl)! } : {}),
    })),
    recentGoals: state.goals.slice(-12).map(({ title, action, status, outcome }) => ({ title, action, status, outcome })),
    recentMemories: state.memories.slice(-12).map(({ kind, title, content, source }) => ({ kind, title, content: content.slice(0, 420), source })),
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
  if (ports.proposeGoals) {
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
  if (!proposals.length) {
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
    .sort((a, b) => b.priority - a.priority || Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const selected = eligible[0] ?? null;
  if (!selected) {
    state = { ...state, cycleCount: state.cycleCount + 1, lastCycleAt: now, lastDecision: "idle" };
    return { state, outcome: "idle", goal: null, modelProposalError };
  }

  const inProgress: EntityGoal = { ...selected, status: "in-progress", updatedAt: now };
  state = { ...state, goals: state.goals.map((goal) => goal.id === inProgress.id ? inProgress : goal) };
  let completedGoal: EntityGoal;
  try {
    const execution = await ports.execute(inProgress);
    const memories = (execution.memories ?? []).map((memory) => ({
      ...memory, confidence: Math.max(0, Math.min(1, memory.confidence)),
    }));
    state = { ...state, memories: addUniqueMemories(state.memories, memories, now, makeId) };
    completedGoal = {
      ...inProgress, status: "completed", updatedAt: now, completedAt: now,
      outcome: cleanText(execution.summary, 360),
    };
    if (completedGoal.action === "search-public-web") state.lastResearchAt = now;
    if (completedGoal.action === "audit-platform") state.lastAuditFingerprint = observationFingerprint(observations);
    if (completedGoal.action === "check-local-model") state.lastModelCheckAt = now;
    if (completedGoal.action === "reflect-memory") state.lastReflectionAt = now;
  } catch (error) {
    completedGoal = {
      ...inProgress, status: "blocked", updatedAt: now, completedAt: null,
      outcome: cleanText(error instanceof Error ? error.message : "The action could not be completed.", 360),
    };
  }
  state = {
    ...state,
    goals: state.goals.map((goal) => goal.id === completedGoal.id ? completedGoal : goal),
    cycleCount: state.cycleCount + 1, lastCycleAt: now, lastDecision: "executed-goal",
    lastError: completedGoal.status === "blocked" ? completedGoal.outcome : null,
  };
  return { state, outcome: "executed", goal: completedGoal, modelProposalError };
}
