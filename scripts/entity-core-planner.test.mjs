import test from "node:test";
import assert from "node:assert/strict";
import { planEntityCoreRequest } from "../src/entity-core-planner.mjs";

const fixedNow = new Date("2026-12-04T12:00:00.000Z");

test("planner chooses a general conversation plan without inventing research", () => {
  const result = planEntityCoreRequest({ query: "Explain how photosynthesis works" }, fixedNow);
  assert.equal(result.domain, "general");
  assert.equal(result.route, "conversation-assistance");
  assert.equal(result.capabilityId, "general.conversation-assistance");
  assert.equal(result.shouldResearch, false);
  assert.equal(result.approvalGate, "local-model-opt-in");
  assert.ok(result.plan.steps.length >= 1);
});

test("planner selects public research and records provenance steps for an explicit research request", () => {
  const result = planEntityCoreRequest({ query: "Research the latest battery recycling developments" }, fixedNow);
  assert.equal(result.route, "public-web-research");
  assert.equal(result.shouldResearch, true);
  assert.ok(result.plan.steps.some((step) => step.stepId === "preserve-provenance"));
});

test("planner recognizes plain search and search-for wording as explicit public research", () => {
  for (const query of [
    "Search for battery recycling developments",
    "Please search battery recycling developments",
    "Search the web for public transport accessibility research",
    "Search for recent public information about ocean plastics",
  ]) {
    const result = planEntityCoreRequest({ query }, fixedNow);
    assert.equal(result.domain, "general", query);
    assert.equal(result.route, "public-web-research", query);
    assert.equal(result.shouldResearch, true, query);
  }
});

test("planner runs Finance & News research directly instead of waiting for an unstarted Commander mission", () => {
  const result = planEntityCoreRequest({
    query: "Summarize the latest RBI monetary policy decision",
    financeDomain: true,
  }, fixedNow);
  assert.equal(result.domain, "finance-news");
  assert.equal(result.route, "finance-news-direct-research");
  assert.equal(result.capabilityId, "finance-news.direct-research");
  assert.equal(result.approvalGate, "user-action");
  assert.ok(result.shouldResearch);
  assert.ok(result.plan.steps.some((step) => step.stepId === "resolve-instrument"));
  assert.ok(result.plan.steps.some((step) => step.stepId === "produce-analysis-and-scenarios"));
  assert.equal(result.plan.steps.some((step) => step.stepId === "await-human-acceptance"), false);
});

test("planner recognizes ticker-only finance inputs without making tickers the platform identity", () => {
  const result = planEntityCoreRequest({ query: "SBC" }, fixedNow);
  assert.equal(result.route, "finance-news-direct-research");
  assert.equal(result.domain, "finance-news");
});

test("planner gives explicit connector reads precedence over financial keywords", () => {
  const github = planEntityCoreRequest({
    query: "Inspect the selected repository's finance module and recent pull checks",
    connectorIntent: "github",
    financeDomain: true,
  }, fixedNow);
  assert.equal(github.domain, "general");
  assert.equal(github.capabilityId, "general.github-readonly");
  assert.equal(github.route, "github-readonly");
  const combined = planEntityCoreRequest({
    query: "Compare selected GitHub repository and Render service diagnostics",
    connectorIntent: "both",
  }, fixedNow);
  assert.equal(combined.capabilityId, "general.connected-app-review");
  assert.deepEqual(combined.plan.steps.map((step) => step.stepId), [
    "resolve-selected-resources", "read-github-evidence", "read-render-evidence", "synthesize-readonly-evidence",
  ]);
});

test("planner recognizes local UX and task-history skills and preserves a pending UX task", () => {
  const ux = planEntityCoreRequest({ query: "Review the accessibility and mobile layout of this interface" }, fixedNow);
  assert.equal(ux.capabilityId, "general.first-party-experience-review");
  assert.equal(ux.shouldResearch, false);
  const acronymOnly = planEntityCoreRequest({ query: "Explain the UI, URL and HTTP status codes" }, fixedNow);
  assert.equal(acronymOnly.domain, "general");
  assert.equal(acronymOnly.route, "conversation-assistance");
  const resumed = planEntityCoreRequest({
    query: "Here are the observations from the product flow and error states.",
    pendingCapabilityId: "general.first-party-experience-review",
    financeDomain: true,
    researchEnabled: true,
  }, fixedNow);
  assert.equal(resumed.route, "first-party-experience-review");
  assert.equal(resumed.domain, "general");
  assert.equal(resumed.shouldResearch, false);
  const activity = planEntityCoreRequest({ query: "Show my recent task activity" }, fixedNow);
  assert.equal(activity.capabilityId, "general.local-evidence-memory");
  assert.equal(activity.route, "local-task-history");
});

test("planner selects bounded local document analysis when files are attached", () => {
  const result = planEntityCoreRequest({ query: "Explain these notes", hasAttachments: true }, fixedNow);
  assert.equal(result.capabilityId, "general.local-document-analysis");
  assert.equal(result.route, "local-document-analysis");
  assert.equal(result.approvalGate, "user-action");
});

test("planner rejects empty and oversized request inputs", () => {
  assert.throws(() => planEntityCoreRequest({ query: " " }), /1 to 4,000 characters/);
  assert.throws(() => planEntityCoreRequest({ query: "x".repeat(4001) }), /1 to 4,000 characters/);
  assert.throws(() => planEntityCoreRequest(null), /must be an object/);
});

test("planner accounts for research requested alongside local attachments", () => {
  const result = planEntityCoreRequest({
    query: "Research current information and compare it with these notes",
    hasAttachments: true,
    researchEnabled: true,
  }, fixedNow);
  assert.equal(result.route, "local-document-analysis");
  assert.equal(result.shouldResearch, true);
  assert.ok(result.plan.steps.some((step) => step.stepId === "search-public-sources"));
  assert.ok(result.plan.steps.some((step) => step.stepId === "preserve-source-provenance"));
});

test("Finance plan states that attached file content stays in Entity Core", () => {
  const result = planEntityCoreRequest({
    query: "Research the latest RBI policy release",
    financeDomain: true,
    hasAttachments: true,
  }, fixedNow);
  assert.ok(result.plan.steps.some((step) => step.stepId === "keep-attachments-local"));
});

test("explicit research about programming topics routes to Data Scout unless a code change is requested", () => {
  const technicalResearch = planEntityCoreRequest({
    query: "Research mutex locks in programming and cite sources.",
  }, fixedNow);
  assert.equal(technicalResearch.route, "public-web-research");
  assert.equal(technicalResearch.capabilityId, "general.public-web-research");
  assert.equal(technicalResearch.shouldResearch, true);
  assert.equal(technicalResearch.codeRelated, false);

  const mixedTask = planEntityCoreRequest({
    query: "Research the latest Python API and write a migration example.",
  }, fixedNow);
  assert.equal(mixedTask.route, "coding-assistance");
  assert.equal(mixedTask.shouldResearch, true);
  assert.equal(mixedTask.codeRelated, true);
});

test("planner selects local coding assistance for code generation and read-only review for attached source", () => {
  const generated = planEntityCoreRequest({ query: "Write a Python function that validates an email address" }, fixedNow);
  assert.equal(generated.route, "coding-assistance");
  assert.equal(generated.capabilityId, "general.coding-assistance");
  assert.equal(generated.approvalGate, "local-model-opt-in");
  const reviewed = planEntityCoreRequest({ query: "Review this TypeScript code", hasAttachments: true }, fixedNow);
  assert.equal(reviewed.route, "source-code-review");
  assert.equal(reviewed.capabilityId, "general.local-document-analysis");
  assert.ok(reviewed.plan.steps.some((step) => step.stepId === "inspect-without-execution"));
  assert.ok(reviewed.plan.steps.some((step) => step.stepId === "propose-patch-and-tests"));
});

test("coding intent outranks UX review wording but not selected repository routing or activity review", () => {
  const uiCode = planEntityCoreRequest({ query: "Review the UI code for accessibility and layout", hasAttachments: true }, fixedNow);
  assert.equal(uiCode.route, "source-code-review");
  const repository = planEntityCoreRequest({ query: "Fix the code in my selected GitHub repository", connectorIntent: "github" }, fixedNow);
  assert.equal(repository.capabilityId, "general.github-readonly");
  assert.equal(repository.codeRelated, true);
  const activity = planEntityCoreRequest({ query: "Show my recent code task activity" }, fixedNow);
  assert.equal(activity.route, "local-task-history");
  assert.equal(activity.codeRelated, false);
});

test("planner recognizes source-code attachments without requiring code keywords", () => {
  const source = planEntityCoreRequest({
    query: "Explain this file",
    hasAttachments: true,
    containsSourceCode: true,
  }, fixedNow);
  assert.equal(source.route, "source-code-review");
  assert.equal(source.capabilityId, "general.local-document-analysis");
  assert.equal(source.codeRelated, true);
  const ux = planEntityCoreRequest({
    query: "Review the accessibility and mobile UX of these observations",
    hasAttachments: true,
    containsSourceCode: true,
  }, fixedNow);
  assert.equal(ux.route, "first-party-experience-review");
  assert.equal(ux.experienceReviewRequested, true);
});

test("Finance & News automatically researches macro and cross-asset questions without requiring research wording", () => {
  const macro = planEntityCoreRequest({
    query: "Compare GDP growth and inflation across India and the United States",
    financeDomain: true,
  }, fixedNow);
  assert.equal(macro.domain, "finance-news");
  assert.equal(macro.route, "finance-news-direct-research");
  assert.equal(macro.shouldResearch, true);

  const commodities = planEntityCoreRequest({
    query: "Explain the drivers of crude oil and gold prices",
    financeDomain: true,
  }, fixedNow);
  assert.equal(commodities.shouldResearch, true);

  const personal = planEntityCoreRequest({
    query: "Help me plan my salary, income and monthly budget",
    financeDomain: true,
  }, fixedNow);
  assert.equal(personal.shouldResearch, false, "Personal finance wording must not trigger public financial research automatically.");
});

test("planner detects tickers embedded in natural-language research questions", () => {
  const result = planEntityCoreRequest({ query: "Find the latest company news and analysis for AAPL" }, fixedNow);
  assert.equal(result.domain, "finance-news");
  assert.equal(result.route, "finance-news-direct-research");
  assert.equal(result.shouldResearch, true);
});
test("planner routes a ticker embedded in a research sentence through Finance & News", () => {
  const result = planEntityCoreRequest({ query: "Find the latest company news and analysis for AAPL" }, fixedNow);
  assert.equal(result.domain, "finance-news");
  assert.equal(result.capabilityId, "finance-news.direct-research");
  assert.equal(result.route, "finance-news-direct-research");
  assert.equal(result.shouldResearch, true);
  assert.equal(result.approvalGate, "user-action");
});
test("planner does not misclassify common all-caps finance stop words as stock symbols", () => {
  const result = planEntityCoreRequest({ query: "US" }, fixedNow);
  assert.equal(result.domain, "general");
});


test("planner routes the explicit complex Quant benchmark through a separate owner-initiated Entity Core task", () => {
  for (const query of [
    "Run the Entity Core complex Quant finance benchmark",
    "Execute Quant complex benchmark",
  ]) {
    const result = planEntityCoreRequest({ query }, fixedNow);
    assert.equal(result.domain, "finance-news");
    assert.equal(result.capabilityId, "finance-news.direct-research");
    assert.equal(result.route, "entity-core-quant-complex-benchmark");
    assert.equal(result.shouldResearch, false);
    assert.equal(result.approvalGate, "user-action");
    assert.deepEqual(result.plan.steps.map((step) => [
      step.stepId, step.agentId, step.executorId, step.dependsOn,
    ]), [
      ["run-entity-core-quant-complex-benchmark", "quant-strategist", "entity-core-finance-news-quant", []],
      ["audit-entity-core-quant-complex-benchmark", "risk-auditor", "entity-core-finance-news-risk-audit", ["run-entity-core-quant-complex-benchmark"]],
    ]);
  }
  const standard = planEntityCoreRequest({ query: "Run the Entity Core standard Quant finance benchmark" }, fixedNow);
  assert.equal(standard.route, "entity-core-quant-standard-benchmark",
    "complexity-specific planning must not capture standard benchmark requests");
});

test("planner routes the explicit standard Quant benchmark through a dedicated owner-initiated Entity Core task", () => {
  const result = planEntityCoreRequest({
    query: "Run the Entity Core standard Quant finance benchmark",
  }, fixedNow);
  assert.equal(result.domain, "finance-news");
  assert.equal(result.capabilityId, "finance-news.direct-research");
  assert.equal(result.route, "entity-core-quant-standard-benchmark");
  assert.equal(result.shouldResearch, false);
  assert.equal(result.approvalGate, "user-action");
  assert.deepEqual(result.plan.steps.map((step) => [
    step.stepId, step.agentId, step.executorId, step.dependsOn,
  ]), [
    ["run-entity-core-quant-standard-benchmark", "quant-strategist", "entity-core-finance-news-quant", []],
    ["audit-entity-core-quant-standard-benchmark", "risk-auditor", "entity-core-finance-news-risk-audit", ["run-entity-core-quant-standard-benchmark"]],
  ]);
});
