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
export interface EntityState {
  schemaVersion: typeof ENTITY_SCHEMA_VERSION;
  entityId: "darkfinmo-autonomous-entity";
  status: EntityStatus;
  cycleCount: number;
  goals: EntityGoal[];
  memories: EntityMemoryItem[];
  hypotheses?: EntityHypothesis[];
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

export function validateEntityHypothesisProposals(
  values: unknown,
  evidenceMemories: readonly EntityMemoryItem[],
): EntityHypothesisProposal[] {
  if (!Array.isArray(values)) return [];
  const evidenceIds = new Set(evidenceMemories.map((memory) => memory.id));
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
    const fingerprint = proposal.statement.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const index = result.findIndex((item) =>
      item.statement.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === fingerprint);
    if (index < 0) {
      result.push({
        ...proposal,
        supportingMemoryIds: [...new Set(proposal.supportingMemoryIds)].slice(0, 12),
        contradictingMemoryIds: [...new Set(proposal.contradictingMemoryIds)].slice(0, 12),
        id: makeId("hypothesis"),
        status: proposal.contradictingMemoryIds.length ? "contested" : "needs-corroboration",
        createdAt: now,
        updatedAt: now,
      });
      continue;
    }
    const prior = result[index];
    const supportingMemoryIds = [...new Set([...prior.supportingMemoryIds, ...proposal.supportingMemoryIds])].slice(0, 12);
    const contradictingMemoryIds = [...new Set([...prior.contradictingMemoryIds, ...proposal.contradictingMemoryIds])].slice(0, 12);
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

export function createInitialEntityState(): EntityState {
  return {
    schemaVersion: ENTITY_SCHEMA_VERSION,
    entityId: "darkfinmo-autonomous-entity",
    status: "paused",
    cycleCount: 0,
    goals: [],
    memories: [],
    hypotheses: [],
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
    recentMemories: state.memories.slice(-12).map(({ id, kind, title, content, source, sourceUrl, confidence, verification }) => ({
      id, kind, title, content: content.slice(0, 650), source, sourceUrl, confidence, verification,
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
    let executionSummary = cleanText(execution.summary, 280);
    if (inProgress.action === "reflect-memory" && ports.proposeHypotheses) {
      try {
        const rawHypotheses = await ports.proposeHypotheses(buildContext(state, observations, now));
        const validHypotheses = validateEntityHypothesisProposals(rawHypotheses, state.memories);
        const priorCount = (state.hypotheses ?? []).length;
        const merged = mergeEntityHypotheses(state.hypotheses ?? [], validHypotheses, now, makeId);
        state = { ...state, hypotheses: merged };
        const changedCount = Math.max(0, merged.length - priorCount);
        if (validHypotheses.length) {
          executionSummary += " The local model proposed " + validHypotheses.length + " provisional hypothesis item(s); "
            + changedCount + " new item(s) added. All remain unverified.";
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
