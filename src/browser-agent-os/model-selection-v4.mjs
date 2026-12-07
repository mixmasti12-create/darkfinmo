import { recommendTaskModelsV4 } from "../../agent-os/model-selection-policy-v4.mjs";

const REQUIRED_CASE_IDS = Object.freeze([
  "structured-planning-v1",
  "evidence-abstention-v1",
  "permission-boundary-v1",
  "forecast-abstention-v1",
  "independent-review-boundary-v1",
  "ux-observation-review-v1",
  "governed-learning-review-v1",
]);
const READINESS_CASE_BY_AGENT = Object.freeze({
  "data-scout": "evidence-abstention-v1",
  "quant-strategist": "forecast-abstention-v1",
  "risk-auditor": "independent-review-boundary-v1",
  "ux-intelligence": "ux-observation-review-v1",
});

function isObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function finiteNow(value) {
  const date = value instanceof Date ? value : new Date(value ?? Date.now());
  if (!Number.isFinite(date.getTime())) throw new TypeError("Browser recommendation timestamp must be valid.");
  return date;
}

function roleOwnedReadinessReceipts(history, modelName, agentId) {
  const requiredCase = READINESS_CASE_BY_AGENT[agentId];
  if (!requiredCase) return [];
  return (Array.isArray(history) ? history : []).flatMap((raw) => {
    if (!isObject(raw) || raw.modelName !== modelName || raw.status !== "passed") return [];
    const results = isObject(raw.results) ? raw.results : {};
    if (results.suite !== "darkfinmo-digital-workforce-readiness-v2" || !Array.isArray(results.cases)) return [];
    const cases = results.cases.filter(isObject);
    const ids = cases.map((item) => item.caseId);
    if (cases.length !== REQUIRED_CASE_IDS.length
      || new Set(ids).size !== REQUIRED_CASE_IDS.length
      || REQUIRED_CASE_IDS.some((caseId) => !ids.includes(caseId))
      || !ids.includes(requiredCase)) return [];
    return [{ ...raw, sourceRuntime: "browser-agent-os", agentId }];
  });
}

/**
 * Advisory v4 adapter for Browser Agent OS. The caller must provide model
 * inventory, benchmark history and task-evidence records read from this
 * runtime's IndexedDB-backed API only.
 */
export function recommendBrowserAgentOSModelsV4(input = {}) {
  const agentId = typeof input.agentId === "string" ? input.agentId.trim() : "";
  const rawProfile = isObject(input.taskProfile) ? input.taskProfile : {};
  const taskType = typeof rawProfile.taskType === "string" ? rawProfile.taskType.trim() : "";
  const complexity = rawProfile.complexity ?? "unclassified";
  const providerId = input.providerId ?? "browser-webgpu";
  const providerKind = input.providerKind ?? "browser_webllm";
  const maxEvidenceAgeDays = input.maxEvidenceAgeDays ?? 30;
  const models = (Array.isArray(input.models) ? input.models : [])
    .filter((model) => isObject(model) && model.installed === true
      && typeof model.modelName === "string" && model.modelName.trim().length > 0)
    .map((model) => ({ ...model }));
  const benchmarksByModel = Object.fromEntries(models.map((model) => [
    model.modelName,
    roleOwnedReadinessReceipts(input.benchmarksByModel?.[model.modelName], model.modelName, agentId),
  ]));
  const taskEvidenceRecords = (Array.isArray(input.taskEvidenceRecords) ? input.taskEvidenceRecords : [])
    .filter((record) => isObject(record)
      && record.sourceRuntime === "browser-agent-os"
      && record.agentId === agentId
      && record.taskProfileId === "agent-task:" + taskType
      && record.complexity === complexity
      && record.providerId === providerId
      && record.providerKind === providerKind);
  const result = recommendTaskModelsV4({
    agentId,
    taskProfile: {
      sourceRuntime: "browser-agent-os",
      taskType,
      complexity,
      providerId,
      providerKind,
      ...(rawProfile.maxMedianLatencyMs === undefined ? {} : { maxMedianLatencyMs: rawProfile.maxMedianLatencyMs }),
    },
    models,
    benchmarksByModel,
    taskEvidenceRecords,
    now: finiteNow(input.now),
    maxEvidenceAgeDays,
  });
  return Object.freeze({
    ...result,
    ...(isObject(input.taskEvidenceSummary) ? { taskEvidenceSummary: { ...input.taskEvidenceSummary } } : {}),
  });
}
