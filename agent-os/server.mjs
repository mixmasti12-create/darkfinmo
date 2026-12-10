import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createModelCentre } from "./model-centre.mjs";
import { createAgentRuntime } from "./runtime.mjs";
import { buildCommanderMissionReadiness, createTrustedToolExecutors } from "./tool-adapters.mjs";
import { BUILTIN_TOOL_SCHEMAS, validateToolInput } from "./tool-contracts.mjs";
import {
  hashFirstPartyExperienceObservation,
  normalizeFirstPartyExperienceObservation,
} from "./ux-first-party-observation.mjs";
import { createRoundTableEngine } from "./round-table.mjs";
import { createLearningEngine } from "./learning-engine.mjs";
import { createNodeAgentOSHandoffProjection } from "./handoff-projections.mjs";
import { createAgentPerformanceReporter } from "./performance-report.mjs";
import { listRiskPassedDataScoutCandidates, resolveRiskPassedDataScoutCandidate } from "./quant-source-binding.mjs";

function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });
  res.end(JSON.stringify(body));
}
const DEFAULT_AGENT_OS_ALLOWED_ORIGINS = Object.freeze([
  "https://darkfinmo-preview.onrender.com",
  "https://darkfinmo-production.onrender.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);
function resolveAllowedOrigins(options = {}) {
  if (Array.isArray(options.allowedOrigins)) return new Set(options.allowedOrigins.filter(value => typeof value === "string" && value.length <= 300));
  const configured = process.env.DARKFINMO_AGENT_OS_ALLOWED_ORIGINS;
  if (configured) return new Set(configured.split(",").map(value => value.trim()).filter(Boolean));
  return new Set(DEFAULT_AGENT_OS_ALLOWED_ORIGINS);
}
function applyCorsHeaders(res, origin) {
  if (!origin) return;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Access-Control-Max-Age", "600");
  res.setHeader("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");
}
function isLoopbackAddress(value) {
  return value === "::1" || value === "127.0.0.1" || value === "::ffff:127.0.0.1";
}
function isLoopbackHost(value) {
  try {
    const hostname = new URL("http://" + String(value ?? "")).hostname.toLowerCase();
    return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]" || hostname === "::1";
  } catch { return false; }
}
function safeTokenEqual(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  const a = Buffer.from(provided, "utf8"), b = Buffer.from(expected, "utf8");
  return a.length === b.length && a.length >= 32 && timingSafeEqual(a, b);
}
async function readBody(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 64_000) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
    parts.push(part);
  }
  if (size === 0) return {};
  let value;
  try { value = JSON.parse(Buffer.concat(parts).toString("utf8")); }
  catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    const error = new Error("Request body must be a JSON object.");
    error.statusCode = 400;
    throw error;
  }
  return value;
}
function authToken(req, token) {
  const value = req.headers.authorization ?? "";
  return typeof value === "string" && value.startsWith("Bearer ") && safeTokenEqual(value.slice(7), token);
}

export function createLocalAgentOsServer(options = {}) {
  const host = options.host ?? "127.0.0.1";
  if (host !== "127.0.0.1" && host !== "::1" && host !== "localhost") throw new Error("The Agent OS companion may bind only to loopback.");
  const token = options.token ?? process.env.DARKFINMO_AGENT_OS_TOKEN ?? randomBytes(32).toString("hex");
  if (typeof token !== "string" || token.length < 32) throw new Error("DARKFINMO_AGENT_OS_TOKEN must contain at least 32 characters.");
  const core = options.core ?? createAgentOS({
    dbPath: options.dbPath ?? process.env.DARKFINMO_AGENT_OS_DB_PATH ?? resolve(join(homedir(), ".darkfinmo", "agent-os.sqlite")),
    now: options.now,
  });
  const handoffProjection = createNodeAgentOSHandoffProjection({ core, now: options.now });
  // UX text is held only in process memory for a short review window. Only its hash is persisted.
  const ephemeralUxObservations = new Map();
  const ephemeralUxObservationTimers = new Map();
  const uxObservationTtlMs = 15 * 60 * 1000;
  const currentTimeMs = () => (options.now ? options.now() : new Date()).getTime();
  const deleteEphemeralUxObservation = taskId => {
    ephemeralUxObservations.delete(taskId);
    const timer = ephemeralUxObservationTimers.get(taskId);
    if (timer) clearTimeout(timer);
    ephemeralUxObservationTimers.delete(taskId);
  };
  const saveEphemeralUxObservation = (taskId, observation) => {
    deleteEphemeralUxObservation(taskId);
    ephemeralUxObservations.set(taskId, { observation, expiresAt: currentTimeMs() + uxObservationTtlMs });
    const timer = setTimeout(() => {
      ephemeralUxObservations.delete(taskId);
      ephemeralUxObservationTimers.delete(taskId);
    }, uxObservationTtlMs);
    timer.unref?.();
    ephemeralUxObservationTimers.set(taskId, timer);
  };
  const readEphemeralUxObservation = taskId => {
    const entry = ephemeralUxObservations.get(taskId);
    if (!entry || typeof entry.observation !== "string"
      || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= currentTimeMs()) {
      deleteEphemeralUxObservation(taskId);
      return null;
    }
    return entry.observation;
  };
  const pruneEphemeralUxObservations = () => {
    for (const taskId of ephemeralUxObservations.keys()) readEphemeralUxObservation(taskId);
  };
  const performanceReporter = createAgentPerformanceReporter({ core, now: options.now });
  const modelProvider = options.modelProvider ?? process.env.DARKFINMO_MODEL_PROVIDER ?? "ollama";
  const modelOrigin = options.modelOrigin ?? (
    modelProvider === "llama.cpp"
      ? options.llamaCppOrigin ?? process.env.DARKFINMO_LLAMA_CPP_ORIGIN
      : options.ollamaOrigin ?? process.env.DARKFINMO_OLLAMA_ORIGIN
  );
  const modelCentre = options.modelCentre ?? createModelCentre({
    core,
    provider: modelProvider,
    origin: modelOrigin,
    fetcher: options.modelFetch ?? options.llamaCppFetch ?? options.ollamaFetch,
    now: options.now,
    timeoutMs: options.modelTimeoutMs ?? options.ollamaTimeoutMs,
  });
  const trustedToolExecutors = options.toolExecutors ?? createTrustedToolExecutors({
    core,
    fetchImpl: options.financeFetch ?? globalThis.fetch,
    webSearch: options.webSearch,
    readTelemetry: options.readTelemetry,
    aggregateFeedback: options.aggregateFeedback,
    ephemeralUxObservations,
    now: options.now,
  });
  const agentRuntime = options.agentRuntime ?? createAgentRuntime({
    core,
    modelCentre,
    toolExecutors: trustedToolExecutors,
    maxSteps: options.maxAgentSteps,
    now: options.now,
  });
  const roundTableEngine = options.roundTableEngine ?? createRoundTableEngine({
    core, modelCentre, now: options.now,
  });
  const learningEngine = options.learningEngine ?? createLearningEngine({
    core, modelCentre, now: options.now,
  });
  const allowedOrigins = resolveAllowedOrigins(options);
  const tickMs = options.schedulerIntervalMs ?? 15_000;
  let scheduler = null;
  let workerTickInProgress = false;
  async function runWorkerTick(force = false) {
    if (workerTickInProgress) return { status: "busy", enabled: core.getWorkerControl().enabled, tasks: [] };
    const control = core.getWorkerControl();
    if (!force && !control.enabled) return { status: "disabled", enabled: false, tasks: [] };
    const now = options.now ? options.now() : new Date();
    if (!force && control.lastTickAt &&
        now.getTime() - new Date(control.lastTickAt).getTime() < control.intervalSeconds * 1000) {
      return { status: "waiting", enabled: true, nextEligibleAt: new Date(new Date(control.lastTickAt).getTime() + control.intervalSeconds * 1000).toISOString(), tasks: [] };
    }
    workerTickInProgress = true;
    try {
      let learningReview = null;
      if (!force) {
        try { learningReview = await learningEngine.runIfDue(); }
        catch (error) {
          learningReview = { status: "failed", error: String(error?.message ?? error).slice(0, 500) };
        }
      }
      const agents = core.listAgents();
      const taskResults = [];
      const blockedAgents = [];
      let cursor = control.nextAgentIndex % agents.length;
      let attempts = 0;
      for (let offset = 0; offset < agents.length && taskResults.length < control.maxTasksPerTick; offset += 1) {
        const agent = agents[(cursor + offset) % agents.length];
        attempts += 1;
        const result = await agentRuntime.runNext(agent.agentId);
        if (result.status === "idle") continue;
        if (result.status === "blocked") {
          blockedAgents.push({ agentId: agent.agentId, reasonCode: result.reasonCode ?? "blocked" });
          continue;
        }
        taskResults.push({
          agentId: agent.agentId, status: result.status,
          taskId: result.taskId ?? null, runId: result.runId ?? null,
          outputHash: result.outputHash ?? null, errorCode: result.errorCode ?? null,
          messageId: result.messageId ?? null,
        });
      }
      const nextAgentIndex = (cursor + Math.max(1, attempts)) % agents.length;
      const status = force ? "manual" : taskResults.length
        ? blockedAgents.length ? "partial" : "completed"
        : blockedAgents.length ? "partial" : "idle";
      core.recordWorkerTick({
        status, nextAgentIndex,
        summary: { attemptedAgents: attempts, completedOrAttemptedTasks: taskResults, blockedAgents, maximumTasks: control.maxTasksPerTick, intervalSeconds: control.intervalSeconds, learningReview: learningReview ? { status: learningReview.status, reviewId: learningReview.reviewId ?? learningReview.review?.reviewId ?? null, candidateCount: learningReview.candidateCount ?? learningReview.review?.candidateCount ?? 0 } : null },
      });
      return {
        status, enabled: control.enabled, manual: force,
        attemptedAgents: attempts, tasks: taskResults, blockedAgents,
        maxTasksPerTick: control.maxTasksPerTick, intervalSeconds: control.intervalSeconds,
        learningReview,
        recordedAt: (options.now ? options.now() : new Date()).toISOString(),
      };
    } finally {
      workerTickInProgress = false;
    }
  }
  const server = createServer(async (req, res) => {
    try {
      if (!isLoopbackAddress(req.socket.remoteAddress) || !isLoopbackHost(req.headers.host)) {
        send(res, 403, { error: "loopback_only", message: "Agent OS is available only through a local loopback connection." });
        return;
      }
      const origin = req.headers.origin;
      if (origin && !allowedOrigins.has(origin)) {
        send(res, 403, { error: "origin_not_allowed", message: "This website origin is not on the local Agent OS allowlist." });
        return;
      }
      if (origin) applyCorsHeaders(res, origin);
      if (req.method === "OPTIONS") {
        const requestedMethod = String(req.headers["access-control-request-method"] ?? "").toUpperCase();
        const requestedHeaders = String(req.headers["access-control-request-headers"] ?? "").toLowerCase()
          .split(",").map(value => value.trim()).filter(Boolean);
        if (!origin || !["GET", "POST"].includes(requestedMethod) ||
            requestedHeaders.some(header => !["authorization", "content-type"].includes(header))) {
          send(res, 403, { error: "preflight_not_allowed", message: "Only authenticated GET/POST JSON requests from an allowlisted website origin are permitted." });
          return;
        }
        res.writeHead(204, {
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Allow-Private-Network": "true",
          "Access-Control-Max-Age": "600",
          "Vary": "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
        });
        res.end();
        return;
      }
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const path = url.pathname;
      if (req.method === "GET" && path === "/health") {
        send(res, 200, {
          service: "darkfinmo-agent-os", status: "ok", mode: "local_only",
          authentication: "bearer_required_for_operations",
          scheduler: scheduler ? "running" : "stopped",
          storage: core.getSnapshot().storage,
        });
        return;
      }
      if (!authToken(req, token)) {
        send(res, 401, { error: "unauthorized", message: "A valid local Agent OS bearer token is required." });
        return;
      }
      if (req.method === "GET" && path === "/handoffs") {
        send(res, 200, handoffProjection.project({
          missionLimit: Number(url.searchParams.get("missionLimit") ?? 50),
          taskLimit: Number(url.searchParams.get("taskLimit") ?? 250),
          evidenceLimit: Number(url.searchParams.get("evidenceLimit") ?? 100),
          invocationLimit: Number(url.searchParams.get("invocationLimit") ?? 100),
          receiptLimit: Number(url.searchParams.get("receiptLimit") ?? 200),
        }));
        return;
      }
      const exactMissionHandoffMatch = path.match(/^\/missions\/([A-Za-z0-9_-]{1,180})\/handoff$/);
      if (req.method === "GET" && exactMissionHandoffMatch) {
        if (url.searchParams.size > 0) {
          send(res, 400, { error: "query_not_allowed", message: "The exact mission handoff endpoint does not accept query parameters." });
          return;
        }
        const missionId = exactMissionHandoffMatch[1];
        const sourceMission = core.getMission(missionId);
        if (!sourceMission) {
          send(res, 404, { error: "mission_not_found", message: "The requested Node Agent OS mission was not found." });
          return;
        }
        if (sourceMission.scope !== "finance_only"
          || sourceMission.targetRuntime !== "node-agent-os"
          || !sourceMission.sourceEntityTaskId
          || !sourceMission.sourceCoordinationMessageId
          || sourceMission.sourceDispatchReceiptId !== "dispatch_receipt_" + sourceMission.sourceCoordinationMessageId) {
          send(res, 409, { error: "mission_origin_not_reconcilable", message: "The mission does not contain a complete Node Agent OS Entity Core handoff origin." });
          return;
        }
        const projected = handoffProjection.project({
          missionId,
          missionLimit: 1,
          taskLimit: 250,
          evidenceLimit: 25,
          invocationLimit: 50,
          receiptLimit: 100,
          riskVetoLimit: 50,
          toolInvocationLimit: 12,
        });
        const latestDataScoutTask = sourceMission.tasks
          .filter(task => task.agentId === "data-scout" && task.taskType === "finance_research")
          .slice(-1)[0];
        const quantSourceCandidates = latestDataScoutTask
          ? listRiskPassedDataScoutCandidates(core, missionId, latestDataScoutTask.taskId)
            .map(candidate => ({ ...candidate, sourceTaskId: latestDataScoutTask.taskId }))
          : [];
        const missionEvidence = core.listEvidence(missionId, 200);
        const riskReviewTasks = sourceMission.tasks.filter(task => task.agentId === "risk-auditor");
        const toolInvocations = riskReviewTasks
          .flatMap(task => core.listToolInvocations({ taskId: task.taskId, limit: 500 }));
        const closeoutReadiness = buildCommanderMissionReadiness({
          ...sourceMission,
          staleEvidenceCount: missionEvidence.filter(item => item.freshness.status === "stale").length,
        }, {
          artifacts: core.listArtifacts(missionId),
          evidence: missionEvidence,
          verificationReceipts: core.listTaskVerificationReceipts({ missionId, limit: 200 }),
          toolInvocations,
          criticalVetoOpen: core.hasCriticalVeto(missionId),
        });
        const responseBody = {
          mission: {
            missionId: sourceMission.missionId,
            scope: sourceMission.scope,
            status: sourceMission.status,
            targetRuntime: sourceMission.targetRuntime,
            sourceEntityTaskId: sourceMission.sourceEntityTaskId,
            sourceCoordinationMessageId: sourceMission.sourceCoordinationMessageId,
            sourceDispatchReceiptId: sourceMission.sourceDispatchReceiptId,
            quantSourceCandidates,
            closeoutReadiness,
            tasks: sourceMission.tasks.map((task) => ({
              taskId: task.taskId,
              agentId: task.agentId,
              taskType: task.taskType,
              status: task.status,
              verificationStatus: task.verificationStatus,
              outputHash: task.outputHash ?? null,
              attempts: task.attempts,
              ...((task.agentId === "risk-auditor" && task.taskType === "risk_review"
                || task.agentId === "quant-strategist" && task.taskType === "quantitative_review")
                && typeof task.input?.targetTaskId === "string"
                ? { targetTaskId: task.input.targetTaskId } : {}),
              ...(task.agentId === "quant-strategist" && task.taskType === "quantitative_review"
                && /^claim_[a-f0-9]{20}$/.test(task.input?.sourceCandidate?.candidateId ?? "")
                ? { sourceCandidateId: task.input.sourceCandidate.candidateId } : {}),
              ...(task.agentId === "ux-intelligence" && task.taskType === "first_party_experience_review"
                && /^sha256:[a-f0-9]{64}$/.test(task.input?.observationHash ?? "")
                ? { observationHash: task.input.observationHash } : {}),
            })),
          },
          handoffProjection: projected,
        };
        if (Buffer.byteLength(JSON.stringify(responseBody), "utf8") > 60_000) {
          send(res, 413, { error: "mission_handoff_too_large", message: "The mission receipt projection exceeds the native read-only response limit; use a smaller mission or review it manually." });
          return;
        }
        send(res, 200, responseBody);
        return;
      }
      if (req.method === "GET" && path === "/performance") {
        const agentId = url.searchParams.get("agentId") ?? undefined;
        send(res, 200, performanceReporter.generate({ agentId }));
        return;
      }
      if (req.method === "GET" && path === "/agents") { send(res, 200, { agents: core.listAgents() }); return; }
      if (req.method === "POST" && path === "/agents/status") { send(res, 200, core.setAgentStatus(await readBody(req))); return; }
      if (req.method === "GET" && path === "/tools") {
        send(res, 200, { tools: agentRuntime.listTools(url.searchParams.get("agentId") ?? undefined) });
        return;
      }
      if (req.method === "GET" && path === "/tool-contracts") {
        const agentId = url.searchParams.get("agentId") ?? undefined;
        send(res, 200, {
          schemaVersion: 1,
          runtime: "node-agent-os",
          agentId: agentId ?? null,
          contracts: agentRuntime.listToolContracts(agentId),
        });
        return;
      }
      if (req.method === "POST" && path === "/tools") { send(res, 201, core.registerTool(await readBody(req))); return; }
      if (req.method === "POST" && path === "/tools/enabled") { send(res, 200, core.setToolEnabled(await readBody(req))); return; }
      if (req.method === "POST" && path === "/tools/bind") { send(res, 200, core.bindTool(await readBody(req))); return; }
      if (req.method === "GET" && path === "/skills/available") {
        const agentId = url.searchParams.get("agentId");
        if (!agentId) { send(res, 400, { error: "agent_id_required", message: "agentId is required to resolve executable skills." }); return; }
        send(res, 200, { agentId, skills: agentRuntime.availableSkills(agentId) });
        return;
      }
      if (req.method === "GET" && path === "/skills") {
        send(res, 200, { skills: core.listSkills(url.searchParams.get("agentId") ?? undefined) });
        return;
      }
      if (req.method === "POST" && path === "/skills") { send(res, 201, core.proposeSkill(await readBody(req))); return; }
      if (req.method === "POST" && path === "/skills/test") { send(res, 200, await agentRuntime.testSkill(await readBody(req))); return; }
      if (req.method === "POST" && path === "/skills/review") { send(res, 200, core.reviewSkill(await readBody(req))); return; }
      if (req.method === "GET" && path === "/models") { send(res, 200, { models: modelCentre.listModels() }); return; }
      if (req.method === "GET" && path === "/models/status") { send(res, 200, modelCentre.status()); return; }
      if (req.method === "POST" && path === "/models/inspect") { send(res, 200, await modelCentre.inspect()); return; }
      if (req.method === "GET" && path === "/models/assignments") { send(res, 200, { assignments: modelCentre.listAssignments() }); return; }
      if (req.method === "POST" && path === "/models/assign") { send(res, 200, modelCentre.assignModel(await readBody(req))); return; }
      if (req.method === "GET" && path === "/models/benchmarks") {
        send(res, 200, { benchmarks: modelCentre.listBenchmarks({ modelName: url.searchParams.get("modelName") ?? undefined, limit: Number(url.searchParams.get("limit") ?? 50) }) });
        return;
      }
      if (req.method === "GET" && path === "/models/invocations") {
        send(res, 200, { invocations: modelCentre.listInvocations({ agentId: url.searchParams.get("agentId") ?? undefined, limit: Number(url.searchParams.get("limit") ?? 100) }) });
        return;
      }
      if (req.method === "GET" && path === "/models/task-evidence") {
        const taskId = url.searchParams.get("taskId");
        if (!taskId) {
          send(res, 400, { error: "task_id_required", message: "taskId is required to inspect task-scoped model evidence." });
          return;
        }
        send(res, 200, modelCentre.listTaskEvidence({
          taskId,
          limit: Number(url.searchParams.get("limit") ?? 100),
          maxAgeDays: Number(url.searchParams.get("maxAgeDays") ?? 30),
        }));
        return;
      }
      if (req.method === "GET" && path === "/models/task-evidence-history") {
        const agentId = url.searchParams.get("agentId");
        const taskType = url.searchParams.get("taskType");
        if (!agentId || !taskType) {
          send(res, 400, { error: "task_profile_required", message: "agentId and taskType are required for Node Agent OS task-evidence history." });
          return;
        }
        send(res, 200, modelCentre.listTaskEvidenceCohort({
          agentId,
          taskType,
          complexity: url.searchParams.get("complexity") ?? "unclassified",
          providerId: url.searchParams.get("providerId") ?? "node-agent-os.local-model-centre",
          providerKind: url.searchParams.get("providerKind") ?? "local_ollama",
          maxAgeDays: Number(url.searchParams.get("maxAgeDays") ?? 30),
          taskLimit: Number(url.searchParams.get("taskLimit") ?? 50),
          requestedByAgentId: "commander",
        }));
        return;
      }
      if (req.method === "POST" && path === "/models/benchmark") { send(res, 200, await modelCentre.runBenchmark(await readBody(req))); return; }
      if (req.method === "POST" && path === "/models/task-benchmark") { send(res, 200, await modelCentre.runTaskBenchmark(await readBody(req))); return; }
      if (req.method === "POST" && path === "/models/recommend") { send(res, 200, modelCentre.recommendModels(await readBody(req))); return; }
      if (req.method === "POST" && path === "/models/recommend/v4") { send(res, 200, await modelCentre.recommendModelsV4(await readBody(req))); return; }
      if (req.method === "POST" && path === "/models/chat") { send(res, 200, await modelCentre.generate(await readBody(req))); return; }
      if (req.method === "GET" && path === "/round-table/status") {
        send(res, 200, {
          maxRounds: roundTableEngine.maxRounds,
          participants: roundTableEngine.participants,
          decisionScope: "staging_only",
          productionDeploymentEnabled: false,
        });
        return;
      }
      if (req.method === "POST" && path === "/round-table/debate") {
        const body = await readBody(req);
        send(res, 200, await roundTableEngine.run(body));
        return;
      }
      if (req.method === "GET" && path === "/round-table") {
        const missionId = url.searchParams.get("missionId");
        if (!missionId) { send(res, 400, { error: "mission_id_required", message: "missionId is required." }); return; }
        send(res, 200, { debates: roundTableEngine.list(missionId) });
        return;
      }
      if (req.method === "GET" && path === "/worker/status") {
        send(res, 200, {
          ...core.getWorkerControl(),
          process: "local_companion",
          processRunning: Boolean(scheduler),
          automaticExecution: core.getWorkerControl().enabled,
          scope: "finance_only",
        });
        return;
      }
      if (req.method === "POST" && path === "/worker/config") {
        const body = await readBody(req);
        send(res, 200, core.updateWorkerControl(body));
        return;
      }
      if (req.method === "POST" && path === "/worker/tick") {
        const result = await runWorkerTick(true);
        send(res, 200, result);
        return;
      }
      if (req.method === "GET" && path === "/learning/status") {
        send(res, 200, learningEngine.status());
        return;
      }
      if (req.method === "GET" && path === "/learning/reviews") {
        send(res, 200, { reviews: learningEngine.listReviews(Number(url.searchParams.get("limit") ?? 30)) });
        return;
      }
      if (req.method === "GET" && path === "/learning/rules") {
        send(res, 200, { rules: learningEngine.listRules({
          status: url.searchParams.get("status") ?? undefined,
          limit: Number(url.searchParams.get("limit") ?? 50),
        }) });
        return;
      }
      if (req.method === "POST" && path === "/learning/run") {
        const body = await readBody(req);
        send(res, 200, await learningEngine.runReview({
          force: true, requestedByAgentId: body.requestedByAgentId ?? "commander",
        }));
        return;
      }
      const doctrineAction = path.match(/^\/learning\/rules\/([A-Za-z0-9_-]+)\/(approve|reject)$/);
      if (req.method === "POST" && doctrineAction) {
        const ruleId = doctrineAction[1];
        const action = doctrineAction[2];
        await readBody(req);
        send(res, 200, action === "approve"
          ? core.approveDoctrineRule({ ruleId, approvedByAgentId: "commander" })
          : core.rejectDoctrineRule({ ruleId, rejectedByAgentId: "commander" }));
        return;
      }
      if (req.method === "GET" && path === "/commissioning/reports") {
        send(res, 200, { reports: core.listCommissioningReports(Number(url.searchParams.get("limit") ?? 10)) });
        return;
      }
      if (req.method === "POST" && path === "/commissioning/reports") {
        const body = await readBody(req);
        send(res, 201, core.recordCommissioningReport(body));
        return;
      }
      if (req.method === "GET" && path === "/runtime/status") {
        send(res, 200, {
          version: agentRuntime.version,
          maxSteps: agentRuntime.maxSteps,
          executionMode: "explicit_local_run",
          cloudFallbackEnabled: false,
          agents: core.listAgents().map(agent => ({
            agentId: agent.agentId, displayName: agent.displayName, status: agent.status,
            model: modelCentre.listAssignments().find(item => item.agentId === agent.agentId) ?? null,
            enabledTools: agentRuntime.availableTools(agent.agentId).map(tool => tool.toolId),
          })),
        });
        return;
      }
      if (req.method === "POST" && path === "/runtime/run-next") {
        const body = await readBody(req);
        send(res, 200, await agentRuntime.runNext(body.agentId));
        return;
      }
      const agentRunMatch = path.match(/^\/agents\/([A-Za-z0-9_-]+)\/run-next$/);
      if (req.method === "POST" && agentRunMatch) {
        send(res, 200, await agentRuntime.runNext(agentRunMatch[1]));
        return;
      }
      if (req.method === "GET" && path === "/runtime/tools") {
        const agentId = url.searchParams.get("agentId");
        if (!agentId) { send(res, 400, { error: "agent_id_required", message: "agentId is required." }); return; }
        send(res, 200, { tools: agentRuntime.availableTools(agentId) });
        return;
      }
      if (req.method === "GET" && path === "/snapshot") { send(res, 200, core.getSnapshot()); return; }
      if (req.method === "GET" && path === "/missions") { send(res, 200, { missions: core.listMissions(Number(url.searchParams.get("limit") ?? 50)) }); return; }
      const sourceMessageMissionMatch = path.match(/^\/missions\/by-source-message\/([A-Za-z0-9_-]{1,180})$/);
      if (req.method === "GET" && sourceMessageMissionMatch) {
        send(res, 200, { mission: core.getMissionBySourceCoordinationMessageId(sourceMessageMissionMatch[1]) });
        return;
      }
      if (req.method === "POST" && path === "/missions") { send(res, 201, core.createMission(await readBody(req))); return; }
      const handoffTaskMatch = path.match(/^\/missions\/([A-Za-z0-9_-]{1,180})\/handoff-tasks$/);
      if (req.method === "POST" && handoffTaskMatch) {
        const body = await readBody(req);
        const mission = core.getMission(handoffTaskMatch[1]);
        if (mission.scope !== "finance_only" || mission.targetRuntime !== "node-agent-os"
          || !mission.sourceEntityTaskId || !mission.sourceCoordinationMessageId
          || mission.sourceDispatchReceiptId !== "dispatch_receipt_" + mission.sourceCoordinationMessageId) {
          send(res, 409, { error: "mission_origin_not_reconcilable", message: "Only an exact Entity Core-origin Node finance mission accepts governed handoff tasks." });
          return;
        }
        const agentId = body.agentId;
        let taskType;
        let objective;
        let taskInput;
        let dispatchKey;
        let ephemeralUxObservation;
        if (agentId === "data-scout") {
          if (Object.keys(body).some(key => !["agentId", "query"].includes(key))) {
            send(res, 400, { error: "invalid_handoff_task_request", message: "Data Scout handoff accepts only agentId and a bounded search query." });
            return;
          }
          const query = typeof body.query === "string" ? body.query.trim() : "";
          if (!query || query.length > 240 || /[\u0000-\u001f\u007f]/.test(query)) {
            send(res, 400, { error: "invalid_handoff_task_query", message: "Data Scout query must contain 1–240 safe characters." });
            return;
          }
          taskType = "finance_research";
          objective = "Research permitted public finance sources and record timestamped leads for: " + query;
          if (objective.length > 500) objective = objective.slice(0, 500);
          dispatchKey = mission.sourceCoordinationMessageId + ":data-scout:finance_research";
          taskInput = { query, limit: 3, handoffDispatchKey: dispatchKey };
        } else if (agentId === "quant-strategist") {
          if (Object.keys(body).some(key => !["agentId", "targetTaskId", "calculation", "sourceCandidate"].includes(key))) {
            send(res, 400, { error: "invalid_handoff_task_request", message: "Quant Strategist accepts only the exact verified Data Scout target, one deterministic calculation envelope and an optional Risk-reviewed candidate reference." });
            return;
          }
          const targetTaskId = typeof body.targetTaskId === "string" ? body.targetTaskId.trim() : "";
          if (!/^[A-Za-z0-9_-]{1,180}$/.test(targetTaskId)) {
            send(res, 400, { error: "invalid_quant_target", message: "Quant Strategist requires one exact Data Scout task ID." });
            return;
          }
          const targetTask = mission.tasks.find(task => task.taskId === targetTaskId);
          if (!targetTask || targetTask.agentId !== "data-scout" || targetTask.taskType !== "finance_research") {
            send(res, 409, { error: "quant_source_not_supported", message: "Quant Strategist can use only a Data Scout finance-research task in this mission." });
            return;
          }
          if (targetTask.status !== "completed" || targetTask.verificationStatus !== "passed"
            || !/^sha256:[a-f0-9]{64}$/.test(targetTask.outputHash ?? "")) {
            send(res, 409, { error: "quant_source_not_verified", message: "Quant Strategist requires the exact Data Scout deliverable to pass separate Risk Auditor review first." });
            return;
          }
          const calculation = body.calculation;
          if (!calculation || typeof calculation !== "object" || Array.isArray(calculation)
            || Object.keys(calculation).some(key => !["toolId", "toolInput"].includes(key))
            || !["quant.decimal.calculate", "quant.scenario.create"].includes(calculation.toolId)
            || !calculation.toolInput || typeof calculation.toolInput !== "object" || Array.isArray(calculation.toolInput)) {
            send(res, 400, { error: "invalid_quant_calculation", message: "Supply one registered deterministic calculation tool and its JSON input." });
            return;
          }
          let approvedToolInput = calculation.toolInput;
          let sourceCandidateSelection = null;
          let resolvedSourceCandidate = null;
          if (Object.hasOwn(body, "sourceCandidate")) {
            const selection = body.sourceCandidate;
            if (!selection || typeof selection !== "object" || Array.isArray(selection)
              || Object.keys(selection).sort().join(",") !== "candidateId,sourceFactId"
              || typeof selection.candidateId !== "string" || typeof selection.sourceFactId !== "string"
              || calculation.toolId !== "quant.scenario.create") {
              send(res, 400, { error: "invalid_quant_source_candidate", message: "Source-bound Quant work requires one exact Risk-reviewed candidate and the deterministic scenario tool." });
              return;
            }
            const scenarioChanges = calculation.toolInput;
            if (!scenarioChanges || typeof scenarioChanges !== "object" || Array.isArray(scenarioChanges)
              || Object.keys(scenarioChanges).sort().join(",") !== "baseChangePercent,bullChangePercent,stressChangePercent") {
              send(res, 400, { error: "invalid_quant_scenario_changes", message: "A source-bound sensitivity accepts only bull, base and stress percentage changes; the base value is derived from the selected candidate." });
              return;
            }
            try {
              resolvedSourceCandidate = resolveRiskPassedDataScoutCandidate(core, mission.missionId, targetTaskId, selection);
              approvedToolInput = { baseValue: resolvedSourceCandidate.baseValue, ...scenarioChanges };
              validateToolInput(BUILTIN_TOOL_SCHEMAS[calculation.toolId], approvedToolInput);
            } catch (error) {
              send(res, 409, {
                error: error?.code ?? "invalid_quant_source_candidate",
                message: String(error?.message ?? "The selected source candidate could not be validated.").slice(0, 260),
              });
              return;
            }
            sourceCandidateSelection = {
              candidateId: resolvedSourceCandidate.candidateId,
              sourceFactId: resolvedSourceCandidate.sourceFactId,
            };
          } else {
            try {
              validateToolInput(BUILTIN_TOOL_SCHEMAS[calculation.toolId], approvedToolInput);
            } catch {
              send(res, 400, { error: "invalid_quant_calculation", message: "The deterministic calculation input failed its registered schema." });
              return;
            }
          }
          taskType = "quantitative_review";
          const operation = calculation.toolId === "quant.scenario.create"
            ? "source-bound hypothetical sensitivity" : (approvedToolInput.operation ?? "deterministic calculation");
          objective = sourceCandidateSelection
            ? "Run an owner-approved hypothetical sensitivity using the exact numeric value from a Risk-reviewed but still unverified Data Scout claim candidate. Preserve its source lineage; do not treat the claim as fact or the scenarios as forecasts."
            : "Run the owner-specified deterministic " + operation
              + " calculation using the exact inputs, linked to the Risk-verified Data Scout task.";
          dispatchKey = mission.sourceCoordinationMessageId + ":quant-strategist:quantitative_review:" + targetTaskId
            + (sourceCandidateSelection ? ":candidate:" + sourceCandidateSelection.candidateId : "");
          taskInput = {
            targetTaskId,
            ...(sourceCandidateSelection ? { sourceCandidate: sourceCandidateSelection } : {}),
            calculation: { toolId: calculation.toolId, toolInput: approvedToolInput },
            handoffDispatchKey: dispatchKey,
          };
        } else if (agentId === "ux-intelligence") {
          if (body.taskType === "news_research") {
            if (Object.keys(body).some(key => !["agentId", "taskType", "query"].includes(key))) {
              send(res, 400, { error: "invalid_ux_news_handoff_request", message: "UX Intelligence news research accepts only a task type and one bounded owner-approved finance query." });
              return;
            }
            const query = typeof body.query === "string" ? body.query.trim() : "";
            if (!query || query.length > 240 || /[\u0000-\u001f\u007f]/.test(query)) {
              send(res, 400, { error: "invalid_ux_news_query", message: "UX finance-news query must contain 1–240 safe characters." });
              return;
            }
            const queryHash = createHash("sha256").update(query, "utf8").digest("hex").slice(0, 16);
            taskType = "news_research";
            objective = "Coordinate Data Scout research and independent Risk review for this finance-news query: " + query;
            if (objective.length > 500) objective = objective.slice(0, 500);
            dispatchKey = mission.sourceCoordinationMessageId + ":ux-intelligence:news_research:" + queryHash;
            taskInput = { query, handoffDispatchKey: dispatchKey };
          } else {
            if (Object.keys(body).some(key => !["agentId", "observation"].includes(key))) {
              send(res, 400, { error: "invalid_ux_handoff_request", message: "UX Intelligence accepts only one owner-supplied observation through this native handoff." });
              return;
            }
            let observationHash;
            try {
              ephemeralUxObservation = normalizeFirstPartyExperienceObservation(body.observation);
              observationHash = hashFirstPartyExperienceObservation(ephemeralUxObservation);
            } catch (error) {
              send(res, 400, { error: "invalid_ux_observation", message: String(error?.message ?? error).slice(0, 240) });
              return;
            }
            taskType = "first_party_experience_review";
            objective = "Create a deterministic six-dimension coverage index from one owner-supplied first-party UX observation. Do not inspect live pages, telemetry, customer accounts or external systems.";
            dispatchKey = mission.sourceCoordinationMessageId + ":ux-intelligence:first_party_experience_review:" + observationHash.slice(-16);
            taskInput = { observationHash, handoffDispatchKey: dispatchKey };
          }
        } else if (agentId === "risk-auditor") {
          if (Object.keys(body).some(key => !["agentId", "targetTaskId"].includes(key))) {
            send(res, 400, { error: "invalid_handoff_task_request", message: "Risk Auditor handoff accepts only agentId and the exact targetTaskId." });
            return;
          }
          const targetTaskId = typeof body.targetTaskId === "string" ? body.targetTaskId.trim() : "";
          if (!/^[A-Za-z0-9_-]{1,180}$/.test(targetTaskId)) {
            send(res, 400, { error: "invalid_risk_target", message: "Risk Auditor requires one exact target task ID." });
            return;
          }
          const targetTask = mission.tasks.find(task => task.taskId === targetTaskId);
          const supportedTarget = targetTask
            && ((targetTask.agentId === "data-scout" && targetTask.taskType === "finance_research")
              || (targetTask.agentId === "quant-strategist" && targetTask.taskType === "quantitative_review")
              || (targetTask.agentId === "ux-intelligence"
                && ["first_party_experience_review", "news_research"].includes(targetTask.taskType)));
          if (!supportedTarget) {
            send(res, 409, { error: "risk_target_not_supported", message: "Risk Auditor can review only an exact Data Scout, Quant Strategist or UX Intelligence deliverable in this handoff." });
            return;
          }
          taskType = "risk_review";
          objective = "Independently verify the completed " + targetTask.agentId
            + " deliverable, exact run, artifact, calculation lineage and role-specific integrity checks.";
          dispatchKey = mission.sourceCoordinationMessageId + ":risk-auditor:risk_review:" + targetTaskId;
          taskInput = { targetTaskId, handoffDispatchKey: dispatchKey };
        } else {
          send(res, 400, { error: "specialist_target_not_supported", message: "This Node handoff slice supports Data Scout, Quant Strategist, UX Intelligence and separate Risk Auditor review tasks only." });
          return;
        }
        const existing = mission.tasks.find(task => task.input?.handoffDispatchKey === dispatchKey);
        if (existing) {
          if (existing.agentId !== agentId || existing.taskType !== taskType
            || existing.objective !== objective || JSON.stringify(existing.input) !== JSON.stringify(taskInput)) {
            send(res, 409, { error: "handoff_task_conflict", message: "This source handoff already owns a different task with the same dispatch key." });
            return;
          }
          if (agentId === "ux-intelligence" && taskType === "first_party_experience_review" && existing.status !== "completed") {
            pruneEphemeralUxObservations();
            if (!ephemeralUxObservations.has(existing.taskId) && ephemeralUxObservations.size >= 8) {
              send(res, 429, { error: "ux_observation_memory_full", message: "The local companion has reached its eight-observation in-memory limit. Complete or recover existing reviews before adding another." });
              return;
            }
            saveEphemeralUxObservation(existing.taskId, ephemeralUxObservation);
          }
          send(res, 200, {
            reused: true,
            task: {
              taskId: existing.taskId, missionId: existing.missionId, agentId: existing.agentId,
              taskType: existing.taskType, status: existing.status, verificationStatus: existing.verificationStatus,
              outputHash: existing.outputHash ?? null, attempts: existing.attempts,
            },
          });
          return;
        }
        if (agentId === "risk-auditor") {
          const targetTask = mission.tasks.find(task => task.taskId === taskInput.targetTaskId);
          if (targetTask.status !== "completed" || targetTask.verificationStatus !== "pending"
            || !/^sha256:[a-f0-9]{64}$/.test(targetTask.outputHash ?? "")) {
            send(res, 409, { error: "risk_target_not_reviewable", message: "Risk Auditor review requires the exact completed specialist task to have a pending verification state and output hash." });
            return;
          }
        } else if (agentId === "data-scout"
          && mission.tasks.some(task => task.agentId === "data-scout" && task.taskType === "finance_research")) {
          send(res, 409, { error: "data_scout_task_already_exists", message: "This Node mission already has a Data Scout research task; recover that exact task instead of creating another." });
          return;
        }
        if (agentId === "ux-intelligence" && taskType === "first_party_experience_review") {
          pruneEphemeralUxObservations();
          if (ephemeralUxObservations.size >= 8) {
            send(res, 429, { error: "ux_observation_memory_full", message: "The local companion has reached its eight-observation in-memory limit. Complete or recover existing reviews before adding another." });
            return;
          }
        }
        const task = core.enqueueTask({
          missionId: mission.missionId, agentId, requestedByAgentId: "commander",
          taskType, objective, input: taskInput,
        });
        if (agentId === "ux-intelligence" && taskType === "first_party_experience_review") saveEphemeralUxObservation(task.taskId, ephemeralUxObservation);
        send(res, 201, {
          reused: false,
          task: {
            taskId: task.taskId, missionId: task.missionId, agentId: task.agentId,
            taskType: task.taskType, status: task.status, verificationStatus: task.verificationStatus,
            outputHash: task.outputHash ?? null, attempts: task.attempts,
          },
        });
        return;
      }
      const exactTaskRunMatch = path.match(/^\/tasks\/([A-Za-z0-9_-]{1,180})\/run$/);
      if (req.method === "POST" && exactTaskRunMatch) {
        const body = await readBody(req);
        if (Object.keys(body).some(key => key !== "agentId")
          || typeof body.agentId !== "string" || !["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(body.agentId)) {
          send(res, 400, { error: "invalid_exact_task_run", message: "Exact Node handoff execution requires one approved specialist agent ID." });
          return;
        }
        const requestedTaskId = exactTaskRunMatch[1];
        const requestedTask = core.getTask(requestedTaskId);
        if (!requestedTask) {
          send(res, 404, { error: "task_not_found", message: "The exact Node Agent OS task was not found." });
          return;
        }
        const sourceMission = core.getMission(requestedTask.missionId);
        const sourceMessageId = sourceMission.sourceCoordinationMessageId;
        const targetTaskId = String(requestedTask.input?.targetTaskId ?? "");
        const quantCandidateId = typeof requestedTask.input?.sourceCandidate?.candidateId === "string"
          ? requestedTask.input.sourceCandidate.candidateId : "";
        const expectedDispatchKey = body.agentId === "data-scout"
          ? sourceMessageId + ":data-scout:finance_research"
          : body.agentId === "quant-strategist"
            ? sourceMessageId + ":quant-strategist:quantitative_review:" + targetTaskId
              + (quantCandidateId ? ":candidate:" + quantCandidateId : "")
            : body.agentId === "ux-intelligence"
              ? requestedTask.taskType === "news_research"
                ? sourceMessageId + ":ux-intelligence:news_research:"
                  + createHash("sha256").update(String(requestedTask.input?.query ?? ""), "utf8").digest("hex").slice(0, 16)
                : sourceMessageId + ":ux-intelligence:first_party_experience_review:" + String(requestedTask.input?.observationHash ?? "").slice(-16)
              : sourceMessageId + ":risk-auditor:risk_review:" + targetTaskId;
        const quantSourceReady = body.agentId === "quant-strategist"
          && sourceMission.tasks.some(task => task.taskId === targetTaskId
            && task.agentId === "data-scout" && task.taskType === "finance_research"
            && task.status === "completed" && task.verificationStatus === "passed"
            && /^sha256:[a-f0-9]{64}$/.test(task.outputHash ?? ""));
        const expectedInputKeys = body.agentId === "data-scout"
          ? ["handoffDispatchKey", "limit", "query"]
          : body.agentId === "quant-strategist"
            ? (quantCandidateId
              ? ["calculation", "handoffDispatchKey", "sourceCandidate", "targetTaskId"]
              : ["calculation", "handoffDispatchKey", "targetTaskId"])
            : body.agentId === "ux-intelligence"
              ? requestedTask.taskType === "news_research"
                ? ["handoffDispatchKey", "query"]
                : ["handoffDispatchKey", "observationHash"]
              : ["handoffDispatchKey", "targetTaskId"];
        const actualInputKeys = Object.keys(requestedTask.input ?? {}).sort();
        const inputShapeValid = actualInputKeys.length === expectedInputKeys.length
          && expectedInputKeys.every((key, index) => key === actualInputKeys[index]);
        let quantCalculationValid = false;
        let quantSourceCandidateReady = !quantCandidateId;
        if (body.agentId === "quant-strategist") {
          const calculation = requestedTask.input?.calculation;
          if (calculation && Object.keys(calculation).sort().join(",") === "toolId,toolInput"
            && ["quant.decimal.calculate", "quant.scenario.create"].includes(calculation.toolId)
            && calculation.toolInput && typeof calculation.toolInput === "object" && !Array.isArray(calculation.toolInput)) {
            try {
              validateToolInput(BUILTIN_TOOL_SCHEMAS[calculation.toolId], calculation.toolInput);
              quantCalculationValid = true;
            } catch { quantCalculationValid = false; }
          }
          if (quantCandidateId) {
            try {
              const resolved = resolveRiskPassedDataScoutCandidate(
                core, requestedTask.missionId, targetTaskId, requestedTask.input?.sourceCandidate,
              );
              quantSourceCandidateReady = calculation?.toolId === "quant.scenario.create"
                && calculation.toolInput?.baseValue === resolved.baseValue;
            } catch { quantSourceCandidateReady = false; }
          }
        }
        const uxObservationReady = body.agentId === "ux-intelligence"
          && requestedTask.agentId === "ux-intelligence"
          && requestedTask.taskType === "first_party_experience_review"
          && /^sha256:[a-f0-9]{64}$/.test(requestedTask.input?.observationHash ?? "");
        const uxNewsResearchReady = body.agentId === "ux-intelligence"
          && requestedTask.agentId === "ux-intelligence"
          && requestedTask.taskType === "news_research"
          && typeof requestedTask.input?.query === "string"
          && requestedTask.input.query.trim().length > 0
          && requestedTask.input.query.length <= 240
          && !/[\u0000-\u001f\u007f]/.test(requestedTask.input.query);
        const riskTargetReady = body.agentId === "risk-auditor"
          && /^[A-Za-z0-9_-]{1,180}$/.test(targetTaskId)
          && sourceMission.tasks.some(task => task.taskId === targetTaskId
            && ((task.agentId === "data-scout" && task.taskType === "finance_research")
              || (task.agentId === "quant-strategist" && task.taskType === "quantitative_review")
              || (task.agentId === "ux-intelligence"
                && ["first_party_experience_review", "news_research"].includes(task.taskType)))
            && task.status === "completed" && task.verificationStatus === "pending"
            && /^sha256:[a-f0-9]{64}$/.test(task.outputHash ?? ""));
        const exactHandoffTask = sourceMission.scope === "finance_only"
          && sourceMission.targetRuntime === "node-agent-os"
          && sourceMission.sourceEntityTaskId
          && sourceMessageId
          && sourceMission.sourceDispatchReceiptId === "dispatch_receipt_" + sourceMessageId
          && requestedTask.requestedByAgentId === "commander"
          && inputShapeValid
          && requestedTask.input?.handoffDispatchKey === expectedDispatchKey
          && (body.agentId === "data-scout"
            ? requestedTask.agentId === "data-scout" && requestedTask.taskType === "finance_research"
              && typeof requestedTask.input?.query === "string" && requestedTask.input.query.trim().length > 0
            : body.agentId === "quant-strategist"
              ? requestedTask.agentId === "quant-strategist" && requestedTask.taskType === "quantitative_review"
                && quantSourceReady && quantCalculationValid && quantSourceCandidateReady
              : body.agentId === "ux-intelligence"
                ? (uxObservationReady || uxNewsResearchReady)
                : requestedTask.agentId === "risk-auditor" && requestedTask.taskType === "risk_review"
                  && riskTargetReady);
        if (!exactHandoffTask) {
          send(res, 409, { error: "task_not_owner_approved_handoff_work", message: "Exact task execution is limited to valid, source-linked Node handoff tasks." });
          return;
        }
        if (body.agentId === "ux-intelligence" && requestedTask.taskType === "first_party_experience_review") {
          const rawObservation = readEphemeralUxObservation(requestedTaskId);
          if (typeof rawObservation !== "string"
            || hashFirstPartyExperienceObservation(rawObservation) !== requestedTask.input?.observationHash) {
            send(res, 409, { error: "ux_observation_expired", message: "The observation is not available in process memory. Resubmit it through native owner approval to resume this exact task." });
            return;
          }
        }
        if (typeof agentRuntime.runTask !== "function") {
          send(res, 503, { error: "exact_task_run_unavailable", message: "The Node Agent Runtime does not expose exact-task execution." });
          return;
        }
        const result = await agentRuntime.runTask(body.agentId, requestedTaskId);
        if (body.agentId === "ux-intelligence" && result.status === "completed") {
          deleteEphemeralUxObservation(requestedTaskId);
        }
        send(res, 200, {
          status: result.status,
          agentId: body.agentId,
          taskId: result.taskId ?? exactTaskRunMatch[1],
          runId: result.runId ?? null,
          outputHash: result.outputHash ?? null,
          errorCode: result.errorCode ?? result.reasonCode ?? null,
          verificationStatus: result.verificationStatus ?? null,
          steps: Array.isArray(result.steps) ? result.steps.map(step => ({
            stepNumber: step.stepNumber, toolId: step.toolId, status: step.status,
          })) : [],
        });
        return;
      }
      const missionTaskMatch = path.match(/^\/missions\/([A-Za-z0-9_-]+)\/tasks$/);
      if (req.method === "POST" && missionTaskMatch) {
        const body = await readBody(req);
        send(res, 201, core.enqueueTask({ ...body, missionId: missionTaskMatch[1] }));
        return;
      }
      const childTaskMatch = path.match(/^\/tasks\/([A-Za-z0-9_-]+)\/children$/);
      if (req.method === "GET" && childTaskMatch) {
        const agentId = url.searchParams.get("agentId");
        if (!agentId) { send(res, 400, { error: "agent_id_required", message: "agentId is required." }); return; }
        send(res, 200, { parentTaskId: childTaskMatch[1], children: core.listChildTasks(childTaskMatch[1], agentId) });
        return;
      }
      if (req.method === "POST" && path === "/tasks/claim") { const body = await readBody(req); send(res, 200, { task: core.claimNextTask(body.agentId) }); return; }
      const taskCheckpointMatch = path.match(/^\/tasks\/([A-Za-z0-9_-]+)\/checkpoints$/);
      if (req.method === "POST" && taskCheckpointMatch) {
        const body = await readBody(req);
        send(res, 201, core.saveCheckpoint({ ...body, taskId: taskCheckpointMatch[1] }));
        return;
      }
      if (req.method === "GET" && path === "/checkpoints") {
        send(res, 200, { checkpoints: core.listCheckpoints({ taskId: url.searchParams.get("taskId") ?? undefined, agentId: url.searchParams.get("agentId") ?? undefined, limit: Number(url.searchParams.get("limit") ?? 50) }) });
        return;
      }
      if (req.method === "GET" && path === "/runs") {
        send(res, 200, { runs: core.listRuns({ taskId: url.searchParams.get("taskId") ?? undefined, agentId: url.searchParams.get("agentId") ?? undefined, limit: Number(url.searchParams.get("limit") ?? 100) }) });
        return;
      }
      const taskActionMatch = path.match(/^\/tasks\/([A-Za-z0-9_-]+)\/(complete|fail|verify)$/);
      if (req.method === "POST" && taskActionMatch) {
        const body = await readBody(req);
        const taskId = taskActionMatch[1], action = taskActionMatch[2];
        if (action === "complete") { send(res, 200, core.completeTask({ ...body, taskId })); return; }
        if (action === "fail") { send(res, 200, core.failTask({ ...body, taskId })); return; }
        send(res, 200, core.verifyTask({ ...body, taskId }));
        return;
      }
      if (req.method === "GET" && path === "/evidence/claim-dispositions") {
        const missionId = url.searchParams.get("missionId");
        if (!missionId) {
          send(res, 400, { error: "mission_id_required", message: "missionId is required to inspect claim-level owner review history." });
          return;
        }
        send(res, 200, {
          dispositions: core.listEvidenceClaimDispositions({
            missionId,
            sourceTaskId: url.searchParams.get("sourceTaskId") ?? undefined,
            candidateId: url.searchParams.get("candidateId") ?? undefined,
            limit: Number(url.searchParams.get("limit") ?? 200),
          }),
          interpretation: "Human review dispositions are append-only owner records; they do not change claimTruthStatus or approve a quantitative recommendation.",
        });
        return;
      }
      if (req.method === "POST" && path === "/evidence/claim-dispositions") {
        send(res, 201, core.recordEvidenceClaimDisposition(await readBody(req)));
        return;
      }
      if (req.method === "GET" && path === "/evidence") { send(res, 200, { evidence: core.listEvidence(url.searchParams.get("missionId") ?? null, Number(url.searchParams.get("limit") ?? 100)) }); return; }
      if (req.method === "GET" && path === "/calculations") {
        send(res, 200, { calculations: core.listQuantCalculations(url.searchParams.get("missionId") ?? undefined, Number(url.searchParams.get("limit") ?? 100)) });
        return;
      }
      if (req.method === "POST" && path === "/evidence") { send(res, 201, core.recordEvidence(await readBody(req))); return; }
      if (req.method === "GET" && path === "/messages") {
        const agentId = url.searchParams.get("agentId");
        if (!agentId) { send(res, 400, { error: "agent_id_required", message: "agentId is required." }); return; }
        send(res, 200, { messages: core.listMessages(agentId, Number(url.searchParams.get("limit") ?? 50)) });
        return;
      }
      if (req.method === "POST" && path === "/messages") { send(res, 201, core.sendMessage(await readBody(req))); return; }
      if (req.method === "POST" && path === "/messages/status") { send(res, 200, core.updateMessageStatus(await readBody(req))); return; }
      if (req.method === "GET" && path === "/memory") {
        const agentId = url.searchParams.get("agentId");
        if (!agentId) { send(res, 400, { error: "agent_id_required", message: "agentId is required." }); return; }
        send(res, 200, { items: core.listMemory(agentId, Number(url.searchParams.get("limit") ?? 50)) });
        return;
      }
      if (req.method === "POST" && path === "/memory") { send(res, 201, core.recordMemory(await readBody(req))); return; }
      if (req.method === "GET" && path === "/schedules") { send(res, 200, { schedules: core.listSchedules() }); return; }
      if (req.method === "POST" && path === "/schedules") { send(res, 201, core.createSchedule(await readBody(req))); return; }
      if (req.method === "POST" && path === "/schedules/tick") { send(res, 200, { created: core.runDueSchedules() }); return; }
      if (req.method === "GET" && path === "/trace") {
        send(res, 200, { trace: core.listTrace({ missionId: url.searchParams.get("missionId") ?? undefined, limit: Number(url.searchParams.get("limit") ?? 100) }) });
        return;
      }
      if (req.method === "GET" && path === "/artifacts") {
        const missionId = url.searchParams.get("missionId");
        if (!missionId) { send(res, 400, { error: "mission_id_required", message: "missionId is required." }); return; }
        send(res, 200, { artifacts: core.listArtifacts(missionId) });
        return;
      }
      send(res, 404, { error: "not_found", message: "Unknown Agent OS route." });
    } catch (error) {
      const statusCode = Number(error?.statusCode) || 500;
      send(res, statusCode, { error: error?.code ?? "agent_os_error", message: statusCode >= 500 ? "Agent OS request could not be completed." : String(error.message).slice(0, 500) });
    }
  });
  function start(port = Number(process.env.DARKFINMO_AGENT_OS_PORT ?? 4317)) {
    return new Promise((resolveStart, rejectStart) => {
      server.once("error", rejectStart);
      server.listen(port, host, () => {
        server.removeListener("error", rejectStart);
        scheduler = setInterval(() => {
          try { core.runDueSchedules(); }
          catch (error) { process.stderr.write("Agent OS scheduler tick failed: " + String(error?.message ?? error).slice(0, 300) + "\n"); }
          void runWorkerTick(false).catch(error => {
            process.stderr.write("Agent OS local worker tick failed: " + String(error?.message ?? error).slice(0, 300) + "\n");
          });
        }, tickMs);
        scheduler.unref?.();
        resolveStart({ host, port: server.address()?.port, token });
      });
    });
  }
  async function close() {
    if (scheduler) clearInterval(scheduler);
    for (const taskId of ephemeralUxObservations.keys()) deleteEphemeralUxObservation(taskId);
    if (server.listening) await new Promise(resolveClose => server.close(resolveClose));
    if (!options.core) core.close();
  }
  return { server, core, modelCentre, agentRuntime, roundTableEngine, learningEngine, trustedToolExecutors, runWorkerTick, token, start, close };
}

const invokedPath = process.argv[1] ? new URL(import.meta.url).pathname === process.argv[1] : false;
if (invokedPath) {
  const companion = createLocalAgentOsServer();
  const port = Number(process.env.DARKFINMO_AGENT_OS_PORT ?? 4317);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    process.stderr.write("DARKFINMO_AGENT_OS_PORT must be an integer between 1 and 65535.\n");
    process.exitCode = 1;
  } else {
    companion.start(port).then(({ host: bindHost, port: actualPort, token }) => {
      process.stdout.write("DarkFinMo Agent OS listening on http://" + bindHost + ":" + actualPort + "\n");
      process.stdout.write("LOCAL BEARER TOKEN (keep private): " + token + "\n");
      process.stdout.write("SQLite WAL file: " + companion.core.dbPath + "\n");
      process.stdout.write("Local Model Centre and five-role Agent Runtime are ready. Queue a finance-only task, assign each agent an installed on-device model, then call POST /runtime/run-next. No cloud fallback or automatic downloads are enabled.\n");
    }).catch(error => {
      process.stderr.write("Could not start local Agent OS: " + String(error?.message ?? error) + "\n");
      process.exitCode = 1;
      companion.close();
    });
  }
}
