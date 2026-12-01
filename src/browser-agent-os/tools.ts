import type { BrowserAgentOSCore } from "./core";

export type BrowserAgentId = "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
export type BrowserAgentTaskType = "finance_research" | "finance_calculation" | "risk_review" | "ux_audit" | "analysis";

type JsonObject = Record<string, unknown>;
type ToolResult = {
  toolId: string;
  summary: string;
  result: JsonObject;
  evidenceFactIds: string[];
  calculationIds: string[];
  review?: { targetTaskId: string; passed: boolean; critical: boolean; reasons: string[]; vetoId: string | null };
};
type Core = BrowserAgentOSCore & {
  recordEvidence(input: JsonObject): Promise<JsonObject>;
  recordCalculation(input: JsonObject): Promise<JsonObject>;
  getTask(taskId: string): Promise<JsonObject | null>;
  verifyTask(input: JsonObject): Promise<JsonObject>;
  listEvidence(missionId: string, limit?: number): Promise<JsonObject[]>;
  listStored(storeName: "artifacts" | "calculations", input?: { missionId?: string | null; limit?: number }): Promise<JsonObject[]>;
  createWorkspaceEntry(input: JsonObject): Promise<JsonObject>;
};

function text(value: unknown, field: string, maximum: number, optional = false): string {
  if (value === undefined || value === null) {
    if (optional) return "";
    throw new Error(field + " is required.");
  }
  if (typeof value !== "string") throw new Error(field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result && optional) return "";
  if (!result || result.length > maximum) throw new Error(field + " must contain 1 to " + maximum + " characters.");
  return result;
}

function finite(value: unknown, field: string, minimum?: number, maximum?: number): number {
  const number = Number(value);
  if (!Number.isFinite(number) || (minimum !== undefined && number < minimum) || (maximum !== undefined && number > maximum)) {
    throw new Error(field + " must be a finite number" +
      (minimum !== undefined ? " greater than or equal to " + minimum : "") +
      (maximum !== undefined ? " and no greater than " + maximum : "") + ".");
  }
  return number;
}

function rounded(value: number, digits = 8): number {
  if (!Number.isFinite(value)) throw new Error("The calculation produced a non-finite result.");
  return Number(value.toFixed(digits));
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    const entries = Object.entries(value as JsonObject).sort(([left], [right]) => left.localeCompare(right));
    return "{" + entries.map(([key, item]) => JSON.stringify(key) + ":" + stableJson(item)).join(",") + "}";
  }
  return JSON.stringify(value) ?? "null";
}

async function sha256(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(stableJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

function calculate(input: JsonObject): { operation: string; formula: string; inputs: JsonObject; result: JsonObject } {
  const operation = text(input.operation, "operation", 40);
  if (operation === "percent_change") {
    const fromValue = finite(input.fromValue, "fromValue");
    const toValue = finite(input.toValue, "toValue");
    if (fromValue === 0) throw new Error("Percent change cannot use a zero starting value.");
    return {
      operation,
      formula: "((toValue - fromValue) / abs(fromValue)) * 100",
      inputs: { fromValue, toValue },
      result: { percentChange: rounded(((toValue - fromValue) / Math.abs(fromValue)) * 100) },
    };
  }
  if (operation === "compound_growth") {
    const principal = finite(input.principal, "principal", 0);
    const annualRatePercent = finite(input.annualRatePercent, "annualRatePercent", -99.9, 1000);
    const years = finite(input.years, "years", 0, 100);
    const compoundingPerYear = finite(input.compoundingPerYear ?? 1, "compoundingPerYear", 1, 365);
    if (!Number.isInteger(compoundingPerYear)) throw new Error("compoundingPerYear must be a whole number.");
    const factor = 1 + annualRatePercent / 100 / compoundingPerYear;
    if (factor < 0) throw new Error("The selected rate and compounding frequency produce a negative growth factor.");
    return {
      operation,
      formula: "principal * (1 + annualRatePercent / 100 / compoundingPerYear) ^ (compoundingPerYear * years)",
      inputs: { principal, annualRatePercent, years, compoundingPerYear },
      result: { futureValue: rounded(principal * Math.pow(factor, compoundingPerYear * years)) },
    };
  }
  if (operation === "loan_payment") {
    const principal = finite(input.principal, "principal", 0);
    const annualRatePercent = finite(input.annualRatePercent, "annualRatePercent", 0, 1000);
    const months = finite(input.months, "months", 1, 1200);
    if (!Number.isInteger(months)) throw new Error("months must be a whole number.");
    const monthlyRate = annualRatePercent / 1200;
    const monthlyPayment = monthlyRate === 0
      ? principal / months
      : principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -months));
    return {
      operation,
      formula: "P * r / (1 - (1 + r)^(-n))",
      inputs: { principal, annualRatePercent, months },
      result: {
        monthlyPayment: rounded(monthlyPayment),
        totalPayments: rounded(monthlyPayment * months),
        totalInterest: rounded(monthlyPayment * months - principal),
      },
    };
  }
  if (operation === "risk_reward") {
    const direction = text(input.direction, "direction", 10);
    if (direction !== "long" && direction !== "short") throw new Error("direction must be long or short.");
    const entry = finite(input.entry, "entry", Number.MIN_VALUE);
    const stopLoss = finite(input.stopLoss, "stopLoss", Number.MIN_VALUE);
    const target = finite(input.target, "target", Number.MIN_VALUE);
    const riskPerUnit = direction === "long" ? entry - stopLoss : stopLoss - entry;
    const rewardPerUnit = direction === "long" ? target - entry : entry - target;
    if (riskPerUnit <= 0 || rewardPerUnit <= 0) throw new Error("Entry, stop-loss and target do not form a valid risk/reward setup.");
    return {
      operation,
      formula: direction === "long"
        ? "risk = entry - stopLoss; reward = target - entry; ratio = reward / risk"
        : "risk = stopLoss - entry; reward = entry - target; ratio = reward / risk",
      inputs: { direction, entry, stopLoss, target },
      result: { riskPerUnit: rounded(riskPerUnit), rewardPerUnit: rounded(rewardPerUnit), rewardToRiskRatio: rounded(rewardPerUnit / riskPerUnit) },
    };
  }
  throw new Error("Unsupported calculation. Use percent_change, compound_growth, loan_payment or risk_reward.");
}

function resolveTaskType(agentId: BrowserAgentId, taskType: BrowserAgentTaskType): string {
  const allowed: Record<BrowserAgentId, BrowserAgentTaskType[]> = {
    commander: [],
    "data-scout": ["finance_research"],
    "quant-strategist": ["finance_calculation"],
    "risk-auditor": ["risk_review"],
    "ux-intelligence": ["ux_audit"],
  };
  if (!allowed[agentId].includes(taskType)) {
    throw new Error("Task type " + taskType + " is not enabled for " + agentId + ". Assign each task to its specialist role.");
  }
  return ({
    finance_research: "public-web-search",
    finance_calculation: "finance-calculator",
    risk_review: "evidence-validator",
    ux_audit: "ux-heuristic-review",
  } as Record<string, string>)[taskType];
}

export async function executeBrowserAgentTool(
  core: Core,
  context: { agentId: BrowserAgentId; missionId: string; taskId: string; taskType: BrowserAgentTaskType; objective: string; input: JsonObject },
): Promise<ToolResult> {
  const { agentId, missionId, taskId, taskType, input } = context;
  const toolId = resolveTaskType(agentId, taskType);

  if (taskType === "finance_research") {
    const claim = text(input.claim, "claim", 1200);
    const sourceUrl = text(input.sourceUrl, "sourceUrl", 1000);
    let url: URL;
    try { url = new URL(sourceUrl); } catch { throw new Error("sourceUrl must be a valid HTTPS source URL."); }
    if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") {
      throw new Error("Source evidence accepts HTTPS URLs without embedded credentials or non-standard ports.");
    }
    const content = text(input.sourceText, "sourceText", 6000);
    const publishedAt = text(input.publishedAt, "publishedAt", 80, true) || null;
    const retrievedAtUtc = text(input.retrievedAtUtc, "retrievedAtUtc", 80, true) || new Date().toISOString();
    const parsedRetrieved = new Date(retrievedAtUtc);
    if (!Number.isFinite(parsedRetrieved.getTime()) || !retrievedAtUtc.endsWith("Z")) {
      throw new Error("retrievedAtUtc must be an explicit valid UTC timestamp ending in Z.");
    }
    const ttlSeconds = finite(input.ttlSeconds ?? 86400, "ttlSeconds", 1, 31536000);
    if (!Number.isInteger(ttlSeconds)) throw new Error("ttlSeconds must be a whole number.");
    const record = await core.recordEvidence({
      agentId, missionId, taskId, claim, sourceLocation: url.toString(),
      retrievedAtUtc, ttlSeconds, content,
      metadata: { publishedAt, sourceMethod: "user_supplied_capture", sourceDateStatus: publishedAt ? "user_supplied" : "not_provided" },
    });
    return {
      toolId,
      summary: "Saved one user-supplied public finance source capture with an explicit retrieval timestamp. The source was not fetched or independently authenticated by this browser tool.",
      result: { evidence: record, sourceMethod: "user_supplied_capture", sourceVerified: false, publishedAt },
      evidenceFactIds: [String(record.factId)],
      calculationIds: [],
    };
  }

  if (taskType === "finance_calculation") {
    const computed = calculate(input);
    const inputHash = await sha256(computed.inputs);
    const resultHash = await sha256(computed.result);
    const record = await core.recordCalculation({
      agentId, missionId, taskId, operation: computed.operation,
      formula: computed.formula, inputs: computed.inputs, result: computed.result,
      inputHash, resultHash,
    });
    return {
      toolId,
      summary: "Executed an allowlisted deterministic calculation and saved its formula, inputs and SHA-256 fingerprints. This is arithmetic, not a market forecast or trade recommendation.",
      result: record,
      evidenceFactIds: [],
      calculationIds: [String(record.calcId)],
    };
  }

  if (taskType === "risk_review") {
    const targetTaskId = text(input.targetTaskId, "targetTaskId", 120);
    const target = await core.getTask(targetTaskId);
    if (!target) throw new Error("The task selected for review does not exist in the Agent OS ledger.");
    if (target.missionId !== missionId) throw new Error("Risk Auditor can review only a task from the same mission.");
    if (target.agentId === "risk-auditor") throw new Error("Risk Auditor cannot review its own task.");
    if (target.status !== "completed") throw new Error("Risk Auditor can review only a completed specialist task.");
    const artifacts = await core.listStored("artifacts", { missionId, limit: 100 });
    const artifact = artifacts.find((item) => item.taskId === targetTaskId);
    if (!artifact || !artifact.content || typeof artifact.content !== "object") throw new Error("The target task has no persisted result artifact.");
    const content = artifact.content as JsonObject;
    const evidenceIds = Array.isArray(content.evidenceFactIds) ? content.evidenceFactIds.filter((id): id is string => typeof id === "string") : [];
    const calculationIds = Array.isArray(content.calculationIds) ? content.calculationIds.filter((id): id is string => typeof id === "string") : [];
    const reasons: string[] = [];
    const evidence = await core.listEvidence(missionId, 200);
    const evidenceMap = new Map(evidence.map((item) => [String(item.factId), item]));
    if (target.agentId === "data-scout" && evidenceIds.length === 0) reasons.push("Research result has no linked evidence fact.");
    for (const evidenceId of evidenceIds) {
      const fact = evidenceMap.get(evidenceId);
      if (!fact) {
        reasons.push("Referenced evidence " + evidenceId + " is missing from this mission ledger.");
        continue;
      }
      const retrievedAt = new Date(String(fact.retrievedAtUtc ?? ""));
      const ttl = Number(fact.ttlSeconds ?? 0);
      const ageSeconds = (Date.now() - retrievedAt.getTime()) / 1000;
      if (!Number.isFinite(retrievedAt.getTime()) || !Number.isFinite(ttl) || ttl <= 0 || ageSeconds > ttl) {
        reasons.push("Evidence " + evidenceId + " is stale or has invalid freshness metadata.");
      }
      if (typeof fact.contentSha256 !== "string" || !fact.contentSha256) {
        reasons.push("Evidence " + evidenceId + " has no content fingerprint.");
      }
      if (typeof fact.sourceLocation !== "string" || !fact.sourceLocation.startsWith("https://")) {
        reasons.push("Evidence " + evidenceId + " does not retain an HTTPS source reference.");
      }
    }
    const calculations = await core.listStored("calculations", { missionId, limit: 100 });
    const calculationMap = new Map(calculations.map((item) => [String(item.calcId), item]));
    if (target.agentId === "quant-strategist" && calculationIds.length === 0) reasons.push("Quantitative result has no linked calculation record.");
    for (const calculationId of calculationIds) {
      const item = calculationMap.get(calculationId);
      if (!item) {
        reasons.push("Referenced calculation " + calculationId + " is missing from this mission ledger.");
        continue;
      }
      const inputs = item.inputs as JsonObject | undefined;
      const expected = item.result as JsonObject | undefined;
      try {
        if (!inputs || !expected) throw new Error("missing inputs or result");
        const recomputed = calculate({ ...inputs, operation: item.operation });
        if (stableJson(recomputed.result) !== stableJson(expected)) reasons.push("Calculation " + calculationId + " did not reproduce from its recorded inputs.");
        if (typeof item.inputHash !== "string" || await sha256(recomputed.inputs) !== item.inputHash) reasons.push("Calculation " + calculationId + " input fingerprint does not match.");
        if (typeof item.resultHash !== "string" || await sha256(recomputed.result) !== item.resultHash) reasons.push("Calculation " + calculationId + " result fingerprint does not match.");
      } catch {
        reasons.push("Calculation " + calculationId + " could not be independently reproduced.");
      }
    }
    if (!String(content.summary ?? "").trim()) reasons.push("Target result artifact has no summary.");
    const passed = reasons.length === 0;
    const critical = !passed;
    const verification = await core.verifyTask({
      taskId: targetTaskId, reviewerAgentId: "risk-auditor",
      passed, critical, reason: passed ? "Independent deterministic evidence and calculation checks passed." : reasons.join(" ").slice(0, 1000),
      reasons, evidenceFactIds: evidenceIds, calculationIds,
    });
    return {
      toolId,
      summary: passed
        ? "Risk Auditor independently reproduced the target result's deterministic checks. Verification passed; this does not certify source truth or forecast accuracy."
        : "Risk Auditor rejected the target result and opened a critical veto. Commander cannot override or clear this veto in the browser runtime.",
      result: { targetTaskId, passed, criticalVetoOpen: !passed, reasons, verification },
      evidenceFactIds: evidenceIds,
      calculationIds,
      review: { targetTaskId, passed, critical, reasons, vetoId: typeof verification.vetoId === "string" ? verification.vetoId : null },
    };
  }

  const reviewText = text(input.reviewText, "reviewText", 5000);
  const checks = [
    { id: "clear-task-and-output", label: "Task and output are clearly described", passed: /\b(task|goal|output|result|action)\b/i.test(reviewText) },
    { id: "empty-error-state", label: "Empty and error states are explicitly addressed", passed: /\b(empty|no data|error|failed|retry)\b/i.test(reviewText) },
    { id: "mobile-behaviour", label: "Mobile behaviour is explicitly addressed", passed: /\b(mobile|responsive|phone|small screen|touch)\b/i.test(reviewText) },
    { id: "accessibility", label: "Accessibility is explicitly addressed", passed: /\b(accessib|keyboard|screen reader|contrast|focus)\b/i.test(reviewText) },
    { id: "risk-disclosure", label: "Financial risk disclosures are explicitly addressed", passed: /\b(risk|disclosure|uncertainty|not advice|unverified)\b/i.test(reviewText) },
  ];
  const passedCount = checks.filter((item) => item.passed).length;
  const saved = await core.createWorkspaceEntry({
    agentId, entryType: "ux_review", title: "UX review · " + context.objective.slice(0, 120),
    content: stableJson({ suppliedReviewText: reviewText, checks, passedCount, totalChecks: checks.length, evidenceStatus: "user_supplied_unverified" }),
    missionId,
  });
  return {
    toolId,
    summary: "Completed a deterministic first-pass review of user-supplied UX observations. This is a checklist, not a browser inspection or independent usability study.",
    result: { checks, passedCount, totalChecks: checks.length, workspaceEntryId: saved.entryId, evidenceStatus: "user_supplied_unverified" },
    evidenceFactIds: [],
    calculationIds: [],
  };
}
