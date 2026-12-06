import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REQUIRED_AGENTS = Object.freeze([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);
const SPECIALIST_AGENTS = Object.freeze(REQUIRED_AGENTS.filter(id => id !== "commander" && id !== "evolution-agent"));
const MAX_SAVED_REPORT_BYTES = 27_000;

function rows(value) {
  return Array.isArray(value) ? value : [];
}
function timestamp(value) {
  const date = new Date(value ?? 0);
  return Number.isFinite(date.getTime()) ? date.getTime() : 0;
}
function hashJson(value) {
  return "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function sourceHost(value) {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" ? url.hostname.toLowerCase() : "non-url-source";
  } catch {
    return "non-url-source";
  }
}
function safeTask(task, runs) {
  const taskRuns = rows(runs).filter(run => run.taskId === task.taskId);
  return {
    taskId: task.taskId,
    agentId: task.agentId,
    taskType: task.taskType,
    status: task.status,
    verificationStatus: task.verificationStatus,
    attempts: task.attempts,
    outputHash: task.outputHash ?? null,
    createdAt: task.createdAt,
    completedAt: task.completedAt ?? null,
    runIds: taskRuns.map(run => run.runId),
  };
}

export function validateLoopbackOrigin(input = "http://127.0.0.1:4317") {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Agent OS URL must be a valid local HTTP origin.");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (url.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "::1"].includes(hostname) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Commissioning reports may connect only to a plain-HTTP loopback Agent OS companion.");
  }
  return url.origin;
}

export function buildCommissioningReport(data = {}) {
  const generatedAt = data.generatedAt ?? new Date().toISOString();
  const modelStatus = data.modelStatus ?? {};
  const assignments = rows(data.assignments);
  const models = rows(data.models);
  const benchmarks = rows(data.benchmarks);
  const invocations = rows(data.invocations);
  const missions = rows(data.missions);
  const mission = data.mission ?? null;
  const tasks = rows(mission?.tasks);
  const runs = rows(data.runs);
  const evidence = rows(data.evidence);
  const calculations = rows(data.calculations);
  const debates = rows(data.debates);
  const reviews = rows(data.learningReviews);
  const rules = rows(data.doctrineRules);
  const worker = data.worker ?? {};

  const connected = modelStatus.connected === true;
  const installedModels = models.filter(model => model.installed !== false);
  const assignmentByAgent = new Map(assignments.map(item => [item.agentId, item]));
  const assignmentsReady = REQUIRED_AGENTS.every(id => {
    const item = assignmentByAgent.get(id);
    return Boolean(item?.modelName && item.modelAvailable === true);
  });
  const installedModelNames = new Set(installedModels.map(item => item.modelName));
  const assignmentsReferenceInstalledModels = REQUIRED_AGENTS.every(id => {
    const item = assignmentByAgent.get(id);
    return Boolean(item?.modelName && installedModelNames.has(item.modelName));
  });
  const selectedTasks = Object.fromEntries(SPECIALIST_AGENTS.map(agentId => {
    const candidates = tasks.filter(task => task.agentId === agentId)
      .sort((a, b) => timestamp(a.updatedAt) - timestamp(b.updatedAt));
    return [agentId, candidates.at(-1) ?? null];
  }));
  const specialistTasksCompleted = SPECIALIST_AGENTS.every(agentId =>
    selectedTasks[agentId]?.status === "completed");
  const quantTask = selectedTasks["quant-strategist"];
  const quantRiskVerified = quantTask?.status === "completed" && quantTask.verificationStatus === "passed";

  const missionCreatedAt = timestamp(mission?.createdAt);
  const invocationsForMission = invocations.filter(item => missionCreatedAt > 0 &&
    timestamp(item.createdAt) >= missionCreatedAt);
  const successfulAgentCalls = new Set(invocationsForMission
    .filter(item => item.status === "succeeded")
    .map(item => item.agentId));
  const allAgentsInvoked = REQUIRED_AGENTS.every(id => successfulAgentCalls.has(id));

  const assignedModelNames = [...new Set(REQUIRED_AGENTS
    .map(id => assignmentByAgent.get(id)?.modelName)
    .filter(Boolean))];
  const benchmarkedModelNames = new Set(benchmarks
    .filter(item => item.status === "passed")
    .map(item => item.modelName));
  const assignedModelsBenchmarked = assignedModelNames.length > 0 &&
    assignedModelNames.every(name => benchmarkedModelNames.has(name));

  const freshEvidence = evidence.filter(item => item.freshness?.status === "fresh");
  const completedDebates = debates.filter(debate =>
    debate.roundsUsed === 2 &&
    rows(debate.transcript?.rounds).length === 2 &&
    Boolean(debate.transcript?.completedAt) &&
    ["approved_for_staging", "rejected", "needs_human_review"].includes(debate.status) &&
    debate.transcript?.finalDecision?.status === debate.status);
  const latestReview = reviews
    .filter(item => missionCreatedAt > 0 && timestamp(item.createdAt) >= missionCreatedAt)
    .sort((a, b) => timestamp(a.createdAt) - timestamp(b.createdAt))
    .at(-1) ?? null;
  const rulesForLatestReview = latestReview ? rules.filter(item => item.reviewId === latestReview.reviewId) : [];
  const doctrineDecisionSafe = Boolean(latestReview) &&
    ["completed", "no_candidates"].includes(latestReview.status) &&
    (Number(latestReview.candidateCount ?? 0) === 0 ||
      (rulesForLatestReview.length > 0 &&
       rulesForLatestReview.every(rule => rule.status === "approved" && rule.riskStatus === "passed")));
  const workerDisabled = worker.enabled === false;

  const checks = [
    { id: "ollama_connected", passed: connected, observed: connected ? "Local Ollama answered inspection." : "Local Ollama is not connected." },
    { id: "installed_model_inventory", passed: installedModels.length > 0, observed: installedModels.length + " installed model(s) observed." },
    { id: "six_agent_assignments", passed: assignmentsReady && assignmentsReferenceInstalledModels, observed: REQUIRED_AGENTS.filter(id => assignmentByAgent.get(id)?.modelAvailable === true).length + " of 6 roles have an available installed-model assignment." },
    { id: "model_instruction_benchmark", passed: assignedModelsBenchmarked, observed: assignedModelsBenchmarked ? "Every distinct assigned model has a passing bounded-instruction benchmark." : "One or more assigned models lack a passing instruction-compliance benchmark." },
    { id: "mission_selected", passed: Boolean(mission), observed: mission ? "A local finance-only mission was selected." : "No mission is available; create a mission in Mission Control." },
    { id: "specialist_tasks_completed", passed: specialistTasksCompleted, observed: SPECIALIST_AGENTS.filter(id => selectedTasks[id]?.status === "completed").length + " of 4 specialist task types completed." },
    { id: "quant_risk_verification", passed: quantRiskVerified, observed: quantRiskVerified ? "Quant task has a passed Risk Auditor verification status." : "Quant task has not passed independent Risk Auditor verification." },
    { id: "fresh_source_evidence", passed: freshEvidence.length > 0, observed: freshEvidence.length + " fresh source fact(s) recorded; claims are not reprinted in this report." },
    { id: "deterministic_calculation", passed: calculations.length > 0, observed: calculations.length + " calculation record(s) available; raw inputs and results are excluded." },
    { id: "local_inference_all_agents", passed: allAgentsInvoked, observed: REQUIRED_AGENTS.filter(id => successfulAgentCalls.has(id)).length + " of 6 roles have a successful local-model invocation at or after the mission start." },
    { id: "round_table_two_rounds", passed: completedDebates.length > 0, observed: completedDebates.length + " completed two-round debate(s) recorded." },
    { id: "learning_and_doctrine_review", passed: doctrineDecisionSafe, observed: latestReview ? "Latest post-mission review: " + latestReview.status + "; candidate count " + Number(latestReview.candidateCount ?? 0) + "." : "No post-mission learning review recorded." },
    { id: "worker_disabled", passed: workerDisabled, observed: workerDisabled ? "Automatic local worker remains disabled." : "Worker is enabled; disable it before manual commissioning." },
  ];
  const readyForManualRun = connected && installedModels.length > 0 &&
    assignmentsReady && assignmentsReferenceInstalledModels;
  const workflowRequirements = [
    "model_instruction_benchmark", "mission_selected", "specialist_tasks_completed",
    "quant_risk_verification", "fresh_source_evidence", "deterministic_calculation",
    "local_inference_all_agents", "round_table_two_rounds",
    "learning_and_doctrine_review", "worker_disabled",
  ];
  const passedChecks = new Set(checks.filter(item => item.passed).map(item => item.id));
  const status = !readyForManualRun
    ? "needs_setup"
    : workflowRequirements.every(id => passedChecks.has(id))
      ? "workflow_observed"
      : "ready_for_manual_run";

  const safeAssignments = REQUIRED_AGENTS.map(agentId => {
    const item = assignmentByAgent.get(agentId) ?? {};
    return {
      agentId,
      modelName: item.modelName ?? null,
      modelAvailable: item.modelAvailable === true,
      updatedAt: item.updatedAt ?? null,
    };
  });
  const safeModels = installedModels.slice(0, 25).map(item => ({
    modelName: item.modelName,
    sizeBytes: Number.isFinite(item.sizeBytes) ? item.sizeBytes : null,
    family: item.family ?? null,
    parameterSize: item.parameterSize ?? null,
    quantizationLevel: item.quantizationLevel ?? null,
    lastVerifiedAt: item.lastVerifiedAt ?? null,
  }));
  const safeInvocations = invocationsForMission.slice(0, 40).map(item => ({
    runId: item.runId,
    agentId: item.agentId,
    modelName: item.modelName,
    status: item.status,
    usage: {
      promptTokens: Number.isFinite(item.usage?.promptTokens) ? item.usage.promptTokens : null,
      generatedTokens: Number.isFinite(item.usage?.generatedTokens) ? item.usage.generatedTokens : null,
      totalDurationMs: Number.isFinite(item.usage?.totalDurationMs) ? item.usage.totalDurationMs : null,
      loadDurationMs: Number.isFinite(item.usage?.loadDurationMs) ? item.usage.loadDurationMs : null,
    },
    outputHash: item.outputHash ?? null,
    createdAt: item.createdAt,
  }));
  const safeBenchmarks = benchmarks.slice(0, 20).map(item => ({
    benchmarkId: item.benchmarkId,
    modelName: item.modelName,
    status: item.status,
    checksPassed: item.checksPassed,
    checksTotal: item.checksTotal,
    durationMs: item.durationMs ?? null,
    createdAt: item.createdAt,
  }));
  const safeFacts = evidence.slice(0, 30).map(item => ({
    factId: item.factId,
    domain: item.domain,
    sourceHost: sourceHost(item.sourceLocation),
    retrievedAtUtc: item.retrievedAtUtc,
    freshness: item.freshness?.status ?? "unknown",
    contentSha256: item.contentSha256 ?? null,
  }));
  const safeCalculations = calculations.slice(0, 30).map(item => ({
    calcId: item.calcId,
    operation: item.operation,
    formula: typeof item.formula === "string" ? item.formula.slice(0, 240) : null,
    inputHash: item.inputHash ?? null,
    resultHash: item.resultHash ?? null,
    createdAt: item.createdAt,
  }));
  const safeDebates = debates.slice(0, 10).map(item => ({
    debateId: item.debateId,
    status: item.status,
    roundsUsed: item.roundsUsed,
    completedAt: item.transcript?.completedAt ?? null,
    finalDecision: item.transcript?.finalDecision?.status ?? item.decision?.status ?? null,
    inputHash: item.inputHash ?? null,
    createdAt: item.createdAt,
  }));
  const safeReviews = reviews.slice(0, 15).map(item => ({
    reviewId: item.reviewId, status: item.status,
    candidateCount: item.candidateCount,
    createdAt: item.createdAt, completedAt: item.completedAt ?? null,
  }));
  const safeRules = rules.slice(0, 20).map(item => ({
    ruleId: item.ruleId, reviewId: item.reviewId, scope: item.scope,
    agentIds: rows(item.agentIds), sourceReferenceIds: rows(item.sourceReferences).map(ref => ref.id),
    riskStatus: item.riskStatus, status: item.status, ruleHash: item.ruleHash,
    approvedAt: item.approvedAt ?? null,
  }));
  const safeTasks = tasks.map(task => safeTask(task, runs));
  const safeArtifacts = rows(data.artifacts).slice(0, 20).map(item => ({
    artifactId: item.artifactId, taskId: item.taskId,
    artifactType: item.artifactType, contentHash: item.contentHash,
    createdAt: item.createdAt,
  }));
  const metrics = data.snapshot?.metrics ?? {};

  return {
    schemaVersion: 1,
    source: "darkfinmo-local-agent-os-companion",
    classification: status,
    generatedAt,
    localCompanion: { origin: data.origin ?? "http://127.0.0.1:4317", health: data.health?.status ?? "unknown" },
    modelRuntime: {
      connected, checkedAt: modelStatus.checkedAt ?? null,
      provider: modelStatus.provider ?? "ollama",
      runtimeName: modelStatus.runtimeName ?? "Ollama",
      version: modelStatus.ollamaVersion ?? null,
      cloudFallbackEnabled: modelStatus.cloudFallbackEnabled === true,
      downloadsEnabled: modelStatus.downloadsEnabled === true,
      installedModels: safeModels,
      assignments: safeAssignments,
      benchmarks: safeBenchmarks,
      invocations: safeInvocations,
    },
    mission: mission ? {
      missionId: mission.missionId, scope: mission.scope, status: mission.status,
      createdAt: mission.createdAt, updatedAt: mission.updatedAt,
      tasks: safeTasks,
      artifacts: safeArtifacts,
      evidence: safeFacts,
      calculations: safeCalculations,
      roundTable: safeDebates,
    } : null,
    learning: {
      reviews: safeReviews,
      doctrineRules: safeRules,
      latestPostMissionReviewId: latestReview?.reviewId ?? null,
    },
    worker: { enabled: worker.enabled === true, intervalSeconds: worker.intervalSeconds ?? null, maxTasksPerTick: worker.maxTasksPerTick ?? null },
    storage: { backend: data.snapshot?.storage?.backend ?? null, journalMode: data.snapshot?.storage?.journalMode ?? null, schemaVersion: data.snapshot?.schemaVersion ?? null },
    metrics: {
      missions: metrics.missions ?? null, tasks: metrics.tasks ?? null,
      runs: metrics.runs ?? null, modelInvocations: metrics.modelInvocations ?? null,
      quantCalculations: metrics.quantCalculations ?? null,
      roundTableDebates: metrics.roundTableDebates ?? null,
      learningReviews: metrics.learningReviews ?? null,
    },
    checks,
    limitations: [
      "A successful local-model invocation proves that the installed model returned a structured response; it does not prove factual accuracy, financial forecasting skill or profitability.",
      "Source claims, raw calculation inputs/results, model prompts/responses, bearer tokens, full source URLs and private database paths are deliberately excluded.",
      "The report does not initiate tasks, debates, learning reviews, trades, worker ticks or deployments. It only inspects the local companion and local Ollama.",
      "A Round Table approval is staging-only and never authorizes production deployment.",
    ],
  };
}

async function requestJson(origin, token, path, options = {}) {
  const response = await fetch(new URL(path, origin), {
    method: options.method ?? "GET",
    headers: {
      Accept: "application/json",
      Authorization: "Bearer " + token,
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data && typeof data.message === "string" ? data.message : "HTTP " + response.status;
    throw new Error("Local Agent OS request failed for " + path + ": " + message);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Local Agent OS returned invalid JSON for " + path + ".");
  }
  return data;
}

async function inspectHealth(origin) {
  const response = await fetch(new URL("/health", origin), {
    headers: { Accept: "application/json" }, cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  const health = await response.json().catch(() => null);
  if (!response.ok || health?.service !== "darkfinmo-agent-os" || health?.mode !== "local_only") {
    throw new Error("No compatible local DarkFinMo Agent OS companion answered at " + origin + ".");
  }
  return health;
}

export async function collectCommissioningData({ origin, token, missionId } = {}) {
  const safeOrigin = validateLoopbackOrigin(origin);
  if (typeof token !== "string" || token.length < 32) {
    throw new Error("Set DARKFINMO_AGENT_OS_TOKEN to the bearer token printed by the local companion.");
  }
  const health = await inspectHealth(safeOrigin);
  const modelStatus = await requestJson(safeOrigin, token, "/models/inspect", { method: "POST", body: {} });
  const [snapshot, modelData, assignmentData, benchmarkData, invocationData, missionData, worker, reviewData, ruleData] = await Promise.all([
    requestJson(safeOrigin, token, "/snapshot"),
    requestJson(safeOrigin, token, "/models"),
    requestJson(safeOrigin, token, "/models/assignments"),
    requestJson(safeOrigin, token, "/models/benchmarks?limit=100"),
    requestJson(safeOrigin, token, "/models/invocations?limit=200"),
    requestJson(safeOrigin, token, "/missions?limit=50"),
    requestJson(safeOrigin, token, "/worker/status"),
    requestJson(safeOrigin, token, "/learning/reviews?limit=50"),
    requestJson(safeOrigin, token, "/learning/rules?limit=100"),
  ]);
  const missions = rows(missionData.missions);
  const mission = missionId
    ? missions.find(item => item.missionId === missionId) ?? null
    : missions[0] ?? null;
  if (missionId && !mission) throw new Error("Mission ID was not found in the local Agent OS: " + missionId);
  const missionDataSets = mission ? await Promise.all([
    requestJson(safeOrigin, token, "/runs?limit=200"),
    requestJson(safeOrigin, token, "/evidence?missionId=" + encodeURIComponent(mission.missionId) + "&limit=100"),
    requestJson(safeOrigin, token, "/calculations?missionId=" + encodeURIComponent(mission.missionId) + "&limit=100"),
    requestJson(safeOrigin, token, "/round-table?missionId=" + encodeURIComponent(mission.missionId)),
    requestJson(safeOrigin, token, "/artifacts?missionId=" + encodeURIComponent(mission.missionId)),
  ]) : [{ runs: [] }, { evidence: [] }, { calculations: [] }, { debates: [] }, { artifacts: [] }];
  const [runsData, evidenceData, calculationData, debateData, artifactData] = missionDataSets;
  return {
    origin: safeOrigin, health, modelStatus, snapshot,
    models: modelData.models, assignments: assignmentData.assignments,
    benchmarks: benchmarkData.benchmarks, invocations: invocationData.invocations,
    missions, mission, worker,
    learningReviews: reviewData.reviews, doctrineRules: ruleData.rules,
    runs: runsData.runs, evidence: evidenceData.evidence,
    calculations: calculationData.calculations, debates: debateData.debates,
    artifacts: artifactData.artifacts,
  };
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--save") options.save = true;
    else if (item === "--mission-id" || item === "--output" || item === "--url") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("Missing value after " + item + ".");
      if (item === "--mission-id") options.missionId = value;
      if (item === "--output") options.output = value;
      if (item === "--url") options.origin = value;
      index += 1;
    } else if (item === "--help" || item === "-h") options.help = true;
    else throw new Error("Unknown option: " + item);
  }
  return options;
}

export async function runCommissioningReport(argv = process.argv.slice(2), env = process.env) {
  const options = parseArgs(argv);
  if (options.help) {
    return { help: true };
  }
  const origin = validateLoopbackOrigin(options.origin ?? env.DARKFINMO_AGENT_OS_URL ?? "http://127.0.0.1:4317");
  const token = env.DARKFINMO_AGENT_OS_TOKEN;
  const data = await collectCommissioningData({ origin, token, missionId: options.missionId });
  const report = buildCommissioningReport({ ...data, generatedAt: new Date().toISOString() });
  const reportBytes = Buffer.byteLength(JSON.stringify(report), "utf8");
  if (reportBytes > MAX_SAVED_REPORT_BYTES) {
    throw new Error("The redacted commissioning report exceeds the local ledger limit; reduce mission history before saving.");
  }

  let persistence = { savedToLocalLedger: false, reportId: null, reportHash: null };
  if (options.save) {
    const stored = await requestJson(origin, token, "/commissioning/reports", {
      method: "POST",
      body: { status: report.classification, report },
    });
    persistence = { savedToLocalLedger: true, reportId: stored.reportId, reportHash: stored.reportHash };
  }
  const outputPath = resolve(options.output ?? ".darkfinmo/commissioning-" + report.generatedAt.replace(/[:.]/g, "-") + ".json");
  const fileContent = { ...report, persistence: { ...persistence, localFileWritten: true } };
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(fileContent, null, 2) + "\n", { mode: 0o600 });
  return {
    help: false, outputPath, status: report.classification,
    reportHash: persistence.reportHash ?? hashJson(report),
    checkCount: report.checks.length,
    passedChecks: report.checks.filter(item => item.passed).length,
    missionId: report.mission?.missionId ?? null,
    savedToLocalLedger: persistence.savedToLocalLedger,
  };
}

async function main() {
  const result = await runCommissioningReport();
  if (result.help) {
    process.stdout.write([
      "DarkFinMo local commissioning report",
      "",
      "DARKFINMO_AGENT_OS_TOKEN=<local-token> npm run agent-os:commissioning-report [-- --mission-id <id>] [--output <path>] [--save]",
      "",
      "--save stores the redacted report in the local SQLite ledger; without it, only the JSON file is written.",
      "--url may only target http://127.0.0.1, http://localhost or http://[::1].",
    ].join("\n") + "\n");
    return;
  }
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    process.stderr.write("Commissioning report failed: " + String(error?.message ?? error).slice(0, 800) + "\n");
    process.exitCode = 1;
  });
}
