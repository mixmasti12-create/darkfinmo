import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isBrowserLearningReviewEligible } from "../src/browser-agent-os/learning-gate.mjs";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("global page startup initializes a bounded Agent OS runtime in Assist mode without loading a model", async () => {
  const [main, runtime, kernel] = await Promise.all([
    read("src/main.tsx"),
    read("src/browser-agent-os/auto-runtime.ts"),
    read("src/browser-model-kernel.ts"),
  ]);
  assert.match(main, /import\(["']\.\/browser-agent-os\/auto-runtime["']\)/);
  assert.match(runtime, /startBrowserAgentAutoRuntime/);
  assert.match(runtime, /TICK_INTERVAL_MS = 60_000/);
  assert.match(runtime, /createBrowserAgentAutoRuntime/);
  assert.match(runtime, /autoStart\?: boolean/);
  assert.match(runtime, /this\.dependencies\.getModelStatus\(\)/);
  assert.match(runtime, /document\.visibilityState !== "visible"/);
  assert.match(runtime, /navigator\.locks\?\.request/);
  assert.match(runtime, /ifAvailable: true/);
  assert.match(runtime, /this\.dependencies\.runAgentTask\(/);
  assert.match(runtime, /await import\(["']\.\.\/browser-model-kernel["']\)/);
  assert.doesNotMatch(runtime, /\.load\(modelStatus|kernel\.load\(/, "Automatic runtime must not download or initialise a model.");
  assert.match(runtime, /stop\(\): void/);
  assert.match(kernel, /async load\(/);
});

test("only tasks explicitly marked for automatic dispatch are eligible for the page runtime", async () => {
  const runtime = await read("src/browser-agent-os/auto-runtime.ts");
  assert.match(runtime, /input\?\.autoDispatch === true/);
  assert.match(runtime, /task\.status === "queued"/);
  assert.match(runtime, /taskId: selected\.task\.taskId/);
  assert.match(runtime, /autoDispatchOnly: true/);
  assert.match(runtime, /SPECIALIST_IDS\.includes/);
  assert.match(runtime, /one specialist per interval/);
  assert.match(runtime, /MAX_AUTO_SOURCES = 3/);
  assert.match(runtime, /sourceLeads\(report\)/);
  assert.match(runtime, /OFFICIAL_FINANCE_HOSTS/);
  assert.match(runtime, /FINANCIAL_NEWS_PUBLISHER_HOSTS/);
  assert.match(runtime, /approvedFinanceSource/);
  assert.match(runtime, /Unverified search lead:/);
  assert.match(runtime, /Date.parse\(retrievedAtRaw\)/);
  assert.doesNotMatch(runtime, /const retrievedAtUtc = new Date\(\)\.toISOString\(\)/, "Do not replace source retrieval provenance with browser time.");
  assert.match(runtime, /network is offline/i);
  assert.match(runtime, /this\.stopped = true/);
});

test("financial search results are handed to the autonomous team only after a validated report is returned", async () => {
  const [panel, runtime] = await Promise.all([
    read("src/market-history-panel.tsx"),
    read("src/browser-agent-os/auto-runtime.ts"),
  ]);
  const validation = panel.indexOf("if (!isIntelligenceReport(payload))");
  const reportSet = panel.indexOf("setReport(enrichedReport)");
  const dispatch = panel.indexOf("darkfinmo:research-report-ready");
  assert.ok(
    validation >= 0 && reportSet > validation && dispatch > reportSet,
    "Only a validated, enriched report should be displayed and handed to the autonomous team.",
  );
  assert.match(runtime, /darkfinmo:research-report-ready/);
  assert.match(runtime, /\/missions/);
  assert.match(runtime, /data-scout/);
  assert.match(runtime, /ux-intelligence/);
  assert.match(runtime, /taskType: "news_research"/);
  assert.match(runtime, /requestType: "public_news_search"/);
  assert.match(runtime, /autoDispatch: true/);
  assert.doesNotMatch(runtime, /newsArticles: publisherLeads\.map/);
  assert.match(runtime, /risk-auditor/);
  assert.match(runtime, /targetTaskId: task\.taskId/);
});

test("Mission Control exposes a pause/resume control and reports the actual page runtime state", async () => {
  const mission = await read("src/mission-control.tsx");
  assert.match(mission, /subscribeBrowserAgentAutoRuntime/);
  assert.match(mission, /getBrowserAgentAutoRuntimeStatus/);
  assert.match(mission, /setBrowserAgentAutoRuntimeEnabled/);
  assert.match(mission, /Pause auto-run/);
  assert.match(mission, /Enable auto-run/);
  assert.match(mission, /autoRuntimeStatus\.message/);
  assert.match(mission, /at most one queued specialist task at a time/);
});


test("completed auto-dispatched research missions trigger one governed learning review after Risk Auditor finishes", async () => {
  const [runtime, learning, gate] = await Promise.all([
    read("src/browser-agent-os/auto-runtime.ts"),
    read("src/browser-agent-os/learning-runtime.ts"),
    read("src/browser-agent-os/learning-gate.mjs"),
  ]);
  assert.match(runtime, /runBrowserLearningReview/);
  assert.match(runtime, /\/learning\/reviews\?limit=120/);
  assert.match(runtime, /isBrowserLearningReviewEligible/);
  assert.match(runtime, /isBrowserLearningReviewEligible\(tasks\)/);
  assert.match(gate, /primaryResearchTasks/);
  assert.match(gate, /completedQuantTasks/);
  assert.match(gate, /allTasksTerminal/);
  assert.match(runtime, /recentLearningAttempts/);
  assert.match(runtime, /10 \* 60_000/);
  assert.match(runtime, /\{ automatic: true \}/);
  assert.match(runtime, /All candidates remain inactive until Commander approval/);
  assert.match(learning, /automaticReview: options\.automatic === true/);
  assert.match(learning, /modelWeightsChanged: false/);
  assert.match(runtime, /No eligible automatic finance tasks or completed missions awaiting learning review/);
});

test("completed auto-dispatched Quant calculations receive their own Risk review before Evolution learning", async () => {
  const [runtime, gate] = await Promise.all([
    read("src/browser-agent-os/auto-runtime.ts"),
    read("src/browser-agent-os/learning-gate.mjs"),
  ]);
  const reviewStart = runtime.indexOf("private async enqueueRiskReviews");
  const reviewEnd = runtime.indexOf("private async runDueLearningReview", reviewStart);
  assert.ok(reviewStart >= 0 && reviewEnd > reviewStart, "The automatic Risk review gate must exist.");
  const enqueue = runtime.slice(reviewStart, reviewEnd);
  assert.match(enqueue, /task\.agentId === "quant-strategist"/);
  assert.match(enqueue, /task\.taskType === "finance_calculation"/);
  assert.match(enqueue, /candidate\.input\?\.targetTaskId === task\.taskId/);
  assert.match(enqueue, /"Quant Strategist"/);
  assert.match(enqueue, /"deterministic calculation artifact"/);

  const learningStart = runtime.indexOf("private async runDueLearningReview");
  const learningEnd = runtime.indexOf("async tick(): Promise<void>", learningStart);
  const learning = runtime.slice(learningStart, learningEnd);
  assert.match(runtime, /isBrowserLearningReviewEligible/);
  assert.match(learning, /isBrowserLearningReviewEligible\(tasks\)/);
  assert.match(gate, /task\.verificationStatus === "passed"/);
  assert.match(gate, /review\.input\.targetTaskId === task\.taskId/);
});

const reviewedLifecycleTasks = () => {
  const specialistTasks = [
    { taskId: "scout-task", agentId: "data-scout", taskType: "finance_research", status: "completed", verificationStatus: "passed", input: { autoDispatch: true } },
    { taskId: "ux-task", agentId: "ux-intelligence", taskType: "news_research", status: "completed", verificationStatus: "passed", input: { autoDispatch: true } },
    { taskId: "quant-task", agentId: "quant-strategist", taskType: "finance_calculation", status: "completed", verificationStatus: "passed", input: { autoDispatch: true } },
  ];
  const riskReviews = specialistTasks.map((task, index) => ({
    taskId: "risk-task-" + index,
    agentId: "risk-auditor",
    taskType: "risk_review",
    status: "completed",
    input: { autoDispatch: true, targetTaskId: task.taskId },
  }));
  return [...specialistTasks, ...riskReviews];
};

test("Evolution learning is eligible only after exact completed Risk reviews pass all completed research and Quant outputs", () => {
  assert.equal(isBrowserLearningReviewEligible(reviewedLifecycleTasks()), true);
});

test("a completed Risk task cannot approve a target whose verification status failed", () => {
  const tasks = reviewedLifecycleTasks();
  tasks.find((task) => task.taskId === "quant-task").verificationStatus = "failed";
  assert.equal(isBrowserLearningReviewEligible(tasks), false);
});

test("a missing or mismatched exact-task Risk review blocks Evolution learning", () => {
  const missing = reviewedLifecycleTasks().filter((task) => task.taskId !== "risk-task-2");
  assert.equal(isBrowserLearningReviewEligible(missing), false);

  const mismatched = reviewedLifecycleTasks();
  mismatched.find((task) => task.taskId === "risk-task-2").input.targetTaskId = "some-other-task";
  assert.equal(isBrowserLearningReviewEligible(mismatched), false);
});

test("non-terminal work blocks Evolution learning even when completed outputs passed Risk review", () => {
  const tasks = reviewedLifecycleTasks();
  tasks.push({
    taskId: "queued-task",
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    status: "queued",
    input: { autoDispatch: true },
  });
  assert.equal(isBrowserLearningReviewEligible(tasks), false);
});

test("a terminal failed Quant task remains an auditable failure and does not masquerade as completed output", () => {
  const tasks = reviewedLifecycleTasks();
  tasks.push({
    taskId: "failed-quant-task",
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    status: "failed",
    input: { autoDispatch: true },
  });
  assert.equal(isBrowserLearningReviewEligible(tasks), true);
});

test("fresh browser profiles remain in Assist mode until auto-run is explicitly enabled", async () => {
  const [runtime, mission] = await Promise.all([
    read("src/browser-agent-os/auto-runtime.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.match(runtime, /return stored === null \? false : stored === "true";/);
  assert.match(runtime, /catch \{\s*return false;/);
  assert.match(runtime, /if \(!this\.enabled\) \{\s*this\.setState\("paused", "Assist mode is active\./);
  assert.match(mission, /Assist mode is the default/);
  assert.match(mission, /Assist mode · auto-run paused/);
});

test("Playwright acceptance verifies Assist mode by default and explicit auto-run opt-in", async () => {
  const browser = await read(".qa/agent-os-browser.mjs");
  assert.ok(browser.includes('page.getByText("Assist mode · auto-run paused"'));
  assert.ok(browser.includes('page.getByRole("button", { name: "Enable auto-run", exact: true })'));
  assert.ok(browser.includes('page.getByText("Autonomous finance mode enabled"'));
  assert.ok(browser.includes('page.getByRole("button", { name: "Pause auto-run", exact: true })'));
  assert.ok(browser.includes("await pauseAutoRun.click()"));
});

test("publisher news leads enter the same auto-dispatched UX → Data Scout → Risk → UX workflow", async () => {
  const [runtime, execution, core, contract, gate] = await Promise.all([
    read("src/browser-agent-os/auto-runtime.ts"),
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/browser-agent-os/runtime-contract.mjs"),
    read("src/browser-agent-os/learning-gate.mjs"),
  ]);
  assert.ok(runtime.includes('"reuters.com"'));
  assert.ok(runtime.includes('"ft.com"'));
  assert.ok(runtime.includes("sourceCategory: approved.category"));
  assert.ok(runtime.includes('publisherLeads = leads.filter((item) => item.sourceCategory === "publisher")'));
  assert.ok(runtime.includes('agentId: "ux-intelligence"'));
  assert.ok(runtime.includes('taskType: "news_research"'));
  assert.ok(runtime.includes('taskType: "news_research",\n          priority: 5'));
  assert.ok(runtime.includes('requestType: "public_news_search"'));
  assert.ok(runtime.includes("autoDispatch: true"));
  assert.ok(runtime.includes("limit: 3"));
  assert.ok(runtime.includes("if (publisherLeads.length)"));
  assert.ok(runtime.includes("if (officialLeads.length)"));
  assert.ok(runtime.includes("sources: officialLeads"));
  assert.ok(!runtime.includes("else if (officialLeads.length)"));
  assert.ok(!runtime.includes("newsArticles: publisherLeads.map"));
  assert.ok(execution.includes('status: "awaiting_data_scout"'));
  assert.ok(execution.includes('status: "awaiting_risk_review"'));
  assert.ok(execution.includes("consumeVerifiedDataScoutBrief"));
  assert.ok(execution.includes("autoDispatch: ${publicNewsAutoDispatch}"));
  assert.ok(execution.includes("parentInput.autoDispatch !== input.autoDispatch"));
  assert.ok(core.includes("Public-news delegation must create exactly one matching Data Scout child"));
  assert.ok(core.includes("childInput.autoDispatch !== parentInput.autoDispatch"));
  assert.ok(contract.includes("explicit inherited autoDispatch boolean"));
  assert.ok(gate.includes("review.input.targetTaskId === task.taskId"));
  assert.ok(gate.includes('task.verificationStatus === "passed"'));
});

test("explicit auto-run opt-in fails closed when browser storage cannot persist the preference", async () => {
  const runtime = await read("src/browser-agent-os/auto-runtime.ts");
  const methodStart = runtime.indexOf("  setEnabled(enabled: boolean): void {");
  const methodEnd = runtime.indexOf("\n  private readonly onVisibilityChange", methodStart);
  assert.ok(methodStart >= 0 && methodEnd > methodStart, "The runtime opt-in method must exist.");
  const method = runtime.slice(methodStart, methodEnd);
  assert.match(method, /window\.localStorage\.setItem\(STORAGE_KEY, "true"\)/);
  assert.match(method, /window\.localStorage\.getItem\(STORAGE_KEY\) === "true"/);
  assert.match(method, /if \(!optInPersisted\)/);
  assert.match(method, /this\.enabled = false/);
  assert.match(method, /state: "paused"/);
  assert.match(method, /this\.timer = null/);
  assert.match(method, /this\.emit\(\);\s*return;/);
  assert.ok(method.indexOf("if (!optInPersisted)") < method.indexOf("window.setInterval"),
    "The runtime must reject an unpersisted opt-in before it starts a timer.");
});

test("research auto-enqueue retries mission-creation failures without duplicating in-flight or created missions", async () => {
  const runtime = await read("src/browser-agent-os/auto-runtime.ts");
  assert.match(runtime, /private inFlightResearchQueries = new Set<string>\(\)/);

  const start = runtime.indexOf("private async queueResearchReport");
  const end = runtime.indexOf("private async enqueueRiskReviews", start);
  assert.ok(start >= 0 && end > start, "The bounded research enqueue method must exist.");
  const method = runtime.slice(start, end);
  assert.match(method, /this\.inFlightResearchQueries\.has\(key\)/);
  assert.match(method, /this\.inFlightResearchQueries\.add\(key\)/);
  assert.match(method, /this\.inFlightResearchQueries\.delete\(key\)/);

  const missionCreated = method.indexOf('const mission = await api<{ missionId: string }>("\/missions"');
  const cooldownStarted = method.indexOf("this.recentQueries.set(key, Date.now())");
  assert.ok(missionCreated >= 0 && cooldownStarted > missionCreated,
    "The duplicate-suppression cooldown must begin only after mission creation succeeds.");
  assert.ok(method.indexOf("finally") > cooldownStarted,
    "The in-flight reservation must always be released.");
});
