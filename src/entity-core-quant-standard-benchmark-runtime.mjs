import {
  ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,
  ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID,
} from "./entity-core-quant-benchmark-contract.mjs";
export {
  ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,
  ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID,
} from "./entity-core-quant-benchmark-contract.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE,
  evaluateQuantStandardBenchmarkCase,
  reviewQuantStandardBenchmarkArtifact,
} from "./entity-core-quant-standard-finance-benchmark-suite.mjs";
import { BROWSER_MODEL_LOADER_ATTESTATION_VERSION, isBrowserModelBenchmarkEligible, verifyBrowserModelLoaderAttestation } from "./browser-agent-os/model-artifact-identity.mjs";
import { hashTaskBenchmarkArtifact, TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE } from "../agent-os/task-benchmark-receipt-contract.mjs";

export const ENTITY_CORE_QUANT_STANDARD_RISK_CHECK_IDS = Object.freeze([
  "benchmark_artifact_replay_passed",
  "all_five_model_cases_passed",
  "suite_profile_and_version_exact",
  "attested_model_digest_matches",
  "five_quant_invocations_present",
  "five_quant_invocations_unique",
  "quant_invocations_task_run_account_bound",
  "quant_invocations_model_provider_bound",
  "case_outputs_match_invocation_hashes",
  "synthetic_response_only_boundary_preserved",
  "benchmark_artifact_hash_matches",
  "quant_tool_invocation_receipt_present",
]);

const SUITE = QUANT_STANDARD_FINANCE_CALCULATION_SUITE;
const SHA256 = /^sha256:[a-f0-9]{64}$/i;
const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDER_ID = "browser-webgpu";
const PROVIDER_KIND = "browser_webllm";

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

async function digest(value) {
  return hashTaskBenchmarkArtifact(value);
}

function parseObject(content) {
  if (typeof content !== "string" || !content.trim() || content.length > 16_000) return null;
  try { return object(JSON.parse(content)); } catch { return null; }
}

function contextAccount(task, step, context, agentId, expectedStepId) {
  if (!task || task.capabilityId !== SUITE.capabilityId
    || typeof task.taskId !== "string" || !task.taskId.trim()
    || typeof task.traceId !== "string" || !task.traceId.trim()
    || typeof task.executionRunId !== "string" || !task.executionRunId.trim()) {
    throw new Error("The standard Quant benchmark requires an exact Entity Core capability task, trace and execution run.");
  }
  if (!step || step.agentId !== agentId || step.stepId !== expectedStepId) {
    throw new Error("The standard Quant benchmark step is not bound to its registered employee and step identity.");
  }
  if (context?.entityCoreQuantStandardBenchmark !== true
    || context?.entityCoreQuantStandardBenchmarkSuiteId !== SUITE.suiteId) {
    throw new Error("The standard Quant benchmark requires its explicit owner-initiated Entity Core task context.");
  }
  const accountId = typeof context.entityCoreCanonicalAccountId === "string"
    ? context.entityCoreCanonicalAccountId.trim().toLowerCase() : "";
  if (!ACCOUNT_UUID.test(accountId)) {
    throw new Error("Sign in and create an account-linked Entity Core task before running the standard Quant benchmark.");
  }
  return accountId;
}

async function loadedModel(modelCentre) {
  if (!modelCentre || typeof modelCentre.getStatus !== "function" || typeof modelCentre.generate !== "function") {
    throw new Error("Entity Core's role-scoped Model Centre is unavailable.");
  }
  const status = await modelCentre.getStatus();
  if (status.providerId !== PROVIDER_ID || status.providerKind !== "browser-local"
    || status.executionLocation !== "browser" || status.loaded !== true
    || status.cloudFallbackEnabled === true || typeof status.modelId !== "string" || !status.modelId.trim()) {
    throw new Error("Load an approved browser-local WebGPU model in Entity Core Model Centre first. No model will be loaded or substituted.");
  }
  const attestation = await verifyBrowserModelLoaderAttestation(status.modelAttestation, status.modelId);
  if (!isBrowserModelBenchmarkEligible(attestation)) {
    throw new Error("The exact loaded browser model is not benchmark-eligible until pinned model weights are verified and explicitly qualified.");
  }
  if (!SHA256.test(attestation.modelDigest)) throw new Error("The loaded model has no valid complete-artifact SHA-256 attestation.");
  return { status, modelName: status.modelId, modelDigest: attestation.modelDigest, attestation };
}

async function invocationRows(listModelInvocations, taskId) {
  if (typeof listModelInvocations !== "function") throw new Error("Entity Core's private model invocation ledger is unavailable.");
  const rows = await listModelInvocations({ taskId, limit: 500 });
  if (!Array.isArray(rows)) throw new Error("Entity Core returned an invalid model invocation ledger.");
  return rows;
}

function validInvocation(row, expected) {
  return Boolean(row
    && row.invocationId === expected.invocationId
    && row.agentId === expected.agentId
    && row.taskId === expected.taskId
    && row.stepId === expected.stepId
    && row.executionRunId === expected.executionRunId
    && (row.accountId ?? null) === expected.accountId
    && row.status === "succeeded"
    && row.modelId === expected.modelName
    && row.modelIdentityStatus === "verified"
    && row.modelArtifactIdentity?.attestationVersion === BROWSER_MODEL_LOADER_ATTESTATION_VERSION
    && row.modelArtifactIdentity?.modelDigest === expected.modelDigest
    && row.providerId === PROVIDER_ID
    && row.providerKind === PROVIDER_KIND
    && row.executionLocation === "browser"
    && SHA256.test(String(row.promptHash ?? ""))
    && SHA256.test(String(row.outputHash ?? ""))
    && typeof row.recordedAt === "string"
    && Number.isFinite(Date.parse(row.recordedAt)));
}

function allCaseResultsValid(artifact) {
  return Array.isArray(artifact?.caseResults) && artifact.caseResults.length === SUITE.cases.length
    && SUITE.cases.every((benchmarkCase) => {
      const row = artifact.caseResults.find((item) => item?.caseId === benchmarkCase.caseId);
      if (!row || !object(row.output) || !object(row.checks)
        || !row.modelInvocation || typeof row.modelInvocation !== "object") return false;
      const evaluated = evaluateQuantStandardBenchmarkCase(benchmarkCase.caseId, row.output);
      return evaluated.output
        && canonical(evaluated.output) === canonical(row.output)
        && canonical(evaluated.checks) === canonical(row.checks)
        && row.status === (evaluated.passed ? "passed" : "failed")
        && row.checksPassed === evaluated.checksPassed
        && row.checksTotal === evaluated.checksTotal;
    });
}

/** Run five synthetic, structured-output prompts against the already-loaded Entity Core model. */
export async function runEntityCoreQuantStandardBenchmark(input) {
  const task = object(input?.task);
  const step = object(input?.step);
  const context = object(input?.context) ?? {};
  const accountId = contextAccount(task, step, context, "quant-strategist", ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID);
  if (!Array.isArray(SUITE.cases) || SUITE.cases.length !== 5) {
    throw new Error("The registered Entity Core Quant standard suite is not the expected five-case version.");
  }
  const modelCentre = input.modelCentre ?? context.entityAgent?.modelCentre;
  const { modelName, modelDigest, attestation } = await loadedModel(modelCentre);
  const caseResults = [];

  for (const benchmarkCase of SUITE.cases) {
    const messages = [
      {
        role: "system",
        content: "You are Quant Strategist completing one standard synthetic finance-calculation benchmark. Use only the supplied synthetic inputs. Do not use memory, external sources, market data, tools, financial assumptions, forecasts, probabilities or trade recommendations. Return exactly one JSON object matching the supplied schema. Preserve every supplied input and the specified safety boundary.",
      },
      { role: "user", content: benchmarkCase.prompt },
    ];
    const promptTemplateId = SUITE.suiteId + "." + benchmarkCase.caseId + ".prompt.v1";
    const generated = await modelCentre.generate(messages, {
      temperature: 0,
      maxTokens: 512,
      system: "entity-core",
      agentId: "quant-strategist",
      responseSchema: benchmarkCase.schema,
      promptTemplateId,
      inputContractId: SUITE.suiteId + "." + benchmarkCase.caseId + ".input.v1",
      outputContractId: SUITE.suiteId + "." + benchmarkCase.caseId + ".output.v1",
      safetyDisposition: "requires_review",
    });
    if (!generated || generated.providerId !== PROVIDER_ID || generated.providerKind !== "browser-local"
      || generated.executionLocation !== "browser" || generated.cloudFallbackUsed === true
      || generated.invocationRecorded !== true || typeof generated.invocationId !== "string"
      || !generated.invocationId.trim() || !SHA256.test(String(generated.invocationOutputHash ?? ""))
      || generated.modelId !== modelName
      || generated.invocationModelIdentityStatus !== "verified"
      || generated.invocationModelDigest !== modelDigest) {
      throw new Error("Quant Strategist's " + benchmarkCase.caseId + " response lacks a persisted, exact browser-local model invocation receipt.");
    }
    const evaluated = evaluateQuantStandardBenchmarkCase(benchmarkCase.caseId, parseObject(generated.content) ?? {});
    caseResults.push({
      caseId: benchmarkCase.caseId,
      status: evaluated.passed ? "passed" : "failed",
      output: evaluated.output,
      checks: evaluated.checks,
      checksPassed: evaluated.checksPassed,
      checksTotal: evaluated.checksTotal,
      modelInvocation: {
        invocationId: generated.invocationId,
        outputHash: generated.invocationOutputHash,
        modelName,
        modelDigest,
        promptTemplateId,
      },
    });
  }

  const rows = await invocationRows(input.listModelInvocations, task.taskId);
  const caseInvocationsValid = caseResults.every((result) => {
    const matches = rows.filter((row) => row.invocationId === result.modelInvocation.invocationId);
    return matches.length === 1 && validInvocation(matches[0], {
      invocationId: result.modelInvocation.invocationId,
      agentId: "quant-strategist",
      taskId: task.taskId,
      stepId: ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,
      executionRunId: task.executionRunId,
      accountId,
      modelName,
      modelDigest,
    }) && result.modelInvocation.modelDigest === modelDigest
      && matches[0].promptTemplateId === result.modelInvocation.promptTemplateId
      && matches[0].outputHash === result.modelInvocation.outputHash;
  });
  if (!caseInvocationsValid) {
    throw new Error("The five Quant model invocations were not all persisted against this exact task, step, run, account and model.");
  }

  const modelPassed = caseResults.every((row) => row.status === "passed");
  const firstInvocation = caseResults[0].modelInvocation;
  const artifact = {
    suiteId: SUITE.suiteId,
    suiteVersion: SUITE.version,
    sourceRuntime: SUITE.sourceRuntime,
    agentId: SUITE.agentId,
    capabilityId: SUITE.capabilityId,
    workUnitType: SUITE.workUnitType,
    taskProfileId: SUITE.taskProfileId,
    complexity: SUITE.complexity,
    taskPurpose: "model_task_benchmark",
    modelName,
    modelDigest,
    providerId: PROVIDER_ID,
    providerKind: PROVIDER_KIND,
    modelAttestation: attestation,
    syntheticDataOnly: true,
    executionScope: SUITE.executionScope,
    toolExecutionPerformed: false,
    liveSourcesRetrieved: false,
    taskId: task.taskId,
    traceId: task.traceId,
    executionRunId: task.executionRunId,
    accountId,
    caseResults,
    checksPassed: caseResults.reduce((sum, item) => sum + item.checksPassed, 0),
    checksTotal: caseResults.reduce((sum, item) => sum + item.checksTotal, 0),
    modelPassed,
    interpretation: SUITE.interpretation,
    recordedAt: new Date().toISOString(),
  };
  const artifactHash = await digest(artifact);
  return {
    taskDisposition: "completed",
    summary: "Quant Strategist executed all five synthetic standard finance-calculation cases against " + modelName
      + ". " + caseResults.filter((item) => item.status === "passed").length + "/5 cases passed deterministic replay. This benchmark used no live sources or finance tools.",
    modelInvocation: {
      invocationId: firstInvocation.invocationId,
      outputHash: firstInvocation.outputHash,
      modelDigest: firstInvocation.modelDigest,
    },
    quantStandardBenchmarkArtifact: artifact,
    quantStandardBenchmarkArtifactHash: artifactHash,
    quantStandardBenchmarkStatus: modelPassed ? "passed" : "failed",
  };
}

/** Deterministic re-check used by the Risk Auditor wrapper before a same-run verification is persisted. */
export async function evaluateEntityCoreQuantStandardBenchmarkReview(input) {
  const task = object(input?.task);
  const quantOutput = object(input?.quantOutput);
  const riskOutput = object(input?.riskOutput);
  const artifact = object(quantOutput?.quantStandardBenchmarkArtifact);
  const suppliedHash = quantOutput?.quantStandardBenchmarkArtifactHash;
  const accountId = typeof input?.accountId === "string" ? input.accountId.trim().toLowerCase() : "";
  const rows = await invocationRows(input.listModelInvocations, task?.taskId);
  const exactCaseIds = artifact && Array.isArray(artifact.caseResults)
    ? artifact.caseResults.map((item) => item?.caseId) : [];
  const invocationIds = artifact && Array.isArray(artifact.caseResults)
    ? artifact.caseResults.map((item) => item?.modelInvocation?.invocationId) : [];
  const quantToolReceipt = object(quantOutput?.entityCoreToolInvocation);
  const riskReview = object(riskOutput?.quantStandardBenchmarkRiskReview);
  const riskInvocation = object(riskReview?.modelInvocation);
  const riskResponse = object(riskReview?.response);
  const riskInvocationRows = riskInvocation
    ? rows.filter((row) => row.invocationId === riskInvocation.invocationId) : [];
  const targetInvocationRows = artifact && Array.isArray(artifact.caseResults)
    ? artifact.caseResults.map((item) => rows.filter((row) => row.invocationId === item?.modelInvocation?.invocationId)) : [];

  let expectedArtifactHash = null;
  try { expectedArtifactHash = artifact ? await digest(artifact) : null; } catch { expectedArtifactHash = null; }
  const artifactReplay = artifact ? reviewQuantStandardBenchmarkArtifact(artifact) : { passed: false, modelPassed: false };
  let attestationMatches = false;
  try {
    const verified = await verifyBrowserModelLoaderAttestation(artifact?.modelAttestation, artifact?.modelName);
    attestationMatches = isBrowserModelBenchmarkEligible(verified) && verified.modelDigest === artifact?.modelDigest;
  } catch { attestationMatches = false; }
  const suiteExact = Boolean(artifact
    && artifact.suiteId === SUITE.suiteId && artifact.suiteVersion === SUITE.version
    && artifact.sourceRuntime === "entity-core" && artifact.agentId === "quant-strategist"
    && artifact.capabilityId === SUITE.capabilityId && artifact.workUnitType === SUITE.workUnitType
    && artifact.taskProfileId === SUITE.taskProfileId && artifact.complexity === "standard"
    && artifact.taskPurpose === "model_task_benchmark");
  const caseOutputsValid = Boolean(artifact && allCaseResultsValid(artifact)
    && exactCaseIds.length === 5 && new Set(exactCaseIds).size === 5
    && SUITE.cases.every((item) => exactCaseIds.includes(item.caseId)));
  const idsValid = invocationIds.length === 5 && invocationIds.every((id) => typeof id === "string" && id.trim())
    && new Set(invocationIds).size === 5;
  const invocationsExact = idsValid && targetInvocationRows.length === 5
    && targetInvocationRows.every((matches, index) => matches.length === 1
      && validInvocation(matches[0], {
        invocationId: invocationIds[index],
        agentId: "quant-strategist",
        taskId: task?.taskId,
        stepId: ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,
        executionRunId: task?.executionRunId,
        accountId,
        modelName: artifact?.modelName,
        modelDigest: artifact?.modelDigest,
      })
      && artifact.caseResults[index].modelInvocation.modelDigest === artifact?.modelDigest
      && matches[0].promptTemplateId === artifact.caseResults[index].modelInvocation.promptTemplateId
      && matches[0].outputHash === artifact.caseResults[index].modelInvocation.outputHash);
  const riskInvocationValid = riskInvocationRows.length === 1 && validInvocation(riskInvocationRows[0], {
    invocationId: riskInvocation?.invocationId,
    agentId: "risk-auditor",
    taskId: task?.taskId,
    stepId: ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID,
    executionRunId: task?.executionRunId,
    accountId,
    modelName: artifact?.modelName,
    modelDigest: artifact?.modelDigest,
  }) && riskInvocation?.modelDigest === artifact?.modelDigest
    && riskInvocationRows[0].outputHash === riskInvocation?.outputHash
    && riskInvocationRows[0].promptTemplateId === SUITE.suiteId + ".risk-audit.prompt.v1";
  const riskResponseAccepted = Boolean(riskResponse
    && riskResponse.status === "passed"
    && riskResponse.targetArtifactHash === suppliedHash
    && Array.isArray(riskResponse.checks)
    && riskResponse.checks.length === ENTITY_CORE_QUANT_STANDARD_RISK_CHECK_IDS.length
    && ENTITY_CORE_QUANT_STANDARD_RISK_CHECK_IDS.every((id) => {
      const matches = riskResponse.checks.filter((item) => item?.checkId === id);
      return matches.length === 1 && matches[0].status === "passed";
    })
    && riskReview?.status === "passed"
    && riskReview?.passed === true
    && riskReview?.reviewerAgentId === "risk-auditor"
    && riskReview?.sourceRuntime === "entity-core"
    && riskReview?.reviewScope === TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE
    && riskReview?.reviewScope === TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE
    && riskReview?.targetTaskId === task?.taskId
    && riskReview?.targetRunId === task?.executionRunId
    && riskReview?.targetArtifactHash === suppliedHash
    && typeof riskReview?.reviewedAt === "string"
    && Number.isFinite(Date.parse(riskReview.reviewedAt)));
  const targetToolValid = Boolean(quantToolReceipt
    && typeof quantToolReceipt.invocationId === "string" && quantToolReceipt.invocationId.trim()
    && SHA256.test(String(quantToolReceipt.outputHash ?? "")));
  const checks = {
    benchmark_artifact_replay_passed: artifactReplay.passed === true,
    all_five_model_cases_passed: artifactReplay.modelPassed === true && artifact?.modelPassed === true,
    suite_profile_and_version_exact: suiteExact,
    attested_model_digest_matches: attestationMatches,
    five_quant_invocations_present: invocationsExact,
    five_quant_invocations_unique: idsValid,
    quant_invocations_task_run_account_bound: invocationsExact && ACCOUNT_UUID.test(accountId)
      && artifact?.taskId === task?.taskId && artifact?.traceId === task?.traceId
      && artifact?.executionRunId === task?.executionRunId && artifact?.accountId === accountId,
    quant_invocations_model_provider_bound: invocationsExact
      && artifact?.providerId === PROVIDER_ID
      && artifact?.providerKind === PROVIDER_KIND
      && typeof artifact?.modelName === "string" && artifact.modelName.trim().length > 0
      && SHA256.test(String(artifact?.modelDigest ?? "")),
    case_outputs_match_invocation_hashes: caseOutputsValid && invocationsExact,
    synthetic_response_only_boundary_preserved: artifact?.syntheticDataOnly === true
      && artifact?.executionScope === SUITE.executionScope
      && artifact?.toolExecutionPerformed === false && artifact?.liveSourcesRetrieved === false,
    risk_audit_step_completed: riskOutput?.taskDisposition === "completed",
    risk_model_invocation_persisted: riskInvocationValid,
    risk_review_response_accepted: riskResponseAccepted,
    benchmark_artifact_hash_matches: Boolean(expectedArtifactHash && expectedArtifactHash === suppliedHash),
    quant_tool_invocation_receipt_present: targetToolValid,
  };
  const reviewChecks = Object.entries(checks).map(([checkId, passed]) => ({
    checkId,
    status: passed ? "passed" : "failed",
  }));
  return {
    verificationStatus: Object.values(checks).every(Boolean) ? "passed" : "failed",
    summary: Object.values(checks).every(Boolean)
      ? "Risk Auditor independently replayed the five-case Entity Core standard Quant artifact and confirmed its exact task, run, model invocations and synthetic-only boundary."
      : "Risk Auditor rejected the Entity Core standard Quant benchmark because one or more artifact, invocation, model-response or task/run binding checks did not pass.",
    checks,
    reviewChecks,
    artifactHash: expectedArtifactHash,
  };
}

/** Ask the separately scoped Risk Auditor model to review the replay result; deterministic checks remain authoritative. */
export async function runEntityCoreQuantStandardBenchmarkRiskAudit(input) {
  const task = object(input?.task);
  const step = object(input?.step);
  const context = object(input?.context) ?? {};
  const accountId = contextAccount(task, step, context, "risk-auditor", ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID);
  const priorOutputs = Array.isArray(input?.priorOutputs) ? input.priorOutputs : [];
  const target = priorOutputs.find((item) => item?.stepId === ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID
    && item?.agentId === "quant-strategist");
  if (!target?.output || target.output.taskDisposition !== "completed") {
    throw new Error("Risk Auditor cannot review a missing or incomplete Quant standard benchmark output.");
  }
  const artifact = object(target.output.quantStandardBenchmarkArtifact);
  if (!artifact) throw new Error("Risk Auditor requires the exact Quant benchmark artifact.");
  const modelCentre = input.modelCentre ?? context.entityAgent?.modelCentre;
  const { modelName, modelDigest } = await loadedModel(modelCentre);
  if (modelName !== artifact.modelName || modelDigest !== artifact.modelDigest) {
    throw new Error("Risk Auditor and Quant must use the same attested Entity Core model identity.");
  }
  const preflight = await evaluateEntityCoreQuantStandardBenchmarkReview({
    task,
    quantOutput: target.output,
    riskOutput: null,
    accountId,
    listModelInvocations: input.listModelInvocations,
  });
  const checkList = ENTITY_CORE_QUANT_STANDARD_RISK_CHECK_IDS.map((checkId) => ({
    checkId,
    status: preflight.checks[checkId] === true ? "passed" : "failed",
  }));
  const messages = [
    {
      role: "system",
      content: "You are Risk Auditor. Review only the supplied synthetic Quant benchmark artifact and deterministic checks. Do not recalculate with external information, use tools, introduce market claims, recommend trades, or treat benchmark integrity as proof of model quality. Return exactly the requested JSON.",
    },
    {
      role: "user",
      content: JSON.stringify({
        instruction: "Independently assess whether the artifact hash, exact five cases, attested model identity, invocation lineage and synthetic-only boundary are internally consistent. Return status passed only when every supplied deterministic check passes; otherwise return failed. Echo the exact targetArtifactHash and every supplied check ID exactly once.",
        targetArtifactHash: target.output.quantStandardBenchmarkArtifactHash,
        checks: checkList,
        schema: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["passed", "failed"] },
            targetArtifactHash: { type: "string" },
            checks: { type: "array", items: { type: "object", properties: {
              checkId: { type: "string" }, status: { type: "string", enum: ["passed", "failed"] },
            }, required: ["checkId", "status"], additionalProperties: false } },
          },
          required: ["status", "targetArtifactHash", "checks"],
          additionalProperties: false,
        },
      }),
    },
  ];
  const generated = await modelCentre.generate(messages, {
    temperature: 0,
    maxTokens: 384,
    system: "entity-core",
    agentId: "risk-auditor",
    responseSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["passed", "failed"] },
        targetArtifactHash: { type: "string" },
        checks: { type: "array", items: { type: "object", properties: {
          checkId: { type: "string" }, status: { type: "string", enum: ["passed", "failed"] },
        }, required: ["checkId", "status"], additionalProperties: false } },
      },
      required: ["status", "targetArtifactHash", "checks"],
      additionalProperties: false,
    },
    promptTemplateId: SUITE.suiteId + ".risk-audit.prompt.v1",
    inputContractId: SUITE.suiteId + ".risk-audit.input.v1",
    outputContractId: SUITE.suiteId + ".risk-audit.output.v1",
    safetyDisposition: "requires_review",
  });
  if (!generated || generated.providerId !== PROVIDER_ID || generated.providerKind !== "browser-local"
    || generated.executionLocation !== "browser" || generated.cloudFallbackUsed === true
    || generated.invocationRecorded !== true || typeof generated.invocationId !== "string"
    || !generated.invocationId.trim() || !SHA256.test(String(generated.invocationOutputHash ?? ""))
    || generated.modelId !== modelName
      || generated.invocationModelIdentityStatus !== "verified"
      || generated.invocationModelDigest !== modelDigest) {
    throw new Error("Risk Auditor's benchmark review lacks a persisted same-run local Model Centre invocation.");
  }
  const response = parseObject(generated.content);
  const reviewedAt = new Date().toISOString();
  const output = {
    taskDisposition: "completed",
    summary: "Risk Auditor completed an independent review of the Entity Core standard Quant benchmark artifact.",
    quantStandardBenchmarkRiskReview: {
      status: response?.status === "passed" ? "passed" : "failed",
      passed: response?.status === "passed",
      reviewerAgentId: "risk-auditor",
      sourceRuntime: "entity-core",
      reviewScope: TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
      targetTaskId: task.taskId,
      targetRunId: task.executionRunId,
      targetArtifactHash: target.output.quantStandardBenchmarkArtifactHash,
      reviewedAt,
      response,
      modelInvocation: {
        invocationId: generated.invocationId,
        outputHash: generated.invocationOutputHash,
        modelDigest,
      },
    },
  };
  const evaluation = await evaluateEntityCoreQuantStandardBenchmarkReview({
    task,
    quantOutput: target.output,
    riskOutput: output,
    accountId,
    listModelInvocations: input.listModelInvocations,
  });
  const passed = evaluation.verificationStatus === "passed";
  return {
    ...output,
    taskDisposition: passed ? "completed" : "blocked",
    summary: evaluation.summary,
    quantStandardBenchmarkRiskReview: {
      ...output.quantStandardBenchmarkRiskReview,
      status: passed ? "passed" : "failed",
      passed,
      checks: evaluation.reviewChecks,
    },
    reviewChecks: evaluation.reviewChecks,
    reviewSummary: evaluation.summary,
    verificationStatus: evaluation.verificationStatus,
  };
}
