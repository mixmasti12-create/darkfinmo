import { resolveBusinessCapabilityTaskAssignment } from "../shared/business-capability-contract.mjs";

export const LEARNING_REVIEW_INTERVAL_SECONDS = 86_400;
export const LEARNING_RETRY_INTERVAL_SECONDS = 3_600;
export const MAX_DOCTRINE_CANDIDATES = 3;

const LEARNING_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    rules: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          ruleText: { type: "string" },
          scope: { type: "string", enum: ["data_scout","quant_strategist","risk_auditor","ux_intelligence","all_finance_agents"] },
          agentIds: { type: "array", minItems: 1, maxItems: 4, items: { type: "string", enum: ["data-scout","quant-strategist","risk-auditor","ux-intelligence"] } },
          reason: { type: "string" },
          sourceReferences: {
            type: "array", minItems: 1, maxItems: 8,
            items: {
              type: "object",
              properties: {
                type: { type: "string", enum: ["fact","calc","task","run","trace","invocation"] },
                id: { type: "string" },
              },
              required: ["type","id"],
              additionalProperties: false,
            },
          },
        },
        required: ["title","ruleText","scope","agentIds","reason","sourceReferences"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary","rules"],
  additionalProperties: false,
};
const RISK_SCHEMA = {
  type: "object",
  properties: {
    decision: { type: "string", enum: ["passed","needs_review","rejected"] },
    explanation: { type: "string" },
    sourceConcerns: { type: "array", maxItems: 6, items: { type: "string" } },
    safetyConcerns: { type: "array", maxItems: 6, items: { type: "string" } },
  },
  required: ["decision","explanation","sourceConcerns","safetyConcerns"],
  additionalProperties: false,
};

function fail(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}
function object(value, field, maxBytes = 12_000) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail("invalid_" + field, field + " must be a JSON object.");
  let raw;
  try { raw = JSON.stringify(value); } catch { throw fail("invalid_" + field, field + " must be serialisable JSON."); }
  if (Buffer.byteLength(raw, "utf8") > maxBytes) throw fail(field + "_too_large", field + " exceeds its size limit.", 413);
  return value;
}
function clean(value, field, max = 1200) {
  if (typeof value !== "string") throw fail("invalid_" + field, field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) throw fail("invalid_" + field, field + " must contain 1 to " + max + " characters.");
  return result;
}
function bounded(value, max, field) {
  if (!Array.isArray(value) || value.length > max) throw fail("invalid_" + field, field + " must be an array of at most " + max + " items.");
  return value;
}
function sourceKey(type, id) { return type + ":" + id; }

export function createLearningEngine(options = {}) {
  const core = options.core;
  const modelCentre = options.modelCentre;
  const now = options.now ?? (() => new Date());
  if (!core || typeof core.recordLearningReview !== "function") throw new Error("Learning engine requires the persistent Agent OS learning ledger.");
  if (!modelCentre || typeof modelCentre.generate !== "function" ||
      typeof modelCentre.generateLearningReview !== "function" ||
      typeof modelCentre.listAssignments !== "function") {
    throw new Error("Learning engine requires the local Model Centre and its purpose-specific Evolution review gateway.");
  }

  function collectWindow() {
    const end = now();
    const start = new Date(end.getTime() - LEARNING_REVIEW_INTERVAL_SECONDS * 1000);
    const missions = core.listMissions(35);
    const tasks = missions.flatMap(mission => (mission.tasks ?? []).map(task => ({
      taskId: task.taskId, missionId: task.missionId, agentId: task.agentId,
      taskType: task.taskType, objective: task.objective.slice(0, 180),
      status: task.status, verificationStatus: task.verificationStatus,
      attempts: task.attempts, completedAt: task.completedAt ?? null,
      outputHash: task.outputHash ?? null,
    }))).filter(task => !task.completedAt || Date.parse(task.completedAt) >= start.getTime()).slice(0, 40);
    const runs = core.listRuns({ limit: 40 }).map(run => ({
      runId: run.runId, taskId: run.taskId, agentId: run.agentId,
      status: run.status, startedAt: run.startedAt, finishedAt: run.finishedAt ?? null,
      summary: (run.summary ?? "").slice(0, 180),
    })).filter(run => !run.finishedAt || Date.parse(run.finishedAt) >= start.getTime()).slice(0, 30);
    const trace = core.listTrace({ limit: 60 }).filter(event => Date.parse(event.createdAt) >= start.getTime()).slice(0, 40).map(event => ({
      traceId: event.traceId, missionId: event.missionId, taskId: event.taskId,
      agentId: event.agentId, eventType: event.eventType,
      summary: event.summary.slice(0, 180), createdAt: event.createdAt,
    }));
    const taskById = new Map(tasks.map(task => [task.taskId, task]));
    const terminalTaskStatuses = new Set(["completed", "failed", "blocked", "cancelled", "expired"]);
    const failedInvocations = core.listToolInvocations({ limit: 500 })
      .filter(item => item.status === "failed" && item.finishedAt
        && Date.parse(item.finishedAt) >= start.getTime()
        && typeof item.errorCode === "string" && item.errorCode.length > 0)
      .filter(item => {
        const task = taskById.get(item.taskId);
        return Boolean(task && terminalTaskStatuses.has(task.status)
          && (task.status !== "completed" || ["passed", "failed"].includes(task.verificationStatus)));
      })
      .map(item => ({
        invocationId: item.invocationId, taskId: item.taskId, runId: item.runId,
        agentId: item.agentId, toolId: item.toolId, executorId: item.executorId,
        errorCode: item.errorCode, status: item.status,
        startedAt: item.startedAt, finishedAt: item.finishedAt, durationMs: item.durationMs,
      }));
    const failureGroups = new Map();
    for (const invocation of failedInvocations) {
      const patternKey = [invocation.agentId, invocation.toolId, invocation.executorId, invocation.errorCode].join("|");
      const group = failureGroups.get(patternKey) ?? { patternKey, agentId: invocation.agentId,
        toolId: invocation.toolId, executorId: invocation.executorId, errorCode: invocation.errorCode,
        taskIds: new Set(), invocations: [] };
      group.taskIds.add(invocation.taskId);
      group.invocations.push(invocation);
      failureGroups.set(patternKey, group);
    }
    const repeatedToolFailurePatterns = [...failureGroups.values()]
      .filter(group => group.taskIds.size >= 2)
      .sort((a, b) => b.taskIds.size - a.taskIds.size || a.patternKey.localeCompare(b.patternKey))
      .slice(0, 20)
      .map(group => {
        const invocations = [];
        const representedTasks = new Set();
        for (const invocation of group.invocations) {
          if (invocations.length >= 8) break;
          if (!representedTasks.has(invocation.taskId)) {
            representedTasks.add(invocation.taskId);
            invocations.push(invocation);
          }
        }
        const includedInvocationIds = new Set(invocations.map(item => item.invocationId));
        for (const invocation of group.invocations) {
          if (invocations.length >= 8) break;
          if (!includedInvocationIds.has(invocation.invocationId)) invocations.push(invocation);
        }
        return {
          patternKey: group.patternKey, agentId: group.agentId, toolId: group.toolId,
          executorId: group.executorId, errorCode: group.errorCode,
          distinctTaskCount: group.taskIds.size,
          taskIds: [...group.taskIds].slice(0, 8),
          invocations,
        };
      });
    const evidence = core.listEvidence(null, 100).filter(item => Date.parse(item.createdAt) >= start.getTime() || item.freshness.status === "stale").slice(0, 20).map(item => ({
      factId: item.factId, domain: item.domain, claim: item.claim.slice(0, 180),
      sourceLocation: item.sourceLocation.slice(0, 220), retrievedAtUtc: item.retrievedAtUtc,
      freshness: item.freshness.status, ttlSeconds: item.ttlSeconds,
      evidenceStatus: (() => { try { return JSON.parse(item.content).evidenceStatus ?? "recorded"; } catch { return "recorded"; } })(),
    }));
    const calculations = core.listQuantCalculations(undefined, 100).filter(item => Date.parse(item.createdAt) >= start.getTime()).slice(0, 20).map(item => ({
      calcId: item.calcId, operation: item.operation,
      formula: item.formula.slice(0, 160), resultHash: item.resultHash,
      resultExcerpt: JSON.stringify(item.result).slice(0, 220),
    }));
    const benchmarkRecords = typeof modelCentre.listBenchmarks === "function" ? modelCentre.listBenchmarks({ limit: 15 }) : [];
    const benchmarks = benchmarkRecords.filter(item => Date.parse(item.createdAt) >= start.getTime()).map(item => ({
      benchmarkId: item.benchmarkId, modelName: item.modelName,
      status: item.status, checksPassed: item.checksPassed, checksTotal: item.checksTotal,
      createdAt: item.createdAt,
    }));
    const approvedRules = core.listDoctrineRules({ status: "approved", limit: 12 }).map(rule => ({
      ruleId: rule.ruleId, title: rule.title, ruleText: rule.ruleText.slice(0, 240),
      agentIds: rule.agentIds, ruleHash: rule.ruleHash,
    }));
    const pendingRules = core.listDoctrineRules({ status: "candidate", limit: 12 }).map(rule => ({
      ruleId: rule.ruleId, title: rule.title, riskStatus: rule.riskStatus,
      status: rule.status,
    }));
    return {
      windowStart: start.toISOString(), windowEnd: end.toISOString(),
      missions: missions.slice(0, 20).map(mission => ({
        missionId: mission.missionId, objective: mission.objective.slice(0, 180), status: mission.status,
        taskCount: mission.tasks?.length ?? 0,
      })),
      tasks, runs, trace, evidence, calculations, benchmarks,
      repeatedToolFailurePatterns,
      approvedRules, pendingRules,
      counts: {
        missions: missions.length, tasks: tasks.length, runs: runs.length,
        trace: trace.length, evidence: evidence.length, calculations: calculations.length,
        toolInvocations: failedInvocations.length,
        repeatedToolFailurePatterns: repeatedToolFailurePatterns.length,
        benchmarks: benchmarks.length,
      },
    };
  }
  function buildSourceIndex(context) {
    const index = new Map();
    const terminalTaskStatuses = new Set(["completed", "failed", "blocked", "cancelled", "expired"]);
    const eligibleTasks = new Map(context.tasks
      .filter(task => terminalTaskStatuses.has(task.status)
        && (task.status !== "completed" || ["passed", "failed"].includes(task.verificationStatus)))
      .map(task => [task.taskId, task]));
    for (const fact of context.evidence) index.set(sourceKey("fact", fact.factId), {
      type: "fact", id: fact.factId, claim: fact.claim, freshness: fact.freshness, evidenceStatus: fact.evidenceStatus,
    });
    for (const calc of context.calculations) index.set(sourceKey("calc", calc.calcId), {
      type: "calc", id: calc.calcId, operation: calc.operation, formula: calc.formula, resultHash: calc.resultHash,
    });
    for (const task of eligibleTasks.values()) index.set(sourceKey("task", task.taskId), {
      type: "task", id: task.taskId, status: task.status, verificationStatus: task.verificationStatus,
      deliverableTrust: task.status === "completed" && task.verificationStatus === "passed"
        ? "independently_risk_verified"
        : task.status === "completed" ? "completed_risk_review_failed" : "terminal_failure_or_interruption",
    });
    for (const run of context.runs) {
      if (eligibleTasks.has(run.taskId) && run.finishedAt && ["completed", "failed", "recovered"].includes(run.status)) {
        index.set(sourceKey("run", run.runId), {
          type: "run", id: run.runId, taskId: run.taskId, status: run.status, summary: run.summary,
        });
      }
    }
    for (const event of context.trace) {
      if (event.taskId && eligibleTasks.has(event.taskId)) index.set(sourceKey("trace", event.traceId), {
        type: "trace", id: event.traceId, taskId: event.taskId, eventType: event.eventType, summary: event.summary,
      });
    }
    for (const pattern of context.repeatedToolFailurePatterns) {
      for (const invocation of pattern.invocations) {
        if (eligibleTasks.has(invocation.taskId)) index.set(sourceKey("invocation", invocation.invocationId), {
          type: "invocation", id: invocation.invocationId, taskId: invocation.taskId,
          runId: invocation.runId, agentId: invocation.agentId, toolId: invocation.toolId,
          executorId: invocation.executorId, errorCode: invocation.errorCode,
          status: invocation.status, finishedAt: invocation.finishedAt, durationMs: invocation.durationMs,
          failurePatternKey: pattern.patternKey,
        });
      }
    }
    return index;
  }
  function assignmentsReady() {
    const assignments = modelCentre.listAssignments();
    return ["evolution-agent", "risk-auditor"].every(agentId => {
      const item = assignments.find(assignment => assignment.agentId === agentId);
      return Boolean(item?.modelName && item.modelAvailable);
    });
  }
  async function callModel(agentId, system, payload, schema, temperature = 0.05, purpose = "agent_task") {
    const invoke = purpose === "learning.review" ? modelCentre.generateLearningReview : modelCentre.generate;
    if (typeof invoke !== "function") throw fail("learning_model_gateway_unavailable", "The purpose-specific learning model gateway is unavailable.", 503);
    const response = await invoke({
      agentId,
      messages: [
        { role: "system", content: system + " Use only the supplied source IDs. Do not reveal hidden chain-of-thought. Return only JSON." },
        { role: "user", content: JSON.stringify(payload) },
      ],
      format: schema,
      temperature,
      numPredict: 900,
    });
    return object(response.output, "learning_model_output", 10_000);
  }

  async function runReview(input = {}) {
    const businessAssignment = resolveBusinessCapabilityTaskAssignment({
      runtime: "node-agent-os", workUnitType: "learning-review", agentId: "evolution-agent",
    });
    if (!businessAssignment.allowed) {
      return { status: "blocked", reasonCode: "business_capability_assignment_denied", candidates: [] };
    }
    const force = input.force === true;
    const status = core.getLearningStatus();
    if (!force && !status.due) return { status: "not_due", learningStatus: status, candidates: [] };
    const evolutionAgent = core.listAgents().find(agent => agent.agentId === "evolution-agent");
    if (!evolutionAgent || evolutionAgent.status === "paused") {
      return { status: "blocked", reasonCode: "evolution_agent_unavailable", candidates: [] };
    }
    const context = collectWindow();
    if (!assignmentsReady()) {
      const blocked = core.recordLearningReview({
        reviewedByAgentId: "evolution-agent",
        status: "blocked",
        summary: "Evolution Agent cannot review operations until its own model assignment and the independent Risk Auditor model assignment are available.",
        summaryDetails: { reasonCode: "learning_models_missing", missingRoles: ["evolution-agent", "risk-auditor"], counts: context.counts },
        sourceWindowStart: context.windowStart,
        createdAt: now().toISOString(),
        completedAt: now().toISOString(),
      });
      return { status: "blocked", review: blocked, candidates: [] };
    }
    const promptPayload = {
      window: { start: context.windowStart, end: context.windowEnd },
      observations: {
        counts: context.counts,
        failedTasks: context.tasks.filter(task => ["failed","blocked"].includes(task.status)).slice(0, 6),
        repeatedToolFailurePatterns: context.repeatedToolFailurePatterns,
        recoveredRuns: context.runs.filter(run => run.status === "recovered").slice(0, 5),
        completedButUnverified: context.tasks.filter(task => task.status === "completed" && task.verificationStatus !== "passed").slice(0, 5),
        trace: context.trace.slice(0, 10).map(event => ({ ...event, summary: event.summary.slice(0, 100) })),
        evidence: context.evidence.slice(0, 6).map(item => ({ ...item, claim: item.claim.slice(0, 120), sourceLocation: item.sourceLocation.slice(0, 180) })),
        calculations: context.calculations.slice(0, 6),
        modelBenchmarks: context.benchmarks.slice(0, 5),
        alreadyApprovedDoctrine: context.approvedRules.slice(0, 6),
        pendingDoctrine: context.pendingRules.slice(0, 6),
      },
      rules: [
        "Propose at most three durable operational lessons, not generic advice.",
        "Every proposal must cite existing sourceReferences using exact fact, calc, task, run, trace or invocation IDs from this payload.",
        "A tool failure is a recurring pattern only when the supplied pattern groups the same agent, tool, executor and error code across at least two distinct terminal task IDs.",
        "When citing a repeated tool-failure pattern, include failed invocation references from at least two distinct task IDs in that same pattern; never count retries in one task as independent recurrence.",
        "Only cite terminal task outcomes. Active or queued tasks and their runs/traces/invocations are not admissible source references.",
        "A completed task without a passed independent Risk review may support only a process-gap lesson about missing/failed review, never a claim that its deliverable content is correct.",
        "Do not turn unverified public search leads into verified facts.",
        "Do not infer customer frustration, LCP, INP, drop-offs or support counts when telemetry is absent.",
        "Do not propose changes to permissions, secrets, trading, production releases or model weights.",
        "Do not duplicate an already approved doctrine rule.",
        "Candidate rules are inactive until separately approved by Commander.",
      ],
    };
    const evolutionOutput = await callModel(
      "evolution-agent",
      "You are Evolution Agent, DarkFinMo’s bounded organizational-learning specialist. Review only the supplied completed and failed mission records. Identify recurring operational failures and propose at most three narrow, reversible process improvements supported by exact source references. Treat a tool failure as recurring only when a supplied pattern shows the same agent, tool, executor and error code across at least two distinct terminal task IDs. If citing that pattern, cite failed invocation IDs from at least two distinct tasks in that pattern; retries inside one task do not count as recurrence. Active or queued tasks and runs/traces/invocations attached to nonterminal tasks are not eligible sources. A completed task without a passed independent Risk review may support only a process-gap lesson about its missing/failed review, never a claim that its deliverable content is correct. Do not invent outcomes or telemetry. Do not propose permission changes, new tools, code changes, deployments, trading actions or model-weight changes. Your proposals remain inactive until independently reviewed by Risk Auditor and explicitly approved by Commander.",
      promptPayload,
      LEARNING_SCHEMA,
      0.05,
      "learning.review",
    );
    const proposed = bounded(evolutionOutput.rules ?? [], MAX_DOCTRINE_CANDIDATES, "doctrine_candidates");
    const sourceIndex = buildSourceIndex(context);
    const reviewedCandidates = [];
    const rejectedByValidation = [];
    for (const candidate of proposed) {
      const rawRefs = bounded(candidate.sourceReferences, 8, "candidate_sources");
      const refs = [];
      let refsValid = rawRefs.length > 0;
      for (const ref of rawRefs) {
        const type = clean(ref.type, 16, "source_type");
        const id = clean(ref.id, 100, "source_id");
        if (!sourceIndex.has(sourceKey(type, id))) {
          refsValid = false;
        } else {
          refs.push(sourceIndex.get(sourceKey(type, id)));
        }
      }
      const rawInvocationRefs = rawRefs.filter(ref => ref && typeof ref === "object" && ref.type === "invocation");
      if (rawInvocationRefs.some(ref => !sourceIndex.has(sourceKey("invocation", String(ref.id ?? ""))))) {
        rejectedByValidation.push({
          title: typeof candidate.title === "string" ? candidate.title.slice(0, 160) : "Invalid candidate",
          reason: "Tool-failure evidence is not an eligible repeated pattern across at least two distinct terminal tasks.",
        });
        continue;
      }
      const invocationRefs = refs.filter(ref => ref.type === "invocation");
      if (invocationRefs.length) {
        const taskIds = new Set(invocationRefs.map(ref => ref.taskId));
        const patternKeys = new Set(invocationRefs.map(ref => ref.failurePatternKey));
        if (taskIds.size < 2 || patternKeys.size !== 1) {
          refsValid = false;
          rejectedByValidation.push({
            title: typeof candidate.title === "string" ? candidate.title.slice(0, 160) : "Invalid candidate",
            reason: "Repeated tool-failure doctrine requires failed invocation evidence from the same pattern across at least two distinct terminal tasks.",
          });
          continue;
        }
      }
      if (!refsValid) {
        rejectedByValidation.push({
          title: typeof candidate.title === "string" ? candidate.title.slice(0, 160) : "Invalid candidate",
          reason: "One or more source references were missing or were not present in the review window.",
        });
        continue;
      }
      const riskOutput = await callModel(
        "risk-auditor",
        "You are the independent Risk Auditor reviewing a proposed operational doctrine rule. Reject unsupported, unsafe, overly broad, stale, or permission-expanding rules. Candidate sourceReferences must be present in the supplied sourceIndex. Active/queued work is inadmissible. A completed task that is not independently Risk-passed is evidence only of a review-process gap, not of the truth or quality of its deliverable. Approve only a narrow rule directly supported by the cited terminal outcomes. Do not rewrite production or model weights.",
        {
          candidate: {
            title: candidate.title, ruleText: candidate.ruleText, scope: candidate.scope,
            agentIds: candidate.agentIds, reason: candidate.reason, sourceReferences: rawRefs,
          },
          sourceRecords: refs,
          approvalPolicy: [
            "Require evidence that the described failure or lesson actually occurred.",
            "Reject claims that depend on unverified search snippets, unsupported customer telemetry or untested forecasts.",
            "Reject instructions that change permissions, secrets, trading or production release authority.",
            "Return needs_review when sources are stale or evidence is ambiguous.",
          ],
        },
        RISK_SCHEMA,
      );
      const explanation = clean(riskOutput.explanation, "risk_explanation", 900);
      const sourceConcerns = bounded(riskOutput.sourceConcerns ?? [], 6, "source_concerns").map(value => clean(value, "source_concern", 240));
      const safetyConcerns = bounded(riskOutput.safetyConcerns ?? [], 6, "safety_concerns").map(value => clean(value, "safety_concern", 240));
      const allSourcesFresh = refs.every(ref => ref.type !== "fact" || ref.freshness === "fresh");
      const riskStatus = riskOutput.decision === "passed" && allSourcesFresh && !sourceConcerns.length && !safetyConcerns.length
        ? "passed"
        : riskOutput.decision === "rejected" ? "rejected" : "needs_review";
      reviewedCandidates.push({
        title: candidate.title,
        ruleText: candidate.ruleText,
        scope: candidate.scope,
        agentIds: candidate.agentIds,
        sourceReferences: rawRefs,
        riskStatus,
        riskReview: { decision: riskOutput.decision, explanation, sourceConcerns, safetyConcerns, reviewedBy: "risk-auditor" },
      });
    }
    const review = core.recordLearningReview({
      reviewedByAgentId: "evolution-agent",
      status: "completed",
      summary: clean(evolutionOutput.summary, "learning_summary", 1200),
      summaryDetails: {
        counts: context.counts,
        proposedCandidates: proposed.length,
        storedCandidates: reviewedCandidates.length,
        rejectedByValidation,
        noModelWeightChanges: true,
        activationRequiresCommanderApproval: true,
      },
      sourceWindowStart: context.windowStart,
      createdAt: context.windowEnd,
      completedAt: now().toISOString(),
      candidates: reviewedCandidates,
    });
    core.recordMemory({
      agentId: "evolution-agent",
      memoryType: "lesson",
      title: "Organizational post-mortem " + review.reviewId,
      content: JSON.stringify({
        reviewId: review.reviewId,
        sourceWindowStart: context.windowStart,
        sourceWindowEnd: context.windowEnd,
        summary: review.summary,
        candidateCount: review.candidateCount,
        candidates: review.candidates.map(candidate => ({
          ruleId: candidate.ruleId,
          title: candidate.title,
          riskStatus: candidate.riskStatus,
          status: candidate.status,
          sourceReferences: candidate.sourceReferences,
        })),
        rejectedByValidation,
        activationRequiresCommanderApproval: true,
      }),
      evidenceIds: [...new Set(review.candidates.flatMap(candidate => candidate.sourceReferences
        .filter(reference => reference.type === "fact")
        .map(reference => reference.id)))].slice(0, 20),
    });
    return {
      status: review.status,
      reviewId: review.reviewId,
      summary: review.summary,
      candidateCount: review.candidateCount,
      candidates: review.candidates,
      rejectedByValidation,
      activationRequiresCommanderApproval: true,
    };
  }

  async function runIfDue() {
    const status = core.getLearningStatus();
    if (!status.due) return { status: "not_due", learningStatus: status };
    try {
      return await runReview({ force: false });
    } catch (error) {
      const review = core.recordLearningReview({
        reviewedByAgentId: "evolution-agent",
        status: "failed",
        summary: "Nightly doctrine review failed before candidates could be safely recorded.",
        summaryDetails: {
          errorCode: error?.code ?? "learning_review_failed",
          error: String(error?.message ?? error).slice(0, 500),
          noDoctrineActivated: true,
        },
        createdAt: now().toISOString(),
        completedAt: now().toISOString(),
      });
      return { status: "failed", review, candidates: [] };
    }
  }

  return {
    intervalSeconds: LEARNING_REVIEW_INTERVAL_SECONDS,
    runReview,
    runIfDue,
    status: () => core.getLearningStatus(),
    listReviews: limit => core.listLearningReviews(limit),
    listRules: input => core.listDoctrineRules(input),
    approveRule: ruleId => core.approveDoctrineRule({ ruleId, approvedByAgentId: "commander" }),
    rejectRule: ruleId => core.rejectDoctrineRule({ ruleId, rejectedByAgentId: "commander" }),
  };
}
