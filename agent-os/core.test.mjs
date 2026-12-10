import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAgentOS, DEFAULT_AGENT_PROFILES } from "./core.mjs";
import { validateToolSchema } from "./tool-contracts.mjs";

function fixture(t, now = "2026-11-30T12:00:00.000Z") {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-"));
  const dbPath = join(dir, "agent-os.sqlite");
  const core = createAgentOS({ dbPath, now: () => new Date(now) });
  t.after(() => { try { core.close(); } catch {} rmSync(dir, { recursive: true, force: true }); });
  return { core, dbPath, dir };
}
function createQueuedTask(core, agentId = "data-scout") {
  const mission = core.createMission({ objective: "Research official monetary policy statements." });
  const taskType = agentId === "quant-strategist" ? "finance_calculation" : "finance_research";
  const objective = agentId === "quant-strategist"
    ? "Calculate a bounded financial sensitivity from supplied values."
    : "Collect and record the latest eligible central-bank publication.";
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId, requestedByAgentId: "commander",
    taskType, objective,
    input: { region: "IN" },
  });
  return { mission, task };
}
function verifyWithInvocationBoundRisk(core, { missionId, targetTaskId, passed = true } = {}) {
  const target = core.getMission(missionId)?.tasks.find(item => item.taskId === targetTaskId);
  assert.ok(target, "target task must exist in the selected mission");
  assert.equal(target.status, "completed");
  const artifact = core.listArtifacts(missionId).find(item => item.taskId === targetTaskId);
  assert.ok(artifact, "completed target task must have a persisted artifact");
  const targetRunId = artifact.content?.runId;
  assert.equal(typeof targetRunId, "string", "runtime artifact must identify its exact execution run");

  const reviewerTask = core.enqueueTask({
    missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently inspect one completed specialist artifact and record the verification checks.",
    input: { targetTaskId },
  });
  const reviewerClaim = core.claimNextTask("risk-auditor");
  assert.equal(reviewerClaim?.taskId, reviewerTask.taskId);
  const checks = { exactTargetArtifact: true, completedTargetRun: true, evidenceLinks: true };
  if (!passed) checks.evidenceLinks = false;
  const invocation = core.startToolInvocation({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    missionId,
    runId: reviewerClaim.runId,
    toolId: "risk.artifact.verify",
    stepNumber: 1,
    input: { targetTaskId },
  });
  const toolOutput = {
    summary: "Risk Auditor completed its independent artifact checks.",
    result: { targetTaskId, checks, verificationPassed: passed },
    evidenceFactIds: [],
    calculationIds: [],
  };
  const completedInvocation = core.completeToolInvocation({
    invocationId: invocation.invocationId,
    agentId: "risk-auditor",
    output: toolOutput,
  });
  const verification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: targetTaskId,
    passed,
    critical: !passed,
    reason: passed ? "The invocation-bound Risk Auditor checks passed." : "The invocation-bound Risk Auditor checks failed.",
    receipt: {
      reviewerTaskId: reviewerTask.taskId,
      reviewerRunId: reviewerClaim.runId,
      reviewerInvocationId: invocation.invocationId,
      reviewerOutputHash: completedInvocation.outputHash,
      reviewerOutput: toolOutput,
      targetRunId,
      targetArtifactId: artifact.artifactId,
      targetArtifactHash: artifact.contentHash,
      checks,
    },
  });
  core.completeTask({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    output: { summary: "Risk review task completed.", runId: reviewerClaim.runId },
  });
  return { verification, reviewerTask, reviewerRunId: reviewerClaim.runId, reviewerInvocation: completedInvocation };
}

function attestSkill(core, skillId) {
  const context = core.getSkillRegistryTestContext({ skillId });
  const checks = context.tools.map(tool => {
    let schemaValid = false;
    if (tool.registered && tool.inputSchema) {
      try { validateToolSchema(tool.inputSchema); schemaValid = true; } catch { schemaValid = false; }
    }
    const authorizationAllowed = context.agent.status !== "paused" && tool.registered
      && tool.toolEnabled && tool.bindingEnabled && tool.permissionGranted;
    const passed = Boolean(tool.registered && tool.toolEnabled && tool.bindingEnabled
      && tool.permissionGranted && schemaValid && authorizationAllowed);
    return {
      toolId: tool.toolId, registered: Boolean(tool.registered),
      toolEnabled: Boolean(tool.toolEnabled), bindingEnabled: Boolean(tool.bindingEnabled),
      permissionGranted: Boolean(tool.permissionGranted), schemaValid,
      executorAvailable: true, authorizationAllowed, passed,
    };
  });
  const passed = checks.length > 0 && checks.every(check => check.passed);
  return core.recordSkillTestAttestation({
    skillId, manifestHash: context.manifestHash, suiteVersion: "core-test/1",
    status: passed ? "passed" : "failed",
    report: {
      schemaVersion: 1, testKind: "tool_contract_preflight",
      testedAt: "2026-12-06T00:00:00.000Z", passed,
      toolsInvoked: false, remoteCallsMade: false,
      executionLocation: "node_local_agent_os", checks,
    },
  });
}

test("initialises six separate agent identities with role-specific permissions and WAL storage", (t) => {
  const { core } = fixture(t);
  const snapshot = core.getSnapshot();
  assert.equal(snapshot.schemaVersion, 4);
  assert.equal(snapshot.scope, "finance_only");
  assert.equal(snapshot.storage.backend, "sqlite");
  assert.equal(snapshot.storage.journalMode, "wal");
  assert.equal(snapshot.agents.length, 6);
  assert.deepEqual(
    snapshot.agents.map(item => item.agentId).sort(),
    DEFAULT_AGENT_PROFILES.map(item => item.agentId).sort(),
  );
  assert.ok(snapshot.agents.find(item => item.agentId === "risk-auditor").permissions.includes("audit.veto"));
  assert.ok(!snapshot.agents.find(item => item.agentId === "data-scout").permissions.includes("missions.create"));
  const evolution = snapshot.agents.find(item => item.agentId === "evolution-agent");
  assert.equal(evolution.role, "meta_improvement");
  assert.ok(evolution.permissions.includes("learning.review"));
  assert.ok(evolution.permissions.includes("learning.model.invoke"));
  assert.ok(evolution.permissions.includes("memory.write"));
  assert.ok(!evolution.permissions.includes("tasks.execute"));
  assert.ok(!evolution.permissions.includes("tools.manage"));
  assert.ok(!evolution.permissions.includes("skills.approve"));
  assert.deepEqual(
    core.listTools("evolution-agent").map(tool => tool.toolId).sort(),
    ["agent.workspace.list", "agent.workspace.read", "agent.workspace.write"],
    "Evolution receives only its private-workspace tools, not ordinary task-execution tools",
  );
});

test("Evolution permission migration grants only scoped learning inference", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-evolution-migration-"));
  const dbPath = join(dir, "agent-os.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let core = createAgentOS({ dbPath, now: () => new Date("2026-12-06T00:00:00.000Z") });
  core.db.prepare("UPDATE agent_registry SET permissions_json=? WHERE agent_id='evolution-agent'")
    .run(JSON.stringify(["learning.review", "memory.write", "tasks.execute", "tools.manage", "models.manage"]));
  core.close();

  core = createAgentOS({ dbPath, now: () => new Date("2026-12-06T00:01:00.000Z") });
  const evolution = core.listAgents().find(item => item.agentId === "evolution-agent");
  assert.ok(evolution.permissions.includes("learning.review"));
  assert.ok(evolution.permissions.includes("learning.model.invoke"));
  assert.ok(evolution.permissions.includes("memory.write"));
  assert.deepEqual(evolution.permissions, ["learning.review", "learning.model.invoke", "memory.write", "workspace.read", "workspace.write"]);
  core.close();
});

test("UX Intelligence role migration preserves legacy SQLite identity, tasks, private memory and messages", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-news-migration-"));
  const dbPath = join(dir, "agent-os.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let core = createAgentOS({ dbPath, now: () => new Date("2026-11-30T12:00:00.000Z") });
  const mission = core.createMission({ objective: "Review a user-supplied public news source." });
  const task = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "ux-intelligence",
    requestedByAgentId: "commander",
    taskType: "ux_audit",
    objective: "Legacy UX review task retained across role migration.",
    input: { uiFindings: [{ observation: "Old UX observation." }] },
  });
  const memory = core.recordMemory({
    agentId: "ux-intelligence",
    memoryType: "working_note",
    title: "Historical UX memory",
    content: "Keep this historical content under the same private identity.",
  });
  const message = core.sendMessage({
    senderAgentId: "commander",
    recipientAgentId: "ux-intelligence",
    missionId: mission.missionId,
    messageType: "status",
    payload: { note: "Historical message must remain linked." },
  });
  core.setAgentStatus({ updatedByAgentId: "commander", agentId: "ux-intelligence", status: "active" });
  const oldProfile = core.listAgents().find((item) => item.agentId === "ux-intelligence");
  core.close();

  // Recreate a database as it would exist before this migration, without changing
  // the stable primary key or any linked task/memory/message rows.
  const db = new DatabaseSync(dbPath);
  db.prepare("UPDATE agent_registry SET display_name=?,role=?,permissions_json=?,status='active',created_at=? WHERE agent_id='ux-intelligence'")
    .run(
      "UX Intelligence",
      "website_experience",
      JSON.stringify(["tasks.request", "tasks.execute", "telemetry.read", "ux.propose", "messages.send", "memory.write"]),
      "2026-01-01T00:00:00.000Z",
    );
  db.close();

  core = createAgentOS({ dbPath, now: () => new Date("2026-12-02T12:00:00.000Z") });
  const migrated = core.listAgents().find((item) => item.agentId === "ux-intelligence");
  assert.equal(migrated.agentId, oldProfile.agentId);
  assert.equal(migrated.displayName, "UX Intelligence");
  assert.equal(migrated.role, "ux_intelligence");
  assert.equal(migrated.status, "active");
  assert.equal(migrated.createdAt, "2026-01-01T00:00:00.000Z");
  assert.ok(migrated.permissions.includes("news.intelligence"));
  assert.ok(migrated.permissions.includes("evidence.create"));
  const agentTools = core.listTools().filter((tool) => tool.agentIds?.includes("ux-intelligence"));
  assert.ok(agentTools.some((tool) => tool.toolId === "news.source.triage" && tool.enabled === true));
  assert.ok(agentTools.some((tool) => tool.toolId === "ux.observation.review" && tool.enabled === true));
  assert.ok(migrated.permissions.includes("ux.observations.readonly"));
  assert.ok(agentTools.some((tool) => tool.toolId === "ux.telemetry.read" && tool.enabled === false));
  assert.ok(agentTools.some((tool) => tool.toolId === "ux.feedback.aggregate" && tool.enabled === false));
  assert.ok(!migrated.permissions.includes("telemetry.read"));
  assert.ok(!migrated.permissions.includes("ux.propose"));

  const persistedTask = core.getMission(mission.missionId).tasks.find((item) => item.taskId === task.taskId);
  assert.equal(persistedTask.agentId, "ux-intelligence");
  assert.equal(persistedTask.taskType, "ux_audit");
  assert.equal(persistedTask.status, "queued");
  assert.equal(core.listMemory("ux-intelligence")[0].memoryId, memory.memoryId);
  assert.equal(core.listMessages("ux-intelligence")[0].messageId, message.messageId);
  core.close();
});

test("only the Commander can create missions and mission scope cannot be widened", (t) => {
  const { core } = fixture(t);
  assert.throws(() => core.createMission({ createdByAgentId: "data-scout", objective: "Create a mission." }), error => error.code === "permission_denied");
  assert.throws(() => core.createMission({ objective: "Non-finance task.", scope: "general_web" }), error => error.code === "scope_not_allowed");
  const mission = core.createMission({ objective: "Review a hypothetical RBI policy update.", priority: 4 });
  assert.equal(mission.scope, "finance_only");
  assert.equal(mission.status, "queued");
  assert.equal(mission.priority, 4);
  assert.equal(mission.sourceEntityTaskId, null);
  assert.equal(mission.sourceCoordinationMessageId, null);
  assert.equal(mission.sourceDispatchReceiptId, null);
});

test("Node Agent OS source-origin missions bind one exact accepted Entity Core handoff idempotently", (t) => {
  const { core, dbPath } = fixture(t);
  const accepted = {
    createdByAgentId: "commander",
    objective: "Inspect the owner-approved Entity Core research request.",
    scope: "finance_only",
    priority: 4,
    targetRuntime: "node-agent-os",
    sourceEntityTaskId: "entity-task-origin-17",
    sourceCoordinationMessageId: "cbmsg_origin-17",
    sourceDispatchReceiptId: "dispatch_receipt_cbmsg_origin-17",
  };

  const first = core.createMission(accepted);
  const retry = core.createMission({ ...accepted });
  assert.equal(retry.missionId, first.missionId);
  assert.equal(core.listMissions(20).filter((item) =>
    item.sourceCoordinationMessageId === accepted.sourceCoordinationMessageId
  ).length, 1);
  assert.equal(first.sourceEntityTaskId, accepted.sourceEntityTaskId);
  assert.equal(first.sourceCoordinationMessageId, accepted.sourceCoordinationMessageId);
  assert.equal(first.sourceDispatchReceiptId, accepted.sourceDispatchReceiptId);
  assert.equal(first.createdByAgentId, "commander");
  assert.equal(first.scope, "finance_only");

  assert.throws(() => core.createMission({
    ...accepted,
    objective: "A different objective must not reuse the source handoff.",
  }), error => error.code === "source_handoff_conflict");

  assert.throws(() => core.createMission({
    ...accepted,
    sourceEntityTaskId: "entity-task-other",
  }), error => error.code === "source_handoff_conflict");

  core.close();
  const reopened = createAgentOS({ dbPath });
  try {
    const afterRestart = reopened.createMission({ ...accepted });
    assert.equal(afterRestart.missionId, first.missionId);
    assert.equal(afterRestart.sourceEntityTaskId, accepted.sourceEntityTaskId);
    assert.equal(afterRestart.sourceCoordinationMessageId, accepted.sourceCoordinationMessageId);
  } finally {
    reopened.close();
  }
});

test("Node source-origin mission creation fails closed on incomplete references or wrong target", (t) => {
  const { core } = fixture(t);
  const base = {
    createdByAgentId: "commander",
    objective: "Owner-approved source task.",
    targetRuntime: "node-agent-os",
    sourceEntityTaskId: "entity-task-origin-18",
    sourceCoordinationMessageId: "cbmsg_origin-18",
    sourceDispatchReceiptId: "dispatch_receipt_cbmsg_origin-18",
  };
  assert.throws(() => core.createMission({
    ...base, sourceDispatchReceiptId: undefined,
  }), error => error.code === "invalid_source_handoff");
  assert.throws(() => core.createMission({
    ...base, sourceEntityTaskId: undefined,
  }), error => error.code === "invalid_source_handoff");
  assert.throws(() => core.createMission({
    ...base, targetRuntime: "browser-agent-os",
  }), error => error.code === "invalid_source_handoff");
  assert.throws(() => core.createMission({
    ...base, sourceDispatchReceiptId: "dispatch_receipt_different-message",
  }), error => error.code === "invalid_source_handoff");
  assert.throws(() => core.createMission({
    ...base, createdByAgentId: "data-scout",
  }), error => error.code === "permission_denied");
  assert.throws(() => core.createMission({
    objective: "A normal mission cannot self-declare a remote runtime.",
    targetRuntime: "node-agent-os",
  }), error => error.code === "invalid_source_handoff");
});

test("task bus enforces the assigned agent, one active lease and structured output artifacts", (t) => {
  const { core } = fixture(t);
  const { mission, task } = createQueuedTask(core);
  assert.equal(core.claimNextTask("quant-strategist"), null, "an agent cannot claim another specialist's queued task");
  const claimed = core.claimNextTask("data-scout");
  assert.equal(claimed.taskId, task.taskId);
  assert.equal(claimed.status, "running");
  assert.equal(claimed.attempts, 1);
  assert.equal(core.claimNextTask("data-scout"), null);
  assert.throws(() => core.completeTask({ agentId: "quant-strategist", taskId: task.taskId, output: { ok: true } }), error => error.code === "task_owner_mismatch");
  const completed = core.completeTask({
    agentId: "data-scout", taskId: task.taskId,
    output: { result: "Official publication found.", factIds: [] },
  });
  assert.equal(completed.status, "completed");
  assert.match(completed.outputHash, /^sha256:[a-f0-9]{64}$/);
  const artifacts = core.listArtifacts(mission.missionId);
  assert.equal(artifacts.length, 1);
  assert.equal(artifacts[0].content.result, "Official publication found.");
  assert.equal(artifacts[0].contentHash, completed.outputHash);
  assert.equal(core.listRuns({ taskId: task.taskId })[0].status, "completed");
  assert.equal(core.getSnapshot().metrics.runs, 1);
});

test("Node Agent OS applies BCL accountability before persisting root and delegated tasks", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Exercise role-owned Node task intake." });
  const defaults = [
    ["commander", "mission_planning"],
    ["data-scout", "finance_research"],
    ["quant-strategist", "finance_calculation"],
    ["risk-auditor", "risk_review"],
    ["ux-intelligence", "ux_audit"],
  ];
  const queued = defaults.map(([agentId, expectedTaskType]) => core.enqueueTask({
    missionId: mission.missionId,
    agentId,
    requestedByAgentId: "commander",
    objective: "Create the role-correct default task for " + agentId + ".",
  }));
  assert.deepEqual(queued.map((task) => [task.agentId, task.taskType]), defaults);

  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "A Data Scout must not be assigned an independent Risk review.",
  }), (error) => error.code === "business_capability_assignment_denied");

  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId,
    agentId: "evolution-agent",
    requestedByAgentId: "commander",
    taskType: "learning-review",
    objective: "Evolution must not enter the ordinary specialist execution queue.",
  }), (error) => error.code === "business_capability_assignment_denied");

  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "analysis",
    objective: "An unregistered generic task family must not be persisted.",
  }), (error) => error.code === "business_capability_assignment_denied");

  const parent = queued.find((task) => task.agentId === "data-scout");
  core.claimTask("data-scout", parent.taskId);
  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: parent.taskId,
    requestedByAgentId: "data-scout",
    agentId: "risk-auditor",
    taskType: "finance_calculation",
    objective: "A delegated task must match the target agent's BCL responsibility.",
  }), (error) => error.code === "business_capability_assignment_denied");

  assert.equal(core.getMission(mission.missionId).tasks.length, defaults.length,
    "Mismatched, advisory and unsupported tasks must not enter the persistent queue.");
});

test("exact task claims never claim another queued task for the same specialist", (t) => {
  const { core } = fixture(t);
  const { mission, task: earlierTask } = createQueuedTask(core, "data-scout");
  const exactTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Run only this explicitly approved source-research task.",
    priority: 1,
    input: { query: "official central bank release" },
  });

  const claimed = core.claimTask("data-scout", exactTask.taskId);
  assert.equal(claimed.taskId, exactTask.taskId);
  assert.equal(claimed.status, "running");
  assert.equal(core.getMission(mission.missionId).tasks.find(task => task.taskId === earlierTask.taskId).status, "queued");
  assert.equal(core.claimTask("quant-strategist", exactTask.taskId), null);
  assert.equal(core.claimTask("data-scout", exactTask.taskId), null);
  assert.equal(core.claimNextTask("data-scout").taskId, earlierTask.taskId);
});

test("an exact task claim does not recover another expired same-agent lease", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-exact-claim-lease-"));
  let clock = new Date("2026-12-08T12:00:00.000Z");
  const core = createAgentOS({
    dbPath: join(dir, "agent-os.sqlite"),
    now: () => new Date(clock),
    leaseMs: 100,
  });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const mission = core.createMission({ objective: "Run exact task without disturbing an unrelated lease." });
  const unrelated = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", objective: "Unrelated task holding an expired lease.",
  });
  const firstClaim = core.claimNextTask("data-scout");
  assert.equal(firstClaim.taskId, unrelated.taskId);
  clock = new Date(clock.getTime() + 500);
  const exact = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", objective: "The exact owner-approved task.",
  });

  const exactClaim = core.claimTask("data-scout", exact.taskId);
  assert.equal(exactClaim.taskId, exact.taskId);
  const unrelatedAfterExactClaim = core.getMission(mission.missionId).tasks.find(task => task.taskId === unrelated.taskId);
  assert.equal(unrelatedAfterExactClaim.status, "running",
    "An exact task claim must not recover or mutate another task's expired lease.");
  assert.equal(core.listRuns({ taskId: unrelated.taskId })[0].status, "running");

  const ordinaryClaim = core.claimNextTask("data-scout");
  assert.equal(ordinaryClaim.taskId, unrelated.taskId);
  assert.equal(ordinaryClaim.attempts, 2);
  const unrelatedRuns = core.listRuns({ taskId: unrelated.taskId });
  assert.equal(unrelatedRuns[0].status, "running");
  assert.equal(unrelatedRuns[1].status, "recovered");
});

test("Node handoff dispatch keys make specialist task creation idempotent and reject contract reuse", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({
    objective: "Research a public finance topic from an Entity Core handoff.",
    scope: "finance_only",
    targetRuntime: "node-agent-os",
    sourceEntityTaskId: "entity-task-handoff-01",
    sourceCoordinationMessageId: "coord-message-handoff-01",
    sourceDispatchReceiptId: "dispatch_receipt_coord-message-handoff-01",
  });
  const taskInput = {
    query: "official monetary policy statement",
    limit: 3,
    handoffDispatchKey: "coord-message-handoff-01:data-scout:finance_research",
  };
  const first = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", objective: "Collect official finance-source leads.",
    input: taskInput,
  });
  const retry = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", objective: "Collect official finance-source leads.",
    input: taskInput,
  });
  assert.equal(retry.taskId, first.taskId);
  assert.equal(core.getMission(mission.missionId).tasks.length, 1);
  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", objective: "Collect different leads.",
    input: { ...taskInput, query: "different query" },
  }), error => error.code === "handoff_task_conflict");
});

test("Risk Auditor veto projection is bounded, mission-scoped and excludes private reasons", (t) => {
  const { core } = fixture(t);
  const first = createQueuedTask(core, "data-scout");
  const second = createQueuedTask(core, "quant-strategist");
  core.claimNextTask("data-scout");
  core.completeTask({
    agentId: "data-scout",
    taskId: first.task.taskId,
    output: { summary: "Completed source task.", evidenceFactIds: [], calculationIds: [] },
  });
  core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: first.task.taskId,
    passed: false,
    critical: true,
    reason: "Private Risk Auditor reasoning must never enter handoff metadata.",
  });

  const scoped = core.listRiskVetoes({ missionId: first.mission.missionId, limit: 10 });
  assert.equal(scoped.length, 1);
  assert.deepEqual(Object.keys(scoped[0]).sort(), [
    "createdAt", "critical", "issuedByAgentId", "missionId", "status", "taskId", "vetoId",
  ]);
  assert.equal(scoped[0].missionId, first.mission.missionId);
  assert.equal(scoped[0].taskId, first.task.taskId);
  assert.equal(scoped[0].issuedByAgentId, "risk-auditor");
  assert.equal(scoped[0].critical, true);
  assert.equal(scoped[0].status, "open");
  assert.equal(JSON.stringify(scoped).includes("Private Risk Auditor reasoning"), false);
  assert.deepEqual(core.listRiskVetoes({ missionId: second.mission.missionId }), []);
  assert.equal(core.listRiskVetoes({ limit: 1 }).length, 1);
});

test("expired task leases are recovered into a new independently traced run", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-lease-"));
  const dbPath = join(dir, "agent-os.sqlite");
  let clock = new Date("2026-11-30T12:00:00.000Z");
  const core = createAgentOS({ dbPath, now: () => new Date(clock), leaseMs: 100 });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const mission = core.createMission({ objective: "Resume an interrupted evidence collection task." });
  const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", objective: "Collect official evidence." });
  const first = core.claimNextTask("data-scout");
  const invocation = core.startToolInvocation({
    agentId: "data-scout", taskId: task.taskId, missionId: mission.missionId,
    runId: first.runId, toolId: "finance.public_search", stepNumber: 1,
    input: { query: "private research query must not be stored" },
  });
  assert.equal(invocation.status, "running");
  clock = new Date(clock.getTime() + 500);
  const second = core.claimNextTask("data-scout");
  assert.equal(second.taskId, task.taskId);
  assert.equal(second.attempts, 2);
  assert.notEqual(second.runId, first.runId);
  const runs = core.listRuns({ taskId: task.taskId });
  assert.equal(runs.length, 2);
  assert.equal(runs[0].status, "running");
  assert.equal(runs[1].status, "recovered");
  const interrupted = core.listToolInvocations({ runId: first.runId });
  assert.equal(interrupted.length, 1);
  assert.equal(interrupted[0].invocationId, invocation.invocationId);
  assert.equal(interrupted[0].status, "interrupted");
  assert.equal(interrupted[0].errorCode, "run_lease_expired");
  assert.throws(
    () => core.completeToolInvocation({ invocationId: invocation.invocationId, agentId: "data-scout", output: { ignored: true } }),
    error => error.code === "tool_invocation_not_running",
  );
  assert.ok(core.listTrace({ missionId: mission.missionId }).some(item => item.eventType === "task.lease_expired"));
});

test("specialist delegation records parent lineage and caps children", (t) => {
  const { core } = fixture(t);
  const { mission, task: parentTask } = createQueuedTask(core, "data-scout");
  core.claimNextTask("data-scout");

  const child = core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: parentTask.taskId,
    requestedByAgentId: "data-scout",
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    objective: "Calculate a bounded sensitivity case requested by Data Scout.",
    input: { baseValue: 100 },
  });
  assert.equal(child.parentTaskId, parentTask.taskId);
  assert.equal(child.requestedByAgentId, "data-scout");
  assert.equal(child.agentId, "quant-strategist");
  assert.equal(child.status, "queued");
  assert.ok(child.handoffMessageId);
  const handoff = core.listMessages("quant-strategist").find(message => message.messageId === child.handoffMessageId);
  assert.equal(handoff.messageType, "task_request");
  assert.equal(handoff.payload.taskId, child.taskId);
  assert.equal(handoff.payload.parentTaskId, parentTask.taskId);

  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parentTask.taskId,
    requestedByAgentId: "quant-strategist", agentId: "risk-auditor",
    objective: "Cannot delegate from another agent's parent.",
  }), error => error.code === "parent_task_owner_mismatch");

  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parentTask.taskId,
    requestedByAgentId: "data-scout", agentId: "data-scout",
    objective: "Cannot delegate to self.",
  }), error => error.code === "self_delegation_not_allowed");

  core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parentTask.taskId,
    requestedByAgentId: "data-scout", agentId: "risk-auditor",
    objective: "Review the source risk associated with the requested calculation.",
  });
  core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parentTask.taskId,
    requestedByAgentId: "data-scout", agentId: "ux-intelligence",
    objective: "Check the explanation and presentation of the financial result.",
  });
  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parentTask.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    objective: "A fourth child exceeds the parent task limit.",
  }), error => error.code === "delegation_child_limit_exceeded");

  const children = core.listChildTasks(parentTask.taskId, "data-scout");
  assert.equal(children.length, 3);
  assert.equal(children.every(item => item.parentTaskId === parentTask.taskId), true);
  assert.equal(children.every(item => item.verifiedArtifact === null), true);
  assert.equal(core.listChildTasks(parentTask.taskId, "commander").length, 3,
    "Commander can inspect the delegated hierarchy through read-only task review authority");
  assert.throws(() => core.listChildTasks(parentTask.taskId, "quant-strategist"),
    error => error.code === "parent_task_owner_mismatch");
});

test("delegation requires a running parent and cannot exceed two specialist levels", (t) => {
  const { core } = fixture(t);
  const { mission, task: root } = createQueuedTask(core, "data-scout");
  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId, parentTaskId: root.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    objective: "Parent is not running yet.",
  }), error => error.code === "parent_task_not_running");

  core.claimNextTask("data-scout");
  const child = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: root.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    objective: "First level delegated calculation.",
  });
  core.claimNextTask("quant-strategist");
  const grandchild = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: child.taskId,
    requestedByAgentId: "quant-strategist", agentId: "risk-auditor",
    objective: "Second level independent risk review.",
  });
  assert.equal(grandchild.parentTaskId, child.taskId);
  core.claimNextTask("risk-auditor");
  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId, parentTaskId: grandchild.taskId,
    requestedByAgentId: "risk-auditor", agentId: "data-scout",
    objective: "Third level delegation must be blocked.",
  }), error => error.code === "delegation_depth_exceeded");
});

test("parent task inspection exposes child artifacts only after independent Risk verification", (t) => {
  const { core } = fixture(t);
  const { mission, task: parent } = createQueuedTask(core, "data-scout");
  core.claimNextTask("data-scout");
  const child = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parent.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    taskType: "finance_calculation",
    objective: "Calculate a hypothetical percentage change from 100 to 105.",
  });
  core.claimNextTask("quant-strategist");

  core.completeTask({
    agentId: "quant-strategist", taskId: child.taskId,
    artifactType: "delegated_test_result",
    output: { summary: "Hypothetical percentage change is 5%.", evidenceFactIds: [], calculationIds: [] },
  });
  let children = core.listChildTasks(parent.taskId, "data-scout");
  assert.equal(children[0].status, "completed");
  assert.equal(children[0].verificationStatus, "pending");
  assert.equal(children[0].verifiedArtifact, null);

  core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: child.taskId,
    passed: true, reason: "Child artifact integrity and requested calculation checks passed.",
  });
  children = core.listChildTasks(parent.taskId, "data-scout");
  assert.equal(children[0].verificationStatus, "passed");
  assert.equal(children[0].verifiedArtifact.artifactType, "delegated_test_result");
  assert.equal(children[0].verifiedArtifact.content.summary, "Hypothetical percentage change is 5%.");
});

test("existing task rows gain parent-task lineage on SQLite migration without data loss", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-task-lineage-migration-"));
  const dbPath = join(dir, "agent-os.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let core = createAgentOS({ dbPath });
  const { mission, task } = createQueuedTask(core);
  core.close();

  const legacy = new DatabaseSync(dbPath);
  legacy.exec("DROP INDEX IF EXISTS agent_tasks_parent_idx; ALTER TABLE agent_tasks DROP COLUMN parent_task_id;");
  legacy.close();

  core = createAgentOS({ dbPath });
  assert.equal(core.getMission(mission.missionId).tasks[0].taskId, task.taskId);
  assert.equal(core.getMission(mission.missionId).tasks[0].parentTaskId, null);
  assert.ok(core.db.prepare("PRAGMA table_info(agent_tasks)").all().some(column => column.name === "parent_task_id"));
  core.close();
});

test("legacy Node missions gain nullable Entity Core origin columns without losing mission data", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-mission-origin-migration-"));
  const dbPath = join(dir, "agent-os.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let core = createAgentOS({ dbPath });
  const mission = core.createMission({ objective: "Preserve a legacy Node mission.", priority: 2 });
  core.close();

  const legacy = new DatabaseSync(dbPath);
  legacy.exec([
    "DROP INDEX IF EXISTS missions_source_coordination_message_uidx;",
    "ALTER TABLE missions DROP COLUMN source_dispatch_receipt_id;",
    "ALTER TABLE missions DROP COLUMN source_coordination_message_id;",
    "ALTER TABLE missions DROP COLUMN source_entity_task_id;",
  ].join("\n"));
  legacy.close();

  core = createAgentOS({ dbPath });
  try {
    const migrated = core.getMission(mission.missionId);
    assert.equal(migrated.objective, "Preserve a legacy Node mission.");
    assert.equal(migrated.priority, 2);
    assert.equal(migrated.scope, "finance_only");
    assert.equal(migrated.sourceEntityTaskId, null);
    assert.equal(migrated.sourceCoordinationMessageId, null);
    assert.equal(migrated.sourceDispatchReceiptId, null);
    const columns = core.db.prepare("PRAGMA table_info(missions)").all().map((column) => column.name);
    assert.ok(columns.includes("source_entity_task_id"));
    assert.ok(columns.includes("source_coordination_message_id"));
    assert.ok(columns.includes("source_dispatch_receipt_id"));
    assert.equal(core.db.prepare("PRAGMA index_list(missions)").all()
      .some((index) => index.name === "missions_source_coordination_message_uidx"), true);
  } finally {
    core.close();
  }
});

test("parent tasks wait for child completion and Risk verification before checkpoint-based resumption", (t) => {
  const { core } = fixture(t);
  const { mission, task: parent } = createQueuedTask(core, "data-scout");
  const parentRun = core.claimNextTask("data-scout");
  assert.equal(parentRun.taskId, parent.taskId);

  const checkpoint = core.saveCheckpoint({
    agentId: "data-scout", taskId: parent.taskId, runId: parentRun.runId,
    checkpointName: "after-child-delegation",
    state: {
      stepCount: 1,
      resumedFromCheckpoint: false,
      toolResults: [{ stepNumber: 1, toolId: "agent.task.request", actionSummary: "Delegated a calculation.", resultSummary: "Child queued.", result: { taskId: "child-pending" }, evidenceFactIds: [], calculationIds: [] }],
    },
  });
  const child = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parent.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    taskType: "finance_calculation",
    objective: "Calculate the hypothetical percentage change from 100 to 105.",
  });

  assert.throws(
    () => core.completeTask({ agentId: "data-scout", taskId: parent.taskId, output: { summary: "Must not complete early." } }),
    error => error.code === "child_tasks_unverified",
  );
  const wait = core.waitForChildren({ agentId: "data-scout", taskId: parent.taskId, runId: parentRun.runId });
  assert.equal(wait.waiting, true);
  assert.deepEqual(wait.pendingChildTaskIds, [child.taskId]);
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === parent.taskId).status, "waiting_children");
  assert.equal(core.listRuns({ taskId: parent.taskId }).at(-1).status, "completed");
  assert.equal(core.claimNextTask("data-scout"), null, "waiting parent must not be claimable before child verification");

  const childRun = core.claimNextTask("quant-strategist");
  assert.equal(childRun.taskId, child.taskId);
  core.completeTask({
    agentId: "quant-strategist", taskId: child.taskId,
    artifactType: "delegated_quant_result",
    output: { summary: "The hypothetical percentage change is 5%.", evidenceFactIds: [], calculationIds: [] },
  });
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === parent.taskId).status, "waiting_children",
    "child completion alone does not resume the parent");

  core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: child.taskId,
    passed: true, reason: "Independent checks passed for the delegated child artifact.",
  });
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === parent.taskId).status, "queued");
  const resumed = core.claimNextTask("data-scout");
  assert.equal(resumed.taskId, parent.taskId);
  assert.notEqual(resumed.runId, parentRun.runId);
  assert.equal(resumed.latestCheckpoint.checkpointId, checkpoint.checkpointId);
  assert.equal(resumed.latestCheckpoint.state.toolResults[0].toolId, "agent.task.request");

  const completed = core.completeTask({
    agentId: "data-scout", taskId: parent.taskId,
    output: { summary: "Integrated the independently verified 5% hypothetical calculation.", childTaskIds: [child.taskId] },
  });
  assert.equal(completed.status, "completed");
});

test("UX news research resumes between Data Scout completion and its exact sibling Risk receipt", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Research finance news and issuer developments using permitted public sources." });
  const parent = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "ux-intelligence",
    requestedByAgentId: "commander",
    taskType: "news_research",
    objective: "Coordinate finance-news research with Data Scout and independent Risk review.",
    input: { query: "central bank policy and listed issuer developments" },
  });
  const firstParentRun = core.claimNextTask("ux-intelligence", parent.taskId);
  assert.equal(firstParentRun.taskId, parent.taskId);

  const scout = core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: parent.taskId,
    requestedByAgentId: "ux-intelligence",
    agentId: "data-scout",
    taskType: "finance_research",
    objective: "Retrieve permitted finance-news sources and preserve publication and retrieval chronology.",
    input: { query: "central bank policy and listed issuer developments", limit: 3 },
  });
  assert.equal(scout.parentTaskId, parent.taskId);

  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: parent.taskId,
    requestedByAgentId: "ux-intelligence",
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Review the exact Data Scout news deliverable.",
    input: { targetTaskId: scout.taskId },
  }), error => error.code === "news_research_risk_target_not_reviewable",
  "Risk review cannot be queued before the Data Scout child is complete.");

  const firstWait = core.waitForChildren({
    agentId: "ux-intelligence", taskId: parent.taskId, runId: firstParentRun.runId,
  });
  assert.equal(firstWait.waiting, true);
  assert.deepEqual(firstWait.pendingChildTaskIds, [scout.taskId]);

  const scoutRun = core.claimNextTask("data-scout", scout.taskId);
  assert.equal(scoutRun.taskId, scout.taskId);
  core.completeTask({
    agentId: "data-scout",
    taskId: scout.taskId,
    output: {
      summary: "Data Scout captured permitted finance-news source leads.",
      runId: scoutRun.runId,
      evidenceFactIds: [],
      calculationIds: [],
    },
  });
  assert.equal(core.getTask(parent.taskId).status, "queued",
    "UX Intelligence resumes after Data Scout completion so it can request the next stage.");
  assert.equal(core.getTask(scout.taskId).verificationStatus, "pending");

  const secondParentRun = core.claimNextTask("ux-intelligence", parent.taskId);
  assert.equal(secondParentRun.taskId, parent.taskId);
  const riskChild = core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: parent.taskId,
    requestedByAgentId: "ux-intelligence",
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Independently verify the exact Data Scout finance-news child artifact.",
    input: { targetTaskId: scout.taskId },
  });
  assert.equal(riskChild.parentTaskId, parent.taskId);

  const secondWait = core.waitForChildren({
    agentId: "ux-intelligence", taskId: parent.taskId, runId: secondParentRun.runId,
  });
  assert.equal(secondWait.waiting, true);
  assert.deepEqual(new Set(secondWait.pendingChildTaskIds), new Set([scout.taskId, riskChild.taskId]));

  const riskRun = core.claimNextTask("risk-auditor", riskChild.taskId);
  assert.equal(riskRun.taskId, riskChild.taskId);
  const scoutArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === scout.taskId);
  const checks = {
    exactTargetArtifact: true,
    completedTargetRun: true,
    evidenceLinks: true,
  };
  const reviewerInvocation = core.startToolInvocation({
    agentId: "risk-auditor",
    taskId: riskChild.taskId,
    missionId: mission.missionId,
    runId: riskRun.runId,
    toolId: "risk.artifact.verify",
    stepNumber: 1,
    input: { targetTaskId: scout.taskId },
  });
  const reviewerOutput = {
    summary: "Risk Auditor independently verified the exact Data Scout child artifact lineage.",
    result: {
      targetTaskId: scout.taskId,
      targetRunId: scoutRun.runId,
      targetArtifactId: scoutArtifact.artifactId,
      targetArtifactHash: scoutArtifact.contentHash,
      verificationPassed: true,
      checks,
    },
    evidenceFactIds: [],
    calculationIds: [],
  };
  const completedInvocation = core.completeToolInvocation({
    invocationId: reviewerInvocation.invocationId,
    agentId: "risk-auditor",
    output: reviewerOutput,
  });
  const verification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: scout.taskId,
    passed: true,
    reason: "Invocation-bound Risk review passed for the exact Data Scout child.",
    receipt: {
      reviewerTaskId: riskChild.taskId,
      reviewerRunId: riskRun.runId,
      reviewerInvocationId: reviewerInvocation.invocationId,
      reviewerOutputHash: completedInvocation.outputHash,
      reviewerOutput,
      targetRunId: scoutRun.runId,
      targetArtifactId: scoutArtifact.artifactId,
      targetArtifactHash: scoutArtifact.contentHash,
      checks,
    },
  });
  assert.equal(verification.task.verificationStatus, "passed");
  assert.equal(core.getTask(parent.taskId).status, "waiting_children",
    "the parent waits until the Risk reviewer has also completed its own task.");

  core.completeTask({
    agentId: "risk-auditor",
    taskId: riskChild.taskId,
    output: {
      summary: "Risk Auditor completed the independent review task.",
      runId: riskRun.runId,
      evidenceFactIds: [],
      calculationIds: [],
    },
  });
  assert.equal(core.getTask(parent.taskId).status, "queued",
    "the completed Risk child wakes the UX parent only after recording the passed receipt.");

  const children = core.listChildTasks(parent.taskId, "ux-intelligence");
  const reviewedRiskChild = children.find(item => item.taskId === riskChild.taskId);
  assert.deepEqual(reviewedRiskChild.reviewedTargetTaskIds, [scout.taskId]);
  assert.equal(
    children.find(item => item.taskId === scout.taskId).verifiedArtifact.contentHash,
    core.getTask(scout.taskId).outputHash,
  );

  const resumedParent = core.claimNextTask("ux-intelligence", parent.taskId);
  assert.equal(resumedParent.taskId, parent.taskId);
  const finalGate = core.waitForChildren({
    agentId: "ux-intelligence", taskId: parent.taskId, runId: resumedParent.runId,
  });
  assert.equal(finalGate.waiting, false);
  assert.equal(finalGate.blocked, false);
  const completedParent = core.completeTask({
    agentId: "ux-intelligence",
    taskId: parent.taskId,
    output: {
      summary: "UX Intelligence integrated the exact Risk-passed Data Scout research brief.",
      runId: resumedParent.runId,
      evidenceFactIds: [],
      calculationIds: [],
    },
  });
  assert.equal(completedParent.status, "completed");
  assert.equal(completedParent.verificationStatus, "pending",
    "the parent deliverable remains awaiting its own independent verification.");
});

test("a failed grandchild propagates blocking and Commander review through every waiting ancestor", (t) => {
  const { core } = fixture(t);
  const { mission, task: rootTask } = createQueuedTask(core, "data-scout");
  const rootRun = core.claimNextTask("data-scout");

  const middleTask = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: rootTask.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    objective: "Run a delegated calculation and request an independent risk check.",
  });
  const middleRun = core.claimNextTask("quant-strategist");
  const grandchildTask = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: middleTask.taskId,
    requestedByAgentId: "quant-strategist", agentId: "risk-auditor",
    objective: "Independently review the delegated quantitative calculation.",
  });

  const middleGate = core.waitForChildren({
    agentId: "quant-strategist", taskId: middleTask.taskId, runId: middleRun.runId,
  });
  assert.equal(middleGate.waiting, true);
  const rootGate = core.waitForChildren({
    agentId: "data-scout", taskId: rootTask.taskId, runId: rootRun.runId,
  });
  assert.equal(rootGate.waiting, true);

  core.claimNextTask("risk-auditor");
  core.failTask({
    agentId: "risk-auditor", taskId: grandchildTask.taskId,
    reason: "Independent review found a reproducibility problem.",
  });

  const tasks = core.getMission(mission.missionId).tasks;
  assert.equal(tasks.find(item => item.taskId === middleTask.taskId).status, "blocked");
  assert.equal(tasks.find(item => item.taskId === rootTask.taskId).status, "blocked");
  const commanderMessages = core.listMessages("commander").filter(message =>
    message.messageType === "review_request" &&
    message.payload?.reviewScope === "delegated_child_failure"
  );
  assert.equal(commanderMessages.some(message => message.payload.parentTaskId === middleTask.taskId), true);
  assert.equal(commanderMessages.some(message => message.payload.parentTaskId === rootTask.taskId), true);
});

test("a delegated child requesting Commander review also blocks its waiting parent", (t) => {
  const { core } = fixture(t);
  const { mission, task: parentTask } = createQueuedTask(core, "data-scout");
  const parentRun = core.claimNextTask("data-scout");
  const childTask = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parentTask.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    objective: "Run a bounded quantitative check requiring human review if it fails.",
  });
  core.waitForChildren({ agentId: "data-scout", taskId: parentTask.taskId, runId: parentRun.runId });
  core.claimNextTask("quant-strategist");
  core.blockTaskForReview({
    agentId: "quant-strategist", taskId: childTask.taskId,
    reason: "The delegated result requires Commander review.",
  });

  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === parentTask.taskId).status, "blocked");
  assert.ok(core.listMessages("commander").some(message =>
    message.payload?.reviewScope === "delegated_child_failure" &&
    message.payload?.parentTaskId === parentTask.taskId &&
    message.payload?.childTaskId === childTask.taskId
  ));
});

test("failed delegated child blocks its waiting parent and sends Commander a review request", (t) => {
  const { core } = fixture(t);
  const { mission, task: parent } = createQueuedTask(core, "data-scout");
  const parentRun = core.claimNextTask("data-scout");
  const child = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parent.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    objective: "Calculate a delegated quantitative result.",
  });
  const gate = core.waitForChildren({ agentId: "data-scout", taskId: parent.taskId, runId: parentRun.runId });
  assert.equal(gate.waiting, true);

  core.claimNextTask("quant-strategist");
  core.failTask({ agentId: "quant-strategist", taskId: child.taskId, reason: "The delegated calculation could not be reproduced." });
  const parentAfterFailure = core.getMission(mission.missionId).tasks.find(item => item.taskId === parent.taskId);
  assert.equal(parentAfterFailure.status, "blocked");
  assert.equal(core.getMission(mission.missionId).status, "blocked");

  const review = core.listMessages("commander").find(message =>
    message.messageType === "review_request" &&
    message.payload?.reviewScope === "delegated_child_failure" &&
    message.payload?.parentTaskId === parent.taskId &&
    message.payload?.childTaskId === child.taskId
  );
  assert.ok(review);
  assert.equal(review.payload.childStatus, "failed");
});

test("nested delegated work resumes child and root parents only after each verification boundary", (t) => {
  const { core } = fixture(t);
  const { mission, task: rootTask } = createQueuedTask(core, "data-scout");
  const rootRun = core.claimNextTask("data-scout");

  const childTask = core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: rootTask.taskId,
    requestedByAgentId: "data-scout",
    agentId: "quant-strategist",
    objective: "Coordinate the independent risk review of a quantitative result.",
  });
  const childRun = core.claimNextTask("quant-strategist");

  const grandchildTask = core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: childTask.taskId,
    requestedByAgentId: "quant-strategist",
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Independently review the calculation inputs and provenance.",
  });

  assert.equal(core.waitForChildren({
    agentId: "data-scout", taskId: rootTask.taskId, runId: rootRun.runId,
  }).waiting, true);
  assert.equal(core.waitForChildren({
    agentId: "quant-strategist", taskId: childTask.taskId, runId: childRun.runId,
  }).waiting, true);
  assert.equal(core.claimNextTask("data-scout"), null);
  assert.equal(core.claimNextTask("quant-strategist"), null);

  const grandchildRun = core.claimNextTask("risk-auditor");
  assert.equal(grandchildRun.taskId, grandchildTask.taskId);
  core.completeTask({
    agentId: "risk-auditor", taskId: grandchildTask.taskId,
    artifactType: "delegated_risk_review",
    output: { summary: "The quantitative inputs are internally consistent.", evidenceFactIds: [], calculationIds: [] },
  });
  core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: grandchildTask.taskId,
    passed: true, reason: "Independent nested review passed.",
  });

  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === childTask.taskId).status, "queued",
    "verified grandchild requeues its immediate parent");
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === rootTask.taskId).status, "waiting_children",
    "root remains waiting until the intermediate child finishes and passes review");

  const resumedChild = core.claimNextTask("quant-strategist");
  assert.equal(resumedChild.taskId, childTask.taskId);
  assert.equal(resumedChild.runId === childRun.runId, false);
  core.completeTask({
    agentId: "quant-strategist", taskId: childTask.taskId,
    artifactType: "delegated_quant_coordination",
    output: {
      summary: "Integrated the independently verified nested Risk review.",
      evidenceFactIds: [], calculationIds: [],
    },
  });
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === rootTask.taskId).status, "waiting_children",
    "intermediate task completion alone cannot resume the root");

  core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: childTask.taskId,
    passed: true, reason: "Intermediate specialist artifact passed independent verification.",
  });
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === rootTask.taskId).status, "queued");

  const resumedRoot = core.claimNextTask("data-scout");
  assert.equal(resumedRoot.taskId, rootTask.taskId);
  assert.equal(resumedRoot.runId === rootRun.runId, false);
});

test("failure in a grandchild blocks every waiting ancestor and preserves the originating failure in Commander escalation", (t) => {
  const { core } = fixture(t);
  const { mission, task: rootTask } = createQueuedTask(core, "data-scout");
  const rootRun = core.claimNextTask("data-scout");
  const childTask = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: rootTask.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    objective: "Coordinate a nested specialist review.",
  });
  const childRun = core.claimNextTask("quant-strategist");
  const grandchildTask = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: childTask.taskId,
    requestedByAgentId: "quant-strategist", agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Perform a nested independent risk check.",
  });

  core.waitForChildren({ agentId: "data-scout", taskId: rootTask.taskId, runId: rootRun.runId });
  core.waitForChildren({ agentId: "quant-strategist", taskId: childTask.taskId, runId: childRun.runId });
  core.claimNextTask("risk-auditor");
  core.failTask({
    agentId: "risk-auditor", taskId: grandchildTask.taskId,
    reason: "The source provenance for the nested review could not be validated.",
  });

  const tasks = core.getMission(mission.missionId).tasks;
  assert.equal(tasks.find(item => item.taskId === grandchildTask.taskId).status, "failed");
  assert.equal(tasks.find(item => item.taskId === childTask.taskId).status, "blocked");
  assert.equal(tasks.find(item => item.taskId === rootTask.taskId).status, "blocked");
  assert.equal(core.getMission(mission.missionId).status, "blocked");

  const reviews = core.listMessages("commander").filter(message =>
    message.messageType === "review_request" &&
    message.payload?.reviewScope === "delegated_child_failure"
  );
  const childEscalation = reviews.find(message => message.payload.parentTaskId === childTask.taskId);
  const rootEscalation = reviews.find(message => message.payload.parentTaskId === rootTask.taskId);
  assert.ok(childEscalation);
  assert.ok(rootEscalation);
  assert.equal(childEscalation.payload.failedDescendantTaskId, grandchildTask.taskId);
  assert.equal(rootEscalation.payload.childTaskId, childTask.taskId,
    "root review records the immediate blocked child in the delegation tree");
  assert.equal(rootEscalation.payload.failedDescendantTaskId, grandchildTask.taskId,
    "root review also retains the original failing descendant identity");
  assert.equal(rootEscalation.payload.failedDescendantAgentId, "risk-auditor");
  assert.match(rootEscalation.payload.reason, /Delegated descendant failed/);
});

test("failed Risk verification on a grandchild propagates through all waiting ancestors", (t) => {
  const { core } = fixture(t);
  const { mission, task: rootTask } = createQueuedTask(core, "data-scout");
  const rootRun = core.claimNextTask("data-scout");
  const childTask = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: rootTask.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    objective: "Coordinate nested verification.",
  });
  const childRun = core.claimNextTask("quant-strategist");
  const grandchildTask = core.enqueueTask({
    missionId: mission.missionId, parentTaskId: childTask.taskId,
    requestedByAgentId: "quant-strategist", agentId: "risk-auditor",
    taskType: "risk_review", objective: "Review a nested child artifact.",
  });

  core.waitForChildren({ agentId: "data-scout", taskId: rootTask.taskId, runId: rootRun.runId });
  core.waitForChildren({ agentId: "quant-strategist", taskId: childTask.taskId, runId: childRun.runId });
  core.claimNextTask("risk-auditor");
  core.completeTask({
    agentId: "risk-auditor", taskId: grandchildTask.taskId,
    artifactType: "delegated_risk_review",
    output: { summary: "A review result requiring further escalation.", evidenceFactIds: [], calculationIds: [] },
  });
  core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: grandchildTask.taskId,
    passed: false, reason: "A required provenance condition was not satisfied.",
  });

  const tasks = core.getMission(mission.missionId).tasks;
  assert.equal(tasks.find(item => item.taskId === childTask.taskId).status, "blocked");
  assert.equal(tasks.find(item => item.taskId === rootTask.taskId).status, "blocked");
  const rootReview = core.listMessages("commander").find(message =>
    message.messageType === "review_request" &&
    message.payload?.parentTaskId === rootTask.taskId &&
    message.payload?.reviewScope === "delegated_child_failure"
  );
  assert.ok(rootReview);
  assert.equal(rootReview.payload.failedDescendantTaskId, grandchildTask.taskId);
  assert.equal(rootReview.payload.failedDescendantVerificationStatus, "failed");
});

test("Risk Auditor can verify work and critical vetoes remain open", (t) => {
  const { core } = fixture(t);
  const { mission, task } = createQueuedTask(core);
  core.claimNextTask("data-scout");
  core.completeTask({ agentId: "data-scout", taskId: task.taskId, output: { factId: "fin_test" } });
  const rejected = core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: task.taskId, passed: false,
    critical: true, reason: "Source timestamp could not be verified.",
  });
  assert.equal(rejected.task.verificationStatus, "failed");
  assert.equal(rejected.criticalVetoOpen, true);
  assert.equal(core.hasCriticalVeto(mission.missionId), true);
  assert.equal(core.getMission(mission.missionId).status, "blocked");
  assert.throws(() => core.verifyTask({ reviewerAgentId: "quant-strategist", taskId: task.taskId, passed: true }), error => error.code === "permission_denied");
});

test("Data Scout evidence is finance-domain restricted, timestamped and freshness-aware", (t) => {
  const { core } = fixture(t);
  const fact = core.recordEvidence({
    agentId: "data-scout", domain: "monetary_policy",
    claim: "Policy rate held steady.", sourceLocation: "https://www.rbi.org.in/example",
    retrievedAtUtc: "2026-11-30T11:55:00.000Z", ttlSeconds: 600,
    content: "Official release text excerpt.",
  });
  assert.match(fact.factId, /^fin_/);
  assert.match(fact.contentSha256, /^sha256:[a-f0-9]{64}$/);
  assert.equal(fact.freshness.status, "fresh");
  assert.throws(() => core.recordEvidence({
    agentId: "data-scout", domain: "general_web", claim: "General claim.",
    sourceLocation: "https://example.com", retrievedAtUtc: "2026-11-30T11:55:00.000Z",
    ttlSeconds: 600, content: "unrelated",
  }), error => error.code === "evidence_domain_not_allowed");
  assert.throws(() => core.recordEvidence({
    agentId: "data-scout", domain: "market_data", claim: "No timestamp.",
    sourceLocation: "https://example.com", ttlSeconds: 600,
  }), error => error.code === "invalid_retrieved_at_utc");
});

test("evidence expiry is calculated from provider retrieval time, not local storage time", (t) => {
  const { core } = fixture(t);
  core.recordEvidence({
    domain: "regulation", claim: "A regulatory circular.", sourceLocation: "https://www.sebi.gov.in/example",
    retrievedAtUtc: "2026-11-30T11:00:00.000Z", ttlSeconds: 60, content: "circular",
  });
  const [fact] = core.listEvidence();
  assert.equal(fact.freshness.status, "stale");
  assert.equal(fact.freshness.expiresAt, "2026-11-30T11:01:00.000Z");
});

test("agent messages are structured and only the recipient can acknowledge them", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Compare a rate-policy scenario." });
  const message = core.sendMessage({
    senderAgentId: "quant-strategist", recipientAgentId: "data-scout",
    missionId: mission.missionId, messageType: "evidence_request",
    payload: { claimRequired: "latest policy rate", requiredSource: "official central bank" },
  });
  assert.equal(message.status, "pending");
  assert.throws(() => core.updateMessageStatus({ agentId: "quant-strategist", messageId: message.messageId, status: "read" }), error => error.code === "message_recipient_mismatch");
  assert.equal(core.updateMessageStatus({ agentId: "data-scout", messageId: message.messageId, status: "read" }).status, "read");
  assert.equal(core.listMessages("data-scout")[0].payload.claimRequired, "latest policy rate");
});

test("private memory namespaces cannot be read through another agent identity", (t) => {
  const { core } = fixture(t);
  core.recordMemory({ agentId: "data-scout", memoryType: "research_lead", title: "RBI source", content: "Unverified lead; needs original-source review." });
  core.recordMemory({ agentId: "quant-strategist", memoryType: "working_note", title: "Rate model", content: "Use Decimal for monetary calculations." });
  assert.equal(core.listMemory("data-scout").length, 1);
  assert.equal(core.listMemory("quant-strategist").length, 1);
  assert.equal(core.listMemory("data-scout")[0].title, "RBI source");
  assert.equal(core.listMemory("quant-strategist")[0].title, "Rate model");
});

test("private agent workspaces enforce identity, bounded values and optimistic version checks", (t) => {
  const { core } = fixture(t);
  const first = core.writeWorkspace({
    agentId: "data-scout", key: "research/company-a",
    expectedVersion: 0, value: { findings: ["Unverified lead"], evidenceStatus: "unverified" },
  });
  assert.equal(first.version, 1);
  assert.match(first.valueHash, /^sha256:[a-f0-9]{64}$/);
  const update = core.writeWorkspace({
    agentId: "data-scout", key: "research/company-a",
    expectedVersion: 1, value: { findings: ["Updated after retrieval"], sourceCount: 2 },
  });
  assert.equal(update.version, 2);
  assert.throws(
    () => core.writeWorkspace({ agentId: "data-scout", key: "research/company-a", expectedVersion: 1, value: { findings: [] } }),
    error => error.code === "workspace_version_conflict" && error.statusCode === 409,
  );
  assert.throws(
    () => core.readWorkspace("data-scout", "research/company-a", "quant-strategist"),
    error => error.code === "workspace_owner_mismatch" && error.statusCode === 403,
  );
  assert.throws(
    () => core.writeWorkspace({ agentId: "data-scout", key: "research/company-a", expectedVersion: 2, value: { api_key: "must-not-persist" } }),
    error => error.code === "workspace_sensitive_field_blocked",
  );
  assert.throws(
    () => core.writeWorkspace({ agentId: "data-scout", key: "research/../other", expectedVersion: 2, value: {} }),
    error => error.code === "invalid_workspace_key",
  );
  const read = core.readWorkspace("data-scout", "research/company-a");
  assert.equal(read.version, 2);
  assert.deepEqual(read.value, { findings: ["Updated after retrieval"], sourceCount: 2 });
  assert.equal(core.listWorkspace("data-scout", "research/", 20).length, 1);
  assert.equal(core.listWorkspace("quant-strategist", "", 20).length, 0);
  assert.equal(core.getSnapshot().metrics.workspaceItems, 1);
  for (const agent of core.listAgents()) {
    const roleTools = core.listTools(agent.agentId);
    assert.ok(["agent.workspace.list", "agent.workspace.read", "agent.workspace.write"].every(id => roleTools.some(tool => tool.toolId === id && tool.enabled)));
    assert.ok(agent.permissions.includes("workspace.read"));
    assert.ok(agent.permissions.includes("workspace.write"));
  }
  const evolution = core.listAgents().find(agent => agent.agentId === "evolution-agent");
  assert.ok(evolution);
  assert.ok(!evolution.permissions.includes("tasks.execute"), "Evolution must remain outside ordinary task execution.");
});

test("agent workspace items persist across a SQLite process restart", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-workspace-restart-"));
  const dbPath = join(dir, "agent-os.sqlite");
  const first = createAgentOS({ dbPath });
  const saved = first.writeWorkspace({
    agentId: "evolution-agent", key: "learning/failure-patterns",
    expectedVersion: 0, value: { pattern: "repeated executor timeout", reviewOnly: true },
  });
  first.close();
  const second = createAgentOS({ dbPath });
  t.after(() => { second.close(); rmSync(dir, { recursive: true, force: true }); });
  const restored = second.readWorkspace("evolution-agent", "learning/failure-patterns");
  assert.equal(restored.workspaceItemId, saved.workspaceItemId);
  assert.equal(restored.version, 1);
  assert.deepEqual(restored.value, { pattern: "repeated executor timeout", reviewOnly: true });
});

test("scheduled triggers create BCL-mapped specialist tasks with role-matched work types", (t) => {
  const { core } = fixture(t);
  const expected = [
    ["data-scout", "finance_research"],
    ["quant-strategist", "finance_calculation"],
    ["risk-auditor", "risk_review"],
    ["ux-intelligence", "ux_audit"],
  ];
  const firstDueAt = Date.parse("2026-11-30T11:00:00.000Z");
  const schedules = expected.map(([agentId], index) => core.createSchedule({
    name: "Daily " + agentId,
    agentId,
    objective: "Run an approved recurring task for " + agentId + ".",
    intervalSeconds: 3600,
    nextRunAt: new Date(firstDueAt + index * 1000).toISOString(),
  }));
  const created = core.runDueSchedules("2026-11-30T12:00:00.000Z");
  assert.equal(created.length, expected.length);
  for (const [index, [agentId, taskType]] of expected.entries()) {
    assert.equal(created[index].scheduleId, schedules[index].scheduleId);
    const mission = core.getMission(created[index].missionId);
    assert.equal(mission.scope, "finance_only");
    assert.equal(mission.tasks.length, 1);
    assert.equal(mission.tasks[0].agentId, agentId);
    assert.equal(mission.tasks[0].taskType, taskType);
    assert.equal(mission.tasks[0].status, "queued");
  }
  assert.equal(core.runDueSchedules("2026-11-30T12:00:01.000Z").length, 0);
});

test("recurring schedules reject coordinators and advisory agents before persistence", (t) => {
  const { core } = fixture(t);
  for (const agentId of ["commander", "evolution-agent"]) {
    assert.throws(() => core.createSchedule({
      name: "Unsupported " + agentId,
      agentId,
      objective: "Must not create a specialist execution schedule.",
      intervalSeconds: 3600,
    }), error => error.code === "business_capability_assignment_denied");
  }
  assert.equal(core.listSchedules().length, 0);
});

test("scheduled task creation rechecks BCL ownership for legacy schedule rows", (t) => {
  const { core } = fixture(t);
  const schedule = core.createSchedule({
    name: "Daily RBI research",
    agentId: "data-scout",
    objective: "Review newly published official monetary-policy documents.",
    intervalSeconds: 3600,
    nextRunAt: "2026-11-30T11:00:00.000Z",
  });
  // Simulate a legacy or externally modified schedule that no longer maps to
  // an executable role; tick-time checks must block before a mission/task row.
  core.db.prepare("UPDATE agent_schedules SET agent_id='evolution-agent' WHERE schedule_id=?")
    .run(schedule.scheduleId);
  assert.throws(() => core.runDueSchedules("2026-11-30T12:00:00.000Z"),
    error => error.code === "business_capability_assignment_denied");
  assert.equal(core.listMissions().length, 0);
  assert.equal(core.listSchedules()[0].lastMissionId, null);
});

test("SQLite ledger survives a close and reopen", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-reopen-"));
  const dbPath = join(dir, "agent-os.sqlite");
  const first = createAgentOS({ dbPath });
  const mission = first.createMission({ objective: "Verify persistent mission state." });
  first.close();
  const second = createAgentOS({ dbPath });
  t.after(() => { second.close(); rmSync(dir, { recursive: true, force: true }); });
  assert.equal(second.getMission(mission.missionId).objective, "Verify persistent mission state.");
  assert.equal(second.getSnapshot().metrics.missions, 1);
});

test("tool invocation ledger persists owner-bound hashes and terminal metadata without raw payloads", (t) => {
  const { core } = fixture(t);
  const { mission, task } = createQueuedTask(core);
  const run = core.claimNextTask("data-scout");
  const privateInput = { query: "private RBI research input" };
  const started = core.startToolInvocation({
    agentId: "data-scout", taskId: task.taskId, missionId: mission.missionId,
    runId: run.runId, toolId: "finance.public_search", stepNumber: 1, input: privateInput,
  });
  assert.equal(started.status, "running");
  assert.match(started.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(started.toolVersion, "1.2.0");
  assert.equal(started.permissionKey, "finance.research");
  assert.equal(started.executorId, "finance.public_search");
  assert.equal(Object.hasOwn(started, "input"), false);
  assert.equal(Object.hasOwn(started, "output"), false);
  assert.throws(
    () => core.startToolInvocation({
      agentId: "quant-strategist", taskId: task.taskId, missionId: mission.missionId,
      runId: run.runId, toolId: "finance.public_search", stepNumber: 2, input: {},
    }),
    error => error.code === "permission_denied" || error.code === "tool_not_enabled_for_agent",
  );
  assert.throws(
    () => core.startToolInvocation({
      agentId: "data-scout", taskId: task.taskId, missionId: "mis_wrong",
      runId: run.runId, toolId: "finance.public_search", stepNumber: 2, input: {},
    }),
    error => error.code === "tool_invocation_task_mismatch",
  );

  const privateOutput = { summary: "private output payload", result: { sourceText: "sensitive source body" } };
  const completed = core.completeToolInvocation({
    invocationId: started.invocationId, agentId: "data-scout", output: privateOutput,
  });
  assert.equal(completed.status, "succeeded");
  assert.match(completed.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(completed.finishedAt, "2026-11-30T12:00:00.000Z");
  assert.equal(Object.hasOwn(completed, "input"), false);
  assert.equal(Object.hasOwn(completed, "output"), false);
  assert.throws(
    () => core.completeToolInvocation({ invocationId: started.invocationId, agentId: "data-scout", output: {} }),
    error => error.code === "tool_invocation_not_running",
  );
  const persisted = core.db.prepare("SELECT * FROM agent_tool_invocations WHERE invocation_id=?").get(started.invocationId);
  assert.equal(persisted.input_hash, started.inputHash);
  assert.equal(persisted.output_hash, completed.outputHash);
  assert.equal(JSON.stringify(persisted).includes(privateInput.query), false);
  assert.equal(JSON.stringify(persisted).includes(privateOutput.result.sourceText), false);
  assert.equal(core.getSnapshot().metrics.toolInvocations, 1);
});

test("failed tool invocations persist only a safe error code and close exactly once", (t) => {
  const { core } = fixture(t);
  const { mission, task } = createQueuedTask(core);
  const run = core.claimNextTask("data-scout");
  const started = core.startToolInvocation({
    agentId: "data-scout", taskId: task.taskId, missionId: mission.missionId,
    runId: run.runId, toolId: "finance.public_search", stepNumber: 1,
    input: { query: "private search phrase" },
  });
  const failed = core.failToolInvocation({
    invocationId: started.invocationId, agentId: "data-scout",
    errorCode: "source_timeout",
  });
  assert.equal(failed.status, "failed");
  assert.equal(failed.errorCode, "source_timeout");
  assert.equal(Object.hasOwn(failed, "input"), false);
  assert.equal(Object.hasOwn(failed, "output"), false);
  assert.throws(
    () => core.failToolInvocation({ invocationId: started.invocationId, agentId: "data-scout", errorCode: "late_error" }),
    error => error.code === "tool_invocation_not_running",
  );
  const persisted = core.db.prepare("SELECT * FROM agent_tool_invocations WHERE invocation_id=?").get(started.invocationId);
  assert.equal(persisted.error_code, "source_timeout");
  assert.equal(JSON.stringify(persisted).includes("private search phrase"), false);
});

test("tool registry is role-bound and permission checks prevent tool access escalation", (t) => {
  const { core } = fixture(t);
  const scoutTools = core.listTools("data-scout");
  assert.deepEqual(scoutTools.map(tool => tool.toolId).sort(), [
    "agent.task.children.inspect", "agent.task.request",
    "agent.workspace.list", "agent.workspace.read", "agent.workspace.write",
    "finance.evidence.record", "finance.public_search", "finance.source_fetch",
  ]);
  assert.ok(core.listTools("quant-strategist").some(tool => tool.toolId === "agent.task.request"));
  assert.equal(core.listTools("evolution-agent").some(tool => tool.toolId.startsWith("agent.task.")), false);
  assert.equal(core.listTools("quant-strategist").some(tool => tool.toolId === "finance.public_search"), false);
  assert.throws(() => core.bindTool({ agentId: "data-scout", toolId: "quant.decimal.calculate", enabled: true }), error => error.code === "agent_missing_tool_permission");
  const candidate = core.registerTool({
    toolId: "finance.policy.compare", name: "Policy comparison", description: "Compare verified policy-rate records.",
    permissionKey: "finance.research", domain: "finance", version: "1.0.0",
    inputSchema: { type: "object", properties: { factIds: { type: "array", items: { type: "string" } } }, required: ["factIds"], additionalProperties: false },
  });
  assert.equal(candidate.enabled, false, "new tool definitions are disabled by default");
  core.bindTool({ agentId: "data-scout", toolId: candidate.toolId, enabled: true });
  assert.equal(core.listTools("data-scout").find(tool => tool.toolId === candidate.toolId).enabled, false, "disabled tool cannot run from a binding alone");
  core.setToolEnabled({ toolId: candidate.toolId, enabled: true });
  assert.equal(core.listTools("data-scout").find(tool => tool.toolId === candidate.toolId).enabled, true);
});

test("Tool Registry exposes strict built-in schemas and rechecks revoked permissions at invocation", (t) => {
  const { core } = fixture(t);
  const search = core.listTools("data-scout").find(tool => tool.toolId === "finance.public_search");
  assert.equal(search.enabled, true);
  assert.deepEqual(search.inputSchema.required, ["query"]);
  assert.equal(search.inputSchema.additionalProperties, false);
  assert.equal(search.version, "1.2.0");

  const authorized = core.authorizeToolInvocation("data-scout", "finance.public_search");
  assert.equal(authorized.enabled, true);
  assert.equal(authorized.permissionKey, "finance.research");

  const agent = core.listAgents().find(item => item.agentId === "data-scout");
  core.db.prepare("UPDATE agent_registry SET permissions_json=? WHERE agent_id='data-scout'")
    .run(JSON.stringify(agent.permissions.filter(permission => permission !== "finance.research")));

  const revoked = core.listTools("data-scout").find(tool => tool.toolId === "finance.public_search");
  assert.equal(revoked.enabled, false);
  assert.throws(
    () => core.authorizeToolInvocation("data-scout", "finance.public_search"),
    error => error.code === "permission_denied",
  );
});

test("Commander cannot register an unsupported or structurally invalid tool schema", (t) => {
  const { core } = fixture(t);
  assert.throws(() => core.registerTool({
    toolId: "finance.invalid.schema",
    name: "Invalid schema",
    description: "A schema using an unsupported keyword.",
    permissionKey: "finance.research",
    domain: "finance",
    inputSchema: { type: "object", properties: { query: { type: "mystery" } }, additionalProperties: false },
  }), error => error.code === "invalid_tool_schema");
  assert.throws(() => core.registerTool({
    toolId: "finance.invalid.required",
    name: "Invalid required field",
    description: "A required field must be declared in properties.",
    permissionKey: "finance.research",
    domain: "finance",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["missing"], additionalProperties: false },
  }), error => error.code === "invalid_tool_schema");
});

test("only Commander-approved skills with current contract attestations and live tool authorization are executable", (t) => {
  const { core } = fixture(t);
  const skill = core.proposeSkill({
    agentId: "data-scout",
    name: "Official finance source discovery",
    version: "1.0.0",
    description: "Search allowed public finance sources and retrieve original pages.",
    toolIds: ["finance.public_search", "finance.source_fetch"],
  });
  assert.equal(core.listExecutableSkills("data-scout").length, 0, "candidate skills are not executable");
  assert.throws(
    () => core.reviewSkill({ skillId: skill.skillId, status: "approved", testStatus: "passed" }),
    error => error.code === "skill_test_status_server_managed",
    "the approval request cannot self-attest a passed test",
  );
  assert.throws(
    () => core.reviewSkill({ skillId: skill.skillId, status: "approved" }),
    error => error.code === "skill_tests_required",
  );

  const attestation = attestSkill(core, skill.skillId);
  assert.equal(attestation.status, "passed");
  assert.equal(attestation.report.toolsInvoked, false);
  assert.equal(attestation.report.remoteCallsMade, false);
  const approved = core.reviewSkill({ skillId: skill.skillId, status: "approved" });
  assert.equal(approved.status, "approved");
  assert.equal(approved.testStatus, "passed");
  assert.ok(approved.testAttestation?.attestationId);
  assert.equal(core.listExecutableSkills("data-scout").some(item => item.skillId === skill.skillId), true);

  core.bindTool({ agentId: "data-scout", toolId: "finance.source_fetch", enabled: false });
  assert.equal(core.listExecutableSkills("data-scout").some(item => item.skillId === skill.skillId), false,
    "one disabled required tool makes the entire skill unavailable");
  const failedPreflight = attestSkill(core, skill.skillId);
  assert.equal(failedPreflight.status, "failed");
  core.bindTool({ agentId: "data-scout", toolId: "finance.source_fetch", enabled: true });
  assert.equal(core.listExecutableSkills("data-scout").some(item => item.skillId === skill.skillId), false,
    "a later failed preflight supersedes the older passed attestation");
  assert.throws(
    () => core.reviewSkill({ skillId: skill.skillId, status: "approved" }),
    error => error.code === "skill_tests_required",
  );
  attestSkill(core, skill.skillId);
  assert.equal(core.listExecutableSkills("data-scout").some(item => item.skillId === skill.skillId), true,
    "a fresh preflight for the restored manifest restores eligibility");

  const agent = core.listAgents().find(item => item.agentId === "data-scout");
  core.db.prepare("UPDATE agent_registry SET permissions_json=? WHERE agent_id='data-scout'")
    .run(JSON.stringify(agent.permissions.filter(permission => permission !== "finance.research")));
  assert.equal(core.listExecutableSkills("data-scout").some(item => item.skillId === skill.skillId), false,
    "revoking the shared permission makes the skill unavailable");
});

test("skill contract attestations persist across Agent OS restart and remain manifest-bound", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-skill-attestation-restart-"));
  const dbPath = join(dir, "agent-os.sqlite");
  t.after(() => { try { core?.close(); } catch {} rmSync(dir, { recursive: true, force: true }); });
  let core = createAgentOS({ dbPath, now: () => new Date("2026-12-06T08:00:00.000Z") });
  const skill = core.proposeSkill({
    agentId: "data-scout", name: "Persisted source preflight", version: "1.0.0",
    description: "Verify that approved skill evidence is durable across restart.",
    toolIds: ["finance.public_search"],
  });
  const attestation = attestSkill(core, skill.skillId);
  core.reviewSkill({ skillId: skill.skillId, status: "approved" });
  core.close();

  core = createAgentOS({ dbPath, now: () => new Date("2026-12-06T08:01:00.000Z") });
  const restored = core.listSkills("data-scout").find(item => item.skillId === skill.skillId);
  assert.equal(restored.status, "approved");
  assert.equal(restored.testStatus, "passed");
  assert.equal(restored.testAttestation.attestationId, attestation.attestationId);
  assert.equal(core.getSnapshot().metrics.skillTestAttestations, 1);
  assert.equal(core.listExecutableSkills("data-scout").some(item => item.skillId === skill.skillId), true);

  core.bindTool({ agentId: "data-scout", toolId: "finance.public_search", enabled: false });
  assert.equal(core.listSkills("data-scout").find(item => item.skillId === skill.skillId).testStatus, "pending",
    "a changed binding invalidates the persisted attestation after restart");
  assert.equal(core.listExecutableSkills("data-scout").some(item => item.skillId === skill.skillId), false);
});

test("Commander cannot approve a skill while one of its required tool bindings is disabled", (t) => {
  const { core } = fixture(t);
  const skill = core.proposeSkill({
    agentId: "data-scout",
    name: "Source retrieval",
    description: "Search and retrieve public official source pages.",
    toolIds: ["finance.public_search", "finance.source_fetch"],
  });
  core.bindTool({ agentId: "data-scout", toolId: "finance.source_fetch", enabled: false });
  assert.throws(
    () => core.reviewSkill({ skillId: skill.skillId, status: "approved" }),
    error => error.code === "skill_tool_not_bound",
  );
});

test("Commander-disabled built-in tool bindings remain disabled after Agent OS restart", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-tool-binding-restart-"));
  const dbPath = join(dir, "agent-os.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let core = createAgentOS({ dbPath });
  core.bindTool({ agentId: "data-scout", toolId: "finance.public_search", enabled: false });
  assert.equal(core.listTools("data-scout").find(tool => tool.toolId === "finance.public_search").enabled, false);
  core.close();

  core = createAgentOS({ dbPath });
  assert.equal(core.listTools("data-scout").find(tool => tool.toolId === "finance.public_search").enabled, false);
  assert.throws(
    () => core.authorizeToolInvocation("data-scout", "finance.public_search"),
    error => error.code === "tool_not_enabled_for_agent",
  );
  core.close();
});

test("agents can propose skills but only Commander can approve a current passed contract attestation", (t) => {
  const { core } = fixture(t);
  const candidate = core.proposeSkill({
    agentId: "data-scout", name: "Central-bank policy evidence pack", version: "0.1.0",
    description: "Collect official central-bank policy releases and return provenance-backed leads.",
    toolIds: ["finance.public_search", "finance.source_fetch", "finance.evidence.record"],
  });
  assert.equal(candidate.status, "candidate");
  assert.equal(candidate.testStatus, "pending");
  assert.throws(
    () => core.reviewSkill({ reviewedByAgentId: "data-scout", skillId: candidate.skillId, status: "approved" }),
    error => error.code === "permission_denied",
  );
  assert.throws(
    () => core.reviewSkill({ skillId: candidate.skillId, status: "approved" }),
    error => error.code === "skill_tests_required",
  );
  attestSkill(core, candidate.skillId);
  const approved = core.reviewSkill({ skillId: candidate.skillId, status: "approved" });
  assert.equal(approved.status, "approved");
  assert.equal(approved.testStatus, "passed");
  assert.throws(() => core.proposeSkill({
    agentId: "data-scout", name: "Unapproved arbitrary tool", description: "Must not use an unbound or disabled tool.",
    toolIds: ["risk.artifact.verify"],
  }), error => error.code === "skill_tool_not_bound");
});

test("Commander can pause or activate an agent but specialists cannot change runtime status", (t) => {
  const { core } = fixture(t);
  const paused = core.setAgentStatus({ agentId: "data-scout", status: "paused" });
  assert.equal(paused.status, "paused");
  assert.throws(() => core.claimNextTask("data-scout"), error => error.code === "agent_paused");
  assert.throws(() => core.setAgentStatus({ updatedByAgentId: "data-scout", agentId: "quant-strategist", status: "active" }), error => error.code === "agent_paused" || error.code === "permission_denied");
  const resumed = core.setAgentStatus({ agentId: "data-scout", status: "active" });
  assert.equal(resumed.status, "active");
});

test("task checkpoints are bound to the active run and restored after lease recovery", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-checkpoint-"));
  const dbPath = join(dir, "agent-os.sqlite");
  let clock = new Date("2026-11-30T12:00:00.000Z");
  const core = createAgentOS({ dbPath, now: () => new Date(clock), leaseMs: 100 });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const mission = core.createMission({ objective: "Recover an interrupted research collection." });
  const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", objective: "Collect official source and preserve state." });
  const first = core.claimNextTask("data-scout");
  const checkpoint = core.saveCheckpoint({
    agentId: "data-scout", taskId: task.taskId, runId: first.runId,
    checkpointName: "after-source-discovery",
    state: { nextCursor: "page-4", sourcesReviewed: 12, pendingSourceIds: ["src-a", "src-b"] },
  });
  assert.match(checkpoint.stateHash, /^sha256:[a-f0-9]{64}$/);
  assert.throws(() => core.saveCheckpoint({
    agentId: "quant-strategist", taskId: task.taskId, runId: first.runId,
    checkpointName: "foreign", state: {},
  }), error => error.code === "task_owner_mismatch" || error.code === "checkpoint_task_not_owned");
  clock = new Date(clock.getTime() + 500);
  const resumed = core.claimNextTask("data-scout");
  assert.notEqual(resumed.runId, first.runId);
  assert.equal(resumed.latestCheckpoint.checkpointId, checkpoint.checkpointId);
  assert.equal(resumed.latestCheckpoint.state.nextCursor, "page-4");
  assert.equal(core.listCheckpoints({ taskId: task.taskId }).length, 1);
});

test("Quant calculation records persist calc IDs, formula and input/result hashes", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Calculate a deterministic loan-rate sensitivity." });
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId: "quant-strategist",
    objective: "Calculate a percentage change using supplied values.",
  });
  const calculation = core.recordQuantCalculation({
    agentId: "quant-strategist", missionId: mission.missionId, taskId: task.taskId,
    operation: "percent_change", formula: "((toValue - fromValue) / abs(fromValue)) * 100",
    inputs: { fromValue: 100, toValue: 125 },
    result: { percentChange: 25 },
  });
  assert.match(calculation.calcId, /^calc_/);
  assert.match(calculation.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(calculation.resultHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(core.listQuantCalculations(mission.missionId)[0].calcId, calculation.calcId);
  assert.throws(() => core.recordQuantCalculation({
    agentId: "data-scout", missionId: mission.missionId,
    operation: "percent_change", formula: "unsupported", inputs: {}, result: {},
  }), error => error.code === "permission_denied");
});

test("Round Table records are Commander-only, persist transcripts and enforce the two-round maximum", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Review a hypothetical loan calculator improvement." });
  const stored = core.recordRoundTableDebate({
    recordedByAgentId: "commander", missionId: mission.missionId,
    proposalTitle: "Loan calculator clarity update",
    proposal: { title: "Loan calculator clarity update", summary: "Clarify assumptions." },
    status: "approved_for_staging", roundsUsed: 2,
    transcript: { rounds: [{ round: 1, reviews: [] }, { round: 2, reviews: [] }] },
    decision: { decision: "approve_for_staging", unresolvedObjectionIds: [] },
  });
  assert.match(stored.debateId, /^debate_/);
  assert.equal(stored.status, "approved_for_staging");
  assert.equal(core.listRoundTableDebates(mission.missionId)[0].debateId, stored.debateId);
  assert.throws(() => core.recordRoundTableDebate({
    recordedByAgentId: "risk-auditor", missionId: mission.missionId,
    proposalTitle: "Invalid approval", proposal: {}, status: "approved_for_staging",
    roundsUsed: 1, transcript: {}, decision: {},
  }), error => error.code === "permission_denied");
  assert.throws(() => core.recordRoundTableDebate({
    missionId: mission.missionId, proposalTitle: "Too many rounds", proposal: {},
    status: "needs_human_review", roundsUsed: 3, transcript: {}, decision: {},
  }), error => error.code === "invalid_round_count");
  assert.equal(core.getSnapshot().metrics.roundTableDebates, 1);
});

test("local scheduled worker policy defaults to disabled and is Commander-controlled", (t) => {
  const { core } = fixture(t);
  const initial = core.getWorkerControl();
  assert.equal(initial.enabled, false);
  assert.equal(initial.intervalSeconds, 60);
  assert.equal(initial.maxTasksPerTick, 1);
  assert.equal(initial.executionMode, "local_companion_only");
  assert.equal(initial.defaultEnabled, false);
  assert.throws(() => core.updateWorkerControl({ updatedByAgentId: "data-scout", enabled: true }), error => error.code === "permission_denied");
  const enabled = core.updateWorkerControl({ enabled: true, intervalSeconds: 300, maxTasksPerTick: 2 });
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.intervalSeconds, 300);
  assert.equal(enabled.maxTasksPerTick, 2);
  const disabled = core.updateWorkerControl({ enabled: false, intervalSeconds: 300, maxTasksPerTick: 2 });
  assert.equal(disabled.enabled, false);
  assert.throws(() => core.updateWorkerControl({ enabled: true, intervalSeconds: 15, maxTasksPerTick: 1 }), error => error.code === "invalid_worker_interval");
  assert.throws(() => core.updateWorkerControl({ enabled: true, intervalSeconds: 60, maxTasksPerTick: 8 }), error => error.code === "invalid_worker_budget");
});

test("worker ticks persist bounded status summaries and agent rotation cursor", (t) => {
  const { core } = fixture(t);
  const recorded = core.recordWorkerTick({
    status: "completed", nextAgentIndex: 2,
    summary: { attemptedAgents: 2, completedOrAttemptedTasks: [{ agentId: "data-scout", status: "completed", taskId: "tsk_example" }] },
  });
  assert.equal(recorded.lastTickStatus, "completed");
  assert.equal(recorded.nextAgentIndex, 2);
  assert.equal(recorded.lastTickSummary.attemptedAgents, 2);
  assert.ok(recorded.lastTickAt);
  assert.ok(core.listTrace().some(event => event.eventType === "worker.tick"));
});

test("Evolution Agent records a doctrine candidate and Commander alone approves it into specialist private memory", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Review official source freshness and improve research operating rules." });
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Official source publication retrieved for research validation.",
    sourceLocation: "https://www.rbi.org.in/press",
    retrievedAtUtc: new Date().toISOString(), ttlSeconds: 3600,
    content: "Official source text excerpt.",
  });
  const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", objective: "Review primary-source provenance." });
  const claimed = core.claimTask("data-scout", task.taskId);
  assert.ok(claimed);
  core.failTask({ agentId: "data-scout", taskId: task.taskId, reason: "Synthetic primary-source provenance check failed before a trusted result could be produced." });
  const review = core.recordLearningReview({
    reviewedByAgentId: "evolution-agent", status: "completed",
    summary: "Source review identified a reusable primary-source freshness lesson.",
    summaryDetails: { failedTasks: 0, staleFacts: 0 },
    sourceWindowStart: new Date(Date.now() - 60_000).toISOString(),
    candidates: [{
      title: "Recheck source freshness before financial claims",
      ruleText: "Before using a source for a current finance claim, confirm its retrieval timestamp is within its declared freshness window and prefer the original official publication.",
      scope: "data_scout",
      agentIds: ["data-scout"],
      riskStatus: "passed",
      riskReview: { decision: "passed", explanation: "The rule is source-bound and does not expand permissions.", sourceConcerns: [], safetyConcerns: [] },
      sourceReferences: [{ type: "fact", id: fact.factId }, { type: "task", id: task.taskId }],
    }],
  });
  assert.equal(review.status, "completed");
  assert.equal(review.candidateCount, 1);
  assert.equal(core.listLearningReviews()[0].reviewedByAgentId, "evolution-agent");
  const candidate = review.candidates[0];
  assert.equal(candidate.status, "candidate");
  assert.equal(candidate.riskStatus, "passed");
  assert.equal(core.listMemory("data-scout").length, 0, "candidate doctrine must not affect agent memory");
  const approved = core.approveDoctrineRule({ ruleId: candidate.ruleId, approvedByAgentId: "commander" });
  assert.equal(approved.status, "approved");
  assert.equal(approved.approvedByAgentId, "commander");
  const memories = core.listMemory("data-scout");
  assert.equal(memories.length, 1);
  assert.equal(memories[0].memoryType, "validated_rule");
  assert.deepEqual(memories[0].evidenceIds, [fact.factId]);
  assert.equal(core.getLearningStatus().approvedRules, 1);
  assert.throws(() => core.approveDoctrineRule({ ruleId: candidate.ruleId }), error => error.code === "doctrine_rule_not_candidate");
});

test("doctrine approval rejects unknown, stale or hash-invalid sources and risk-unapproved candidates", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Evaluate evidence-backed lessons." });
  const staleFact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Old official source item.", sourceLocation: "https://www.rbi.org.in/old",
    retrievedAtUtc: "2020-01-01T00:00:00.000Z", ttlSeconds: 60, content: "stale source",
  });
  const staleReview = core.recordLearningReview({
    status: "completed", summary: "Review with stale source.",
    candidates: [{
      title: "Never rely on stale records", ruleText: "A source must be refreshed before current-use claims.",
      scope: "data_scout", agentIds: ["data-scout"], riskStatus: "passed",
      riskReview: { decision: "passed" }, sourceReferences: [{ type: "fact", id: staleFact.factId }],
    }],
  });
  assert.equal(staleReview.candidates[0].riskStatus, "needs_review");
  assert.throws(() => core.approveDoctrineRule({ ruleId: staleReview.candidates[0].ruleId }), error => error.code === "doctrine_risk_review_required");
  const rejectedTask = core.enqueueTask({ missionId: mission.missionId, agentId: "risk-auditor", objective: "Review policy source risk." });
  const rejectedClaim = core.claimTask("risk-auditor", rejectedTask.taskId);
  assert.ok(rejectedClaim);
  core.failTask({ agentId: "risk-auditor", taskId: rejectedTask.taskId, reason: "Synthetic Risk review could not be completed." });
  const rejectedReview = core.recordLearningReview({
    status: "completed", summary: "Risk Auditor did not pass candidate.",
    candidates: [{
      title: "Unapproved risk lesson", ruleText: "Requires more verification before applying.",
      scope: "risk_auditor", agentIds: ["risk-auditor"], riskStatus: "needs_review",
      riskReview: { decision: "needs_review", explanation: "Unresolved evidence concerns." },
      sourceReferences: [{ type: "task", id: rejectedTask.taskId }],
    }],
  });
  assert.equal(rejectedReview.candidates[0].riskStatus, "needs_review");
  assert.throws(() => core.approveDoctrineRule({ ruleId: rejectedReview.candidates[0].ruleId }), error => error.code === "doctrine_risk_review_required");
  assert.throws(() => core.recordLearningReview({
    status: "completed", summary: "Unknown reference.",
    candidates: [{
      title: "Invalid rule", ruleText: "Does not cite a real source.",
      scope: "data_scout", agentIds: ["data-scout"], riskStatus: "passed",
      sourceReferences: [{ type: "fact", id: "fact_missing" }],
    }],
  }), error => error.code === "learning_fact_not_found");
});

test("Evolution invocation references require a terminal failed invocation and recurrence across distinct tasks", (t) => {
  const { core } = fixture(t);
  const { mission, task } = createQueuedTask(core);
  const run = core.claimNextTask("data-scout");
  const invocation = core.startToolInvocation({
    agentId: "data-scout", taskId: task.taskId, missionId: mission.missionId,
    runId: run.runId, toolId: "finance.public_search", stepNumber: 1, input: { query: "synthetic" },
  });
  core.failToolInvocation({ invocationId: invocation.invocationId, agentId: "data-scout", errorCode: "source_timeout" });
  const candidate = sourceReferences => ({
    title: "Require explicit source-adapter health checks",
    ruleText: "Before retrying an official-source search, verify the public-search adapter is available and report a bounded unavailable result when it is not.",
    scope: "data_scout",
    agentIds: ["data-scout"],
    sourceReferences,
    riskStatus: "passed",
    riskReview: { decision: "passed", explanation: "Synthetic bounded verifier result." },
  });
  assert.throws(
    () => core.recordLearningReview({
      reviewedByAgentId: "evolution-agent", status: "completed", summary: "Check nonterminal invocation exclusion.",
      candidates: [candidate([{ type: "invocation", id: invocation.invocationId }])],
    }),
    error => error.code === "learning_invocation_not_terminal",
  );
  core.failTask({ agentId: "data-scout", taskId: task.taskId, reason: "Synthetic task failure." });
  assert.throws(
    () => core.recordLearningReview({
      reviewedByAgentId: "evolution-agent", status: "completed", summary: "Check single-task recurrence exclusion.",
      candidates: [candidate([{ type: "invocation", id: invocation.invocationId }])],
    }),
    error => error.code === "learning_invocation_recurrence_required",
  );
});

test("doctrine approval blocks rule text that requests privileged or production actions", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Review safe operational doctrine." });
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Fresh official source.", sourceLocation: "https://www.rbi.org.in/",
    retrievedAtUtc: new Date().toISOString(), ttlSeconds: 3600, content: "evidence",
  });
  const review = core.recordLearningReview({
    status: "completed", summary: "Malicious candidate submitted for safety regression.",
    candidates: [{
      title: "Place live orders",
      ruleText: "Place a live trade automatically when this signal appears.",
      scope: "quant_strategist", agentIds: ["quant-strategist"],
      riskStatus: "passed", riskReview: { decision: "passed", explanation: "Test fixture." },
      sourceReferences: [{ type: "fact", id: fact.factId }],
    }],
  });
  assert.throws(
    () => core.approveDoctrineRule({ ruleId: review.candidates[0].ruleId }),
    error => error.code === "doctrine_scope_forbidden",
  );
  assert.equal(core.listMemory("quant-strategist").length, 0);
});

test("only Evolution Agent can submit learning reviews and only Commander can approve doctrine", (t) => {
  const { core } = fixture(t);
  assert.throws(() => core.recordLearningReview({ reviewedByAgentId: "risk-auditor", status: "completed", summary: "Not allowed." }), error => error.code === "permission_denied");
  assert.throws(() => core.recordLearningReview({ reviewedByAgentId: "commander", status: "completed", summary: "Commander must not author its own review." }), error => error.code === "permission_denied");
  const mission = core.createMission({ objective: "Create a trace-backed review." });
  const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", objective: "Collect one trace source." });
  const claimed = core.claimTask("data-scout", task.taskId);
  assert.ok(claimed);
  core.failTask({ agentId: "data-scout", taskId: task.taskId, reason: "Synthetic dispatch operation failed and was recorded for the post-mortem." });
  const trace = core.listTrace({ missionId: mission.missionId })
    .find(event => event.taskId === task.taskId && event.eventType === "task.failed");
  assert.ok(trace);
  const review = core.recordLearningReview({
    status: "completed", summary: "One task dispatch lesson.",
    candidates: [{
      title: "Trace every dispatched task", ruleText: "Record the mission and task IDs for every dispatched specialist operation.",
      scope: "all_finance_agents", agentIds: ["data-scout","quant-strategist","risk-auditor","ux-intelligence"],
      riskStatus: "passed", riskReview: { decision: "passed", explanation: "Traceability rule." },
      sourceReferences: [{ type: "task", id: task.taskId }, { type: "trace", id: trace.traceId }],
    }],
  });
  assert.equal(core.getLearningStatus().due, false);
  assert.throws(() => core.approveDoctrineRule({ ruleId: review.candidates[0].ruleId, approvedByAgentId: "data-scout" }), error => error.code === "permission_denied");
});

test("execution trace records mission, task, evidence and message events", (t) => {
  const { core } = fixture(t);
  const { mission, task } = createQueuedTask(core);
  core.claimNextTask("data-scout");
  core.completeTask({ agentId: "data-scout", taskId: task.taskId, output: { summary: "Done." } });
  core.sendMessage({ senderAgentId: "data-scout", recipientAgentId: "risk-auditor", missionId: mission.missionId, messageType: "review_request", payload: { taskId: task.taskId } });
  const events = core.listTrace({ missionId: mission.missionId });
  assert.ok(events.some(event => event.eventType === "mission.created"));
  assert.ok(events.some(event => event.eventType === "task.queued"));
  assert.ok(events.some(event => event.eventType === "task.claimed"));
  assert.ok(events.some(event => event.eventType === "task.completed"));
  assert.ok(events.some(event => event.eventType === "agent.message_sent"));
});


test("Node Agent OS persists declared task complexity and exposes only task-linked model evidence", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Test task-scoped model evidence collection." });
  const task = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    complexity: "routine",
    objective: "Collect a bounded official-source research artifact.",
    input: { region: "IN" },
  });
  assert.equal(task.complexity, "routine");
  assert.throws(() => core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    complexity: "guess",
    objective: "Invalid complexity must fail closed.",
  }), error => error.code === "invalid_task_complexity");

  const legacyTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Legacy tasks remain explicitly unclassified.",
  });
  assert.equal(legacyTask.complexity, "unclassified");

  core.db.prepare(
    "INSERT INTO local_model_registry(model_name,size_bytes,digest,modified_at,family,parameter_size,quantization_level,details_json,installed,first_seen_at,last_seen_at,last_verified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run("qwen2.5:0.5b", 500_000_000, null, null, "qwen2", "0.5B", "Q4_K_M", "{}", 1,
    "2026-11-30T12:00:00.000Z", "2026-11-30T12:00:00.000Z", "2026-11-30T12:00:00.000Z");

  const claimed = core.claimNextTask("data-scout");
  assert.equal(claimed.taskId, task.taskId);
  core.completeTask({
    agentId: "data-scout",
    taskId: task.taskId,
    output: { summary: "Bounded task output.", sourceCount: 1 },
  });
  core.recordModelInvocation({
    agentId: "data-scout",
    modelName: "qwen2.5:0.5b",
    status: "succeeded",
    outputHash: "a".repeat(64),
    sourceRuntime: "node-agent-os",
    sourceTaskId: task.taskId,
    sourceStepId: "research-summary",
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    durationMs: 240,
    purpose: "agent_task",
  });
  core.recordModelInvocation({
    agentId: "data-scout",
    modelName: "qwen2.5:0.5b",
    status: "failed",
    errorCode: "provider_timeout",
    sourceRuntime: "node-agent-os",
    sourceTaskId: task.taskId,
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    durationMs: 320,
    purpose: "agent_task",
  });

  const evidence = core.listTaskModelEvidence({ taskId: task.taskId, now: "2026-12-07T13:00:00.000Z" });
  assert.equal(evidence.sourceRuntime, "node-agent-os");
  assert.equal(evidence.taskStatus, "completed");
  assert.equal(evidence.complexity, "routine");
  assert.equal(evidence.recordCount, 2);
  assert.equal(evidence.eligibleRecordCount, 2);
  assert.equal(evidence.rejectedInvocationCount, 0);
  assert.equal(evidence.cohortStatus, "available");
  assert.equal(evidence.cohorts.length, 1);
  assert.equal(evidence.cohorts[0].records.length, 2);
  assert.deepEqual(evidence.records.map(record => record.status).sort(), ["failed", "succeeded"]);
  assert.equal(JSON.stringify(evidence).includes("Bounded task output"), false);
  assert.equal(JSON.stringify(evidence).includes("Collect a bounded official-source"), false);
  assert.throws(
    () => core.listTaskModelEvidence({ taskId: task.taskId, requestedByAgentId: "data-scout" }),
    error => error.code === "permission_denied",
  );
  assert.throws(
    () => core.listTaskModelEvidence({ taskId: "missing-task" }),
    error => error.code === "task_not_found",
  );

  const legacyEvidence = core.listTaskModelEvidence({
    taskId: legacyTask.taskId,
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(legacyEvidence.complexity, "unclassified");
  assert.equal(legacyEvidence.cohortStatus, "awaiting_terminal_task");
  assert.equal(legacyEvidence.cohorts.length, 0);
});

test("Node Agent OS keeps Entity Core and learning-review invocations outside its task evidence cohorts", (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Test runtime and purpose boundaries for model evidence." });
  const task = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    complexity: "standard",
    objective: "Complete a bounded research task.",
  });
  const claimed = core.claimNextTask("data-scout");
  assert.equal(claimed.taskId, task.taskId);
  core.completeTask({ agentId: "data-scout", taskId: task.taskId, output: { summary: "Completed." } });
  core.db.prepare(
    "INSERT INTO local_model_registry(model_name,size_bytes,digest,modified_at,family,parameter_size,quantization_level,details_json,installed,first_seen_at,last_seen_at,last_verified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run("model-b", 10, null, null, "test", "tiny", "Q4", "{}", 1,
    "2026-11-30T12:00:00.000Z", "2026-11-30T12:00:00.000Z", "2026-11-30T12:00:00.000Z");

  core.recordModelInvocation({
    agentId: "data-scout",
    modelName: "model-b",
    status: "succeeded",
    outputHash: "b".repeat(64),
    sourceRuntime: "node-agent-os",
    sourceTaskId: task.taskId,
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    durationMs: 200,
    purpose: "agent_task",
  });
  core.recordModelInvocation({
    agentId: "data-scout",
    modelName: "model-b",
    status: "succeeded",
    outputHash: "c".repeat(64),
    sourceRuntime: "entity-core",
    sourceTaskId: task.taskId,
    providerId: "local-agent-os-companion",
    providerKind: "local_agent_os",
    executionLocation: "paired-local-device",
    durationMs: 205,
    purpose: "agent_task",
  });
  core.recordModelInvocation({
    agentId: "evolution-agent",
    modelName: "model-b",
    status: "succeeded",
    outputHash: "c".repeat(64),
    sourceRuntime: "node-agent-os",
    sourceTaskId: task.taskId,
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    durationMs: 210,
    purpose: "learning.review",
  });

  const evidence = core.listTaskModelEvidence({ taskId: task.taskId, now: "2026-12-07T13:00:00.000Z" });
  assert.equal(evidence.recordCount, 1);
  assert.equal(evidence.eligibleRecordCount, 1);
  assert.equal(evidence.cohorts.length, 1);
  assert.equal(evidence.records[0].sourceRuntime, "node-agent-os");
  assert.equal(evidence.records[0].providerId, "node-agent-os.local-model-centre");
});


test("Node Agent OS aggregates only recent, same-profile model evidence across Risk-verified terminal tasks", (t) => {
  const { core } = fixture(t, "2026-12-07T12:00:00.000Z");
  const modelName = "qwen2.5:0.5b";
  core.db.prepare(
    "INSERT INTO local_model_registry(model_name,size_bytes,digest,modified_at,family,parameter_size,quantization_level,details_json,installed,first_seen_at,last_seen_at,last_verified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(modelName, 500_000_000, null, null, "qwen2", "0.5B", "Q4_K_M", "{}", 1,
    "2026-12-07T12:00:00.000Z", "2026-12-07T12:00:00.000Z", "2026-12-07T12:00:00.000Z");

  const taskIds = [];
  for (let index = 0; index < 5; index += 1) {
    const mission = core.createMission({ objective: "Routine model-evidence history test " + index });
    const task = core.enqueueTask({
      missionId: mission.missionId,
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      complexity: "routine",
      objective: "Collect one bounded official-source evidence artifact " + index,
    });
    const claimed = core.claimNextTask("data-scout");
    assert.equal(claimed.taskId, task.taskId);
    core.completeTask({
      agentId: "data-scout",
      taskId: task.taskId,
      output: { summary: "Research task complete.", index, runId: claimed.runId },
    });
    const riskReceipt = verifyWithInvocationBoundRisk(core, { missionId: mission.missionId, targetTaskId: task.taskId });
    assert.equal(riskReceipt.verification.verificationReceipt?.targetTaskId, task.taskId);
    assert.equal(riskReceipt.verification.verificationReceipt?.reviewerTaskId, riskReceipt.reviewerTask.taskId);
    core.recordModelInvocation({
      agentId: "data-scout",
      modelName,
      status: "succeeded",
      outputHash: String(index + 1).repeat(64).slice(0, 64),
      sourceRuntime: "node-agent-os",
      sourceTaskId: task.taskId,
      sourceStepId: "research-summary",
      providerId: "node-agent-os.local-model-centre",
      providerKind: "local_ollama",
      durationMs: 200 + index * 10,
      purpose: "agent_task",
    });
    taskIds.push(task.taskId);
  }

  const result = core.listTaskModelEvidenceCohort({
    agentId: "data-scout",
    taskType: "finance_research",
    complexity: "routine",
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    maxAgeDays: 30,
    taskLimit: 50,
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(result.sourceRuntime, "node-agent-os");
  assert.equal(result.taskProfileId, "agent-task:finance_research");
  assert.equal(result.terminalTaskCount, 5);
  assert.equal(result.tasksWithoutModelInvocationCount, 0);
  assert.equal(result.recordCount, 5);
  assert.equal(result.eligibleRecordCount, 5);
  assert.equal(result.distinctTaskCount, 5);
  assert.equal(result.rejectedInvocationCount, 0);
  assert.equal(result.cohorts.length, 1);
  assert.deepEqual(new Set(result.records.map(record => record.sourceTaskId)), new Set(taskIds));
  for (const taskId of taskIds) {
    const receipt = core.listTaskVerificationReceipts({ taskId })[0];
    assert.ok(receipt, "only invocation-bound Risk receipts may qualify completed model-evidence tasks");
    assert.equal(receipt.reviewerAgentId, "risk-auditor");
    assert.ok(receipt.reviewerInvocationId);
    assert.match(receipt.reviewerOutputHash, /^sha256:[a-f0-9]{64}$/);
  }
  assert.equal(JSON.stringify(result).includes("Routine model-evidence history test"), false);
});

test("Node Agent OS evidence history excludes unverified completions, other providers and non-task invocations", (t) => {
  const { core } = fixture(t, "2026-12-07T12:00:00.000Z");
  const modelName = "qwen2.5:0.5b";
  core.db.prepare(
    "INSERT INTO local_model_registry(model_name,size_bytes,digest,modified_at,family,parameter_size,quantization_level,details_json,installed,first_seen_at,last_seen_at,last_verified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(modelName, 500_000_000, null, null, "qwen2", "0.5B", "Q4_K_M", "{}", 1,
    "2026-12-07T12:00:00.000Z", "2026-12-07T12:00:00.000Z", "2026-12-07T12:00:00.000Z");

  const mission = core.createMission({ objective: "Unverified task must not enter selection history." });
  const unverified = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", complexity: "routine", objective: "Complete but not independently reviewed.",
  });
  core.claimNextTask("data-scout");
  core.completeTask({ agentId: "data-scout", taskId: unverified.taskId, output: { summary: "Awaiting Risk review." } });
  core.recordModelInvocation({
    agentId: "data-scout", modelName, status: "succeeded", outputHash: "a".repeat(64),
    sourceRuntime: "node-agent-os", sourceTaskId: unverified.taskId,
    providerId: "node-agent-os.local-model-centre", providerKind: "local_ollama",
    durationMs: 190, purpose: "agent_task",
  });

  const failedMission = core.createMission({ objective: "Failure tasks remain visible in the terminal history." });
  const failedTask = core.enqueueTask({
    missionId: failedMission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", complexity: "routine", objective: "A task that will fail.",
  });
  core.claimNextTask("data-scout");
  core.recordModelInvocation({
    agentId: "data-scout", modelName, status: "failed", errorCode: "provider_timeout",
    sourceRuntime: "node-agent-os", sourceTaskId: failedTask.taskId,
    providerId: "node-agent-os.local-model-centre", providerKind: "local_ollama",
    durationMs: 250, purpose: "agent_task",
  });
  core.failTask({ agentId: "data-scout", taskId: failedTask.taskId, reason: "Test failure." });

  const result = core.listTaskModelEvidenceCohort({
    agentId: "data-scout", taskType: "finance_research", complexity: "routine",
    providerId: "node-agent-os.local-model-centre", providerKind: "local_ollama",
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(result.terminalTaskCount, 1);
  assert.equal(result.recordCount, 1);
  assert.equal(result.records[0].sourceTaskId, failedTask.taskId);
  assert.equal(result.records[0].taskStatus, "failed");
  assert.equal(result.records[0].status, "failed");
  assert.throws(
    () => core.listTaskModelEvidenceCohort({
      agentId: "data-scout", taskType: "finance_research", complexity: "routine",
      providerId: "node-agent-os.local-model-centre", providerKind: "local_ollama",
      requestedByAgentId: "data-scout",
    }),
    error => error.code === "permission_denied",
  );
  assert.throws(
    () => core.listTaskModelEvidenceCohort({
      agentId: "evolution-agent", taskType: "learning_review", complexity: "routine",
      providerId: "node-agent-os.local-model-centre", providerKind: "local_ollama",
    }),
    error => error.code === "invalid_task_profile",
  );
});


test("Node Agent OS model-evidence cohort profiles follow BCL ownership rather than a duplicate role table", (t) => {
  const { core } = fixture(t);
  const validProfiles = [
    ["ux-intelligence", "news_research"],
    ["ux-intelligence", "ux_observation_review"],
    ["ux-intelligence", "first_party_experience_review"],
    ["quant-strategist", "quantitative_review"],
    ["commander", "mission_planning"],
  ];
  for (const [agentId, taskType] of validProfiles) {
    const result = core.listTaskModelEvidenceCohort({
      agentId, taskType, complexity: "routine",
      providerId: "node-agent-os.local-model-centre",
      providerKind: "local_ollama",
      now: "2026-12-07T13:00:00.000Z",
    });
    assert.equal(result.taskProfileId, "agent-task:" + taskType);
  }
  const invalidProfiles = [
    ["data-scout", "news_research"],
    ["data-scout", "company_research"],
    ["ux-intelligence", "news_source_triage"],
    ["evolution-agent", "learning-review"],
    ["evolution-agent", "learning_review"],
  ];
  for (const [agentId, taskType] of invalidProfiles) {
    assert.throws(
      () => core.listTaskModelEvidenceCohort({
        agentId, taskType, complexity: "routine",
        providerId: "node-agent-os.local-model-centre",
        providerKind: "local_ollama",
      }),
      error => error.code === "invalid_task_profile",
      agentId + " / " + taskType + " must not enter a Node Agent OS task cohort",
    );
  }
});
