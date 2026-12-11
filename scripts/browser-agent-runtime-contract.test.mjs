import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { collectPublicNewsEvidence } from "../src/browser-agent-os/news-search-workflow.mjs";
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
  assert.throws(() => validateTaskInputs("data-scout", {}), /user-supplied official source records, an explicitly approved targeted re-research request, or a bounded owner-requested public-news query/);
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
  assert.deepEqual(validateTaskInputs("ux-intelligence", {
    requestType: "public_news_search",
    query: "Latest RBI monetary policy and Indian banking developments",
    limit: 3,
    autoDispatch: false,
  }, "news_research"), { toolId: "news-source-triage" });
  assert.deepEqual(validateTaskInputs("ux-intelligence", {
    requestType: "public_news_search",
    query: "RBI policy",
    limit: 3,
    autoDispatch: true,
  }, "news_research"), { toolId: "news-source-triage" });
  assert.throws(() => validateTaskInputs("ux-intelligence", {
    requestType: "public_news_search", query: "RBI policy",
  }, "news_research"), /explicit owner-selected dispatch mode/);
  assert.throws(() => validateTaskInputs("ux-intelligence", {
    requestType: "public_news_search", query: "submit a live trade now", autoDispatch: false,
  }, "news_research"), /result limit from 1 to 3/);
  assert.throws(() => validateTaskInputs("ux-intelligence", {
    requestType: "public_news_search", query: "RBI policy", limit: 4, autoDispatch: false,
  }, "news_research"), /result limit from 1 to 3/);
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


test("owner-requested public news requires an exact Data Scout child and an inherited dispatch mode", () => {
  const taskInput = {
    requestType: "owner_public_news_research",
    targetAgentId: "data-scout",
    query: "Latest RBI policy and Indian banking developments",
    limit: 3,
    autoDispatch: false,
  };
  assert.deepEqual(validateTaskInputs("data-scout", taskInput, "finance_research"), { toolId: "public-web-search" });
  assert.deepEqual(validateTaskInputs("data-scout", { ...taskInput, autoDispatch: true }, "finance_research"), { toolId: "public-web-search" });
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, autoDispatch: undefined }, "finance_research"), /explicit inherited autoDispatch boolean/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, targetAgentId: "ux-intelligence" }, "finance_research"), /restricted to Data Scout/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, limit: 4 }, "finance_research"), /result limit from 1 to 3/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, query: "submit a live trade now" }, "finance_research"), /result limit from 1 to 3/);
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, requestType: "other" }, "finance_research"), /user-supplied official source records, an explicitly approved targeted re-research request, or a bounded owner-requested public-news query/);
  assert.throws(() => validateTaskInputs("data-scout", taskInput, "risk_review"), /only supports finance_research/);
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
  assert.throws(() => validateTaskInputs("data-scout", { ...taskInput, requestType: "other" }, "finance_research"), /user-supplied official source records, an explicitly approved targeted re-research request, or a bounded owner-requested public-news query/);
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


test("UX Intelligence searches only approved public news sources and records unverified page provenance", async () => {
  const recorded = [];
  const result = await collectPublicNewsEvidence("RBI policy and Indian banking developments", {
    taskId: "task-public-news",
    runId: "run-public-news",
    search: async (query) => ({
      query,
      provider: "Free public search",
      searchNode: "fixture",
      retrievedAt: "2026-12-10T10:00:00.000Z",
      newsOnlyFallback: false,
      warning: "Search leads are unverified.",
      results: [
        {
          title: "RBI policy update",
          url: "https://www.reuters.com/world/india/rbi-policy-update/",
          snippet: "Search result excerpt only.",
          engine: "Free public search",
          publicationDate: "2026-12-10",
          publicationDateStatus: "available",
          retrievedAt: "2026-12-10T10:00:00.000Z",
        },
        {
          title: "Unapproved source",
          url: "https://example.invalid/private-feed",
          snippet: "Must never enter the evidence ledger.",
          retrievedAt: "2026-12-10T10:00:00.000Z",
        },
      ],
    }),
    isApprovedSourceUrl: (url) => url.endsWith("reuters.com/world/india/rbi-policy-update/"),
    capture: async () => ({
      outcome: "captured",
      page: {
        sourceUrl: "https://www.reuters.com/world/india/rbi-policy-update/",
        finalUrl: "https://www.reuters.com/world/india/rbi-policy-update/",
        canonicalUrl: "https://www.reuters.com/world/india/rbi-policy-update/",
        title: "RBI policy update",
        publishedAt: "2026-12-10",
        publisherDeclaredName: "Reuters",
        publisherAttributionStatus: "self_declared_unverified",
        text: "A".repeat(900),
        retrievedAt: "2026-12-10T10:01:00.000Z",
        limitation: "Page text extraction is unverified.",
      },
    }),
    recordEvidence: async (record) => {
      recorded.push(record);
      return {
        ...record,
        factId: "fact-public-news-" + recorded.length,
        freshness: { status: "fresh" },
        verificationStatus: "unverified_news_lead",
      };
    },
  });

  assert.equal(recorded.length, 1, "unapproved search results must not be persisted");
  assert.equal(recorded[0].taskId, "task-public-news");
  assert.equal(recorded[0].runId, "run-public-news");
  assert.equal(recorded[0].eventDate, null, "event date must not be inferred");
  assert.equal(recorded[0].retrievedAtUtc, "2026-12-10T10:01:00.000Z");
  assert.match(recorded[0].content, /Search retrieval timestamp: 2026-12-10T10:00:00.000Z/);
  assert.match(recorded[0].content, /Event date: not supplied/);
  assert.match(recorded[0].content, /not authenticated/);
  assert.ok(recorded[0].content.includes("Captured public page text (unverified):"));
  assert.equal(result.retrievalMode, "free_public_search_and_page_capture");
  assert.equal(result.articleCount, 1);
  assert.equal(result.pageCaptureCount, 1);
  assert.equal(result.snippetOnlyCount, 0);
  assert.equal(result.excludedSourceCount, 1);
  assert.equal(result.eventDateInferencePerformed, false);
  assert.equal(result.independentCorroborationPerformed, false);
  assert.deepEqual(result.evidence.map((item) => item.factId), ["fact-public-news-1"]);
  assert.equal(result.evidence[0].contentExcerpt.length, 700,
    "the model receives a bounded excerpt from the captured page rather than just an evidence ID");
  assert.equal(result.evidence[0].excerptSource, "captured_public_page_text_unverified");

  await assert.rejects(
    collectPublicNewsEvidence("No allowlisted sources", {
      taskId: "task-empty-news",
      runId: "run-empty-news",
      search: async (query) => ({
        query, provider: "fixture", searchNode: "fixture",
        retrievedAt: "2026-12-10T10:00:00.000Z",
        results: [{
          title: "Disallowed",
          url: "https://example.invalid/story",
          retrievedAt: "2026-12-10T10:00:00.000Z",
        }],
      }),
      isApprovedSourceUrl: () => false,
      capture: async () => { throw new Error("must not capture disallowed host"); },
      recordEvidence: async () => { throw new Error("must not persist disallowed host"); },
    }),
    /no approved finance\/news publisher sources/i,
  );
});


test("UX Intelligence downgrades a public page redirect outside the publisher allowlist to a snippet-only lead", async () => {
  const recorded = [];
  const result = await collectPublicNewsEvidence("Central bank policy headlines", {
    taskId: "task-redirect-news",
    runId: "run-redirect-news",
    search: async (query) => ({
      query, provider: "fixture", searchNode: "fixture",
      retrievedAt: "2026-12-10T11:00:00.000Z",
      results: [{
        title: "Policy headlines",
        url: "https://www.reuters.com/world/india/policy/",
        snippet: "A bounded search result snippet.",
        retrievedAt: "2026-12-10T11:00:00.000Z",
      }],
    }),
    isApprovedSourceUrl: (url) => url.includes("reuters.com"),
    capture: async () => ({
      outcome: "captured",
      page: {
        finalUrl: "https://unapproved.example/redirected-story",
        canonicalUrl: "https://unapproved.example/redirected-story",
        title: "Redirected page",
        text: "This redirected page text must not be stored or passed to the model.".repeat(5),
        publishedAt: "2026-12-10",
        publisherDeclaredName: "Unapproved Publisher",
        publisherAttributionStatus: "self_declared_unverified",
        retrievedAt: "2026-12-10T11:01:00.000Z",
        limitation: "redirect test fixture",
      },
    }),
    recordEvidence: async (row) => {
      recorded.push(row);
      return { ...row, factId: "fact-redirect-only", freshness: { status: "fresh" }, verificationStatus: "unverified_news_lead" };
    },
  });
  assert.equal(result.pageCaptureCount, 0);
  assert.equal(result.snippetOnlyCount, 1);
  assert.equal(result.evidence[0].captureStatus, "search_snippet_only");
  assert.equal(result.evidence[0].captureFailureReason, "redirected_page_outside_finance_news_allowlist");
  assert.equal(result.evidence[0].excerptSource, "search_result_snippet_unverified");
  assert.equal(result.evidence[0].contentExcerpt, "A bounded search result snippet.");
  assert.doesNotMatch(recorded[0].content, /Redirected page text must not be stored/);
});


test("Browser Agent OS revalidates task/run and Commander authority after acquiring the model queue", async () => {
  const [runtime, kernel] = await Promise.all([
    readFile(new URL("../src/browser-agent-os/execution-runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-kernel.ts", import.meta.url), "utf8"),
  ]);
  assert.equal(
    (runtime.match(/authorize: \(\) => revalidateQueuedBrowserTaskInference\(/g) ?? []).length,
    3,
    "standard Quant, complex Quant and specialist task inference must be bound to the live task/run",
  );
  assert.match(runtime, /authorize: \(\) => revalidateQueuedBrowserCommanderInference\(/,
    "Commander planning must re-check the role and task-assignment permissions");
  assert.match(runtime, /run\.runId === expectedRunId[\s\S]*run\.status === "running"/,
    "task inference authorization must match the exact still-running task run");
  assert.match(runtime, /context\.agent\.status === "paused"/,
    "task inference authorization must reject a paused specialist");
  assert.equal(
    (kernel.match(/await options\.authorize\?\.\(\)/g) ?? []).length,
    2,
    "the shared kernel must re-check Agent OS authority immediately before and after provider inference",
  );
});


test("Browser Agent OS Round Table and terminal Evolution inference revalidate each role at the queue boundary", async () => {
  const [learning, roundTable] = await Promise.all([
    readFile(new URL("../src/browser-agent-os/learning-runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-agent-os/round-table-runtime.ts", import.meta.url), "utf8"),
  ]);
  assert.match(learning, /authorize: \(\) => revalidateQueuedBrowserAgentRoleInference\(/,
    "Commander, Evolution and Risk inference must use current role status and permission checks");
  assert.match(learning, /\["learning\.review", "learning\.model\.invoke"\]/,
    "Evolution inference must remain limited to its governed learning permissions");
  assert.equal(
    (roundTable.match(/authorize: \(\) => revalidateQueuedBrowserAgentRoleInference\(/g) ?? []).length,
    1,
    "the shared Round Table model helper must authorize each role at the actual queue boundary",
  );
  assert.equal(
    (roundTable.match(/await modelJson\(api, kernel, state\.modelId,/g) ?? []).length,
    4,
    "both review rounds, Quant revision and Commander closeout must use the guarded helper",
  );
  assert.doesNotMatch(roundTable, /await modelJson\(kernel,/,
    "no Round Table employee inference may bypass queue-time authorization");
});
