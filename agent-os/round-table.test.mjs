import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createAgentOS } from "./core.mjs";
import { createRoundTableEngine, ROUND_TABLE_MAX_ROUNDS, ROUND_TABLE_PARTICIPANTS } from "./round-table.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-round-table-"));
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite") });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const mission = core.createMission({ objective: "Review a finance-only loan calculator improvement using verified assumptions." });
  const retrievedAtUtc = new Date().toISOString();
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Official source record for the policy-rate context.",
    sourceLocation: "https://www.rbi.org.in/press",
    retrievedAtUtc, ttlSeconds: 3600,
    content: "Official source text stored for review.",
  });
  const calculation = core.recordQuantCalculation({
    agentId: "quant-strategist", missionId: mission.missionId,
    operation: "loan_payment", formula: "P*r/(1-(1+r)^(-n))",
    inputs: { principal: 100000, annualRatePercent: 8, months: 12 },
    result: { monthlyPayment: 8698.84 },
  });
  const proposal = {
    title: "Loan scenario improvement",
    content: "Hypothetical monthly payment scenario uses verified source context and a deterministic repayment calculation.",
    factIds: [fact.factId],
    calcIds: [calculation.calcId],
  };
  return { core, mission, fact, calculation, proposal };
}
function fakeModelCentre(core, options = {}) {
  const agents = core.listAgents();
  const calls = [];
  const modelCentre = {
    listAssignments: () => agents.map(agent => ({
      agentId: agent.agentId,
      modelName: "local-test-model-" + agent.agentId,
      modelAvailable: true,
    })),
    async generate(input) {
      calls.push({ agentId: input.agentId, system: input.messages[0].content, payload: JSON.parse(input.messages[1].content), schema: input.format });
      if (input.agentId === "quant-strategist" && input.format.properties.revisionSummary) {
        const revisionContext = JSON.parse(input.messages[1].content);
        const resolvedObjectionIds = options.resolveRoundOneObjections
          ? (revisionContext.roundOneReviews ?? []).flatMap(review => (review.objections ?? []).map(item => item.objectionId))
          : [];
        return {
          output: {
            revisionSummary: "Clarified the scenario explanation and retained the sourced inputs.",
            revisedProposal: {
              title: "Revised loan scenario improvement",
              content: "Hypothetical monthly payment scenario uses verified source context and the existing deterministic repayment calculation.",
            },
            resolvedObjectionIds,
            factIds: options.factId ? [options.factId] : [],
            calcIds: options.calcId ? [options.calcId] : [],
          },
        };
      }
      if (input.agentId === "commander") {
        return {
          output: {
            decision: options.commanderDecision ?? "approve_for_staging",
            justification: "The proposal completed the bounded specialist review and is suitable for staging subject to the encoded veto gate.",
            resolvedObjectionIds: [],
            unresolvedObjectionIds: [],
            criticalVetoIds: [],
          },
        };
      }
      const isRoundTwo = input.messages[0].content.includes("Round 2");
      if (input.agentId === "risk-auditor" &&
          ((isRoundTwo && options.criticalRiskVeto) || (!isRoundTwo && options.criticalRiskVetoRoundOne))) {
        return {
          output: {
            stance: "needs_human_review",
            summary: "The risk review found a blocking calculation issue that requires independent resolution.",
            objections: [],
            vetoFlags: [{
              severity: "critical",
              category: "math",
              claim: "The calculation record must be independently corrected before staging.",
              factIds: [options.factId],
              calcIds: [options.calcId],
              proposalExcerpt: "Hypothetical monthly payment scenario",
              requiredResolution: "Recalculate the repayment value and rerun the risk review.",
            }],
          },
        };
      }
      if (input.agentId === "risk-auditor" && isRoundTwo && options.unsupportedRiskObjection) {
        return {
          output: {
            stance: "needs_human_review",
            summary: "One objection lacks ledger support.",
            objections: [{
              severity: "critical", category: "risk",
              claim: "A potential regulatory issue has no traceable supporting source.",
              factIds: [], calcIds: [], proposalExcerpt: "",
              requiredResolution: "Provide primary evidence.",
            }],
            vetoFlags: [],
          },
        };
      }
      return { output: { stance: "support", summary: roleSummary(input.agentId), objections: [], vetoFlags: [] } };
    },
  };
  return { modelCentre, calls };
}
function roleSummary(agentId) {
  return ({
    "data-scout": "No additional source-quality objection was raised from the supplied evidence.",
    "quant-strategist": "No additional formula objection was raised in this review.",
    "risk-auditor": "No critical risk veto was raised.",
    "ux-intelligence": "No additional customer-experience objection was raised from the supplied proposal.",
  })[agentId];
}

test("Round Table runs exactly two specialist review rounds and stores an approval-for-staging transcript", async (t) => {
  const { core, mission, fact, calculation, proposal } = fixture(t);
  const { modelCentre, calls } = fakeModelCentre(core, { factId: fact.factId, calcId: calculation.calcId });
  const engine = createRoundTableEngine({ core, modelCentre });
  const result = await engine.run({ missionId: mission.missionId, proposal });
  assert.equal(engine.maxRounds, ROUND_TABLE_MAX_ROUNDS);
  assert.equal(ROUND_TABLE_PARTICIPANTS.length, 4);
  assert.equal(result.status, "approved_for_staging");
  assert.equal(result.roundsUsed, 2);
  assert.equal(result.finalDecision.status, "approved_for_staging");
  assert.equal(result.finalDecision.approvalScope, "staging_only");
  assert.equal(result.specialistReviews.length, 2);
  assert.equal(result.specialistReviews[0].reviews.length, 4);
  assert.equal(result.specialistReviews[1].reviews.length, 4);
  assert.equal(calls.filter(call => call.agentId === "commander").length, 1);
  assert.equal(calls.filter(call => call.agentId === "quant-strategist" && call.schema.properties.revisionSummary).length, 1);
  assert.equal(core.listRoundTableDebates(mission.missionId).length, 1);
  assert.equal(core.getSnapshot().metrics.roundTableDebates, 1);
  assert.equal(core.listTrace({ missionId: mission.missionId }).some(event => event.eventType === "round_table.decision_recorded"), true);
});

test("a critical Risk Auditor veto in Round 1 cannot be neutralised by Quant claiming it is resolved", async (t) => {
  const { core, mission, fact, calculation, proposal } = fixture(t);
  const { modelCentre } = fakeModelCentre(core, {
    factId: fact.factId, calcId: calculation.calcId,
    criticalRiskVetoRoundOne: true, resolveRoundOneObjections: true,
    commanderDecision: "approve_for_staging",
  });
  const engine = createRoundTableEngine({ core, modelCentre });
  const result = await engine.run({ missionId: mission.missionId, proposal });
  assert.equal(result.finalDecision.requestedDecision, "approve_for_staging");
  assert.equal(result.status, "needs_human_review");
  assert.equal(result.finalDecision.criticalRiskVetoes.length, 1);
  assert.equal(result.finalDecision.forcedReasons.some(reason => reason.includes("non-overridable in either round")), true);
  assert.equal(result.finalDecision.approvalScope, "none");
});

test("a critical Risk Auditor objection in Round 2 overrides Commander's approval and forces human review", async (t) => {
  const { core, mission, fact, calculation, proposal } = fixture(t);
  const { modelCentre } = fakeModelCentre(core, {
    factId: fact.factId, calcId: calculation.calcId, criticalRiskVeto: true,
    commanderDecision: "approve_for_staging",
  });
  const engine = createRoundTableEngine({ core, modelCentre });
  const result = await engine.run({ missionId: mission.missionId, proposal });
  assert.equal(result.finalDecision.requestedDecision, "approve_for_staging");
  assert.equal(result.status, "needs_human_review");
  assert.equal(result.finalDecision.criticalRiskVetoes.length, 1);
  assert.equal(result.finalDecision.forcedReasons.some(reason => reason.includes("critical veto")), true);
  assert.equal(result.finalDecision.approvalScope, "none");
});

test("Round Table refuses missing local model assignments before any debate call", async (t) => {
  const { core, mission, proposal } = fixture(t);
  const { modelCentre, calls } = fakeModelCentre(core, {});
  modelCentre.listAssignments = () => [{ agentId: "commander", modelName: "local-test-model", modelAvailable: true }];
  const engine = createRoundTableEngine({ core, modelCentre });
  await assert.rejects(
    engine.run({ missionId: mission.missionId, proposal }),
    error => error.code === "round_table_models_missing",
  );
  assert.equal(calls.length, 0);
  assert.equal(core.listRoundTableDebates(mission.missionId).length, 0);
});

test("Round Table refuses stale proposal evidence before calling any model", async (t) => {
  const { core, mission, calculation, proposal } = fixture(t);
  const stale = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Expired financial source record.",
    sourceLocation: "https://www.rbi.org.in/old",
    retrievedAtUtc: "2020-01-01T00:00:00.000Z", ttlSeconds: 60, content: "expired",
  });
  const staleProposal = { ...proposal, factIds: [stale.factId], calcIds: [calculation.calcId] };
  const { modelCentre, calls } = fakeModelCentre(core, { factId: stale.factId, calcId: calculation.calcId });
  const engine = createRoundTableEngine({ core, modelCentre });
  await assert.rejects(
    engine.run({ missionId: mission.missionId, proposal: staleProposal }),
    error => error.code === "proposal_references_invalid",
  );
  assert.equal(calls.length, 0);
});

test("proposal without a linked source fact or deterministic calculation cannot receive staging approval", async (t) => {
  const { core, mission, proposal } = fixture(t);
  const unlinked = { ...proposal, factIds: [], calcIds: [] };
  const { modelCentre, calls } = fakeModelCentre(core, {});
  const engine = createRoundTableEngine({ core, modelCentre });
  const result = await engine.run({ missionId: mission.missionId, proposal: unlinked });
  assert.equal(result.status, "needs_human_review");
  assert.equal(result.finalDecision.forcedReasons.some(reason => reason.includes("no linked source facts")), true);
  assert.ok(calls.length > 0);
});

test("unsupported specialist objections remain visible but cannot become evidence-backed vetoes", async (t) => {
  const { core, mission, fact, calculation, proposal } = fixture(t);
  const { modelCentre } = fakeModelCentre(core, {
    factId: fact.factId, calcId: calculation.calcId, unsupportedRiskObjection: true,
  });
  const engine = createRoundTableEngine({ core, modelCentre });
  const result = await engine.run({ missionId: mission.missionId, proposal });
  assert.equal(result.status, "approved_for_staging");
  assert.equal(result.criticalRiskVetoCount, 0);
  assert.ok(result.unsupportedObjectionCount >= 1);
});
