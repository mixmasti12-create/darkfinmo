import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createAgentPerformanceReporter } from "./performance-report.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-performance-report-"));
  let clock = new Date("2026-12-07T12:00:00.000Z");
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite"), now: () => new Date(clock) });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  return { core, setClock: value => { clock = new Date(value); }, now: () => new Date(clock) };
}

test("performance report summarizes source-owned task, verification and run outcomes without exposing task content", (t) => {
  const { core, setClock, now } = fixture(t);
  const mission = core.createMission({ objective: "PRIVATE mission objective must never appear in the report." });

  const completedTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    objective: "PRIVATE research objective must never appear in the report.",
  });
  core.claimNextTask("data-scout");
  setClock("2026-12-07T12:00:05.000Z");
  core.completeTask({
    agentId: "data-scout",
    taskId: completedTask.taskId,
    output: { summary: "PRIVATE report payload must never appear in the report." },
  });
  core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: completedTask.taskId,
    passed: true,
    reason: "Independent review passed.",
  });

  const queuedTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "quant-strategist",
    requestedByAgentId: "commander",
    objective: "PRIVATE quantitative objective must never appear in the report.",
  });
  const reporter = createAgentPerformanceReporter({ core, now });
  const report = reporter.generate();

  assert.equal(report.scope, "finance_only");
  assert.equal(report.sampling.allTimeTotals, false);
  assert.equal(report.sampling.sampledMissionCount, 1);
  const dataScout = report.agents.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.taskSample.sampledTaskCount, 1);
  assert.equal(dataScout.taskSample.statusCounts.completed, 1);
  assert.equal(dataScout.taskSample.verificationCounts.passed, 1);
  assert.equal(dataScout.taskSample.completionRatio, 1);
  assert.equal(dataScout.taskSample.verificationCoverageRatio, 1);
  assert.equal(dataScout.taskSample.verificationPassRatio, 1);
  assert.equal(dataScout.runSample.statusCounts.completed, 1);
  assert.equal(dataScout.runSample.averageCompletedDurationMs, 5_000);

  const quant = report.agents.find(item => item.agentId === "quant-strategist");
  assert.equal(quant.taskSample.statusCounts.queued, 1);
  assert.equal(quant.taskSample.completionRatio, 0);
  assert.equal(quant.taskSample.verificationCoverageRatio, 0);
  assert.equal(quant.taskSample.verificationPassRatio, null);
  assert.equal(quant.toolExecutionSample.successRatio, null);

  const filtered = reporter.generate({ agentId: "data-scout" });
  assert.equal(filtered.agents.length, 1);
  assert.equal(filtered.agents[0].agentId, "data-scout");
  assert.throws(() => reporter.generate({ agentId: "not-registered" }), error => error.code === "agent_not_found");

  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("PRIVATE"), false);
  assert.equal(serialized.includes(mission.missionId), false);
  assert.equal(serialized.includes(queuedTask.taskId), false);
});

test("performance reporter rejects missing core dependencies", () => {
  assert.throws(() => createAgentPerformanceReporter(), /persistent Agent OS core/);
});
