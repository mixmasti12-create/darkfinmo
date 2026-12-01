import { createHash, randomUUID } from "node:crypto";

export const ROUND_TABLE_MAX_ROUNDS = 2;
export const ROUND_TABLE_PARTICIPANTS = Object.freeze([
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
]);

const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    stance: { type: "string", enum: ["support", "revise", "reject", "needs_human_review"] },
    summary: { type: "string" },
    objections: {
      type: "array",
      maxItems: 8,
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["low", "medium", "high", "critical"] },
          category: { type: "string", enum: ["data", "math", "risk", "compliance", "ux", "performance", "other"] },
          claim: { type: "string" },
          factIds: { type: "array", maxItems: 8, items: { type: "string" } },
          calcIds: { type: "array", maxItems: 8, items: { type: "string" } },
          proposalExcerpt: { type: "string" },
          requiredResolution: { type: "string" },
        },
        required: ["severity", "category", "claim", "factIds", "calcIds", "proposalExcerpt", "requiredResolution"],
        additionalProperties: false,
      },
    },
    vetoFlags: {
      type: "array",
      maxItems: 6,
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["medium", "high", "critical"] },
          category: { type: "string", enum: ["data", "math", "risk", "compliance", "performance", "other"] },
          claim: { type: "string" },
          factIds: { type: "array", maxItems: 8, items: { type: "string" } },
          calcIds: { type: "array", maxItems: 8, items: { type: "string" } },
          proposalExcerpt: { type: "string" },
          requiredResolution: { type: "string" },
        },
        required: ["severity", "category", "claim", "factIds", "calcIds", "proposalExcerpt", "requiredResolution"],
        additionalProperties: false,
      },
    },
  },
  required: ["stance", "summary", "objections", "vetoFlags"],
  additionalProperties: false,
};
const REVISION_SCHEMA = {
  type: "object",
  properties: {
    revisionSummary: { type: "string" },
    revisedProposal: {
      type: "object",
      properties: { title: { type: "string" }, content: { type: "string" } },
      required: ["title", "content"],
      additionalProperties: false,
    },
    resolvedObjectionIds: { type: "array", maxItems: 24, items: { type: "string" } },
    factIds: { type: "array", maxItems: 12, items: { type: "string" } },
    calcIds: { type: "array", maxItems: 12, items: { type: "string" } },
  },
  required: ["revisionSummary", "revisedProposal", "resolvedObjectionIds", "factIds", "calcIds"],
  additionalProperties: false,
};
const FINAL_SCHEMA = {
  type: "object",
  properties: {
    decision: { type: "string", enum: ["approve_for_staging", "reject", "needs_human_review"] },
    justification: { type: "string" },
    resolvedObjectionIds: { type: "array", maxItems: 24, items: { type: "string" } },
    unresolvedObjectionIds: { type: "array", maxItems: 24, items: { type: "string" } },
    criticalVetoIds: { type: "array", maxItems: 12, items: { type: "string" } },
  },
  required: ["decision", "justification", "resolvedObjectionIds", "unresolvedObjectionIds", "criticalVetoIds"],
  additionalProperties: false,
};

function fail(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}
function clean(value, field, max = 1200) {
  if (typeof value !== "string") throw fail("invalid_" + field, field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) throw fail("invalid_" + field, field + " must contain 1 to " + max + " characters.");
  return result;
}
function object(value, field, maxBytes = 12_000) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail("invalid_" + field, field + " must be a JSON object.");
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch { throw fail("invalid_" + field, field + " must be serialisable JSON."); }
  if (Buffer.byteLength(encoded, "utf8") > maxBytes) throw fail(field + "_too_large", field + " exceeds the Round Table size limit.", 413);
  return value;
}
function ids(value, field, max = 12) {
  if (!Array.isArray(value) || value.length > max) throw fail("invalid_" + field, field + " must be an array of at most " + max + " IDs.");
  return [...new Set(value.map(item => clean(item, field, 100)))];
}
function sha256(value) {
  return "sha256:" + createHash("sha256").update(value).digest("hex");
}
function hashMatches(value, expected) {
  return typeof expected === "string" && sha256(JSON.stringify(value)) === expected;
}
function roleName(agentId) {
  return ({
    "data-scout": "Data Scout",
    "quant-strategist": "Quant Strategist",
    "risk-auditor": "Risk Auditor",
    "ux-intelligence": "UX Intelligence",
    commander: "Commander",
  })[agentId] ?? agentId;
}
function compactProposal(proposal, limit = 2600) {
  return {
    title: proposal.title,
    content: String(proposal.content ?? "").slice(0, limit),
    contentTruncated: String(proposal.content ?? "").length > limit,
    factIds: proposal.factIds ?? [],
    calcIds: proposal.calcIds ?? [],
    version: proposal.version,
  };
}
function compactObjections(objections) {
  return objections.slice(0, 8).map(item => ({
    objectionId: item.objectionId, agentId: item.agentId,
    severity: item.severity, category: item.category,
    claim: item.claim.slice(0, 220), requiredResolution: item.requiredResolution.slice(0, 180),
    factIds: item.factIds, calcIds: item.calcIds,
    proposalExcerpt: item.proposalExcerpt.slice(0, 180), supportStatus: item.status,
  }));
}
function compactReviews(reviews) {
  return reviews.map(review => ({
    agentId: review.agentId,
    role: review.role,
    round: review.round,
    stance: review.stance,
    summary: review.summary.slice(0, 260),
    objections: review.objections.slice(0, 4).map(item => ({
      objectionId: item.objectionId, severity: item.severity, category: item.category,
      claim: item.claim.slice(0, 220), requiredResolution: item.requiredResolution.slice(0, 180),
      factIds: item.factIds, calcIds: item.calcIds, supportStatus: item.status,
      acceptedForDecision: item.acceptedForDecision,
    })),
  }));
}

export function createRoundTableEngine(options = {}) {
  const core = options.core;
  const modelCentre = options.modelCentre;
  if (!core || typeof core.recordRoundTableDebate !== "function") throw new Error("Round Table requires the persistent Agent OS ledger.");
  if (!modelCentre || typeof modelCentre.generate !== "function" || typeof modelCentre.listAssignments !== "function") {
    throw new Error("Round Table requires the local Model Centre gateway.");
  }
  const now = options.now ?? (() => new Date());

  function missionContext(missionId) {
    const mission = core.getMission(missionId);
    const evidence = core.listEvidence(missionId, 100);
    const calculations = core.listQuantCalculations(missionId, 100);
    return { mission, evidence, calculations };
  }
  function assignmentsForAll() {
    const assignments = modelCentre.listAssignments();
    const missing = [ "commander", ...ROUND_TABLE_PARTICIPANTS ].filter(agentId => {
      const agent = core.listAgents().find(item => item.agentId === agentId);
      const assignment = assignments.find(item => item.agentId === agentId);
      return !agent || agent.status === "paused" || !assignment?.modelName || !assignment.modelAvailable;
    });
    if (missing.length) throw fail(
      "round_table_models_missing",
      "Round Table requires active agents with installed local model assignments: " + missing.join(", "),
      409,
    );
    return assignments;
  }
  function validateReferences(input, context, proposalText) {
    const factIds = ids(input.factIds ?? [], "fact_ids", 8);
    const calcIds = ids(input.calcIds ?? [], "calc_ids", 8);
    const excerpt = typeof input.proposalExcerpt === "string" ? input.proposalExcerpt.slice(0, 500).trim() : "";
    const evidenceById = new Map(context.evidence.map(item => [item.factId, item]));
    const calcById = new Map(context.calculations.map(item => [item.calcId, item]));
    const unknownFacts = factIds.filter(id => !evidenceById.has(id));
    const staleFacts = factIds.filter(id => evidenceById.has(id) && evidenceById.get(id).freshness.status !== "fresh");
    const unknownCalcs = calcIds.filter(id => !calcById.has(id));
    const invalidCalcHashes = calcIds.filter(id => {
      const item = calcById.get(id);
      return item && (!hashMatches(item.inputs, item.inputHash) || !hashMatches(item.result, item.resultHash));
    });
    const quoteMatchesProposal = excerpt.length >= 12 && proposalText.includes(excerpt);
    const hasBasis = (factIds.length > 0 && unknownFacts.length === 0 && staleFacts.length === 0) ||
      (calcIds.length > 0 && unknownCalcs.length === 0 && invalidCalcHashes.length === 0) ||
      quoteMatchesProposal;
    let status = "supported";
    if (unknownFacts.length || unknownCalcs.length || invalidCalcHashes.length) status = "unknown_reference";
    else if (staleFacts.length) status = "stale_evidence";
    else if (!hasBasis) status = "missing_basis";
    return {
      status, factIds, calcIds, proposalExcerpt: excerpt,
      unknownFacts, staleFacts, unknownCalcs, invalidCalcHashes,
      quoteMatchesProposal,
    };
  }
  function normalizeReview(agentId, round, raw, context, proposal) {
    const output = object(raw, "review_output", 10_000);
    const stance = output.stance;
    if (!["support", "revise", "reject", "needs_human_review"].includes(stance)) {
      throw fail("invalid_review_stance", roleName(agentId) + " returned an unsupported debate stance.", 502);
    }
    const summary = clean(output.summary, "review_summary", 1200);
    if (!Array.isArray(output.objections) || output.objections.length > 8) throw fail("invalid_objections", "Each specialist may return at most eight objections.");
    if (!Array.isArray(output.vetoFlags) || output.vetoFlags.length > 6) throw fail("invalid_veto_flags", "Each specialist must return a vetoFlags array of at most six items.");
    if (agentId !== "risk-auditor" && output.vetoFlags.length > 0) throw fail("unauthorised_veto_flags", "Only Risk Auditor may issue Round Table veto flags.", 403);
    const proposalText = JSON.stringify(proposal);
    const combinedObjections = [
      ...output.objections.map(item => ({ item, vetoFlag: false })),
      ...output.vetoFlags.map(item => ({ item, vetoFlag: true })),
    ];
    const objections = combinedObjections.map(({ item: rawObjection, vetoFlag }, index) => {
      const objection = object(rawObjection, vetoFlag ? "veto_flag" : "objection", 2400);
      const severity = objection.severity;
      const category = objection.category;
      if (!["low", "medium", "high", "critical"].includes(severity)) throw fail("invalid_objection_severity", "Objection severity is unsupported.");
      if (!["data", "math", "risk", "compliance", "ux", "performance", "other"].includes(category)) throw fail("invalid_objection_category", "Objection category is unsupported.");
      const claim = clean(objection.claim, "objection_claim", 900);
      const requiredResolution = clean(objection.requiredResolution, "objection_resolution", 700);
      const support = validateReferences(objection, context, proposalText);
      const categoryNeedsLedgerReference = category !== "ux";
      const hasLedgerReference = support.factIds.length > 0 || support.calcIds.length > 0;
      if (categoryNeedsLedgerReference && !hasLedgerReference && support.status === "supported") {
        support.status = "missing_basis";
      }
      return {
        objectionId: "r" + round + "_" + agentId + "_" + (index + 1),
        agentId, role: roleName(agentId), severity, category, claim, requiredResolution,
        vetoFlag,
        ...support,
        acceptedForDecision: support.status === "supported",
      };
    });
    return {
      agentId, role: roleName(agentId), round, stance, summary, objections,
      validObjectionCount: objections.filter(item => item.acceptedForDecision).length,
      unsupportedObjectionCount: objections.filter(item => !item.acceptedForDecision).length,
    };
  }
  async function callAgent(agentId, systemPrompt, payload, schema, temperature = 0.1) {
    const result = await modelCentre.generate({
      agentId,
      messages: [
        { role: "system", content: systemPrompt + " Do not reveal hidden chain-of-thought. Return only the requested structured JSON." },
        { role: "user", content: JSON.stringify(payload) },
      ],
      format: schema,
      temperature,
      numPredict: 1200,
    });
    return result.output;
  }
  function specialistPrompt(agentId, round) {
    const base = "You are " + roleName(agentId) + ", an independent specialist in a finance-only operating system. Review the exact proposal and supplied evidence/calculation ledger. Do not invent facts, source details, formulas, results, customer metrics or regulation. Every factual objection must cite an existing factId or calcId; only a UX design/wording objection may quote an exact proposalExcerpt. Always return a vetoFlags array. Only Risk Auditor may populate vetoFlags; every other specialist must return an empty array. Never treat unverified search leads as verified facts.";
    if (agentId === "data-scout") return base + " Focus on source eligibility, primary-source quality, publication/retrieval time, provenance and stale evidence. Round " + round + " is a fresh review of this proposal version.";
    if (agentId === "quant-strategist") return base + " Focus on formula correctness, input assumptions, units, arithmetic and whether each quantitative claim matches a stored calcId. Round " + round + " is a fresh review; do not defend your earlier proposal automatically.";
    if (agentId === "risk-auditor") return base + " You are adversarial. Challenge unsupported claims, stale evidence, inconsistent calculations, unsafe financial wording, regulatory/source-rights gaps and any release risk. Put mandatory stop-ship concerns in vetoFlags, each backed by an existing factId or calcId. Use severity critical only for a blocking defect. A supported critical vetoFlag cannot be overridden. Round " + round + " is the independent risk gate.";
    return base + " Focus on end-user comprehension, accessibility, form complexity, performance, privacy and whether the proposal improves user trust. Do not invent LCP/INP values, drop-off rates or customer counts; require telemetry facts for metric claims. Round " + round + " is a fresh review.";
  }
  async function reviewRound(round, proposal, context) {
    const proposalText = JSON.stringify(proposal);
    const payload = {
      round, maximumRounds: ROUND_TABLE_MAX_ROUNDS,
      mission: { missionId: context.mission.missionId, objective: context.mission.objective, scope: "finance_only" },
      proposal: compactProposal(proposal),
      eligibleEvidence: context.evidence.slice(0, 6).map(item => ({
        factId: item.factId, domain: item.domain, claim: item.claim.slice(0, 180),
        sourceLocation: item.sourceLocation.slice(0, 260), retrievedAtUtc: item.retrievedAtUtc,
        freshness: item.freshness.status, contentSha256: item.contentSha256,
      })),
      eligibleCalculations: context.calculations.slice(0, 4).map(item => ({
        calcId: item.calcId, operation: item.operation, formula: item.formula.slice(0, 250),
        inputsExcerpt: JSON.stringify(item.inputs).slice(0, 350),
        resultExcerpt: JSON.stringify(item.result).slice(0, 450),
        inputHash: item.inputHash, resultHash: item.resultHash,
      })),
      proposalSizeCharacters: proposalText.length,
      instructions: [
        "Use only the supplied fact IDs and calc IDs.",
        "If a source fact is stale, treat it as stale and do not support a claim with it.",
        "If a claim has no source/calculation or exact proposal excerpt, return it as an objection with empty references; the engine will mark it unsupported.",
        "Do not propose actions outside finance analysis or first-party website operations.",
      ],
    };
    const results = await Promise.all(ROUND_TABLE_PARTICIPANTS.map(async agentId => {
      const raw = await callAgent(agentId, specialistPrompt(agentId, round), payload, REVIEW_SCHEMA);
      return normalizeReview(agentId, round, raw, context, proposal);
    }));
    return results;
  }
  function allObjections(reviews) {
    return reviews.flatMap(review => review.objections);
  }

  async function run(input = {}) {
    const missionId = clean(input.missionId, "mission_id", 100);
    const context = missionContext(missionId);
    assignmentsForAll();
    if (context.mission.scope !== "finance_only") throw fail("mission_scope_not_finance", "Round Table only accepts finance-only missions.");
    const proposalInput = object(input.proposal, "proposal", 12_000);
    const proposalTitle = clean(proposalInput.title, "proposal_title", 180);
    const proposalContent = clean(proposalInput.content, "proposal_content", 7000);
    const proposalFactIds = ids(proposalInput.factIds ?? [], "proposal_fact_ids", 12);
    const proposalCalcIds = ids(proposalInput.calcIds ?? [], "proposal_calc_ids", 12);
    const initialProposal = {
      title: proposalTitle, content: proposalContent,
      factIds: proposalFactIds, calcIds: proposalCalcIds,
      version: 1,
    };
    const initialReferences = validateReferences({
      factIds: proposalFactIds, calcIds: proposalCalcIds,
      proposalExcerpt: proposalTitle,
    }, context, JSON.stringify(initialProposal));
    if (initialReferences.unknownFacts.length || initialReferences.staleFacts.length || initialReferences.unknownCalcs.length || initialReferences.invalidCalcHashes.length) {
      throw fail("proposal_references_invalid", "Proposal contains unknown, stale or hash-invalid fact/calculation references.");
    }

    const transcript = {
      missionId, maximumRounds: ROUND_TABLE_MAX_ROUNDS,
      startedAt: now().toISOString(),
      initialProposal,
      rounds: [],
      quantRevision: null,
      finalDecision: null,
    };
    const roundOne = await reviewRound(1, initialProposal, context);
    transcript.rounds.push({ round: 1, proposalVersion: 1, reviews: roundOne });
    const roundOneObjections = allObjections(roundOne);
    const validRoundOneObjections = roundOneObjections.filter(item => item.acceptedForDecision);
    const revisionPayload = {
      mission: { missionId, objective: context.mission.objective, scope: "finance_only" },
      proposal: compactProposal(initialProposal),
      roundOneReviews: compactReviews(roundOne),
      supportedObjections: compactObjections(validRoundOneObjections),
      eligibleEvidence: context.evidence.filter(item => item.freshness.status === "fresh").slice(0, 8).map(item => ({
        factId: item.factId, claim: item.claim.slice(0, 180), sourceLocation: item.sourceLocation.slice(0, 260), retrievedAtUtc: item.retrievedAtUtc,
      })),
      eligibleCalculations: context.calculations.slice(0, 8).map(item => ({
        calcId: item.calcId, operation: item.operation, formula: item.formula.slice(0, 250),
        inputsExcerpt: JSON.stringify(item.inputs).slice(0, 350), resultExcerpt: JSON.stringify(item.result).slice(0, 450), resultHash: item.resultHash,
      })),
      instruction: "Revise the proposal to address valid objections where supported. Do not invent market data or outputs. Keep unresolved items visible. Cite all financial claims with supplied IDs.",
    };
    const revisionRaw = await callAgent(
      "quant-strategist",
      "You are Quant Strategist. Independently revise this proposal after Round 1. You may change the proposal, but you may not invent financial data, calculations or evidence. Reference only provided IDs. List which supported objection IDs you attempted to resolve. Do not claim production deployment.",
      revisionPayload,
      REVISION_SCHEMA,
      0.05,
    );
    const revisionOutput = object(revisionRaw, "revision_output", 12_000);
    const revisedTitle = clean(revisionOutput.revisedProposal?.title, "revised_title", 180);
    const revisedContent = clean(revisionOutput.revisedProposal?.content, "revised_content", 7000);
    const revisionFactIds = ids(revisionOutput.factIds ?? [], "revision_fact_ids", 12);
    const revisionCalcIds = ids(revisionOutput.calcIds ?? [], "revision_calc_ids", 12);
    const referenceContext = validateReferences({
      factIds: revisionFactIds, calcIds: revisionCalcIds, proposalExcerpt: revisedTitle,
    }, context, JSON.stringify({ title: revisedTitle, content: revisedContent }));
    if (referenceContext.unknownFacts.length || referenceContext.staleFacts.length || referenceContext.unknownCalcs.length || referenceContext.invalidCalcHashes.length) {
      throw fail("revision_references_invalid", "Quant revision refers to unknown, stale or hash-invalid records.");
    }
    const validRoundOneIds = new Set(validRoundOneObjections.map(item => item.objectionId));
    const resolvedByQuant = ids(revisionOutput.resolvedObjectionIds ?? [], "resolved_objection_ids", 24)
      .filter(id => validRoundOneIds.has(id));
    const revisedProposal = {
      title: revisedTitle, content: revisedContent,
      factIds: revisionFactIds, calcIds: revisionCalcIds,
      version: 2,
    };
    transcript.quantRevision = {
      summary: clean(revisionOutput.revisionSummary, "revision_summary", 1500),
      revisedProposal,
      resolvedObjectionIds: resolvedByQuant,
      unresolvedRoundOneObjectionIds: validRoundOneObjections
        .filter(item => !resolvedByQuant.includes(item.objectionId))
        .map(item => item.objectionId),
    };

    const roundTwo = await reviewRound(2, revisedProposal, context);
    transcript.rounds.push({ round: 2, proposalVersion: 2, reviews: roundTwo });
    const roundTwoObjections = allObjections(roundTwo);
    const validRoundTwo = roundTwoObjections.filter(item => item.acceptedForDecision);
    const allSupported = [...validRoundOneObjections, ...validRoundTwo];
    const criticalRiskVetoes = [...validRoundOneObjections, ...validRoundTwo]
      .filter(item => item.agentId === "risk-auditor" && item.vetoFlag && item.severity === "critical" && item.acceptedForDecision);
    const unresolvedRoundOneHigh = validRoundOneObjections.filter(item =>
      (item.severity === "high" || item.severity === "critical") && !resolvedByQuant.includes(item.objectionId));
    const highSeverityUnresolved = [
      ...validRoundTwo.filter(item => item.severity === "high" || item.severity === "critical"),
      ...unresolvedRoundOneHigh,
    ];
    const proposalEvidenceMissing = proposalFactIds.length === 0 && proposalCalcIds.length === 0;
    const existingCriticalVeto = core.hasCriticalVeto(missionId);

    const commanderPayload = {
      mission: { missionId, objective: context.mission.objective },
      initialProposal: compactProposal(initialProposal, 1400),
      revisedProposal: compactProposal(revisedProposal, 1400),
      roundOneReviews: compactReviews(roundOne),
      quantRevision: {
        summary: transcript.quantRevision.summary.slice(0, 400),
        resolvedObjectionIds: resolvedByQuant,
        unresolvedRoundOneObjectionIds: transcript.quantRevision.unresolvedRoundOneObjectionIds,
      },
      roundTwoReviews: compactReviews(roundTwo),
      supportedObjections: compactObjections(allSupported),
      unsupportedObjections: compactObjections([...roundOneObjections, ...roundTwoObjections].filter(item => !item.acceptedForDecision)),
      mandatoryRiskVetoes: compactObjections(criticalRiskVetoes),
      existingCriticalVeto,
      rules: [
        "Choose approve_for_staging, reject or needs_human_review.",
        "Risk Auditor must provide vetoFlags. A supported critical vetoFlag in either round cannot be overridden by Quant or Commander.",
        "Any high or critical Round 2 objection requires human review; there is no third debate/revision round.",
        "An existing open critical veto in the mission blocks approval.",
        "Approval means staging only. It never authorizes a production deployment.",
      ],
    };
    const commanderRaw = await callAgent(
      "commander",
      "You are the Commander and final decision judge. Read every specialist review, Quant revision and evidence/calculation reference. Make a bounded decision. Do not ignore a critical Risk Auditor veto. You cannot approve production changes; the strongest available outcome is approval for staging.",
      commanderPayload,
      FINAL_SCHEMA,
      0.05,
    );
    const commanderOutput = object(commanderRaw, "commander_decision", 6000);
    const decision = commanderOutput.decision;
    if (!["approve_for_staging", "reject", "needs_human_review"].includes(decision)) {
      throw fail("invalid_commander_decision", "Commander returned an unsupported Round Table decision.");
    }
    const knownObjectionIds = new Set([...roundOneObjections, ...roundTwoObjections].map(item => item.objectionId));
    const requestedResolved = ids(commanderOutput.resolvedObjectionIds ?? [], "commander_resolved_ids", 24);
    const requestedUnresolved = ids(commanderOutput.unresolvedObjectionIds ?? [], "commander_unresolved_ids", 24);
    const requestedCritical = ids(commanderOutput.criticalVetoIds ?? [], "commander_critical_veto_ids", 12);
    const invalidDecisionReferences = [...requestedResolved, ...requestedUnresolved, ...requestedCritical].filter(id => !knownObjectionIds.has(id));
    const hardBlock = proposalEvidenceMissing || existingCriticalVeto || criticalRiskVetoes.length > 0 || highSeverityUnresolved.length > 0 || invalidDecisionReferences.length > 0;
    let status;
    if (decision === "reject") status = "rejected";
    else if (decision === "needs_human_review" || hardBlock) status = "needs_human_review";
    else status = "approved_for_staging";
    const forcedReasons = [];
    if (proposalEvidenceMissing) forcedReasons.push("The proposal has no linked source facts or deterministic calculations.");
    if (existingCriticalVeto) forcedReasons.push("The mission already has an open critical Risk Auditor veto.");
    if (criticalRiskVetoes.length) forcedReasons.push("Risk Auditor raised a supported critical veto; critical vetoes are non-overridable in either round.");
    if (highSeverityUnresolved.length) forcedReasons.push("One or more high/critical objections remain unresolved after the allowed two rounds.");
    if (invalidDecisionReferences.length) forcedReasons.push("Commander referred to objection IDs not present in the transcript.");
    transcript.finalDecision = {
      requestedDecision: decision,
      status,
      justification: clean(commanderOutput.justification, "commander_justification", 1800),
      resolvedObjectionIds: requestedResolved.filter(id => knownObjectionIds.has(id)),
      unresolvedObjectionIds: requestedUnresolved.filter(id => knownObjectionIds.has(id)),
      criticalVetoIds: requestedCritical.filter(id => knownObjectionIds.has(id)),
      criticalRiskVetoes: criticalRiskVetoes.map(item => item.objectionId),
      forcedReasons,
      approvalScope: status === "approved_for_staging" ? "staging_only" : "none",
    };
    transcript.completedAt = now().toISOString();
    const stored = core.recordRoundTableDebate({
      recordedByAgentId: "commander",
      missionId,
      proposalTitle,
      proposal: initialProposal,
      status,
      roundsUsed: 2,
      transcript,
      decision: transcript.finalDecision,
    });
    return {
      ...stored,
      finalDecision: transcript.finalDecision,
      specialistReviews: transcript.rounds.map(round => ({
        round: round.round,
        reviews: round.reviews.map(review => ({
          agentId: review.agentId, stance: review.stance, validObjectionCount: review.validObjectionCount,
          unsupportedObjectionCount: review.unsupportedObjectionCount,
        })),
      })),
      supportedObjectionCount: allSupported.length,
      unsupportedObjectionCount: [...roundOneObjections, ...roundTwoObjections].filter(item => !item.acceptedForDecision).length,
      criticalRiskVetoCount: criticalRiskVetoes.length,
    };
  }

  return {
    maxRounds: ROUND_TABLE_MAX_ROUNDS,
    participants: ROUND_TABLE_PARTICIPANTS,
    run,
    list: missionId => core.listRoundTableDebates(missionId),
  };
}
