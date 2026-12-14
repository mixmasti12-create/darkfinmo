import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  normalizeBrowserAgentOutcomeReport,
  normalizeEntityCoreOutcomeReport,
  normalizeNodeAgentPerformanceReport,
} from "../src/digital-workforce-outcomes.mjs";

const agentMetric = (agentId, fields = {}) => ({
  agentId,
  displayName: agentId,
  sampleMayBeTruncated: false,
  ...fields,
});

test("Node report is normalized from the Node-owned invocation-bound outcome sample", () => {
  const report = normalizeNodeAgentPerformanceReport({
    scope: "finance_only",
    generatedAt: "2026-12-10T10:00:00.000Z",
    sampling: { allTimeTotals: false },
    operationalOutcomeSample: {
      sampledMissionCount: 4,
      sampling: { sampleMayBeTruncated: true },
      agentMetrics: [
        agentMetric("data-scout", {
          completedDeliverableCount: 3,
          invocationBoundRiskVerifiedDeliverableCount: 2,
          unverifiedCompletedDeliverableCount: 1,
        }),
        agentMetric("risk-auditor", {
          completedDeliverableCount: 0,
          riskReviewPassedReceiptCount: 2,
          riskReviewFailedReceiptCount: 1,
        }),
      ],
    },
  });
  assert.equal(report.runtime, "node-agent-os");
  assert.equal(report.sampleLabel, "Sampled missions");
  assert.equal(report.reviewsLabel, "Risk review receipts");
  assert.equal(report.sampled, 4);
  assert.equal(report.completed, 3);
  assert.equal(report.riskVerified, 2);
  assert.equal(report.unverified, 1);
  assert.equal(report.reviewsPassed, 2);
  assert.equal(report.reviewsFailed, 1);
  assert.equal(report.sampleMayBeTruncated, true);
});

test("Browser report requires its own runtime identity and IndexedDB outcome metrics", () => {
  const report = normalizeBrowserAgentOutcomeReport({
    runtime: "browser-agent-os",
    scope: "finance_only",
    generatedAt: "2026-12-10T10:01:00.000Z",
    sampledMissionCount: 2,
    sampling: { allTimeTotals: false, sampleMayBeTruncated: false },
    agentMetrics: [
      agentMetric("quant-strategist", {
        completedDeliverableCount: 1,
        invocationBoundRiskVerifiedDeliverableCount: 1,
        unverifiedCompletedDeliverableCount: 0,
      }),
    ],
  });
  assert.equal(report.runtime, "browser-agent-os");
  assert.equal(report.sampleLabel, "Sampled missions");
  assert.equal(report.reviewsLabel, "Risk review receipts");
  assert.equal(report.completed, 1);
  assert.equal(report.riskVerified, 1);
  assert.equal(report.scope, "Finance-only · this browser profile's IndexedDB");
  assert.throws(() => normalizeBrowserAgentOutcomeReport({
    runtime: "node-agent-os",
    scope: "finance_only",
    agentMetrics: [],
  }), /Browser Agent OS/);
});

test("Entity Core uses step-level aggregates and preserves its account-local scope", () => {
  const report = normalizeEntityCoreOutcomeReport({
    status: "available",
    runtime: "entity-core",
    scope: "authenticated_account_local_state",
    generatedAt: "2026-12-10T10:02:00.000Z",
    sampledTaskCount: 5,
    completedStepDeliverableCount: 7,
    riskVerifiedStepCount: 4,
    unverifiedCompletedStepCount: 2,
    riskReviewPassedCount: 4,
    riskReviewFailedCount: 1,
    sampling: { allTimeTotals: false, sampleMayBeTruncated: true },
    agentMetrics: [
      agentMetric("data-scout", {
        completedStepCount: 3,
        riskVerifiedStepCount: 2,
        unverifiedCompletedStepCount: 1,
      }),
      agentMetric("risk-auditor", {
        completedStepCount: 1,
        passedReviewCount: 4,
        failedReviewCount: 1,
      }),
    ],
  });
  assert.equal(report.runtime, "entity-core");
  assert.equal(report.sampleLabel, "Sampled canonical tasks");
  assert.equal(report.reviewsLabel, "Risk review records");
  assert.equal(report.sampled, 5);
  assert.equal(report.completed, 7);
  assert.equal(report.riskVerified, 4);
  assert.equal(report.unverified, 2);
  assert.equal(report.scope, "Authenticated account · local browser state");
  assert.equal(report.sampleMayBeTruncated, true);
});

test("the three normalizers retain distinct runtime identities and units", () => {
  const node = normalizeNodeAgentPerformanceReport({
    scope: "finance_only",
    operationalOutcomeSample: { sampledMissionCount: 1, agentMetrics: [agentMetric("data-scout")] },
  });
  const browser = normalizeBrowserAgentOutcomeReport({
    runtime: "browser-agent-os",
    scope: "finance_only",
    agentMetrics: [agentMetric("data-scout")],
  });
  const entity = normalizeEntityCoreOutcomeReport({
    status: "available",
    runtime: "entity-core",
    agentMetrics: [agentMetric("data-scout")],
  });
  assert.deepEqual([node.runtime, browser.runtime, entity.runtime], [
    "node-agent-os", "browser-agent-os", "entity-core",
  ]);
  assert.notEqual(node.unitLabel, entity.unitLabel);
  assert.notEqual(browser.scope, node.scope);
});

test("Entity Core does not turn an unavailable account report into zero-valued success", () => {
  assert.throws(
    () => normalizeEntityCoreOutcomeReport({ status: "unavailable", reason: "canonical_task_ledger_unavailable" }),
    /canonical task ledger unavailable/,
  );
});

test("Android bridge allows the Node report only as a bodyless GET at both request gates", async () => {
  const [native, activity] = await Promise.all([
    readFile(new URL("../src/device-runner-native.ts", import.meta.url), "utf8"),
    readFile(new URL("../android/app/src/main/java/com/darkfinmo/mobile/MainActivity.java", import.meta.url), "utf8"),
  ]);
  assert.match(native, /"\/performance"/);
  assert.match(native, /path === "\/performance" && \(method !== "GET" \|\| body !== undefined\)/);
  const performanceGates = activity.match(/!\("\/performance"\.equals\(path\) && "GET"\.equals\(method\)/g) ?? [];
  assert.equal(performanceGates.length, 2);
  const bodylessGates = activity.match(/body == null \|\| body\.length\(\) == 0/g) ?? [];
  assert.ok(bodylessGates.length >= 3);
});


test("outcome normalizers reject malformed counters instead of silently converting them into zero", () => {
  const nodeBase = {
    scope: "finance_only",
    operationalOutcomeSample: {
      sampledMissionCount: 1,
      agentMetrics: [agentMetric("data-scout", { completedDeliverableCount: 2 })],
    },
  };
  for (const invalid of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "2", true]) {
    assert.throws(() => normalizeNodeAgentPerformanceReport({
      ...nodeBase,
      operationalOutcomeSample: {
        ...nodeBase.operationalOutcomeSample,
        agentMetrics: [agentMetric("data-scout", { completedDeliverableCount: invalid })],
      },
    }), /non-negative safe integer/);
  }
  assert.throws(() => normalizeBrowserAgentOutcomeReport({
    runtime: "browser-agent-os",
    scope: "finance_only",
    agentMetrics: [agentMetric("quant-strategist", { completedDeliverableCount: 1.25 })],
  }), /non-negative safe integer/);
  assert.throws(() => normalizeEntityCoreOutcomeReport({
    status: "available",
    runtime: "entity-core",
    sampledTaskCount: -1,
    agentMetrics: [agentMetric("data-scout")],
  }), /non-negative safe integer/);
});

test("outcome normalizers reject duplicate or unknown role rows and malformed sample flags", () => {
  const duplicate = [
    agentMetric("data-scout", { completedDeliverableCount: 1 }),
    agentMetric("data-scout", { completedDeliverableCount: 2 }),
  ];
  assert.throws(() => normalizeNodeAgentPerformanceReport({
    scope: "finance_only",
    operationalOutcomeSample: { sampledMissionCount: 1, agentMetrics: duplicate },
  }), /duplicate metrics/);
  assert.throws(() => normalizeBrowserAgentOutcomeReport({
    runtime: "browser-agent-os",
    scope: "finance_only",
    agentMetrics: [agentMetric("temporary-unknown-agent")],
  }), /unknown or malformed canonical role ID/);
  assert.throws(() => normalizeEntityCoreOutcomeReport({
    status: "available",
    runtime: "entity-core",
    agentMetrics: [agentMetric("risk-auditor", { sampleMayBeTruncated: "false" })],
  }), /sampleMayBeTruncated must be a boolean/);
});

test("outcome normalizers retain backward-compatible defaults for omitted optional counters", () => {
  const node = normalizeNodeAgentPerformanceReport({
    scope: "finance_only",
    operationalOutcomeSample: {
      sampledMissionCount: 0,
      agentMetrics: [agentMetric("data-scout")],
    },
  });
  assert.equal(node.completed, 0);
  assert.equal(node.riskVerified, 0);
  assert.equal(node.sampleMayBeTruncated, false);
});


test("outcome reports preserve canonical employee labels and aggregate per-employee truncation", () => {
  const node = normalizeNodeAgentPerformanceReport({
    scope: "finance_only",
    operationalOutcomeSample: {
      sampledMissionCount: 1,
      agentMetrics: [agentMetric("data-scout", {
        displayName: "Commander",
        sampleMayBeTruncated: true,
      })],
    },
  });
  assert.equal(node.agents[0].displayName, "Data Scout");
  assert.equal(node.sampleMayBeTruncated, true);

  const browser = normalizeBrowserAgentOutcomeReport({
    runtime: "browser-agent-os",
    scope: "finance_only",
    agentMetrics: [agentMetric("quant-strategist", { sampleMayBeTruncated: true })],
  });
  assert.equal(browser.sampleMayBeTruncated, true);

  const entity = normalizeEntityCoreOutcomeReport({
    status: "available",
    runtime: "entity-core",
    agentMetrics: [agentMetric("risk-auditor", { sampleMayBeTruncated: true })],
  });
  assert.equal(entity.agents[0].displayName, "Risk Auditor");
  assert.equal(entity.sampleMayBeTruncated, true);
});

test("outcome report totals reject aggregate counts beyond safe integer precision", () => {
  const huge = Number.MAX_SAFE_INTEGER;
  assert.throws(() => normalizeNodeAgentPerformanceReport({
    scope: "finance_only",
    operationalOutcomeSample: {
      sampledMissionCount: 1,
      agentMetrics: [
        agentMetric("data-scout", { completedDeliverableCount: huge }),
        agentMetric("quant-strategist", { completedDeliverableCount: 1 }),
      ],
    },
  }), /exceeds safe integer precision/);
});
