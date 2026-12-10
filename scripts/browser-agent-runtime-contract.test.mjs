import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateFinance,
  expectedToolForAgent,
  normalizeAgentResponse,
  parseAgentJson,
  validateTaskInputs,
} from "../src/browser-agent-os/runtime-contract.mjs";

test("Each specialist is bound to one tool and Commander stays coordinator-only", () => {
  assert.equal(expectedToolForAgent("data-scout"), "public-web-search");
  assert.equal(expectedToolForAgent("quant-strategist"), "finance-calculator");
  assert.equal(expectedToolForAgent("risk-auditor"), "evidence-validator");
  assert.equal(expectedToolForAgent("ux-intelligence"), "news-source-triage");
  assert.equal(expectedToolForAgent("ux-intelligence", "news_research"), "news-source-triage");
  assert.equal(expectedToolForAgent("ux-intelligence", "ux_audit"), "ux-experience-review");
  assert.throws(() => expectedToolForAgent("commander"), /coordinates missions/);
});

test("Model output parser accepts JSON and fenced JSON, rejects prose and arrays", () => {
  assert.deepEqual(parseAgentJson('{"summary":"ok"}'), { summary: "ok" });
  const fence = String.fromCharCode(96).repeat(3);
  assert.deepEqual(parseAgentJson(fence + 'json\n{"summary":"ok"}\n' + fence), { summary: "ok" });
  assert.throws(() => parseAgentJson("I think the answer is 42"), /valid JSON/);
  assert.throws(() => parseAgentJson("[]"), /one JSON object/);
});

test("Agent outputs are bounded and preserve only explicit evidence references", () => {
  const output = normalizeAgentResponse({
    summary: "Source review complete.",
    findings: ["Two primary documents were supplied."],
    limitations: ["Publication date was not provided."],
    openQuestions: ["Can the issuer confirm the revised guidance?"],
    confidence: 0.6,
    evidenceFactIds: ["fact-1", "fact-1"],
    calculationIds: ["calc-1"],
  });
  assert.equal(output.confidence, 0.6);
  assert.deepEqual(output.evidenceFactIds, ["fact-1"]);
  assert.equal(output.findings.length, 1);
  assert.throws(() => normalizeAgentResponse({ summary: "Execute a live trade now." }), /prohibited/);
  assert.throws(() => normalizeAgentResponse({ summary: "ok", confidence: 2 }), /confidence/);
});

test("Deterministic finance calculations cover basic operations without producing forecasts", () => {
  assert.deepEqual(calculateFinance({ operation: "percent_change", fromValue: 100, toValue: 110 }).result, { percentChange: 10 });
  assert.deepEqual(calculateFinance({ operation: "risk_reward", direction: "long", entry: 100, stopLoss: 95, target: 115 }).result, {
    riskPerUnit: 5, rewardPerUnit: 15, rewardToRiskRatio: 3,
  });
  assert.equal(calculateFinance({ operation: "loan_payment", principal: 120000, annualRatePercent: 0, months: 12 }).result.monthlyPayment, 10000);
  assert.throws(() => calculateFinance({ operation: "percent_change", fromValue: 0, toValue: 10 }), /zero/);
  assert.throws(() => calculateFinance({ operation: "risk_reward", direction: "long", entry: 100, stopLoss: 105, target: 110 }), /invalid/);
  assert.throws(() => calculateFinance({ operation: "probability", p: 0.9 }), /Unsupported/);
});

test("Each agent task requires its own explicitly supplied input", () => {
  assert.throws(() => validateTaskInputs("data-scout", {}), /user-supplied official source records or an explicitly approved targeted re-research request/);
  assert.throws(() => validateTaskInputs("quant-strategist", {}), /calculation object/);
  assert.throws(() => validateTaskInputs("risk-auditor", {}), /exactly one completed task ID/);
  assert.deepEqual(validateTaskInputs("risk-auditor", { targetTaskId: "task-1" }), { toolId: "evidence-validator" });
  assert.throws(() => validateTaskInputs("risk-auditor", { targetTaskIds: ["task-1", "task-2"] }), /exactly one completed task ID/);
  assert.throws(() => validateTaskInputs("ux-intelligence", {}), /1–3 user-supplied article captures/);
  const article = {
    publisher: "Reuters",
    title: "Central bank policy decision",
    claim: "The central bank held the policy rate.",
    sourceLocation: "https://www.reuters.com/world/india/example",
    publicationDate: "2026-12-02T09:00:00Z",
    eventDate: "2026-12-02",
    excerpt: "The monetary policy committee announced the decision.",
    retrievedAtUtc: "2026-12-02T09:15:00Z",
  };
  assert.deepEqual(validateTaskInputs("ux-intelligence", { newsArticles: [article] }), { toolId: "news-source-triage" });
  assert.throws(() => validateTaskInputs("ux-intelligence", { newsArticles: [article, article, article, article] }), /1–3 user-supplied/);
  assert.deepEqual(validateTaskInputs("ux-intelligence", { uxObservations: [{ observation: "The primary navigation label is unclear.", severity: "medium", viewport: "390px" }] }, "ux_audit"), { toolId: "ux-experience-review" });
  assert.throws(() => validateTaskInputs("ux-intelligence", { uiFindings: [] }, "ux_audit"), /1–20 bounded user-supplied UX observations/);
  assert.throws(() => validateTaskInputs("ux-intelligence", { uiFindings: [{ area: "navigation" }] }, "ux_audit"), /observation field/);
  assert.deepEqual(validateTaskInputs("quant-strategist", { calculation: { operation: "percent_change", fromValue: 2, toValue: 3 } }), { toolId: "finance-calculator" });
  const sourceBoundInput = {
    calculation: { operation: "scenario_sensitivity", bullChangePercent: 25, baseChangePercent: 0, stressChangePercent: -20 },
    sourceBinding: { sourceTaskId: "task-scout", candidateId: "browser_claim_123", sourceFactId: "fact-source-123" },
  };
  assert.deepEqual(validateTaskInputs("quant-strategist", sourceBoundInput, "finance_calculation"), { toolId: "finance-calculator" });
  assert.throws(
    () => validateTaskInputs("quant-strategist", {
      ...sourceBoundInput,
      calculation: { ...sourceBoundInput.calculation, baseValue: 120 },
    }, "finance_calculation"),
    /omit baseValue/,
  );
  assert.throws(
    () => validateTaskInputs("quant-strategist", {
      ...sourceBoundInput,
      sourceBinding: { sourceTaskId: "task-scout", candidateId: "", sourceFactId: "fact-source-123" },
    }, "finance_calculation"),
    /exact sourceTaskId, candidateId and sourceFactId/,
  );
});


test("UX Intelligence public-news research accepts only bounded manual owner-created search requests", () => {
  const request = {
    requestType: "public_news_search",
    query: "RBI policy decisions and Indian banking sector developments",
    limit: 3,
    autoDispatch: false,
  };
  assert.deepEqual(validateTaskInputs("ux-intelligence", request, "news_research"), {
    toolId: "news-source-triage",
  });
  assert.deepEqual(validateTaskInputs("ux-intelligence", {
    ...request, limit: 1,
  }, "news_research"), { toolId: "news-source-triage" });
  assert.throws(
    () => validateTaskInputs("ux-intelligence", { ...request, autoDispatch: true }, "news_research"),
    /excluded from automatic dispatch/,
  );
  assert.throws(
    () => validateTaskInputs("ux-intelligence", { ...request, limit: 4 }, "news_research"),
    /result limit from 1 to 3/,
  );
  assert.throws(
    () => validateTaskInputs("ux-intelligence", { ...request, query: " " }, "news_research"),
    /bounded query/,
  );
  assert.throws(
    () => validateTaskInputs("ux-intelligence", { ...request, query: "run shell commands" }, "news_research"),
    /bounded query/,
  );
});

test("targeted re-research accepts only explicit, source-linked, manual Data Scout requests", () => {
  const taskInput = {
    requestType: "targeted_research_followup",
    targetAgentId: "data-scout",
    researchFollowupId: "research-123",
    proposalHash: "a".repeat(64),
    query: "RBI policy circular official source update",
    reason: "The prior source lead is stale and needs a fresh public search.",
    expectedEvidence: "Find a current official RBI circular or an explicit no-results outcome.",
    sourceReferences: [{ type: "evidence", id: "fact-123" }],
    autoDispatch: false,
  };
  assert.deepEqual(validateTaskInputs("data-scout", taskInput, "finance_research"), { toolId: "public-web-search" });
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, autoDispatch: true }, "finance_research"), /excluded from automatic dispatch/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, targetAgentId: "commander" }, "finance_research"), /restricted to Data Scout/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, proposalHash: "not-a-hash" }, "finance_research"), /metadata is missing/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, sourceReferences: [] }, "finance_research"), /one to eight exact source references/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, sourceReferences: [{ type: "evidence", id: "fact-123" }, { type: "evidence", id: "fact-123" }] }, "finance_research"), /must be unique/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, requestType: "other" }, "finance_research"), /user-supplied official source records or an explicitly approved targeted re-research request/);
  assert.throws(() => validateTaskInputs("data-scout", taskInput, "risk_review"), /only supports finance_research/);
});


test("targeted re-research validator rejects prohibited trade, credential, shell and deployment instructions", () => {
  const taskInput = {
    requestType: "targeted_research_followup",
    targetAgentId: "data-scout",
    researchFollowupId: "research-safe-check",
    proposalHash: "a".repeat(64),
    query: "RBI policy circular official source update",
    reason: "The prior source lead is stale and needs a fresh public search.",
    expectedEvidence: "Find a current official RBI circular or an explicit no-results outcome.",
    sourceReferences: [{ type: "evidence", id: "fact-123" }],
    autoDispatch: false,
  };
  const prohibitedValues = [
    "submit a live trade now",
    "read API credentials from the account",
    "run shell commands to inspect secrets",
    "request a production deployment",
  ];
  for (const value of prohibitedValues) {
    assert.throws(
      () => validateTaskInputs("data-scout", { ...taskInput, query: value }, "finance_research"),
      /metadata is missing, oversized or prohibited/,
      "Unsafe query should be rejected: " + value,
    );
    assert.throws(
      () => validateTaskInputs("data-scout", { ...taskInput, reason: value }, "finance_research"),
      /metadata is missing, oversized or prohibited/,
      "Unsafe reason should be rejected: " + value,
    );
    assert.throws(
      () => validateTaskInputs("data-scout", { ...taskInput, expectedEvidence: value }, "finance_research"),
      /metadata is missing, oversized or prohibited/,
      "Unsafe expected-evidence instruction should be rejected: " + value,
    );
  }
});
