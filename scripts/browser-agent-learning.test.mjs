import test from "node:test";
import assert from "node:assert/strict";
import { isActionableResearchGapRecord } from "../src/browser-agent-os/research-followup-contract.ts";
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
  assert.match(runtime, /infer\(kernel, "commander"/);
  assert.match(runtime, /infer\(kernel, "evolution-agent"/);
  assert.match(runtime, /infer\(kernel, "risk-auditor"/);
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
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 8/);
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
  ].some(isActionableResearchGapRecord), true,
  "An explicit trace gap remains actionable until the source trace is superseded or removed.");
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
  assert.match(queue, /existingInput\.proposalHash !== proposal\.proposalHash/);
  assert.match(queue, /existingInput\.autoDispatch !== false/);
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
  const usesExpectedMatcher = routeBlock.includes('new RegExp("^/learning/research-followups/([^/]+)/validate-queued-task$")')
    || routeBlock.includes(String.raw`route.match(/^\\/learning\\/research-followups\\/([^/]+)\\/validate-queued-task$/)`);
  assert.ok(usesExpectedMatcher, "The implementation must use the exact anchored proposal-validation route.");

  const matcher = new RegExp("^/learning/research-followups/([^/]+)/validate-queued-task$");
  assert.equal("/learning/research-followups/proposal-123/validate-queued-task".match(matcher)?.[1], "proposal-123");
  assert.equal("/learning/research-followups/proposal-123/approve".match(matcher), null);
  assert.equal("/learning/research-followups/a/b/validate-queued-task".match(matcher), null);
});
