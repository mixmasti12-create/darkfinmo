import test from "node:test";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAgentOS } from "./core.mjs";
import { createTrustedToolExecutors } from "./tool-adapters.mjs";
import {
  listRiskPassedDataScoutCandidates,
  resolveRiskPassedDataScoutCandidate,
} from "./quant-source-binding.mjs";

const FIXED_RETRIEVED_AT = "2026-12-09T10:00:00.000Z";
const SOURCE_URL = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
const SOURCE_EXCERPT =
  "Acme Holdings Ltd reported revenue of INR 120 crore in FY2025-26 in its audited annual financial statements filed with the official exchange.";

function createDatabaseHarness(t, initialNow = FIXED_RETRIEVED_AT) {
  const directory = mkdtempSync(join(tmpdir(), "darkfinmo-quant-recovery-"));
  const dbPath = join(directory, "agent-os.sqlite");
  let nowValue = new Date(initialNow);
  let core = createAgentOS({ dbPath, now: () => new Date(nowValue) });
  t.after(() => {
    try { core?.close(); } catch {}
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    dbPath,
    get core() { return core; },
    set core(value) { core = value; },
    setNow(value) { nowValue = new Date(value); },
    close() {
      core?.close();
      core = null;
    },
    reopen() {
      core = createAgentOS({ dbPath, now: () => new Date(nowValue) });
      return core;
    },
  };
}

async function seedInvocationBoundRiskReviewedSource(core) {
  const mission = core.createMission({
    objective: "Recover a source-bound finance research and independent Risk review across a Node Agent OS restart.",
  });
  const sourceTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Capture one bounded official financial statement and preserve its source lineage.",
    input: { requestedSource: SOURCE_URL },
  });
  const sourceRun = core.claimNextTask("data-scout", sourceTask.taskId);
  assert.equal(sourceRun?.taskId, sourceTask.taskId);

  const sourcePayload = {
    title: "Official annual financial statement capture",
    contentType: "text/html; charset=utf-8",
    sourceUrl: SOURCE_URL,
    retrievedAtUtc: FIXED_RETRIEVED_AT,
    excerpt: SOURCE_EXCERPT,
    extraction: "bounded_plain_text",
    publicationDate: null,
    publicationDateStatus: "not_extracted",
    publicationDateSource: null,
    evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
  };
  const sourceFact = core.recordEvidence({
    agentId: "data-scout",
    missionId: mission.missionId,
    domain: "financial_research",
    claim: "Official page captured; issuer claims remain unverified.",
    sourceLocation: SOURCE_URL,
    retrievedAtUtc: FIXED_RETRIEVED_AT,
    ttlSeconds: 3600,
    content: JSON.stringify(sourcePayload),
  });
  core.completeTask({
    agentId: "data-scout",
    taskId: sourceTask.taskId,
    output: {
      taskId: sourceTask.taskId,
      summary: "Captured one bounded official-source page.",
      runId: sourceRun.runId,
      evidenceFactIds: [sourceFact.factId],
      calculationIds: [],
    },
  });

  const sourceArtifact = core.listArtifacts(mission.missionId)
    .find(item => item.taskId === sourceTask.taskId);
  assert.ok(sourceArtifact, "Data Scout source artifact must be persisted");

  const reviewerTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify the exact Data Scout source capture and candidate lineage.",
    input: { targetTaskId: sourceTask.taskId },
  });
  const reviewerRun = core.claimNextTask("risk-auditor", reviewerTask.taskId);
  assert.equal(reviewerRun?.taskId, reviewerTask.taskId);

  const verifierInvocation = core.startToolInvocation({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    missionId: mission.missionId,
    runId: reviewerRun.runId,
    toolId: "risk.artifact.verify",
    stepNumber: 1,
    input: { targetTaskId: sourceTask.taskId },
  });
  const executors = createTrustedToolExecutors({ core });
  const verifierOutput = await executors["risk.artifact.verify"](
    { targetTaskId: sourceTask.taskId },
    {
      agentId: "risk-auditor",
      taskId: reviewerTask.taskId,
      missionId: mission.missionId,
      runId: reviewerRun.runId,
    },
  );
  assert.equal(verifierOutput.result.verificationPassed, true,
    "the deterministic source-integrity and candidate-lineage review should pass before persistence");
  assert.equal(verifierOutput.result.dataScoutFinancialClaimReview.candidateCount, 1);
  assert.equal(verifierOutput.result.dataScoutFinancialClaimReview.claimTruthStatus, "not_assessed");
  assert.equal(verifierOutput.result.dataScoutFinancialClaimReview.sourceIndependenceStatus, "not_assessed");

  const completedInvocation = core.completeToolInvocation({
    invocationId: verifierInvocation.invocationId,
    agentId: "risk-auditor",
    output: verifierOutput,
  });
  const verification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: sourceTask.taskId,
    passed: verifierOutput.result.verificationPassed,
    critical: !verifierOutput.result.verificationPassed,
    reason: verifierOutput.result.verificationReason,
    receipt: {
      reviewerTaskId: reviewerTask.taskId,
      reviewerRunId: reviewerRun.runId,
      reviewerInvocationId: verifierInvocation.invocationId,
      reviewerOutputHash: completedInvocation.outputHash,
      reviewerOutput: verifierOutput,
      targetRunId: sourceRun.runId,
      targetArtifactId: sourceArtifact.artifactId,
      targetArtifactHash: sourceArtifact.contentHash,
      checks: verifierOutput.result.checks,
    },
  });
  assert.equal(verification.task.verificationStatus, "passed");
  assert.equal(verification.verificationReceipt?.passed, true);

  core.completeTask({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    output: {
      summary: "Risk Auditor completed the source-integrity review.",
      runId: reviewerRun.runId,
      toolResults: [{
        toolId: "risk.artifact.verify",
        toolInvocationId: verifierInvocation.invocationId,
        result: verifierOutput.result,
      }],
      evidenceFactIds: [],
      calculationIds: [],
    },
  });

  const reviewerArtifact = core.listArtifacts(mission.missionId)
    .find(item => item.taskId === reviewerTask.taskId);
  assert.ok(reviewerArtifact, "Risk final artifact must be persisted");
  const claimReview = reviewerArtifact.content.toolResults[0].result.dataScoutFinancialClaimReview;
  const candidate = claimReview.candidates[0];
  assert.ok(candidate, "the exact Risk-reviewed artifact must contain its candidate");
  return {
    missionId: mission.missionId,
    sourceTaskId: sourceTask.taskId,
    reviewerTaskId: reviewerTask.taskId,
    sourceFactId: sourceFact.factId,
    reviewerInvocationId: verifierInvocation.invocationId,
    selection: {
      candidateId: candidate.candidateId,
      sourceFactId: sourceFact.factId,
    },
  };
}

test("Node Quant source candidate and invocation-bound Risk chain survive a real SQLite close/reopen", async (t) => {
  const harness = createDatabaseHarness(t);
  const seeded = await seedInvocationBoundRiskReviewedSource(harness.core);

  const beforeRestart = resolveRiskPassedDataScoutCandidate(
    harness.core, seeded.missionId, seeded.sourceTaskId, seeded.selection,
  );
  assert.equal(beforeRestart.candidateId, seeded.selection.candidateId);
  assert.equal(beforeRestart.sourceFactId, seeded.sourceFactId);
  assert.equal(beforeRestart.candidateStatus, "candidate_unverified");
  assert.equal(beforeRestart.claimTruthStatus, "not_assessed");

  harness.close();
  const recoveredCore = harness.reopen();
  const mission = recoveredCore.getMission(seeded.missionId);
  assert.equal(mission.tasks.find(item => item.taskId === seeded.sourceTaskId).verificationStatus, "passed");
  assert.equal(mission.tasks.find(item => item.taskId === seeded.reviewerTaskId).status, "completed");
  assert.equal(recoveredCore.listTaskVerificationReceipts({
    missionId: seeded.missionId,
    taskId: seeded.sourceTaskId,
    reviewerTaskId: seeded.reviewerTaskId,
  }).length, 1);
  assert.equal(recoveredCore.listToolInvocations({
    taskId: seeded.reviewerTaskId,
    agentId: "risk-auditor",
    limit: 20,
  }).filter(item => item.invocationId === seeded.reviewerInvocationId).length, 1);

  const candidates = listRiskPassedDataScoutCandidates(
    recoveredCore, seeded.missionId, seeded.sourceTaskId,
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].candidateId, seeded.selection.candidateId);
  const afterRestart = resolveRiskPassedDataScoutCandidate(
    recoveredCore, seeded.missionId, seeded.sourceTaskId, seeded.selection,
  );
  assert.deepEqual(afterRestart, beforeRestart);
});

test("Node Quant source candidate becomes unavailable after SQLite reopen when persisted evidence has expired", async (t) => {
  const harness = createDatabaseHarness(t, FIXED_RETRIEVED_AT);
  const seeded = await seedInvocationBoundRiskReviewedSource(harness.core);
  harness.close();

  harness.setNow("2026-12-09T12:00:00.000Z");
  const recoveredCore = harness.reopen();
  assert.deepEqual(
    listRiskPassedDataScoutCandidates(recoveredCore, seeded.missionId, seeded.sourceTaskId),
    [],
  );
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(
      recoveredCore, seeded.missionId, seeded.sourceTaskId, seeded.selection,
    ),
    error => error.code === "quant_source_fact_stale",
  );
});

test("Node Quant rejects a persisted evidence hash tampered while Agent OS SQLite was closed", async (t) => {
  const harness = createDatabaseHarness(t);
  const seeded = await seedInvocationBoundRiskReviewedSource(harness.core);
  harness.close();

  const tamperDb = new DatabaseSync(harness.dbPath);
  try {
    tamperDb.prepare("UPDATE evidence_facts SET content_sha256=? WHERE fact_id=?")
      .run("sha256:" + "b".repeat(64), seeded.sourceFactId);
  } finally {
    tamperDb.close();
  }

  const recoveredCore = harness.reopen();
  assert.deepEqual(
    listRiskPassedDataScoutCandidates(recoveredCore, seeded.missionId, seeded.sourceTaskId),
    [],
  );
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(
      recoveredCore, seeded.missionId, seeded.sourceTaskId, seeded.selection,
    ),
    error => error.code === "quant_source_fact_hash_mismatch",
  );
});


function spawnNodeAcceptanceChild(script, env) {
  return spawn(process.execPath, ["--input-type=module", "-e", script], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function waitForChildMarker(child, marker, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error("Timed out waiting for child marker " + marker + ". stderr: " + stderr));
    }, timeoutMs);
    timeout.unref();

    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve(value);
    }

    child.stdout.on("data", chunk => {
      stdout += chunk.toString();
      const line = stdout.split(/\r?\n/).find(item => item.startsWith(marker));
      if (!line) return;
      try {
        finish(null, { payload: JSON.parse(line.slice(marker.length)), stdout, stderr });
      } catch (error) {
        finish(new Error("Invalid child marker payload: " + error.message + ". stdout: " + stdout));
      }
    });
    child.stderr.on("data", chunk => { stderr += chunk.toString(); });
    child.once("error", error => finish(error));
    child.once("exit", (code, signal) => {
      finish(new Error(
        "Child exited before marker " + marker + " (code=" + code + ", signal=" + signal + "). stderr: " + stderr,
      ));
    });
  });
}

function waitForChildExit(child, timeoutMs = 15_000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Timed out waiting for child process exit."));
    }, timeoutMs);
    timeout.unref();
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal });
    });
    child.once("error", error => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function runNodeAcceptanceChild(script, env, marker, timeoutMs = 15_000) {
  const child = spawnNodeAcceptanceChild(script, env);
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error("Timed out waiting for child completion. stderr: " + stderr));
    }, timeoutMs);
    timeout.unref();

    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve(value);
    }

    child.stdout.on("data", chunk => { stdout += chunk.toString(); });
    child.stderr.on("data", chunk => { stderr += chunk.toString(); });
    child.once("error", error => finish(error));
    child.once("exit", (code, signal) => {
      if (code !== 0 || signal) {
        finish(new Error(
          "Recovery child failed (code=" + code + ", signal=" + signal + "). stdout: " + stdout + ". stderr: " + stderr,
        ));
        return;
      }
      const line = stdout.split(/\r?\n/).find(item => item.startsWith(marker));
      if (!line) {
        finish(new Error("Recovery child did not emit " + marker + ". stdout: " + stdout));
        return;
      }
      try {
        finish(null, JSON.parse(line.slice(marker.length)));
      } catch (error) {
        finish(new Error("Invalid recovery payload: " + error.message + ". stdout: " + stdout));
      }
    });
  });
}

test("Node Agent OS task state recovers after an actual worker process kill", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "darkfinmo-node-process-recovery-"));
  const dbPath = join(directory, "agent-os.sqlite");
  const coreModuleUrl = new URL("./core.mjs", import.meta.url).href;
  let seedChild = null;
  let recoveryChild = null;

  t.after(() => {
    for (const child of [seedChild, recoveryChild]) {
      if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
    rmSync(directory, { recursive: true, force: true });
  });

  const seedScript = [
    'const { createAgentOS } = await import(process.env.DARKFINMO_CORE_MODULE_URL);',
    'const core = createAgentOS({ dbPath: process.env.DARKFINMO_DB_PATH, now: () => new Date("2026-12-09T10:00:00.000Z"), leaseMs: 1000 });',
    'const mission = core.createMission({ objective: "Process-kill recovery acceptance for a bounded Data Scout task." });',
    'const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander", taskType: "finance_research", objective: "Run a bounded public finance research step and persist its checkpoint.", input: { query: "Reserve Bank of India monetary policy" } });',
    'const claimed = core.claimNextTask("data-scout", task.taskId);',
    'if (!claimed || claimed.status !== "running") throw new Error("Data Scout task was not claimed.");',
    'const invocation = core.startToolInvocation({ agentId: "data-scout", taskId: task.taskId, missionId: mission.missionId, runId: claimed.runId, toolId: "finance.public_search", stepNumber: 1, input: { query: "Reserve Bank of India monetary policy" } });',
    'const state = { query: "Reserve Bank of India monetary policy", sourceStatus: "unverified_search_lead", completedSearchCount: 1, results: [{ title: "Synthetic completed public-search checkpoint", url: "https://www.rbi.org.in/" }] };',
    'const checkpoint = core.saveCheckpoint({ agentId: "data-scout", taskId: task.taskId, runId: claimed.runId, checkpointName: "data-scout.search-complete", state });',
    'process.stdout.write("DARKFINMO_NODE_SEEDED " + JSON.stringify({ missionId: mission.missionId, taskId: task.taskId, originalRunId: claimed.runId, invocationId: invocation.invocationId, checkpointId: checkpoint.checkpointId, checkpointState: state }) + "\\n");',
    'setInterval(() => {}, 60000);',
  ].join("\n");

  seedChild = spawnNodeAcceptanceChild(seedScript, {
    DARKFINMO_CORE_MODULE_URL: coreModuleUrl,
    DARKFINMO_DB_PATH: dbPath,
  });
  const seeded = await waitForChildMarker(seedChild, "DARKFINMO_NODE_SEEDED ");
  assert.equal(seedChild.kill("SIGKILL"), true, "The worker process must be terminated abruptly.");
  const killed = await waitForChildExit(seedChild);
  assert.equal(killed.signal, "SIGKILL", "The first process must be terminated abruptly, not closed gracefully.");

  const recoveryScript = [
    'const { createAgentOS } = await import(process.env.DARKFINMO_CORE_MODULE_URL);',
    'const core = createAgentOS({ dbPath: process.env.DARKFINMO_DB_PATH, now: () => new Date("2026-12-09T10:00:10.000Z"), leaseMs: 1000 });',
    'try {',
    '  const claimed = core.claimNextTask("data-scout", process.env.DARKFINMO_TASK_ID);',
    '  if (!claimed) throw new Error("Interrupted Data Scout task was not re-claimed.");',
    '  const runs = core.listRuns({ taskId: claimed.taskId, limit: 20 });',
    '  const invocations = core.listToolInvocations({ taskId: claimed.taskId, agentId: "data-scout", limit: 20 });',
    '  const checkpoints = core.listCheckpoints({ taskId: claimed.taskId, limit: 20 });',
    '  const checkpoint = checkpoints.find(item => item.checkpointName === "data-scout.search-complete");',
    '  const originalRun = runs.find(item => item.runId === process.env.DARKFINMO_ORIGINAL_RUN_ID);',
    '  const interruptedInvocation = invocations.find(item => item.invocationId === process.env.DARKFINMO_INVOCATION_ID);',
    '  process.stdout.write("DARKFINMO_NODE_RECOVERED " + JSON.stringify({ taskId: claimed.taskId, taskStatus: claimed.status, attempts: claimed.attempts, newRunId: claimed.runId, latestCheckpoint: claimed.latestCheckpoint, checkpoint, originalRun, interruptedInvocation }) + "\\n");',
    '} finally {',
    '  core.close();',
    '}',
  ].join("\n");

  const recovered = await runNodeAcceptanceChild(recoveryScript, {
    DARKFINMO_CORE_MODULE_URL: coreModuleUrl,
    DARKFINMO_DB_PATH: dbPath,
    DARKFINMO_TASK_ID: seeded.payload.taskId,
    DARKFINMO_ORIGINAL_RUN_ID: seeded.payload.originalRunId,
    DARKFINMO_INVOCATION_ID: seeded.payload.invocationId,
  }, "DARKFINMO_NODE_RECOVERED ");

  assert.equal(recovered.taskId, seeded.payload.taskId, "Recovery must preserve the original task identity.");
  assert.equal(recovered.taskStatus, "running", "The recovered task must be claimable after lease expiry.");
  assert.equal(recovered.attempts, 2, "Recovery must create a new bounded attempt.");
  assert.ok(recovered.newRunId && recovered.newRunId !== seeded.payload.originalRunId,
    "A resumed execution must have a new run identity.");
  assert.equal(recovered.originalRun?.status, "recovered",
    "The old run must be terminally marked as recovered.");
  assert.equal(recovered.interruptedInvocation?.status, "interrupted",
    "A tool invocation without a durable result must not be reported as successful.");
  assert.equal(recovered.interruptedInvocation?.errorCode, "run_lease_expired");
  assert.equal(recovered.checkpoint?.checkpointId, seeded.payload.checkpointId,
    "The durable checkpoint must survive abrupt process termination.");
  assert.deepEqual(recovered.checkpoint?.state, seeded.payload.checkpointState);
  assert.equal(recovered.latestCheckpoint?.checkpointId, seeded.payload.checkpointId);
});


test("Node Agent OS private workspaces for all six employees survive an actual worker process kill", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "darkfinmo-node-workspace-process-recovery-"));
  const dbPath = join(directory, "agent-os.sqlite");
  const coreModuleUrl = new URL("./core.mjs", import.meta.url).href;
  const agentIds = [
    "commander",
    "data-scout",
    "quant-strategist",
    "risk-auditor",
    "ux-intelligence",
    "evolution-agent",
  ];
  const workspaceKey = "recovery/process-kill";
  const privateMarker = "darkfinmo-private-workspace-content-process-kill";
  let seedChild = null;
  let recoveryChild = null;

  t.after(() => {
    for (const child of [seedChild, recoveryChild]) {
      if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
    rmSync(directory, { recursive: true, force: true });
  });

  const seedScript = [
    'const { createAgentOS } = await import(process.env.DARKFINMO_CORE_MODULE_URL);',
    'const core = createAgentOS({ dbPath: process.env.DARKFINMO_DB_PATH, now: () => new Date("2026-12-09T10:00:00.000Z") });',
    'const agentIds = JSON.parse(process.env.DARKFINMO_AGENT_IDS);',
    'const entries = agentIds.map((agentId, index) => {',
    '  const value = { ownerAgentId: agentId, note: process.env.DARKFINMO_PRIVATE_MARKER + ":" + agentId, sequence: index + 1, state: { checkpoint: "workspace-write-committed", sourceStatus: "synthetic" } };',
    '  const item = core.writeWorkspace({ agentId, key: process.env.DARKFINMO_WORKSPACE_KEY, expectedVersion: 0, value });',
    '  return { agentId, key: process.env.DARKFINMO_WORKSPACE_KEY, value, item };',
    '});',
    'const traceContainsPrivateContent = JSON.stringify(core.listTrace({ limit: 100 })).includes(process.env.DARKFINMO_PRIVATE_MARKER);',
    'if (traceContainsPrivateContent) throw new Error("Private workspace content leaked into the shared trace ledger.");',
    'process.stdout.write("DARKFINMO_WORKSPACE_SEEDED " + JSON.stringify({ entries, traceContainsPrivateContent }) + "\\n");',
    'setInterval(() => {}, 60000);',
  ].join("\\n");

  seedChild = spawnNodeAcceptanceChild(seedScript, {
    DARKFINMO_CORE_MODULE_URL: coreModuleUrl,
    DARKFINMO_DB_PATH: dbPath,
    DARKFINMO_AGENT_IDS: JSON.stringify(agentIds),
    DARKFINMO_WORKSPACE_KEY: workspaceKey,
    DARKFINMO_PRIVATE_MARKER: privateMarker,
  });
  const seeded = await waitForChildMarker(seedChild, "DARKFINMO_WORKSPACE_SEEDED ");
  assert.equal(seeded.payload.entries.length, agentIds.length);
  assert.equal(seeded.payload.traceContainsPrivateContent, false,
    "Private workspace values must not be copied into shared trace records.");

  assert.equal(seedChild.kill("SIGKILL"), true, "The workspace-owning process must be terminated abruptly.");
  const killed = await waitForChildExit(seedChild);
  assert.equal(killed.signal, "SIGKILL",
    "The workspace-owning process must be killed, not closed gracefully.");

  const recoveryScript = [
    'const { createAgentOS } = await import(process.env.DARKFINMO_CORE_MODULE_URL);',
    'const core = createAgentOS({ dbPath: process.env.DARKFINMO_DB_PATH, now: () => new Date("2026-12-09T10:00:10.000Z") });',
    'try {',
    '  const expected = JSON.parse(process.env.DARKFINMO_EXPECTED_ENTRIES);',
    '  const agentIds = JSON.parse(process.env.DARKFINMO_AGENT_IDS);',
    '  const entries = expected.map(entry => {',
    '    const item = core.readWorkspace(entry.agentId, entry.key, entry.agentId);',
    '    const listedItems = core.listWorkspace(entry.agentId, "recovery/", 20, entry.agentId);',
    '    const otherAgentId = agentIds.find(agentId => agentId !== entry.agentId);',
    '    let crossAgentReadError = null;',
    '    try { core.readWorkspace(entry.agentId, entry.key, otherAgentId); }',
    '    catch (error) { crossAgentReadError = error.code; }',
    '    return { agentId: entry.agentId, item, listedItems, crossAgentReadError };',
    '  });',
    '  const traceContainsPrivateContent = JSON.stringify(core.listTrace({ limit: 100 })).includes(process.env.DARKFINMO_PRIVATE_MARKER);',
    '  process.stdout.write("DARKFINMO_WORKSPACE_RECOVERED " + JSON.stringify({ entries, traceContainsPrivateContent }) + "\\n");',
    '} finally {',
    '  core.close();',
    '}',
  ].join("\\n");

  const recovered = await runNodeAcceptanceChild(recoveryScript, {
    DARKFINMO_CORE_MODULE_URL: coreModuleUrl,
    DARKFINMO_DB_PATH: dbPath,
    DARKFINMO_AGENT_IDS: JSON.stringify(agentIds),
    DARKFINMO_PRIVATE_MARKER: privateMarker,
    DARKFINMO_EXPECTED_ENTRIES: JSON.stringify(seeded.payload.entries),
  }, "DARKFINMO_WORKSPACE_RECOVERED ");

  assert.equal(recovered.traceContainsPrivateContent, false,
    "Private workspace values must remain outside shared trace records after recovery.");
  assert.deepEqual(recovered.entries.map(entry => entry.agentId), agentIds);

  for (let index = 0; index < agentIds.length; index += 1) {
    const expected = seeded.payload.entries[index];
    const actual = recovered.entries[index];
    assert.equal(actual.item?.workspaceItemId, expected.item.workspaceItemId,
      "Recovery must preserve the workspace item identity for " + expected.agentId + ".");
    assert.equal(actual.item?.agentId, expected.agentId);
    assert.equal(actual.item?.key, workspaceKey);
    assert.equal(actual.item?.valueHash, expected.item.valueHash,
      "Recovery must preserve the stored content hash for " + expected.agentId + ".");
    assert.equal(actual.item?.version, 1);
    assert.equal(actual.item?.createdAt, expected.item.createdAt);
    assert.equal(actual.item?.updatedAt, expected.item.updatedAt);
    assert.deepEqual(actual.item?.value, expected.value,
      "Recovery must restore the exact private value for " + expected.agentId + ".");
    assert.equal(actual.listedItems.length, 1,
      "The recovered list view must contain the employee's own workspace item.");
    assert.equal(actual.listedItems[0].workspaceItemId, expected.item.workspaceItemId);
    assert.equal(actual.crossAgentReadError, "workspace_owner_mismatch",
      "A different employee must still be blocked from reading this workspace after recovery.");
  }
});
