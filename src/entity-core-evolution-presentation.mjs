const TARGET_AGENTS = new Set(["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]);
const FORBIDDEN_ACTION = /\b(?:place|submit|execute|route)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)\b|\b(?:change|reveal|export)\s+(?:the\s+)?(?:secret|credential|api[\s-]?key)\b|\b(?:run|execute)\s+(?:a\s+)?shell\b|\bdeploy\s+(?:to\s+)?production\b/i;
const SECRET_VALUE = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----)/ig;
const EVOLUTION_PROPOSAL_ARTIFACT_KIND = "entity-core-evolution-proposal";

function text(value, max, label) {
  if (typeof value !== "string") throw new Error(label + " must be text.");
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(SECRET_VALUE, "[redacted]").trim().slice(0, max);
}
function list(value, maxItems, maxChars) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item) => typeof item === "string")
    .map((item) => item.replace(/[\u0000-\u001f\u007f]/g, " ").replace(SECRET_VALUE, "[redacted]").trim())
    .filter(Boolean).map((item) => item.slice(0, maxChars)))].slice(0, maxItems);
}

export function parseEntityCoreEvolutionProposalArtifact(content) {
  try {
    if (typeof content !== "string" || content.length > 790) return null;
    const value = JSON.parse(content);
    if (!value || typeof value !== "object" || Array.isArray(value)
      || ![1, 2].includes(value.v) || value.k !== EVOLUTION_PROPOSAL_ARTIFACT_KIND
      || !TARGET_AGENTS.has(value.a) || typeof value.ok !== "boolean") return null;
    const title = text(value.t, 80, "Proposal title");
    const observation = text(value.o, 120, "Proposal observation");
    const recommendation = text(value.r, 140, "Proposal recommendation");
    if (!title || !observation || !recommendation
      || FORBIDDEN_ACTION.test(title + "\n" + observation + "\n" + recommendation)) return null;
    let targetedResearchPlan = null;
    if (value.p !== null) {
      if (!Array.isArray(value.p) || value.p.length !== 4
        || !Array.isArray(value.p[1]) || !Array.isArray(value.p[2]) || !Array.isArray(value.p[3])
        || value.p[1].length > 1 || value.p[2].length > 1 || value.p[3].length > 1) return null;
      const objective = text(value.p[0], 110, "Research objective");
      const questions = list(value.p[1], 1, 65);
      const evidenceToCollect = list(value.p[2], 1, 65);
      const acceptanceCriteria = list(value.p[3], 1, 65);
      if (!objective || (!questions.length && !evidenceToCollect.length)
        || FORBIDDEN_ACTION.test([objective, ...questions, ...evidenceToCollect, ...acceptanceCriteria].join("\n"))) return null;
      targetedResearchPlan = { objective, questions, evidenceToCollect, acceptanceCriteria };
    }
    let improvementControls = null;
    if (value.v === 2) {
      const expectedEffect = text(value.e, 100, "Expected effect");
      const successMetric = text(value.m, 100, "Success metric");
      const riskNote = text(value.kx, 90, "Proposal risk note");
      const testPlan = text(value.x, 100, "Proposal test plan");
      const rollbackPlan = text(value.b, 100, "Proposal rollback plan");
      const resourceImpact = text(value.c, 80, "Proposal resource impact");
      if (value.bs !== "not-captured") return null;
      const controls = [expectedEffect, successMetric, riskNote, testPlan, rollbackPlan, resourceImpact];
      if (controls.some((item) => !item) || FORBIDDEN_ACTION.test(controls.join("\n"))) return null;
      improvementControls = { expectedEffect, successMetric, riskNote, testPlan, rollbackPlan, resourceImpact };
    }
    return {
      title, observation, recommendation,
      targetAgentId: value.a,
      riskReviewPassed: value.ok,
      targetedResearchPlan,
      proposalVersion: value.v,
      baselineStatus: value.v === 2 ? "not-captured" : undefined,
      ...improvementControls,
    };
  } catch {
    return null;
  }
}

export function formatEntityCoreEvolutionProposalArtifact(content) {
  const proposal = parseEntityCoreEvolutionProposalArtifact(content);
  if (!proposal) return null;
  const lines = [
    "Target agent: " + proposal.targetAgentId,
    "Observation: " + proposal.observation,
    "Recommendation: " + proposal.recommendation,
    ...(proposal.proposalVersion === 2 ? [
      "Expected effect: " + proposal.expectedEffect,
      "Success metric: " + proposal.successMetric,
      "Risk note: " + proposal.riskNote,
      "Test plan: " + proposal.testPlan,
      "Rollback plan: " + proposal.rollbackPlan,
      "Resource impact: " + proposal.resourceImpact,
      "Baseline status: not captured · capture a real baseline before any experiment.",
    ] : ["Experiment controls: not recorded in this legacy proposal; no experiment is authorized."]),
    "Risk Auditor: " + (proposal.riskReviewPassed ? "passed · awaiting owner decision" : "review required"),
    "Doctrine activation: no · human approval required",
  ];
  if (proposal.targetedResearchPlan) {
    const plan = proposal.targetedResearchPlan;
    lines.push("Suggested re-research objective: " + plan.objective);
    lines.push(
      ...plan.questions.map((value) => "Question: " + value),
      ...plan.evidenceToCollect.map((value) => "Evidence: " + value),
      ...plan.acceptanceCriteria.map((value) => "Acceptance: " + value),
    );
    lines.push("Execution: no task has been created or dispatched.");
  }
  return lines.join("\n");
}

export function buildEntityCoreEvolutionResearchPrompt(content) {
  const proposal = parseEntityCoreEvolutionProposalArtifact(content);
  const plan = proposal?.targetedResearchPlan;
  if (!proposal || proposal.targetAgentId !== "data-scout" || proposal.riskReviewPassed !== true || !plan) return null;
  return [
    "Prepare a new, owner-initiated Data Scout research task from this Risk-reviewed Evolution Agent proposal.",
    "Objective: " + plan.objective,
    ...plan.questions.map((value) => "Research question: " + value),
    ...plan.evidenceToCollect.map((value) => "Evidence to collect: " + value),
    ...plan.acceptanceCriteria.map((value) => "Acceptance criterion: " + value),
    "Use only permitted public finance sources. Record source URLs, retrieval timestamps, content types and capture integrity. Identify unavailable sources and missing evidence.",
    "Keep publisher claims unverified until the separate Risk Auditor review. Do not infer unsupported facts, provide investment instructions or place trades.",
    "This prompt only prepares a request. Review it before pressing Send to create a new task.",
  ].join("\n").slice(0, 4000);
}
