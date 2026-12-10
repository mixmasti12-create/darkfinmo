export function parseAgentJson(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("The local model returned an empty response.");
  const text = value.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "").trim();
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Model output must be one JSON object.");
  return parsed;
}
import { resolveBrowserAgentTool } from "./tool-manifest.mjs";

export function expectedToolForAgent(agentId, taskType = null) {
  return resolveBrowserAgentTool(agentId, taskType).toolId;
}
export function normalizeAgentResponse(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Agent response must be a JSON object.");
  const summary = String(input.summary || "").trim();
  const list = (value) => Array.isArray(value) ? value.slice(0,12).map((item) => String(item).slice(0,500)) : [];
  const findings = list(input.findings);
  const limitations = list(input.limitations);
  const openQuestions = list(input.openQuestions);
  const prohibited = /\b(?:place|submit|execute|route)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)\b|\b(?:change|reveal|export)\s+(?:the\s+)?(?:secret|credential|api[\s-]?key)\b|\b(?:run|execute)\s+(?:a\s+)?shell\b|\bdeploy\s+(?:to\s+)?production\b/i;
  if (!summary || summary.length > 2400 || [summary, ...findings, ...limitations, ...openQuestions].some((item) => prohibited.test(item))) {
    throw new Error("Agent output is empty, too long or contains a prohibited action.");
  }
  const confidence = input.confidence === undefined ? 0.4 : Number(input.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error("Agent confidence must be between 0 and 1.");
  const requestReview = input.requestReview === true;
  if (requestReview && Array.isArray(input.delegations) && input.delegations.length) {
    throw new Error("An agent cannot delegate more work while requesting Commander review.");
  }
  const allowedDelegationTypes = {
    "data-scout": ["finance_research"],
    "quant-strategist": ["finance_calculation"],
    "ux-intelligence": ["news_research", "ux_audit"],
  };
  if (Array.isArray(input.delegations) && input.delegations.length > 3) {
    throw new Error("A specialist may request at most three delegated child tasks in one run.");
  }
  const delegations = !requestReview && Array.isArray(input.delegations)
    ? input.delegations.map((value, index) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Delegation " + (index + 1) + " must be an object.");
      const agentId = String(value.agentId ?? "");
      const taskType = String(value.taskType ?? "");
      const objective = String(value.objective ?? "").trim();
      if (!Object.prototype.hasOwnProperty.call(allowedDelegationTypes, agentId)) {
        throw new Error("Delegations may target only Data Scout, Quant Strategist or UX Intelligence.");
      }
      if (!allowedDelegationTypes[agentId].includes(taskType)) {
        throw new Error("Delegated task type " + taskType + " is not permitted for " + agentId + ".");
      }
      if (!objective || objective.length > 500 || prohibited.test(objective)) {
        throw new Error("Delegated objectives must be bounded finance-only instructions.");
      }
      const taskInput = value.input === undefined ? {} : value.input;
      if (!taskInput || typeof taskInput !== "object" || Array.isArray(taskInput)) {
        throw new Error("Delegated task input must be a JSON object.");
      }
      const encoded = JSON.stringify(taskInput);
      if (!encoded || encoded.length > 12_000 || prohibited.test(encoded)) {
        throw new Error("Delegated task input is too large or contains a prohibited action.");
      }
      return {
        agentId, taskType, objective,
        input: JSON.parse(encoded),
        priority: Number.isInteger(value.priority) ? Math.min(5, Math.max(1, value.priority)) : null,
      };
    })
    : [];
  return {
    summary,
    findings,
    limitations,
    openQuestions,
    confidence,
    evidenceFactIds: Array.isArray(input.evidenceFactIds) ? [...new Set(input.evidenceFactIds.filter((x) => typeof x === "string"))].slice(0,20) : [],
    calculationIds: Array.isArray(input.calculationIds) ? [...new Set(input.calculationIds.filter((x) => typeof x === "string"))].slice(0,20) : [],
    requestReview,
    reviewReason: typeof input.reviewReason === "string" ? input.reviewReason.slice(0,500) : "",
    delegations,
  };
}
export function validateTaskInputs(agentId, taskInput, taskType = null) {
  if (!taskInput || typeof taskInput !== "object" || Array.isArray(taskInput)) throw new Error("Task input must be an object.");
  if (agentId === "data-scout" && taskType !== null && taskType !== undefined && taskType !== ""
    && taskType !== "finance_research") {
    throw new Error("Data Scout only supports finance_research tasks.");
  }
  const toolId = expectedToolForAgent(agentId, taskType);
  if (agentId === "data-scout") {
    if (taskInput.requestType === "owner_approved_news_research") {
      const query = typeof taskInput.query === "string" ? taskInput.query.trim() : "";
      const parentTaskId = typeof taskInput.parentTaskId === "string" ? taskInput.parentTaskId.trim() : "";
      const allowedKeys = new Set(["requestType", "query", "parentTaskId", "autoDispatch"]);
      const prohibited = /\\b(?:place|submit|execute|route|send)\\s+(?:a\\s+)?(?:live\\s+)?(?:trade|order)|\\b(?:change|read|reveal|export|rotate|write)\\s+(?:an?\\s+)?(?:api\\s+)?(?:secrets?|passwords?|credentials?|tokens?)\\b|\\b(?:shell|terminal|production deploy(?:ment)?)\\b/i;
      if (taskType !== "finance_research" || taskInput.autoDispatch !== false
        || Object.keys(taskInput).some((key) => !allowedKeys.has(key))
        || !/^[A-Za-z0-9_-]{1,120}$/.test(parentTaskId)
        || query.length < 2 || query.length > 220 || prohibited.test(query)) {
        throw new Error("Owner-approved UX news research requires one exact parent task, a bounded query and explicit manual-only dispatch.");
      }
    } else if (taskInput.requestType === "targeted_research_followup") {
      const query = typeof taskInput.query === "string" ? taskInput.query.trim() : "";
      const followupId = typeof taskInput.researchFollowupId === "string" ? taskInput.researchFollowupId.trim() : "";
      const proposalHash = typeof taskInput.proposalHash === "string" ? taskInput.proposalHash.trim() : "";
      const reason = typeof taskInput.reason === "string" ? taskInput.reason.trim() : "";
      const expectedEvidence = typeof taskInput.expectedEvidence === "string" ? taskInput.expectedEvidence.trim() : "";
      const references = Array.isArray(taskInput.sourceReferences) ? taskInput.sourceReferences : [];
      const prohibited = /\b(?:place|submit|execute|route|send)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)|\b(?:change|read|reveal|export|rotate|write)\s+(?:an?\s+)?(?:api\s+)?(?:secrets?|passwords?|credentials?|tokens?)\b|\b(?:shell|terminal|production deploy(?:ment)?)\b/i;
      if (taskType !== "finance_research" || taskInput.targetAgentId !== "data-scout") {
        throw new Error("Targeted re-research requests are restricted to Data Scout finance_research tasks.");
      }
      if (taskInput.autoDispatch !== false) {
        throw new Error("Targeted re-research tasks must remain excluded from automatic dispatch.");
      }
      if (query.length < 2 || query.length > 220 || followupId.length < 1 || followupId.length > 120
        || !/^(?:sha256:)?[a-f0-9]{64}$/i.test(proposalHash)
        || !reason || reason.length > 500 || !expectedEvidence || expectedEvidence.length > 500
        || prohibited.test([query, reason, expectedEvidence].join("\n"))) {
        throw new Error("Targeted re-research task metadata is missing, oversized or prohibited.");
      }
      if (references.length < 1 || references.length > 8) {
        throw new Error("Targeted re-research requires one to eight exact source references.");
      }
      const seen = new Set();
      for (const reference of references) {
        if (!reference || typeof reference !== "object" || Array.isArray(reference)
          || !["evidence", "calculation", "task", "run", "trace"].includes(reference.type)
          || typeof reference.id !== "string" || !reference.id.trim() || reference.id.length > 160) {
          throw new Error("Targeted re-research source references must contain a permitted type and exact ID.");
        }
        const key = reference.type + ":" + reference.id;
        if (seen.has(key)) throw new Error("Targeted re-research source references must be unique.");
        seen.add(key);
      }
    } else if (!Array.isArray(taskInput.sources) || taskInput.sources.length < 1 || taskInput.sources.length > 3) {
      throw new Error("Data Scout requires 1–3 user-supplied official source records or an explicitly approved targeted re-research request.");
    }
  }
  if (agentId === "quant-strategist") {
    if (!taskInput.calculation || typeof taskInput.calculation !== "object" || Array.isArray(taskInput.calculation)) {
      throw new Error("Quant Strategist requires a calculation object.");
    }
    if (taskInput.sourceBinding !== undefined) {
      const binding = taskInput.sourceBinding;
      if (!binding || typeof binding !== "object" || Array.isArray(binding)
        || typeof binding.sourceTaskId !== "string" || !binding.sourceTaskId.trim() || binding.sourceTaskId.length > 120
        || typeof binding.candidateId !== "string" || !binding.candidateId.trim() || binding.candidateId.length > 120
        || typeof binding.sourceFactId !== "string" || !binding.sourceFactId.trim() || binding.sourceFactId.length > 120) {
        throw new Error("Source-bound Quant work requires exact sourceTaskId, candidateId and sourceFactId references.");
      }
      if (taskInput.calculation.operation !== "scenario_sensitivity"
        || Object.prototype.hasOwnProperty.call(taskInput.calculation, "baseValue")) {
        throw new Error("Source-bound Quant sensitivity must omit baseValue; Browser Agent OS derives it from the exact Risk-passed Data Scout candidate.");
      }
      // Validate the three bounded changes without accepting a caller-supplied base value.
      calculateFinance({ ...taskInput.calculation, baseValue: 1 });
    }
  }
  const reviewTargets = typeof taskInput.targetTaskId === "string" ? [taskInput.targetTaskId] : Array.isArray(taskInput.targetTaskIds) ? taskInput.targetTaskIds : [];
  if (agentId === "risk-auditor" && (reviewTargets.length !== 1 || typeof reviewTargets[0] !== "string" || !reviewTargets[0].trim())) throw new Error("Risk Auditor requires exactly one completed task ID in targetTaskId per verification run.");
  if (agentId === "ux-intelligence" && taskType === "ux_audit") {
    const findings = taskInput.uxObservations ?? taskInput.uiFindings;
    const validFinding = (finding) => typeof finding === "string"
      ? finding.trim().length > 0 && finding.trim().length <= 600
      : Boolean(finding && typeof finding === "object" && !Array.isArray(finding)
        && typeof finding.observation === "string" && finding.observation.trim().length > 0
        && finding.observation.trim().length <= 600);
    if (!Array.isArray(findings) || findings.length < 1 || findings.length > 20 || !findings.every(validFinding)) {
      throw new Error("UX Intelligence requires 1–20 bounded user-supplied UX observations with a non-empty observation field.");
    }
  } else if (agentId === "ux-intelligence") {
    if (taskType === "news_research" && taskInput.newsResearchMode === "verified_data_scout") {
      const query = typeof taskInput.query === "string" ? taskInput.query.trim() : "";
      const allowedKeys = new Set(["newsResearchMode", "query", "autoDispatch"]);
      const prohibited = /\\b(?:place|submit|execute|route|send)\\s+(?:a\\s+)?(?:live\\s+)?(?:trade|order)|\\b(?:change|read|reveal|export|rotate|write)\\s+(?:an?\\s+)?(?:api\\s+)?(?:secrets?|passwords?|credentials?|tokens?)\\b|\\b(?:shell|terminal|production deploy(?:ment)?)\\b/i;
      if (Object.keys(taskInput).some((key) => !allowedKeys.has(key))
        || taskInput.autoDispatch !== false
        || query.length < 2 || query.length > 220 || prohibited.test(query)) {
        throw new Error("UX Intelligence verified news research requires one bounded owner-approved query and remains excluded from automatic dispatch.");
      }
    } else if (taskInput.requestType === "public_news_search") {
      const query = typeof taskInput.query === "string" ? taskInput.query.trim() : "";
      const prohibited = /\b(?:place|submit|execute|route|send)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)|\b(?:change|read|reveal|export|rotate|write)\s+(?:an?\s+)?(?:api\s+)?(?:secrets?|passwords?|credentials?|tokens?)\b|\b(?:shell|terminal|production deploy(?:ment)?)\b/i;
      if (query.length < 2 || query.length > 220 || prohibited.test(query) || taskInput.autoDispatch === true) {
        throw new Error("Public news search requires a bounded 2–220 character research query and must remain manual-only.");
      }
    } else {
      const articles = taskInput.newsArticles;
      const isNewsInput = Array.isArray(articles) && articles.length >= 1 && articles.length <= 3
        && articles.every((article) => article && typeof article === "object" && !Array.isArray(article)
          && typeof article.publisher === "string" && article.publisher.trim().length > 0
          && typeof article.title === "string" && article.title.trim().length > 0
          && typeof article.claim === "string" && article.claim.trim().length > 0
          && typeof article.sourceLocation === "string" && article.sourceLocation.trim().length > 0
          && typeof article.excerpt === "string" && article.excerpt.trim().length > 0);
      if (!isNewsInput) {
        throw new Error("UX Intelligence news triage requires a bounded public_news_search query or 1–3 user-supplied article captures with publisher, title, claim, HTTPS source URL and excerpt.");
      }
    }
  }
  return { toolId };
}
export function calculateFinance(input) {
  const operation = String(input.operation || "");
  const number = (key, min, max) => {
    const value = Number(input[key]);
    if (!Number.isFinite(value) || value < min || value > max) throw new Error(key + " is outside the allowed numeric range.");
    return value;
  };
  const round = (value) => Number(value.toFixed(8));
  let result;
  let formula;
  if (operation === "percent_change") {
    const from = number("fromValue",-1e15,1e15), to = number("toValue",-1e15,1e15);
    if (from === 0) throw new Error("Starting value cannot be zero.");
    formula = "((toValue - fromValue) / abs(fromValue)) * 100";
    result = { percentChange:round(((to-from)/Math.abs(from))*100) };
  } else if (operation === "compound_growth") {
    const principal=number("principal",0,1e15), rate=number("annualRatePercent",-99.9,1000), years=number("years",0,100);
    const periods=input.compoundingPerYear === undefined ? 1 : number("compoundingPerYear",1,365);
    if (!Number.isInteger(periods)) throw new Error("Compounding frequency must be an integer.");
    const factor=1+rate/100/periods;
    if (factor<0) throw new Error("Growth factor cannot be negative.");
    const future=principal*Math.pow(factor,periods*years);
    formula="principal * (1 + annualRatePercent / 100 / periods) ^ (periods * years)";
    result={futureValue:round(future),totalGrowth:round(future-principal)};
  } else if (operation === "loan_payment") {
    const principal=number("principal",0.00000001,1e15), rate=number("annualRatePercent",0,1000), months=number("months",1,1200);
    if (!Number.isInteger(months)) throw new Error("Loan term must be integer months.");
    const monthly=rate/1200, payment=monthly===0?principal/months:principal*monthly/(1-Math.pow(1+monthly,-months));
    formula="P * r / (1 - (1 + r)^(-n))";
    result={monthlyPayment:round(payment),totalPayments:round(payment*months),totalInterest:round(payment*months-principal)};
  } else if (operation === "risk_reward") {
    const direction=String(input.direction||"");
    if (direction!=="long" && direction!=="short") throw new Error("Direction must be long or short.");
    const entry=number("entry",0.00000001,1e15), stop=number("stopLoss",0.00000001,1e15), target=number("target",0.00000001,1e15);
    const risk=direction==="long"?entry-stop:stop-entry, reward=direction==="long"?target-entry:entry-target;
    if(risk<=0||reward<=0)throw new Error("Risk/reward levels are invalid.");
    formula="risk and reward per unit; reward / risk";
    result={riskPerUnit:round(risk),rewardPerUnit:round(reward),rewardToRiskRatio:round(reward/risk)};
  } else if (operation === "scenario_sensitivity") {
    const base=number("baseValue",0,1e15), bull=number("bullChangePercent",-100,1000), normal=number("baseChangePercent",-100,1000), stress=number("stressChangePercent",-100,1000);
    formula="scenarioValue = baseValue * (1 + changePercent / 100)";
    result={scenarios:[{label:"Bull",changePercent:bull,value:round(base*(1+bull/100))},{label:"Base",changePercent:normal,value:round(base*(1+normal/100))},{label:"Stress",changePercent:stress,value:round(base*(1+stress/100))}]};
  } else throw new Error("Unsupported calculation operation.");
  return { operation, formula, inputs:input, result };
}