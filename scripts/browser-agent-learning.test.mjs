import test from "node:test";
import assert from "node:assert/strict";
import {
  isActionableResearchGapRecord,
  assertQueuedResearchFollowupExecutionMatches,
} from "../src/browser-agent-os/research-followup-contract.ts";
import { searchFreeResearch } from "../src/browser-agent-os/free-research-search.mjs";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Evolution Agent proposes bounded evidence-linked improvements, Risk Auditor reviews, and Commander remains the approver", async () => {
  const [runtime, core, mission] = await Promise.all([
    read("src/browser-agent-os/learning-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.match(runtime, /propose zero to three/i);
  assert.match(runtime, /slice\(0, 3\)/);
  assert.match(runtime, /infer\(api, kernel, modelState\.modelId, "commander"/);
  assert.match(runtime, /infer\(api, kernel, modelState\.modelId, "evolution-agent"/);
  assert.match(runtime, /infer\(api, kernel, modelState\.modelId, "risk-auditor"/);
  assert.match(runtime, /Evolution Agent · propose at most three evidence-linked process improvements/);
  assert.match(runtime, /agentId: "evolution-agent", memoryType: "lesson"/);
  assert.match(runtime, /\/memory\?agentId=evolution-agent&limit=60/);
  assert.match(runtime, /priorEvolutionMemory/);
  assert.match(runtime, /at least one different prior mission contain corroborating records/);
  assert.match(runtime, /evolutionMemorySaved/);
  assert.match(runtime, /sourceReferences/);
  assert.match(runtime, /automaticReview: options\.automatic === true/);
  assert.match(runtime, /modelWeightsChanged: false/);
  assert.match(core, /agentId: "evolution-agent", displayName: "Evolution Agent"/);
  const evolutionStart = core.indexOf('agentId: "evolution-agent"');
  const evolutionProfile = core.slice(evolutionStart, core.indexOf("  },", evolutionStart));
  assert.doesNotMatch(evolutionProfile, /tasks\.execute|tools\.execute|schedules\.manage/);
  assert.match(core, /executionEnabled: agent\.agentId !== "evolution-agent"/);
  assert.match(core, /executionMode: agent\.agentId === "evolution-agent" \? "governed-review-only"/);
  assert.match(core, /agentId === "evolution-agent".*advisory-only/);
  assert.match(core, /agentId === "evolution-agent".*cannot claim execution tasks/);
  assert.match(core, /async recordLearningReview/);
  assert.match(core, /Only Commander may create a learning post-mortem/);
  assert.match(core, /Only Commander may approve or reject a doctrine rule/);
  assert.match(core, /Doctrine candidate hash changed after Risk Auditor review/);
  assert.match(core, /Open critical Risk Auditor vetoes block doctrine approval/);
  assert.match(core, /tx\.objectStore\("memories"\)\.add\(memory\)/);
  assert.match(mission, /Run manual post-mortem/);
  assert.match(mission, /Commander approve/);
  assert.match(mission, /Reject candidate/);
});

test("Doctrine can only enter private agent memories after fresh evidence and deterministic calculation checks", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /type === "evidence"/);
  assert.match(core, /type === "calculation"/);
  assert.match(core, /independent recomputation/);
  assert.match(core, /visibility: "private"/);
  assert.match(core, /memoryType: "validated_rule"/);
  assert.doesNotMatch(core, /setInterval|scheduleDoctrineActivation/);
});


test("Evolution targeted research stays inactive until two explicit Commander/owner actions", async () => {
  const [runtime, core, mission] = await Promise.all([
    read("src/browser-agent-os/learning-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.match(runtime, /researchFollowups/);
  assert.match(runtime, /Data Scout only; taskType is finance_research/);
  assert.match(runtime, /source-backed research gap/);
  assert.match(runtime, /Risk Auditor · independently review Data Scout follow-up/);
  assert.match(runtime, /provenanceType: "learning-review-model-output-hash"/);
  assert.match(runtime, /Do not create, assign, queue, claim or execute a task/);
  assert.match(core, /researchFollowups: \{ keyPath: "proposalId"/);
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 9/);
  assert.match(core, /async recordLearningReview/);
  assert.match(core, /Only Commander may create a learning post-mortem/);
  assert.match(core, /async decideResearchFollowup/);
  assert.match(core, /input\.ownerApproval !== true/);
  assert.match(core, /A separate explicit owner action through Commander is required to approve or reject a research follow-up/);
  assert.match(core, /async queueResearchFollowup/);
  assert.match(core, /A separate explicit owner action through Commander is required to queue a Data Scout task/);
  assert.match(core, /researchFollowupId: proposalId/);
  assert.match(core, /autoDispatch: false/);
  assert.match(core, /status: "queued"/);
  assert.match(core, /Execution has not started/);
  assert.match(core, /research_followup_task_queued/);
  assert.match(mission, /Commander \/ owner approve/);
  assert.match(mission, /Queue Data Scout task/);
  assert.match(mission, /This creates a queued task only; it does not start execution/);
  assert.match(mission, /separate Queue action creates a manual Data Scout task only/);
});

test("Research follow-up approval revalidates source hashes and blocks on critical vetoes", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /assertResearchFollowupIntegrity/);
  assert.match(core, /sha256Json\(reviewMaterial\)/);
  assert.match(core, /sha256Json\(proposalMaterial\)/);
  assert.match(core, /sha256Json\(calc\.inputs\) === calc\.inputHash/);
  assert.match(core, /open critical Risk Auditor veto blocks this research follow-up/);
  assert.match(core, /queueClaimId/);
  assert.match(core, /research_followup_queue_recovered/);
  assert.match(core, /research_followup_rejected/);
  assert.match(core, /research_followup_approved/);
});


test("targeted re-research gap predicate rejects resolved evidence and resolved tasks at approval time", () => {
  const cases = [
    [{ type: "evidence", freshness: { status: "stale" } }, true],
    [{ type: "evidence", freshness: { status: "expired" } }, true],
    [{ type: "evidence", freshness: { status: "fresh" } }, false],
    [{ type: "evidence", freshness: "fresh" }, false],
    [{ type: "evidence", freshness: "stale" }, true],
    [{ type: "task", status: "failed", evidenceRefs: [] }, true],
    [{ type: "task", status: "blocked", evidenceRefs: [] }, true],
    [{ type: "task", status: "completed", verificationStatus: "pending", evidenceRefs: ["e1"] }, true],
    [{ type: "task", status: "completed", verificationStatus: "passed", evidenceRefs: ["e1"] }, false],
    [{ type: "task", status: "completed", verificationStatus: "passed", evidenceRefs: [] }, true],
    [{ type: "run", status: "failed" }, true],
    [{ type: "run", status: "recovered" }, true],
    [{ type: "run", status: "completed" }, false],
    [{ type: "trace", eventType: "source_gap_detected", summary: "One filing is missing." }, true],
    [{ type: "trace", eventType: "task_completed", summary: "All sources passed." }, false],
    [{ type: "calculation", status: "valid" }, false],
  ];
  for (const [record, expected] of cases) {
    assert.equal(isActionableResearchGapRecord(record), expected, JSON.stringify(record));
  }

  const resolvedSources = [
    { type: "evidence", freshness: { status: "fresh" } },
    { type: "task", status: "completed", verificationStatus: "passed", evidenceRefs: ["e1"] },
    { type: "run", status: "completed" },
  ];
  assert.equal(resolvedSources.some(isActionableResearchGapRecord), false);
  assert.equal([
    ...resolvedSources,
    { type: "trace", eventType: "research_gap_closed", summary: "The gap was resolved." },
  ].some(isActionableResearchGapRecord), false,
  "A trace that explicitly records gap closure must not keep a follow-up actionable.");
});

test("approval and queue revalidate a currently actionable source gap rather than relying only on an old reference", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const learning = await read("src/browser-agent-os/learning-runtime.ts");
  assert.match(core, /const gapStillExists = sourceReferences\.some/);
  assert.match(core, /The targeted research gap has been resolved or is no longer supported/);
  assert.match(core, /isActionableResearchGapRecord\(/);
  assert.match(learning, /sourceRecords\.some\(isActionableResearchGapRecord\)/);
});


test("Browser Agent OS Chromium acceptance uses the production IndexedDB schema version", async () => {
  const [core, browserAcceptance] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read(".qa/agent-os-indexeddb-browser.mjs"),
  ]);
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION\s*=\s*\d+/);
  assert.match(browserAcceptance, /browserAgentOsSchemaVersion/);
  assert.ok(browserAcceptance.includes('readFile(resolve(process.cwd(), "src/browser-agent-os/core.ts")'));
  assert.doesNotMatch(browserAcceptance, /indexedDB\.open\("darkfinmo-agent-os-browser",\s*\d+\)/);
});

test("Research follow-up queue recovery cannot bypass approval or reuse a mismatched task", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const start = core.indexOf("async queueResearchFollowup(");
  const end = core.indexOf("async decideDoctrine(", start);
  assert.ok(start >= 0 && end > start, "Research follow-up queue handler must remain present.");
  const queue = core.slice(start, end);
  assert.ok(queue.indexOf("proposalStatus") < queue.indexOf("const existingTasks"),
    "Approval state must be checked before an existing task can be recovered.");
  assert.match(queue, /\["approved", "queueing", "queued"\]/);
  assert.match(queue, /await this\.assertResearchFollowupIntegrity\(proposal\)/);
  assert.match(queue, /existingInput\.proposalHash === proposal\.proposalHash/);
  assert.match(queue, /existingInput\.autoDispatch === false/);
  assert.match(queue, /JSON\.stringify\(existingInput\.sourceReferences\) === JSON\.stringify\(proposal\.sourceReferences\)/);
  assert.match(queue, /An existing Data Scout task does not match the approved research proposal/);
  assert.match(queue, /A queued research proposal has no matching Data Scout task/);
});


test("queued research validation route matches only the intended proposal execution path", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const routeStart = core.indexOf("const queuedResearchValidation = route.match(");
  const routeBlockEnd = core.indexOf("if (method === \"GET\" && queuedResearchValidation)", routeStart);
  assert.ok(routeStart >= 0 && routeBlockEnd > routeStart, "Queued research validation route must be registered.");
  const routeBlock = core.slice(routeStart, routeBlockEnd);
  assert.ok(routeBlock.includes('new RegExp("^/learning/research-followups/([^/]+)/validate-queued-task$")'),
    "The implementation must use the exact anchored proposal-validation route.");

  const matcher = new RegExp("^/learning/research-followups/([^/]+)/validate-queued-task$");
  assert.equal("/learning/research-followups/proposal-123/validate-queued-task".match(matcher)?.[1], "proposal-123");
  assert.equal("/learning/research-followups/proposal-123/approve".match(matcher), null);
  assert.equal("/learning/research-followups/a/b/validate-queued-task".match(matcher), null);
});


test("queued research execution accepts only the exact running task from an owner-approved Risk-passed proposal", () => {
  const proposal = {
    missionId: "mission-1",
    status: "queued",
    queuedTaskId: "task-1",
    targetAgentId: "data-scout",
    taskType: "finance_research",
    objective: "Refresh the regulator filing evidence.",
    query: "regulator filing update",
    reason: "The cited evidence expired.",
    expectedEvidence: "Current official filing and its publication date.",
    proposalHash: "sha256:" + "a".repeat(64),
    riskStatus: "passed",
    approvedByAgentId: "commander",
    approvedAt: "2026-12-08T10:00:00.000Z",
    ownerApprovedAt: "2026-12-08T10:00:00.000Z",
    queuedAt: "2026-12-08T10:01:00.000Z",
    sourceReferences: [{ type: "evidence", id: "expired-evidence-1" }],
  };
  const task = {
    taskId: "task-1",
    missionId: "mission-1",
    agentId: "data-scout",
    taskType: "finance_research",
    objective: proposal.objective,
    status: "running",
    input: {
      requestType: "targeted_research_followup",
      targetAgentId: "data-scout",
      researchFollowupId: "proposal-1",
      proposalHash: proposal.proposalHash,
      query: proposal.query,
      reason: proposal.reason,
      expectedEvidence: proposal.expectedEvidence,
      sourceReferences: proposal.sourceReferences,
      autoDispatch: false,
    },
  };
  assert.doesNotThrow(() => assertQueuedResearchFollowupExecutionMatches(
    proposal, task, "proposal-1", "task-1",
  ));

  const rejected = [
    [{ ...proposal, status: "approved" }, task],
    [{ ...proposal, approvedByAgentId: null }, task],
    [{ ...proposal, ownerApprovedAt: null }, task],
    [{ ...proposal, riskStatus: "pending" }, task],
    [{ ...proposal, queuedTaskId: "different-task" }, task],
    [proposal, { ...task, status: "queued" }],
    [proposal, { ...task, agentId: "quant-strategist" }],
    [proposal, { ...task, missionId: "different-mission" }],
    [proposal, { ...task, input: { ...task.input, proposalHash: "sha256:" + "b".repeat(64) } }],
    [proposal, { ...task, input: { ...task.input, query: "different query" } }],
    [proposal, { ...task, input: { ...task.input, autoDispatch: true } }],
    [proposal, { ...task, input: { ...task.input, sourceReferences: [] } }],
  ];
  for (const [invalidProposal, invalidTask] of rejected) {
    assert.throws(() => assertQueuedResearchFollowupExecutionMatches(
      invalidProposal, invalidTask, "proposal-1", "task-1",
    ));
  }
});

test("free targeted research only calls the same-origin search endpoint and filters unsafe or undated leads", async () => {
  const calls = [];
  const payload = {
    status: "ok",
    query: "regulator filing update",
    provider: "Free public web search",
    searchNode: "public-node-1",
    retrievedAt: "2026-12-08T10:05:00.000Z",
    timeRange: "month",
    newsOnlyFallback: false,
    warning: "Search results are unverified leads.",
    results: [
      {
        title: "Official filing announcement",
        url: "https://www.regulator.example/filings/123#section",
        snippet: "The regulator lists a new filing.",
        engine: "Google",
        publishedDate: "2026-12-07",
        publicationDateStatus: "available",
        retrievedAt: "2026-12-08T10:04:00.000Z",
      },
      {
        title: "Unsafe HTTP lead",
        url: "http://unsafe.example/article",
        snippet: "Must be discarded.",
        engine: "Google",
      },
      {
        title: "Local address lead",
        url: "https://127.0.0.1/private",
        snippet: "Must be discarded.",
        engine: "Google",
      },
      {
        title: "Second safe lead",
        url: "https://news.example/story",
        snippet: "A second search snippet.",
        engine: "Bing",
        publishedDate: "not a date",
        publicationDateStatus: "available",
      },
    ],
  };
  const result = await searchFreeResearch("regulator filing update", async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => payload };
  });
  assert.equal(calls.length, 1, "publisher URLs are recorded as leads, not fetched by the agent");
  assert.equal(calls[0].url, "/api/v1/research/search");
  assert.equal(new URL(calls[0].url, "https://darkfinmo.example").search, "");
  assert.equal(calls[0].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].options.body), { query: "regulator filing update" });
  assert.deepEqual(calls[0].options.headers, { "content-type": "application/json", accept: "application/json" });
  assert.equal(calls[0].options.credentials, "same-origin");
  assert.equal(calls[0].options.cache, "no-store");
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].url, "https://www.regulator.example/filings/123");
  assert.equal(result.results[0].publicationDate, "2026-12-07");
  assert.equal(result.results[0].retrievedAt, "2026-12-08T10:04:00.000Z");
  assert.equal(result.results[1].publicationDate, null);
  assert.equal("eventDate" in result.results[0], false);
  assert.equal(result.newsOnlyFallback, false);
});

test("Browser Evolution learning checks its separate advisory BCL assignment", async () => {
  const runtime = await read("src/browser-agent-os/learning-runtime.ts");
  assert.match(runtime, /workUnitType: "learning-review", agentId: "evolution-agent"/);
  assert.match(runtime, /business capability assignment is unavailable/);
  assert.match(runtime, /resolveBusinessCapabilityTaskAssignment/);
  assert.match(runtime, /revalidateQueuedBrowserAgentRoleInference/);
  assert.match(runtime, /\["learning\.review"\]/);
  assert.doesNotMatch(runtime, /learning\.model\.invoke/);
});
