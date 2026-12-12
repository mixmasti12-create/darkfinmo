import test from "node:test";
import assert from "node:assert/strict";
import { createInitialEntityState } from "../src/autonomous-entity-core.ts";
import { createEntityCoreAgentStateAdapters } from "../src/entity-core-agent-state-adapters.mjs";

test("state adapters persist per-agent memory and checkpoint data through injected Entity Core storage", async () => {
  let state = createInitialEntityState();
  const saves = [];
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      saves.push(next);
      return { supported: true, backend: "indexeddb", message: "saved" };
    },
    now: () => new Date("2026-12-05T03:40:00.000Z"),
    makeId: (prefix) => prefix + "-test",
  });

  await adapters.memory.append({
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    entries: [{ title: "Primary-source rule", content: "Prefer official and first-party sources." }],
  });
  const scoutMemory = await adapters.memory.read({
    agentId: "data-scout", taskId: "task-1", objective: "official first-party sources", limit: 4,
  });
  const quantMemory = await adapters.memory.read({
    agentId: "quant-strategist", taskId: "task-1", objective: "official first-party sources", limit: 4,
  });
  assert.equal(scoutMemory.length, 1);
  assert.equal(quantMemory.length, 0);
  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.memories.length, 0);

  await adapters.checkpoints.save({
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1", stepId: "collect",
    phase: "completed", recordedAt: "2026-12-05T03:40:00.000Z",
    state: { evidenceRefs: ["official-source-1"] },
  });
  const checkpoint = await adapters.checkpoints.load({
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1", stepId: "collect",
  });
  assert.deepEqual(checkpoint, { evidenceRefs: ["official-source-1"] });
  assert.equal(await adapters.checkpoints.load({
    agentId: "risk-auditor", taskId: "task-1", traceId: "trace-1", stepId: "collect",
  }), null);
  assert.equal(saves.length, 2);
});

test("task workspaces persist bounded artifacts by agent, task and trace", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb" };
    },
    now: () => new Date("2026-12-05T03:40:00.000Z"),
    makeId: (prefix) => prefix + "-workspace-test",
  });

  const empty = await adapters.workspaces.load({
    agentId: "data-scout", taskId: "task-workspace-1", traceId: "trace-workspace-1",
  });
  assert.deepEqual(empty.artifacts, []);

  await adapters.workspaces.append({
    agentId: "data-scout",
    taskId: "task-workspace-1",
    traceId: "trace-workspace-1",
    stepId: "collect",
    entries: [{
      title: "Evidence summary",
      content: "Collected current filings and exchange disclosures.",
      evidenceRefs: ["filing-1", "exchange-1"],
    }],
  });

  const scoutWorkspace = await adapters.workspaces.load({
    agentId: "data-scout", taskId: "task-workspace-1", traceId: "trace-workspace-1",
  });
  assert.equal(scoutWorkspace.artifacts.length, 1);
  assert.equal(scoutWorkspace.artifacts[0].content, "Collected current filings and exchange disclosures.");
  assert.deepEqual(scoutWorkspace.artifacts[0].evidenceRefs, ["filing-1", "exchange-1"]);
  assert.equal((await adapters.workspaces.load({
    agentId: "risk-auditor", taskId: "task-workspace-1", traceId: "trace-workspace-1",
  })).artifacts.length, 0);
  assert.equal((await adapters.workspaces.load({
    agentId: "data-scout", taskId: "different-task", traceId: "trace-workspace-1",
  })).artifacts.length, 0);
  assert.equal((await adapters.workspaces.load({
    agentId: "data-scout", taskId: "task-workspace-1", traceId: "different-trace",
  })).artifacts.length, 0);

  await assert.rejects(() => adapters.workspaces.append({
    agentId: "data-scout",
    taskId: "task-workspace-1",
    traceId: "trace-workspace-2",
    stepId: "collect",
    entries: [{ title: "Trace mismatch", content: "Must not overwrite a different task trace." }],
  }), /task trace does not match/);
  await assert.rejects(() => adapters.workspaces.append({
    agentId: "data-scout",
    taskId: "task-workspace-1",
    traceId: "trace-workspace-1",
    stepId: "collect",
    entries: [{ title: "Credential leak", content: "api_key=sk_test_very_long_sensitive_value" }],
  }), /sensitive-value validation/);
  assert.equal(state.agentWorkspaces.length, 1);
});

test("private workspaces and checkpoints are isolated by the currently signed-in account", async () => {
  const accountA = "11111111-1111-4111-8111-111111111111";
  const accountB = "22222222-2222-4222-8222-222222222222";
  let activeAccountId = accountA;
  let state = createInitialEntityState();
  let sequence = 0;
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb", message: "saved" };
    },
    getCurrentAccountId: async () => activeAccountId,
    now: () => new Date("2026-12-12T00:00:00.000Z"),
    makeId: (prefix) => prefix + "-owner-" + (++sequence),
  });
  const workspaceInput = {
    agentId: "data-scout",
    taskId: "shared-task",
    traceId: "shared-trace",
    stepId: "collect",
  };
  const checkpointInput = {
    agentId: "data-scout",
    taskId: "shared-task",
    traceId: "shared-trace",
    executionRunId: "shared-run",
    stepId: "collect",
    phase: "completed",
    recordedAt: "2026-12-12T00:00:00.000Z",
  };

  await adapters.workspaces.append({
    ...workspaceInput,
    accountId: accountA,
    entries: [{ title: "Owner A notes", content: "Account A private evidence summary." }],
  });
  await adapters.checkpoints.save({
    ...checkpointInput,
    accountId: accountA,
    state: { owner: "account-a", evidenceRefs: ["source-a"] },
  });
  assert.equal((await adapters.workspaces.load({ ...workspaceInput, accountId: accountA })).artifacts[0].title, "Owner A notes");
  assert.deepEqual(
    await adapters.checkpoints.load({ ...checkpointInput, accountId: accountA }),
    { owner: "account-a", evidenceRefs: ["source-a"] },
  );

  activeAccountId = accountB;
  assert.deepEqual((await adapters.workspaces.load(workspaceInput)).artifacts, [],
    "account B cannot retrieve account A's task workspace");
  assert.equal(await adapters.checkpoints.load(checkpointInput), null,
    "account B cannot retrieve account A's execution checkpoint");
  await adapters.workspaces.append({
    ...workspaceInput,
    entries: [{ title: "Owner B notes", content: "Account B private evidence summary." }],
  });
  await adapters.checkpoints.save({
    ...checkpointInput,
    state: { owner: "account-b", evidenceRefs: ["source-b"] },
  });
  assert.deepEqual(
    state.agentWorkspaces.map((item) => item.accountId).sort(),
    [accountA, accountB],
  );
  assert.deepEqual(
    state.agentCheckpoints.map((item) => item.accountId).sort(),
    [accountA, accountB],
  );
  assert.equal((await adapters.workspaces.load(workspaceInput)).artifacts[0].title, "Owner B notes");
  assert.deepEqual(
    await adapters.checkpoints.load(checkpointInput),
    { owner: "account-b", evidenceRefs: ["source-b"] },
  );
  await assert.rejects(
    () => adapters.workspaces.load({ ...workspaceInput, accountId: accountA }),
    /currently signed-in account/,
  );
  await assert.rejects(
    () => adapters.checkpoints.load({ ...checkpointInput, accountId: accountA }),
    /currently signed-in account/,
  );

  activeAccountId = null;
  assert.deepEqual((await adapters.workspaces.load(workspaceInput)).artifacts, [],
    "signed-out access cannot see account-owned workspaces");
  assert.equal(await adapters.checkpoints.load(checkpointInput), null,
    "signed-out access cannot see account-owned checkpoints");
});

test("legacy unscoped workspaces and checkpoints remain invisible to signed-in owners", async () => {
  const accountA = "33333333-3333-4333-8333-333333333333";
  let activeAccountId = accountA;
  let state = {
    ...createInitialEntityState(),
    agentWorkspaces: [{
      agentId: "data-scout",
      taskId: "legacy-task",
      traceId: "legacy-trace",
      artifacts: [{
        id: "legacy-artifact",
        stepId: "collect",
        title: "Legacy source notes",
        content: "Profile-local legacy evidence summary.",
        evidenceRefs: [],
        recordedAt: "2026-12-11T00:00:00.000Z",
      }],
      updatedAt: "2026-12-11T00:00:00.000Z",
    }],
    agentCheckpoints: [{
      agentId: "data-scout",
      taskId: "legacy-task",
      traceId: "legacy-trace",
      executionRunId: "legacy-run",
      stepId: "collect",
      phase: "completed",
      attempt: 1,
      recordedAt: "2026-12-11T00:00:00.000Z",
      state: { legacy: true },
    }],
  };
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb" };
    },
    getCurrentAccountId: async () => activeAccountId,
  });
  const lookup = {
    agentId: "data-scout",
    taskId: "legacy-task",
    traceId: "legacy-trace",
    executionRunId: "legacy-run",
    stepId: "collect",
  };
  assert.deepEqual((await adapters.workspaces.load(lookup)).artifacts, [],
    "signed-in account A cannot inherit a legacy unscoped workspace");
  assert.equal(await adapters.checkpoints.load(lookup), null,
    "signed-in account A cannot inherit a legacy unscoped checkpoint");

  activeAccountId = null;
  assert.equal((await adapters.workspaces.load(lookup)).artifacts[0].id, "legacy-artifact",
    "legacy unscoped workspaces remain available only to an unscoped session");
  assert.deepEqual(await adapters.checkpoints.load(lookup), { legacy: true });
});

test("parallel agent state writes are serialized and do not overwrite sibling updates", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      state = next;
      return { supported: true };
    },
    now: () => new Date("2026-12-05T03:40:00.000Z"),
    makeId: (prefix) => prefix + "-" + Math.random().toString(36).slice(2),
  });

  await Promise.all([
    adapters.memory.append({
      agentId: "data-scout", taskId: "task-1", traceId: "trace-1",
      entries: [{ title: "Source rules", content: "Keep source timestamps." }],
    }),
    adapters.memory.append({
      agentId: "quant-strategist", taskId: "task-1", traceId: "trace-1",
      entries: [{ title: "Quant rules", content: "Keep calculation assumptions." }],
    }),
    adapters.checkpoints.save({
      agentId: "risk-auditor", taskId: "task-1", traceId: "trace-1", stepId: "audit",
      phase: "started", recordedAt: "2026-12-05T03:40:00.000Z", state: { reviewed: false },
    }),
    adapters.workspaces.append({
      agentId: "ux-intelligence", taskId: "task-1", traceId: "trace-1", stepId: "review",
      entries: [{ title: "UX notes", content: "Keep the task status explicit." }],
    }),
  ]);

  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.agentMemories["quant-strategist"].length, 1);
  assert.equal(state.agentCheckpoints.length, 1);
  assert.equal(state.agentCheckpoints[0].agentId, "risk-auditor");
  assert.equal(state.agentWorkspaces.length, 1);
  assert.equal(state.agentWorkspaces[0].agentId, "ux-intelligence");
});

test("state adapters surface non-persistent storage failures instead of reporting durable writes", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async () => ({ supported: false, backend: "memory-only", message: "IndexedDB unavailable." }),
  });
  await assert.rejects(
    () => adapters.memory.append({
      agentId: "data-scout", taskId: "task-1", traceId: "trace-1",
      entries: [{ title: "Private note", content: "Do not claim durable persistence." }],
    }),
    /IndexedDB unavailable/,
  );
  assert.equal(state.agentMemories["data-scout"], undefined);
});


test("verification adapter stores distinct source-provenance and Quant integrity reviews bound to exact tool and model invocations", async () => {
  let state = createInitialEntityState();
  let id = 0;
  const modelInvocations = [
    {
      invocationId: "entity-model-invocation-1",
      agentId: "data-scout",
      taskId: "finance-task-1",
      stepId: "collect-finance-evidence",
      executionRunId: "finance-run-1",
      accountId: null,
      status: "succeeded",
      outputHash: "sha256:" + "e".repeat(64),
    },
    {
      invocationId: "quant-commentary-invocation-1",
      agentId: "quant-strategist",
      taskId: "finance-task-1",
      stepId: "analyze-finance-instrument",
      executionRunId: "finance-run-1",
      accountId: null,
      status: "succeeded",
      outputHash: "sha256:" + "f".repeat(64),
    },
  ];
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb" };
    },
    listModelInvocations: async ({ taskId }) => modelInvocations.filter((item) => item.taskId === taskId),
    now: () => new Date("2026-12-07T08:15:00.000Z"),
    makeId: (prefix) => prefix + "-verification-" + (++id),
  });
  async function recordToolInvocation(agentId, stepId, output) {
    const started = await adapters.toolInvocations.start({
      taskId: "finance-task-1",
      traceId: "finance-trace-1",
      executionRunId: "finance-run-1",
      stepId,
      agentId,
      toolId: "entity-core:" + agentId,
      capabilityId: "finance.news.direct-research",
      accountId: null,
      permissionKeys: ["entity.evidence.read"],
      inputManifest: { stepId },
    });
    const saved = await adapters.toolInvocations.finish({
      invocationId: started.invocationId,
      status: "succeeded",
      output,
    });
    return saved.executionToolInvocations.find((item) => item.invocationId === started.invocationId);
  }

  const dataScoutOutput = {
    summary: "Collected timestamped finance sources.",
    evidenceRefs: ["memory-1"],
    modelInvocation: {
      invocationId: "entity-model-invocation-1",
      outputHash: "sha256:" + "e".repeat(64),
    },
    dataScoutSynthesis: {
      status: "completed",
      summary: "Private Data Scout model finding must be hashed, not retained.",
      summarySourceRefs: ["S1"],
      findings: [{ claim: "PRIVATE DATA SCOUT CLAIM", sourceRefs: ["S1"] }],
      gaps: [],
      reportText: "PRIVATE DATA SCOUT REPORT",
    },
  };
  const quantitativeMaterial = {
    materialVersion: 1,
    symbol: "AAPL",
    privateClaim: "PRIVATE NUMERIC CLAIM MUST NOT BE STORED",
  };
  const quantOutput = {
    summary: "Quant Strategist returned structured instrument research.",
    evidenceRefs: [],
    quantitativeReviewMaterial: quantitativeMaterial,
    quantitativeSynthesis: {
      status: "completed",
      summary: "Bounded supplemental commentary.",
      summaryRefs: ["Q1"],
      observations: [{ text: "The supplied metadata shows its own evidence-coverage status.", refs: ["Q1"] }],
      gaps: ["No independent issuer verification was performed."],
      reportText: "Supplemental Quant commentary linked to Q1.",
      modelInvocation: {
        invocationId: "quant-commentary-invocation-1",
        outputHash: "sha256:" + "f".repeat(64),
      },
    },
    modelInvocation: {
      invocationId: "quant-commentary-invocation-1",
      outputHash: "sha256:" + "f".repeat(64),
    },
  };
  const dataScoutTool = await recordToolInvocation("data-scout", "collect-finance-evidence", dataScoutOutput);
  const quantTool = await recordToolInvocation("quant-strategist", "analyze-finance-instrument", quantOutput);
  const riskTool = await recordToolInvocation("risk-auditor", "audit-finance-evidence", {
    summary: "Risk Auditor completed deterministic checks.",
    taskDisposition: "completed",
  });

  const sourceInput = {
    taskId: "finance-task-1",
    traceId: "finance-trace-1",
    executionRunId: "finance-run-1",
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-finance-evidence",
    reviewerStepId: "audit-finance-evidence",
    reviewedToolInvocationId: dataScoutTool.invocationId,
    reviewedToolOutputHash: dataScoutTool.outputHash,
    reviewerToolInvocationId: riskTool.invocationId,
    reviewScope: "source-provenance",
    reviewedOutput: dataScoutOutput,
    reviewSummary: "HTTPS URL, retrieval timestamps and duplicates checked.",
    evidenceRefs: ["memory-1"],
    verificationStatus: "passed",
  };
  await adapters.verifications.record(sourceInput);
  const quantInput = {
    taskId: "finance-task-1",
    traceId: "finance-trace-1",
    executionRunId: "finance-run-1",
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "quant-strategist",
    reviewedStepId: "analyze-finance-instrument",
    reviewerStepId: "audit-finance-evidence",
    reviewedToolInvocationId: quantTool.invocationId,
    reviewedToolOutputHash: quantTool.outputHash,
    reviewerToolInvocationId: riskTool.invocationId,
    reviewScope: "quantitative-output-integrity",
    reviewedOutput: quantOutput,
    reviewSummary: "Deterministic integrity checks passed; underlying source claims remain unverified.",
    reviewChecks: [
      { checkId: "review_material_present", status: "passed" },
      { checkId: "forecast_horizon_integrity", status: "not_applicable" },
    ],
    evidenceRefs: [],
    verificationStatus: "passed",
  };
  await adapters.verifications.record(quantInput);
  const afterFirstQuant = state.executionVerifications.length;
  await adapters.verifications.record(quantInput);

  assert.equal(state.executionVerifications.length, 2, "an identical retry is idempotent");
  assert.equal(state.executionVerifications[0].reviewScope, "source-provenance");
  assert.equal(state.executionVerifications[0].reviewedInvocationId, "entity-model-invocation-1");
  assert.equal(state.executionVerifications[0].reviewedModelOutputHash, "sha256:" + "e".repeat(64));
  assert.equal(state.executionVerifications[0].reviewedToolInvocationId, dataScoutTool.invocationId);
  assert.equal(state.executionVerifications[0].reviewerToolInvocationId, riskTool.invocationId);
  assert.equal(state.executionVerifications[0].reviewerToolOutputHash, riskTool.outputHash);
  assert.equal(state.executionVerifications[0].accountId, undefined);
  assert.equal(JSON.stringify(state.executionVerifications).includes("PRIVATE DATA SCOUT CLAIM"), false);
  assert.equal(JSON.stringify(state.executionVerifications).includes("PRIVATE DATA SCOUT REPORT"), false);
  assert.equal(state.executionVerifications[1].reviewScope, "quantitative-output-integrity");
  assert.equal(state.executionVerifications[1].reviewedAgentId, "quant-strategist");
  assert.equal(state.executionVerifications[1].reviewedInvocationId, "quant-commentary-invocation-1");
  assert.equal(state.executionVerifications[1].reviewedModelOutputHash, "sha256:" + "f".repeat(64));
  assert.equal(state.executionVerifications[1].reviewedToolInvocationId, quantTool.invocationId);
  assert.equal(state.executionVerifications[1].reviewedToolOutputHash, quantTool.outputHash);
  assert.equal(state.executionVerifications[1].verificationStatus, "passed");
  assert.deepEqual(state.executionVerifications[1].reviewChecks, quantInput.reviewChecks);
  assert.match(state.executionVerifications[1].reviewedOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(state.executionVerifications[1].reviewOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(state.executionVerifications).includes("PRIVATE NUMERIC CLAIM"), false);

  await assert.rejects(
    () => adapters.verifications.record({
      ...quantInput,
      reviewedOutput: {
        ...quantInput.reviewedOutput,
        quantitativeSynthesis: {
          ...quantInput.reviewedOutput.quantitativeSynthesis,
          summary: "A changed commentary must change the reviewed-output digest.",
        },
      },
    }),
    /conflicting independent-verification retry/,
    "Risk's reviewed-output hash must cover the full observed Quant synthesis",
  );
  await assert.rejects(
    () => adapters.verifications.record({
      ...quantInput,
      reviewSummary: "Conflicting reviewer output.",
    }),
    /conflicting independent-verification retry/,
  );
  assert.equal(state.executionVerifications.length, afterFirstQuant);
});
test("verification adapter rejects malformed reviewed model invocation references", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true }; },
  });
  await assert.rejects(
    () => adapters.verifications.record({
      taskId: "finance-task-4",
      traceId: "finance-trace-4",
      executionRunId: "finance-run-4",
      reviewerAgentId: "risk-auditor",
      reviewedAgentId: "data-scout",
      reviewedStepId: "collect-finance-evidence",
      reviewerStepId: "audit-finance-evidence",
      reviewerToolInvocationId: "risk-invocation-4",
      reviewScope: "source-provenance",
      reviewedOutput: {
        summary: "Data Scout result.",
        evidenceRefs: ["memory-4"],
        modelInvocation: { invocationId: "bad-invocation", outputHash: "not-a-digest" },
      },
      reviewSummary: "Provenance checks complete.",
      evidenceRefs: ["memory-4"],
      verificationStatus: "passed",
    }),
    /Reviewed model invocation reference is malformed/,
  );
  assert.deepEqual(state.executionVerifications, []);
});

test("verification adapter rejects a Quant integrity record without deterministic review checks", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true }; },
  });
  await assert.rejects(
    () => adapters.verifications.record({
      taskId: "finance-task-2",
      traceId: "finance-trace-2",
      executionRunId: "finance-run-2",
      reviewerAgentId: "risk-auditor",
      reviewedAgentId: "quant-strategist",
      reviewedStepId: "analyze-finance-instrument",
      reviewerStepId: "audit-finance-evidence",
      reviewerToolInvocationId: "risk-invocation-2",
      reviewScope: "quantitative-output-integrity",
      reviewedOutput: { summary: "Quant result.", evidenceRefs: [] },
      reviewSummary: "No checks.",
      evidenceRefs: [],
      verificationStatus: "failed",
    }),
    /requires deterministic review checks/,
  );
  assert.deepEqual(state.executionVerifications, []);
});


test("verification adapter refuses a passed Quant review containing a failed integrity check", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true }; },
  });
  await assert.rejects(
    () => adapters.verifications.record({
      taskId: "finance-task-3",
      traceId: "finance-trace-3",
      executionRunId: "finance-run-3",
      reviewerAgentId: "risk-auditor",
      reviewedAgentId: "quant-strategist",
      reviewedStepId: "analyze-finance-instrument",
      reviewerStepId: "audit-finance-evidence",
      reviewerToolInvocationId: "risk-invocation-3",
      reviewScope: "quantitative-output-integrity",
      reviewedOutput: { summary: "Quant output.", evidenceRefs: [] },
      reviewSummary: "Failed one check.",
      reviewChecks: [{ checkId: "instrument_resolution_unambiguous", status: "failed" }],
      evidenceRefs: [],
      verificationStatus: "passed",
    }),
    /passed verification with failed deterministic checks/,
  );
  assert.deepEqual(state.executionVerifications, []);
});


test("verification adapter rejects mismatched task, run, step, invocation, output hash, reviewer and account lineage", async () => {
  let state = createInitialEntityState();
  let sequence = 0;
  const ownerAccountId = "11111111-1111-4111-8111-111111111111";
  const foreignAccountId = "22222222-2222-4222-8222-222222222222";
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true, backend: "indexeddb" }; },
    now: () => new Date("2026-12-08T08:15:00.000Z"),
    makeId: (prefix) => prefix + "-bound-" + (++sequence),
  });
  const task = {
    taskId: "task-lineage-1",
    traceId: "trace-lineage-1",
    executionRunId: "run-lineage-1",
  };
  const targetOutput = { summary: "Data Scout result.", evidenceRefs: ["source-1"] };
  const riskOutput = { summary: "Risk review completed.", taskDisposition: "completed" };
  async function recordTool(agentId, stepId, output, accountId = ownerAccountId) {
    const started = await adapters.toolInvocations.start({
      ...task,
      stepId,
      agentId,
      toolId: "entity-core:" + agentId,
      capabilityId: "general.public-web-research",
      accountId,
      permissionKeys: ["entity.evidence.read"],
      inputManifest: { stepId },
    });
    const saved = await adapters.toolInvocations.finish({
      invocationId: started.invocationId,
      status: "succeeded",
      output,
    });
    return saved.executionToolInvocations.find((item) => item.invocationId === started.invocationId);
  }
  const target = await recordTool("data-scout", "collect", targetOutput);
  const reviewer = await recordTool("risk-auditor", "audit", riskOutput);
  const valid = {
    ...task,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect",
    reviewerStepId: "audit",
    reviewedToolInvocationId: target.invocationId,
    reviewedToolOutputHash: target.outputHash,
    reviewerToolInvocationId: reviewer.invocationId,
    accountId: ownerAccountId,
    reviewScope: "source-provenance",
    reviewedOutput: targetOutput,
    reviewSummary: "Risk matched the report to the exact tool output.",
    evidenceRefs: ["source-1"],
    verificationStatus: "passed",
  };

  const invalidCases = [
    [{ taskId: "different-task" }, /exact successful, account-bound Risk Auditor tool invocation/],
    [{ executionRunId: "different-run" }, /exact successful, account-bound Risk Auditor tool invocation/],
    [{ reviewerStepId: "different-review-step" }, /exact successful, account-bound Risk Auditor tool invocation/],
    [{ reviewedStepId: "different-target-step" }, /exact successful target tool invocation/],
    [{ reviewedToolInvocationId: "missing-target-invocation" }, /exact successful target tool invocation/],
    [{ reviewedToolOutputHash: "sha256:" + "f".repeat(64) }, /exact successful target tool invocation/],
    [{ reviewerAgentId: "commander" }, /requires Risk Auditor/],
    [{ accountId: foreignAccountId }, /exact successful, account-bound Risk Auditor tool invocation/],
  ];
  for (const [overrides, error] of invalidCases) {
    await assert.rejects(
      () => adapters.verifications.record({ ...valid, ...overrides }),
      error,
    );
  }
  assert.deepEqual(state.executionVerifications, [], "invalid lineage must never create a review receipt");

  const completedToolRows = state.executionToolInvocations;
  state = {
    ...state,
    executionToolInvocations: completedToolRows.map((item) => item.invocationId === reviewer.invocationId
      ? { ...item, resultDisposition: "blocked" } : item),
  };
  await assert.rejects(
    () => adapters.verifications.record(valid),
    /completed disposition/,
    "a successful but blocked Risk Auditor tool must not produce a passing review",
  );
  state = {
    ...state,
    executionToolInvocations: completedToolRows.map((item) => item.invocationId === target.invocationId
      ? { ...item, resultDisposition: "blocked" } : item),
  };
  await assert.rejects(
    () => adapters.verifications.record(valid),
    /completed disposition/,
    "a successful but blocked target tool must not be treated as a completed reviewed result",
  );
  state = { ...state, executionToolInvocations: completedToolRows };

  await adapters.verifications.record(valid);
  const savedReview = state.executionVerifications[0];
  assert.equal(savedReview.reviewedToolInvocationId, target.invocationId);
  assert.equal(savedReview.reviewedToolOutputHash, target.outputHash);
  assert.equal(savedReview.reviewerToolInvocationId, reviewer.invocationId);
  assert.equal(savedReview.reviewerToolOutputHash, reviewer.outputHash);
  assert.equal(savedReview.accountId, ownerAccountId);
});

test("verification adapter accepts only the exact account-bound public-research report scope and tool invocations", async () => {
  let state = createInitialEntityState();
  const ownerAccountId = "11111111-1111-4111-8111-111111111111";
  const otherAccountId = "22222222-2222-4222-8222-222222222222";
  let sequence = 0;
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true, backend: "indexeddb" }; },
    now: () => new Date("2026-12-08T04:00:00.000Z"),
    makeId: (prefix) => prefix + "-public-" + (++sequence),
  });
  const task = { taskId: "public-task-1", traceId: "public-trace-1", executionRunId: "public-run-1" };
  const report = {
    reportText: "Public research report\\nAccepted sources\\nhttps://www.centralbank.example/policy",
    draftAnswer: "The policy changed. [S1]",
    evidenceRefs: ["public-evidence-1"],
  };
  const riskOutput = {
    taskDisposition: "completed",
    summary: "Risk report review passed.",
    commanderReportReview: { checks: [
      { checkId: "public_research_report_present", status: "passed" },
      { checkId: "public_report_matches_deterministic_rebuild", status: "passed" },
      { checkId: "public_evidence_refs_match_accepted_ledger", status: "passed" },
      { checkId: "public_accepted_source_urls_present", status: "passed" },
      { checkId: "public_source_truth_limits_preserved", status: "passed" },
    ] },
  };
  async function recordTool(agentId, stepId, toolId, output) {
    const started = await adapters.toolInvocations.start({
      ...task, stepId, agentId, toolId, capabilityId: "general.public-web-research",
      accountId: ownerAccountId, permissionKeys: ["entity.evidence.review"],
      inputManifest: { stepId },
    });
    const finished = await adapters.toolInvocations.finish({
      invocationId: started.invocationId, status: "succeeded", output,
    });
    return finished.executionToolInvocations.find((item) => item.invocationId === started.invocationId);
  }
  const target = await recordTool("commander", "synthesize-public-evidence",
    "entity-core-public-research-synthesis", { taskDisposition: "completed", commanderReport: report, evidenceRefs: report.evidenceRefs });
  const reviewer = await recordTool("risk-auditor", "audit-public-research-report",
    "entity-core-public-research-commander-risk-audit", riskOutput);
  const valid = {
    ...task,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "commander",
    reviewedStepId: "synthesize-public-evidence",
    reviewerStepId: "audit-public-research-report",
    reviewedToolInvocationId: target.invocationId,
    reviewedToolOutputHash: target.outputHash,
    reviewerToolInvocationId: reviewer.invocationId,
    reviewScope: "public-research-output-integrity",
    reviewedOutput: { taskDisposition: "completed", commanderReport: report, evidenceRefs: report.evidenceRefs },
    reviewSummary: "Exact report/evidence rebuild passed; factual claims remain unverified.",
    reviewChecks: riskOutput.commanderReportReview.checks,
    evidenceRefs: report.evidenceRefs,
    verificationStatus: "passed",
    accountId: ownerAccountId,
  };
  await assert.rejects(
    () => adapters.verifications.record({ ...valid, reviewChecks: valid.reviewChecks.slice(0, 4) }),
    /complete unique deterministic report-check suite/,
  );
  await assert.rejects(
    () => adapters.verifications.record({ ...valid, accountId: otherAccountId }),
    /exact successful, account-bound Risk Auditor tool invocation/,
  );
  await assert.rejects(
    () => adapters.verifications.record({ ...valid, reviewedStepId: "another-commander-step" }),
    /exact Commander synthesis and Risk Auditor review steps/,
  );
  await assert.rejects(
    () => adapters.verifications.record({ ...valid, reviewerStepId: "another-risk-step" }),
    /exact Commander synthesis and Risk Auditor review steps/,
  );
  const wrongTarget = await recordTool(
    "commander", "synthesize-public-evidence", "different-commander-tool",
    { taskDisposition: "completed", commanderReport: report, evidenceRefs: report.evidenceRefs },
  );
  await assert.rejects(
    () => adapters.verifications.record({
      ...valid,
      reviewedToolInvocationId: wrongTarget.invocationId,
      reviewedToolOutputHash: wrongTarget.outputHash,
    }),
    /exact Commander public-research synthesis tool invocation/,
  );
  const wrongReviewer = await recordTool(
    "risk-auditor", "audit-public-research-report", "different-risk-tool", riskOutput,
  );
  await assert.rejects(
    () => adapters.verifications.record({
      ...valid,
      reviewerToolInvocationId: wrongReviewer.invocationId,
    }),
    /exact public-research Risk Auditor tool invocation/,
  );
  assert.equal(state.executionVerifications.length, 0);
  await adapters.verifications.record(valid);
  assert.equal(state.executionVerifications.length, 1);
  assert.equal(state.executionVerifications[0].reviewScope, "public-research-output-integrity");
  assert.equal(state.executionVerifications[0].reviewedToolInvocationId, target.invocationId);
  assert.equal(state.executionVerifications[0].reviewerToolInvocationId, reviewer.invocationId);
  assert.equal(state.executionVerifications[0].reviewedToolOutputHash, target.outputHash);
  assert.equal(state.executionVerifications[0].reviewerToolOutputHash, reviewer.outputHash);
});

test("verification adapter accepts only the exact provider-bound selected-resource Commander report and Risk receipts", async () => {
  let state = createInitialEntityState();
  const ownerAccountId = "11111111-1111-4111-8111-111111111111";
  const otherAccountId = "22222222-2222-4222-8222-222222222222";
  let sequence = 0;
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true, backend: "indexeddb" }; },
    now: () => new Date("2026-12-08T06:00:00.000Z"),
    makeId: (prefix) => prefix + "-connector-" + (++sequence),
  });
  const task = { taskId: "connector-report-task-1", traceId: "connector-report-trace-1", executionRunId: "connector-report-run-1" };
  const manifest = {
    provider: "github",
    contextCharacters: 142,
    contextSha256: "sha256:" + "a".repeat(64),
    sources: [{
      title: "example/project · README",
      url: "https://github.com/example/project",
      publishedAt: null,
    }],
  };
  const commanderOutput = {
    taskDisposition: "completed",
    summary: "Commander prepared a selected-resource report.",
    evidenceRefs: [],
    commanderReport: {
      reportText: "Repository summary\\nEvidence boundary: selected read-only resource.",
      draftAnswer: "Repository summary",
      evidenceRefs: [],
      connectorEvidenceManifest: manifest,
    },
  };
  const reviewChecks = [
    { checkId: "commander_report_present", status: "passed" },
    { checkId: "report_matches_deterministic_rebuild", status: "passed" },
    { checkId: "connector_provider_matches_selected_scope", status: "passed" },
    { checkId: "data_scout_manifest_matches_fresh_read", status: "passed" },
    { checkId: "connector_context_digest_matches_fresh_read", status: "passed" },
    { checkId: "accepted_source_links_match_fresh_read", status: "passed" },
    { checkId: "read_only_and_unverified_claims_boundary_preserved", status: "passed" },
  ];
  const riskOutput = {
    taskDisposition: "completed",
    summary: "Risk Auditor verified the fresh connector report.",
    commanderReportReview: { checks: reviewChecks },
  };
  async function recordTool(agentId, stepId, toolId, output) {
    const started = await adapters.toolInvocations.start({
      ...task,
      stepId,
      agentId,
      toolId,
      capabilityId: "general.github-readonly",
      accountId: ownerAccountId,
      permissionKeys: ["entity.evidence.review"],
      inputManifest: { stepId },
    });
    const finished = await adapters.toolInvocations.finish({
      invocationId: started.invocationId,
      status: "succeeded",
      output,
    });
    return finished.executionToolInvocations.find((item) => item.invocationId === started.invocationId);
  }
  const target = await recordTool(
    "commander",
    "synthesize-selected-resource-report",
    "entity-core-github-synthesis",
    commanderOutput,
  );
  const reviewer = await recordTool(
    "risk-auditor",
    "audit-selected-resource-report",
    "entity-core-github-commander-risk-audit",
    riskOutput,
  );
  const valid = {
    ...task,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "commander",
    reviewedStepId: "synthesize-selected-resource-report",
    reviewerStepId: "audit-selected-resource-report",
    reviewedToolInvocationId: target.invocationId,
    reviewedToolOutputHash: target.outputHash,
    reviewerToolInvocationId: reviewer.invocationId,
    reviewScope: "connected-system-report-integrity",
    reviewedOutput: commanderOutput,
    reviewSummary: "Fresh GitHub context digest, source links and report envelope matched.",
    reviewChecks,
    evidenceRefs: [],
    verificationStatus: "passed",
    accountId: ownerAccountId,
  };

  await assert.rejects(
    () => adapters.verifications.record({ ...valid, reviewChecks: reviewChecks.slice(0, 6) }),
    /complete unique deterministic suite/,
  );
  await assert.rejects(
    () => adapters.verifications.record({ ...valid, reviewedStepId: "different-synthesis-step" }),
    /exact Commander draft and Risk Auditor review steps/,
  );
  await assert.rejects(
    () => adapters.verifications.record({ ...valid, reviewerStepId: "different-audit-step" }),
    /exact Commander draft and Risk Auditor review steps/,
  );
  await assert.rejects(
    () => adapters.verifications.record({ ...valid, accountId: otherAccountId }),
    /exact successful, account-bound Risk Auditor tool invocation/,
  );

  const wrongTarget = await recordTool(
    "commander",
    "synthesize-selected-resource-report",
    "entity-core-render-synthesis",
    commanderOutput,
  );
  await assert.rejects(
    () => adapters.verifications.record({
      ...valid,
      reviewedToolInvocationId: wrongTarget.invocationId,
      reviewedToolOutputHash: wrongTarget.outputHash,
    }),
    /exact provider-specific Commander synthesis tool invocation/,
  );

  const wrongReviewer = await recordTool(
    "risk-auditor",
    "audit-selected-resource-report",
    "entity-core-render-commander-risk-audit",
    riskOutput,
  );
  await assert.rejects(
    () => adapters.verifications.record({
      ...valid,
      reviewerToolInvocationId: wrongReviewer.invocationId,
    }),
    /exact provider-specific Risk Auditor tool invocation/,
  );

  assert.equal(state.executionVerifications.length, 0);
  await adapters.verifications.record(valid);
  assert.equal(state.executionVerifications.length, 1);
  assert.equal(state.executionVerifications[0].reviewScope, "connected-system-report-integrity");
  assert.equal(state.executionVerifications[0].reviewedToolInvocationId, target.invocationId);
  assert.equal(state.executionVerifications[0].reviewerToolInvocationId, reviewer.invocationId);
  assert.equal(state.executionVerifications[0].reviewedToolOutputHash, target.outputHash);
  assert.equal(state.executionVerifications[0].reviewerToolOutputHash, reviewer.outputHash);
});


test("Entity Core owner claim dispositions are account-bound, hash-bound, idempotent and append-only", async () => {
  let state = createInitialEntityState();
  let sequence = 0;
  let activeAccountId = "11111111-1111-4111-8111-111111111111";
  const foreignAccountId = "22222222-2222-4222-8222-222222222222";
  const task = {
    taskId: "entity-owner-task-1",
    traceId: "entity-owner-trace-1",
    executionRunId: "entity-owner-run-1",
  };
  state = {
    ...state,
    tasks: [{
      ...task,
      domain: "finance-news",
      capabilityId: "finance-news.direct-research",
      canonicalAccountId: activeAccountId,
      evidenceMemoryIds: ["memory-source-1"],
    }],
  };
  const modelInvocation = {
    invocationId: "entity-owner-model-invocation-1",
    agentId: "data-scout",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "test-browser-model",
    executionLocation: "browser",
    taskId: task.taskId,
    stepId: "collect-finance-evidence",
    executionRunId: task.executionRunId,
    accountId: activeAccountId,
    status: "succeeded",
    outputHash: "sha256:" + "e".repeat(64),
  };
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true, backend: "indexeddb" }; },
    getCurrentAccountId: async () => activeAccountId,
    listModelInvocations: async ({ taskId }) => taskId === task.taskId ? [modelInvocation] : [],
    now: () => new Date("2026-12-09T08:45:00.000Z"),
    makeId: (prefix) => prefix + "-owner-" + (++sequence),
  });
  async function recordTool(agentId, stepId, output) {
    const started = await adapters.toolInvocations.start({
      ...task,
      stepId,
      agentId,
      accountId: activeAccountId,
      toolId: "entity-core:" + agentId,
      capabilityId: "finance-news.direct-research",
      permissionKeys: ["entity.evidence.read"],
      inputManifest: { stepId },
    });
    const saved = await adapters.toolInvocations.finish({
      invocationId: started.invocationId,
      status: "succeeded",
      output,
    });
    return saved.executionToolInvocations.find((item) => item.invocationId === started.invocationId);
  }
  const rawDataScoutOutput = {
    summary: "Data Scout captured timestamped synthetic source material.",
    evidenceRefs: ["memory-source-1"],
    sources: [{
      title: "Synthetic issuer filing example",
      url: "https://example.com/synthetic-issuer-filing",
      snippet: "A fictional test fixture only.",
      publishedAt: "2026-12-08T00:00:00.000Z",
      retrievedAt: "2026-12-09T08:00:00.000Z",
      pageStatus: "retrieved-unverified",
      pageExcerptSha256: "sha256:" + "a".repeat(64),
    }],
    dataScoutSynthesis: {
      status: "completed",
      summary: "A fictional source-linked finding for acceptance tests.",
      summarySourceRefs: ["S1"],
      findings: [{
        claim: "Example Holdings Ltd reported revenue of INR 125 crore in FY2026; synthetic fixture only.",
        sourceRefs: ["S1"],
      }],
      gaps: ["No authentic issuer filing is attached to this synthetic fixture."],
      reportText: "Synthetic report text must not be copied into the owner decision record.",
      modelInvocation,
    },
    modelInvocation,
  };
  state = {
    ...state,
    memories: [{
      id: "memory-source-1",
      kind: "research",
      title: "Synthetic issuer filing example",
      content: "A fictional test fixture only.\\nPage retrieval status: retrieved-unverified",
      source: "example.com",
      sourceUrl: "https://example.com/synthetic-issuer-filing",
      confidence: 0.3,
      verification: "unverified-source",
      recordedAt: "2026-12-09T08:01:00.000Z",
    }],
  };
  const target = await recordTool("data-scout", "collect-finance-evidence", rawDataScoutOutput);
  const reviewedOutput = {
    ...rawDataScoutOutput,
    entityCoreToolInvocation: { invocationId: target.invocationId, outputHash: target.outputHash },
  };
  const risk = await recordTool("risk-auditor", "audit-finance-evidence", {
    summary: "Risk Auditor completed source-integrity checks.",
    taskDisposition: "completed",
  });
  await adapters.verifications.record({
    ...task,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-finance-evidence",
    reviewerStepId: "audit-finance-evidence",
    reviewedToolInvocationId: target.invocationId,
    reviewedToolOutputHash: target.outputHash,
    reviewerToolInvocationId: risk.invocationId,
    accountId: activeAccountId,
    reviewScope: "source-provenance",
    reviewedOutput,
    reviewSummary: "Exact Data Scout output and source metadata were checked.",
    evidenceRefs: ["memory-source-1"],
    verificationStatus: "passed",
  });
  const verification = state.executionVerifications[0];
  const input = {
    ...task,
    accountId: activeAccountId,
    verificationId: verification.verificationId,
    reviewedOutput,
  };
  const projection = await adapters.claimDispositions.project(input);
  assert.equal(projection.readiness, "risk_passed_unverified_claims_available");
  assert.equal(projection.candidates.length, 1);
  const candidate = projection.candidates[0];
  assert.equal(candidate.sourceRefs[0], "S1");
  assert.equal(candidate.sources[0].url, "https://example.com/synthetic-issuer-filing");
  assert.equal(candidate.sources[0].memoryId, "memory-source-1");
  assert.match(candidate.sources[0].memoryHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(candidate.sources[0].memoryRecordedAt, "2026-12-09T08:01:00.000Z");
  assert.equal(candidate.claimTruthStatus, "not_assessed");
  assert.equal(candidate.sourceIndependenceStatus, "not_assessed");

  const savedMemories = state.memories;
  state = { ...state, memories: [] };
  await assert.rejects(
    () => adapters.claimDispositions.project(input),
    /saved Entity Core research memory/,
  );
  state = { ...state, memories: savedMemories };
  await assert.rejects(
    () => adapters.claimDispositions.project({ ...input, accountId: foreignAccountId }),
    /currently signed-in account/,
  );
  await assert.rejects(
    () => adapters.claimDispositions.project({
      ...input,
      reviewedOutput: {
        ...reviewedOutput,
        dataScoutSynthesis: {
          ...reviewedOutput.dataScoutSynthesis,
          findings: [{ claim: "Tampered claim.", sourceRefs: ["S1"] }],
        },
      },
    }),
    /immutable Risk-reviewed output hash/,
  );

  const first = await adapters.claimDispositions.record({
    ...input,
    candidateId: candidate.candidateId,
    disposition: "more_evidence_required",
    rationale: "The only cited record is a synthetic fixture, so authentic issuer evidence is still required.",
    requestId: "entity-owner-claim-request-0001",
    expectedPreviousDispositionId: null,
  });
  const replay = await adapters.claimDispositions.record({
    ...input,
    candidateId: candidate.candidateId,
    disposition: "more_evidence_required",
    rationale: "The only cited record is a synthetic fixture, so authentic issuer evidence is still required.",
    requestId: "entity-owner-claim-request-0001",
    expectedPreviousDispositionId: null,
  });
  assert.equal(replay.replayed, true);
  assert.equal(replay.dispositionId, first.dispositionId);
  await assert.rejects(
    () => adapters.claimDispositions.record({
      ...input,
      candidateId: candidate.candidateId,
      disposition: "rejected_after_review",
      rationale: "A stale owner decision must not silently overwrite the latest review history.",
      requestId: "entity-owner-claim-request-0002",
      expectedPreviousDispositionId: null,
    }),
    /expected previous owner disposition/,
  );
  const second = await adapters.claimDispositions.record({
    ...input,
    candidateId: candidate.candidateId,
    disposition: "rejected_after_review",
    rationale: "The cited source is explicitly synthetic and cannot substantiate a real issuer statement.",
    requestId: "entity-owner-claim-request-0003",
    expectedPreviousDispositionId: first.dispositionId,
  });
  const history = await adapters.claimDispositions.list({
    accountId: activeAccountId,
    taskId: task.taskId,
    verificationId: verification.verificationId,
    candidateId: candidate.candidateId,
  });
  assert.equal(history.length, 2);
  assert.equal(history[0].dispositionId, first.dispositionId);
  assert.equal(history[1].dispositionId, second.dispositionId);
  assert.equal(history[1].supersedesDispositionId, first.dispositionId);
  assert.equal(history[1].revision, 2);
  assert.equal(history[0].claimText, candidate.claimText);
  assert.equal(history[1].reviewAuthority, "signed_in_account_local_action");
  assert.ok(history.every((item) => item.claimTruthStatus === "not_assessed"
    && item.sourceIndependenceStatus === "not_assessed"
    && item.automatedVerification === "not_performed"
    && item.quantitativeApproval === "not_approved"));
  assert.equal(JSON.stringify(history).includes("Synthetic report text must not be copied"), false);

  activeAccountId = foreignAccountId;
  await assert.rejects(
    () => adapters.claimDispositions.list({ accountId: "11111111-1111-4111-8111-111111111111" }),
    /currently signed-in account/,
  );
});


test("verification adapter requires the unique six-check Finance Commander review including UX hash binding", async () => {
  let state = createInitialEntityState();
  let sequence = 0;
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true, backend: "indexeddb" }; },
    now: () => new Date("2026-12-11T08:00:00.000Z"),
    makeId: (prefix) => prefix + "-finance-ux-" + (++sequence),
  });

  async function recordTool(agentId, stepId, toolId, output) {
    const started = await adapters.toolInvocations.start({
      taskId: "finance-ux-task",
      traceId: "finance-ux-trace",
      executionRunId: "finance-ux-run",
      stepId,
      agentId,
      toolId,
      capabilityId: "finance-news.direct-research",
      accountId: null,
      permissionKeys: ["entity.evidence.read"],
      inputManifest: { stepId },
    });
    const finished = await adapters.toolInvocations.finish({
      invocationId: started.invocationId,
      status: "succeeded",
      output,
    });
    return finished.executionToolInvocations.find((item) => item.invocationId === started.invocationId);
  }

  const commanderOutput = {
    taskDisposition: "completed",
    summary: "Commander draft linked to the accepted Finance evidence ledger.",
    commanderReport: {
      reportText: "Finance & News research report with explicit evidence boundaries.",
      evidenceRefs: ["finance-evidence-1"],
    },
    evidenceRefs: ["finance-evidence-1"],
  };
  const commander = await recordTool(
    "commander",
    "synthesize-finance-report",
    "entity-core-finance-news-synthesis",
    commanderOutput,
  );
  const riskOutput = {
    taskDisposition: "completed",
    summary: "Risk Auditor independently checked the draft and the UX receipt.",
  };
  const risk = await recordTool(
    "risk-auditor",
    "audit-finance-report",
    "entity-core-finance-news-commander-risk-audit",
    riskOutput,
  );
  const reviewChecks = [
    { checkId: "commander_report_present", status: "passed" },
    { checkId: "report_matches_deterministic_rebuild", status: "passed" },
    { checkId: "evidence_references_match_accepted_ledger", status: "passed" },
    { checkId: "accepted_source_urls_present", status: "passed" },
    { checkId: "limitations_and_no_trade_boundary_preserved", status: "passed" },
    { checkId: "ux_review_bound_to_exact_report", status: "passed" },
  ];
  const valid = {
    taskId: "finance-ux-task",
    traceId: "finance-ux-trace",
    executionRunId: "finance-ux-run",
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "commander",
    reviewedStepId: "synthesize-finance-report",
    reviewerStepId: "audit-finance-report",
    reviewedToolInvocationId: commander.invocationId,
    reviewedToolOutputHash: commander.outputHash,
    reviewerToolInvocationId: risk.invocationId,
    reviewScope: "commander-output-integrity",
    reviewedOutput: commanderOutput,
    reviewSummary: "All six independent report-integrity checks passed.",
    reviewChecks,
    evidenceRefs: ["finance-evidence-1"],
    verificationStatus: "passed",
  };

  await assert.rejects(
    () => adapters.verifications.record({ ...valid, reviewChecks: reviewChecks.slice(0, 5) }),
    /complete unique deterministic suite/,
  );
  await assert.rejects(
    () => adapters.verifications.record({
      ...valid,
      reviewChecks: [...reviewChecks.slice(0, 5), reviewChecks[0]],
    }),
    /complete unique deterministic suite/,
  );
  assert.equal(state.executionVerifications.length, 0);
  await adapters.verifications.record(valid);
  assert.equal(state.executionVerifications.length, 1);
  assert.equal(state.executionVerifications[0].reviewScope, "commander-output-integrity");
  assert.equal(state.executionVerifications[0].reviewChecks.length, 6);
  assert.equal(state.executionVerifications[0].reviewChecks.at(-1).checkId, "ux_review_bound_to_exact_report");
  assert.equal(state.executionVerifications[0].reviewedToolInvocationId, commander.invocationId);
  assert.equal(state.executionVerifications[0].reviewerToolInvocationId, risk.invocationId);
});


test("private employee memory is isolated by the currently signed-in account", async () => {
  const accountA = "11111111-1111-4111-8111-111111111111";
  const accountB = "22222222-2222-4222-8222-222222222222";
  let activeAccountId = accountA;
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb", message: "saved" };
    },
    getCurrentAccountId: async () => activeAccountId,
    now: () => new Date("2026-12-12T00:00:00.000Z"),
  });

  await adapters.memory.append({
    agentId: "data-scout",
    taskId: "task-account-a",
    accountId: accountA,
    entries: [{ title: "Account A research preference", content: "Use issuer primary sources." }],
  });
  assert.equal((await adapters.memory.read({
    agentId: "data-scout", taskId: "task-account-a", accountId: accountA,
    objective: "issuer primary sources", limit: 6,
  })).length, 1);

  activeAccountId = accountB;
  assert.equal((await adapters.memory.read({
    agentId: "data-scout", taskId: "task-account-b", accountId: accountB,
    objective: "issuer primary sources", limit: 6,
  })).length, 0, "a different signed-in owner cannot retrieve account A's private memory");
  await adapters.memory.append({
    agentId: "data-scout",
    taskId: "task-account-b",
    accountId: accountB,
    entries: [{ title: "Account B research preference", content: "Use regulator primary sources." }],
  });
  assert.deepEqual(
    state.agentMemories["data-scout"].map((item) => item.accountId).sort(),
    [accountA, accountB],
  );

  await assert.rejects(() => adapters.memory.read({
    agentId: "data-scout", taskId: "task-account-a", accountId: accountA,
    objective: "issuer primary sources", limit: 6,
  }), /currently signed-in account/);

  activeAccountId = null;
  assert.equal((await adapters.memory.read({
    agentId: "data-scout", taskId: "anonymous-task",
    objective: "issuer primary sources", limit: 6,
  })).length, 0, "unscoped or signed-out access cannot see account-owned memories");
});

test("legacy unscoped private memory is not visible to a signed-in owner", async () => {
  const accountA = "33333333-3333-4333-8333-333333333333";
  let state = {
    ...createInitialEntityState(),
    agentMemories: {
      "data-scout": [{
        id: "legacy-memory",
        kind: "reflection",
        title: "Legacy note",
        content: "Legacy profile-only research note.",
        source: "agent-reflection",
        sourceUrl: null,
        confidence: 0.4,
        verification: "internal-reflection",
        recordedAt: "2026-12-11T00:00:00.000Z",
        evidenceRefs: [],
      }],
    },
  };
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true, backend: "indexeddb" }; },
    getCurrentAccountId: async () => accountA,
  });
  assert.equal((await adapters.memory.read({
    agentId: "data-scout", taskId: "signed-in-task", accountId: accountA,
    objective: "legacy profile research note", limit: 6,
  })).length, 0);
});


test("cross-task source Risk verification binds exact sibling Data Scout and Risk child invocations", async () => {
  let state = createInitialEntityState();
  const accountId = "11111111-1111-4111-8111-111111111111";
  state = {
    ...state,
    tasks: [
      { taskId: "finance-parent", traceId: "parent-trace", executionRunId: "parent-run", status: "running",
        conversationId: "finance-conversation", domain: "finance-news", capabilityId: "finance-news.direct-research",
        canonicalAccountId: accountId, parentTaskId: null, childTaskIds: ["scout-child", "risk-child"] },
      { taskId: "scout-child", traceId: "scout-trace", executionRunId: "scout-run", status: "completed",
        conversationId: "finance-conversation", domain: "finance-news", capabilityId: "finance-news.direct-research",
        canonicalAccountId: accountId, parentTaskId: "finance-parent", childTaskIds: [] },
      { taskId: "risk-child", traceId: "risk-trace", executionRunId: "risk-run", status: "running",
        conversationId: "finance-conversation", domain: "finance-news", capabilityId: "finance-news.direct-research",
        canonicalAccountId: accountId, parentTaskId: "finance-parent", childTaskIds: [] },
    ],
  };
  let generatedId = 0;
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => { state = next; return { supported: true, backend: "indexeddb" }; },
    getCurrentAccountId: async () => accountId,
    now: () => new Date("2026-12-13T04:00:00.000Z"),
    makeId: (prefix) => prefix + "-cross-task-" + (++generatedId),
  });
  async function invocation(task, stepId, agentId, toolId, output) {
    const started = await adapters.toolInvocations.start({
      taskId: task.taskId, traceId: task.traceId, executionRunId: task.executionRunId,
      stepId, agentId, accountId, toolId, capabilityId: "finance-news.direct-research",
      permissionKeys: ["entity.evidence.read"], inputManifest: { stepId },
    });
    const saved = await adapters.toolInvocations.finish({ invocationId: started.invocationId, status: "succeeded", output });
    return saved.executionToolInvocations.find((item) => item.invocationId === started.invocationId);
  }
  const scoutTask = state.tasks.find((item) => item.taskId === "scout-child");
  const riskTask = state.tasks.find((item) => item.taskId === "risk-child");
  const scoutOutput = { taskDisposition: "completed", summary: "Collected a source.", sources: [{ title: "Official filing", url: "https://example.gov/filing" }], evidenceRefs: [] };
  const riskOutput = { taskDisposition: "completed", summary: "Risk source checks passed.", evidenceRefs: ["source-memory-1"] };
  const scoutTool = await invocation(scoutTask, "collect-finance-evidence", "data-scout", "entity-core-finance-news", scoutOutput);
  const riskTool = await invocation(riskTask, "audit-finance-evidence", "risk-auditor", "entity-core-finance-news-risk-audit", riskOutput);
  const input = {
    taskId: riskTask.taskId, traceId: riskTask.traceId, executionRunId: riskTask.executionRunId,
    reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout", reviewedStepId: "collect-finance-evidence",
    reviewedTaskId: scoutTask.taskId, reviewedTraceId: scoutTask.traceId, reviewedExecutionRunId: scoutTask.executionRunId,
    reviewerStepId: "audit-finance-evidence", reviewedToolInvocationId: scoutTool.invocationId,
    reviewedToolOutputHash: scoutTool.outputHash, reviewerToolInvocationId: riskTool.invocationId,
    reviewScope: "source-provenance", reviewedOutput: scoutOutput,
    reviewSummary: "Risk reviewed exact Data Scout child output and its source provenance.",
    evidenceRefs: ["source-memory-1"], verificationStatus: "passed", accountId,
  };
  await adapters.verifications.record(input);
  assert.equal(state.executionVerifications.length, 1);
  assert.equal(state.executionVerifications[0].taskId, riskTask.taskId);
  assert.equal(state.executionVerifications[0].reviewedTaskId, scoutTask.taskId);
  assert.equal(state.executionVerifications[0].reviewedTraceId, scoutTask.traceId);
  assert.equal(state.executionVerifications[0].reviewedExecutionRunId, scoutTask.executionRunId);
  assert.equal(state.executionVerifications[0].reviewedToolInvocationId, scoutTool.invocationId);
  assert.equal(state.executionVerifications[0].reviewerToolInvocationId, riskTool.invocationId);
  await adapters.verifications.record(input);
  assert.equal(state.executionVerifications.length, 1, "identical cross-task verification retries are idempotent");
  await assert.rejects(() => adapters.verifications.record({ ...input, reviewedTaskId: "unrelated-task" }),
    /Cross-task Risk verification requires two completed-scope sibling children/);
});
