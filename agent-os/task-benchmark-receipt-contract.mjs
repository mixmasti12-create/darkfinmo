import {
  DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE,
  reviewDataScoutStandardBenchmarkArtifact,
} from "./task-benchmark-suite.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE as NODE_QUANT_STANDARD_SUITE,
  reviewQuantStandardBenchmarkArtifact as reviewNodeQuantArtifact,
} from "./quant-standard-finance-benchmark-suite.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE as BROWSER_QUANT_STANDARD_SUITE,
  reviewQuantStandardBenchmarkArtifact as reviewBrowserQuantArtifact,
} from "../src/browser-agent-os/quant-standard-finance-benchmark-suite.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE as ENTITY_CORE_QUANT_STANDARD_SUITE,
  reviewQuantStandardBenchmarkArtifact as reviewEntityCoreQuantArtifact,
} from "../src/entity-core-quant-standard-finance-benchmark-suite.mjs";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as NODE_QUANT_COMPLEX_SUITE,
  reviewQuantComplexBenchmarkArtifact as reviewNodeQuantComplexArtifact,
} from "./quant-complex-finance-benchmark-suite.mjs";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as BROWSER_QUANT_COMPLEX_SUITE,
  reviewQuantComplexBenchmarkArtifact as reviewBrowserQuantComplexArtifact,
} from "../src/browser-agent-os/quant-complex-finance-benchmark-suite.mjs";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as ENTITY_CORE_QUANT_COMPLEX_SUITE,
  reviewQuantComplexBenchmarkArtifact as reviewEntityCoreQuantComplexArtifact,
} from "../src/entity-core-quant-complex-finance-benchmark-suite.mjs";
import { resolveBusinessCapabilityTaskAssignment } from "../shared/business-capability-contract.mjs";
import { isBrowserModelBenchmarkEligible, verifyBrowserModelLoaderAttestation } from "../src/browser-agent-os/model-artifact-identity.mjs";

export const TASK_BENCHMARK_RECEIPT_CONTRACT_VERSION = 1;
export const TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE = "model_task_benchmark_artifact_integrity";
export const MAX_TASK_BENCHMARK_RECEIPT_AGE_DAYS = 30;

const DAY_MS = 86_400_000;
const SHA256 = /^sha256:[a-f0-9]{64}$/i;

const REGISTRATIONS = [
  {
    suite: DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE,
    reviewArtifact: reviewDataScoutStandardBenchmarkArtifact,
  },
  {
    suite: NODE_QUANT_STANDARD_SUITE,
    reviewArtifact: reviewNodeQuantArtifact,
  },
  {
    suite: BROWSER_QUANT_STANDARD_SUITE,
    reviewArtifact: reviewBrowserQuantArtifact,
  },
  {
    suite: ENTITY_CORE_QUANT_STANDARD_SUITE,
    reviewArtifact: reviewEntityCoreQuantArtifact,
  },
  {
    suite: NODE_QUANT_COMPLEX_SUITE,
    reviewArtifact: reviewNodeQuantComplexArtifact,
  },
  {
    suite: BROWSER_QUANT_COMPLEX_SUITE,
    reviewArtifact: reviewBrowserQuantComplexArtifact,
  },
  {
    suite: ENTITY_CORE_QUANT_COMPLEX_SUITE,
    reviewArtifact: reviewEntityCoreQuantComplexArtifact,
  },
];

function boundedText(value, field, max = 240) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!cleaned || cleaned.length > max) throw new TypeError(field + " must contain 1 to " + max + " characters.");
  return cleaned;
}

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function parseTimestamp(value, field) {
  if (typeof value !== "string" && !(value instanceof Date)) throw new TypeError(field + " must be a valid timestamp.");
  const parsed = new Date(value).getTime();
  if (!Number.isFinite(parsed)) throw new TypeError(field + " must be a valid timestamp.");
  return parsed;
}

function profileForSuite(suite) {
  const taskType = suite.taskType ?? null;
  const capabilityId = suite.capabilityId ?? null;
  const workUnitType = suite.workUnitType ?? taskType;
  const taskProfileId = suite.taskProfileId
    ?? (taskType ? "agent-task:" + taskType : null);
  return Object.freeze({
    suiteId: suite.suiteId,
    suiteVersion: suite.version,
    sourceRuntime: suite.sourceRuntime,
    agentId: suite.agentId,
    taskType,
    capabilityId,
    workUnitType,
    taskProfileId,
    complexity: suite.complexity,
  });
}

const SUITE_REGISTRY = new Map(REGISTRATIONS.map((registration) => [
  registration.suite.suiteId,
  Object.freeze({
    ...registration,
    profile: profileForSuite(registration.suite),
  }),
]));

export const TASK_BENCHMARK_SUITE_PROFILES = Object.freeze(
  [...SUITE_REGISTRY.values()].map((item) => item.profile),
);

function providerProfileMatches(sourceRuntime, providerId, providerKind) {
  if (sourceRuntime === "node-agent-os") {
    return ["local_ollama", "local_llama_cpp"].includes(providerKind)
      && providerId.startsWith("node-agent-os.");
  }
  if (sourceRuntime === "browser-agent-os") {
    return providerKind === "browser_webllm" && providerId === "browser-webgpu";
  }
  if (sourceRuntime === "entity-core") {
    return (providerKind === "browser_webllm" && providerId === "browser-webgpu")
      || (providerKind === "local_agent_os" && providerId === "local-agent-os-companion");
  }
  return false;
}

function bclAssignmentMatches(profile) {
  try {
    const assignment = resolveBusinessCapabilityTaskAssignment({
      runtime: profile.sourceRuntime,
      workUnitType: profile.workUnitType,
      agentId: profile.agentId,
    });
    return assignment.allowed === true && assignment.executionMode !== "advisory";
  } catch {
    return false;
  }
}

export async function hashTaskBenchmarkArtifact(artifact) {
  if (!object(artifact)) throw new TypeError("A benchmark artifact object is required.");
  const cryptoProvider = globalThis.crypto;
  if (!cryptoProvider?.subtle || typeof TextEncoder !== "function") {
    throw new Error("Web Crypto is required to hash a task benchmark artifact.");
  }
  const serialized = JSON.stringify(artifact);
  const bytes = new TextEncoder().encode(serialized);
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return "sha256:" + [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Validates one task benchmark against its exact runtime-owned suite and the
 * exact persisted Risk Auditor verification target. The caller must load the
 * task, run and Risk receipt from the same authoritative runtime ledger.
 *
 * A passing result qualifies only the supplied model/suite artifact for later
 * policy evaluation. It does not itself assign a model, start inference or
 * establish production suitability.
 */
export async function reviewTaskBenchmarkReceipt(receipt, expectedProfile, options = {}) {
  const record = object(receipt);
  const expected = object(expectedProfile);
  const now = parseTimestamp(options.now ?? new Date(), "reference timestamp");
  const maxAgeDays = options.maxAgeDays ?? MAX_TASK_BENCHMARK_RECEIPT_AGE_DAYS;
  if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > MAX_TASK_BENCHMARK_RECEIPT_AGE_DAYS) {
    throw new TypeError("Receipt freshness must be an integer from 1 to 30 days.");
  }

  const suiteId = typeof record?.suiteId === "string" ? record.suiteId : "";
  const registration = SUITE_REGISTRY.get(suiteId);
  const profile = registration?.profile ?? null;
  const artifact = object(record?.artifact);
  const riskReview = object(record?.riskReview);

  const requiresEntityCoreBrowserModelQualification = Boolean(
    profile?.sourceRuntime === "entity-core"
    && expected?.providerId === "browser-webgpu"
    && expected?.providerKind === "browser_webllm",
  );
  let entityCoreBrowserModelQualificationValid = !requiresEntityCoreBrowserModelQualification;
  if (requiresEntityCoreBrowserModelQualification) {
    try {
      const attestation = await verifyBrowserModelLoaderAttestation(
        artifact?.modelAttestation,
        artifact?.modelName,
      );
      entityCoreBrowserModelQualificationValid = isBrowserModelBenchmarkEligible(attestation)
        && attestation.modelDigest === artifact?.modelDigest;
    } catch {
      entityCoreBrowserModelQualificationValid = false;
    }
  }

  const checks = {
    receiptIsObject: Boolean(record),
    suiteIsRegistered: Boolean(registration),
    expectedProfileIsObject: Boolean(expected),
    exactExpectedRuntime: Boolean(profile && expected?.sourceRuntime === profile.sourceRuntime),
    exactExpectedAgent: Boolean(profile && expected?.agentId === profile.agentId),
    exactExpectedTaskProfile: Boolean(profile && expected?.taskProfileId === profile.taskProfileId),
    exactRegisteredComplexity: Boolean(profile && ["standard", "complex"].includes(profile.complexity)
      && expected?.complexity === profile.complexity),
    exactTaskOrCapabilityIdentity: Boolean(profile
      && (expected?.taskType ?? null) === profile.taskType
      && (expected?.capabilityId ?? null) === profile.capabilityId),
    exactWorkUnitAndBclOwnership: Boolean(profile && expected?.workUnitType === profile.workUnitType
      && bclAssignmentMatches(profile)),
    exactSuiteVersion: Boolean(profile && record?.suiteVersion === profile.suiteVersion),
    providerProfileSupported: Boolean(profile && typeof expected?.providerId === "string"
      && typeof expected?.providerKind === "string"
      && providerProfileMatches(profile.sourceRuntime, expected.providerId, expected.providerKind)),
    artifactIsObject: Boolean(artifact),
    artifactPurposeAndScopeMatch: Boolean(profile && artifact?.taskPurpose === "model_task_benchmark"
      && artifact?.complexity === profile.complexity
      && artifact?.syntheticDataOnly === true
      && artifact?.toolExecutionPerformed === false
      && artifact?.liveSourcesRetrieved === false
      && artifact?.executionScope === registration.suite.executionScope),
    artifactRuntimeAndRoleMatch: Boolean(profile && artifact?.sourceRuntime === profile.sourceRuntime
      && artifact?.agentId === profile.agentId),
    artifactTaskProfileMatches: Boolean(profile && artifact?.workUnitType === profile.workUnitType
      && artifact?.taskProfileId === profile.taskProfileId
      && (profile.taskType
        ? artifact?.taskType === profile.taskType && artifact?.capabilityId == null
        : artifact?.capabilityId === profile.capabilityId && artifact?.taskType == null)),
    artifactModelIdentityMatches: Boolean(expected && SHA256.test(expected.modelDigest ?? "")
      && artifact?.modelName === expected.modelName
      && artifact?.modelDigest === expected.modelDigest),
    artifactProviderMatches: Boolean(expected && artifact?.providerId === expected.providerId
      && artifact?.providerKind === expected.providerKind),
    entityCoreBrowserModelQualificationValid,
    modelPassedAllCases: artifact?.modelPassed === true,
    benchmarkTaskIdentityValid: typeof record?.benchmarkTaskId === "string"
      && record.benchmarkTaskId.trim().length > 0 && record.benchmarkTaskId.length <= 240
      && typeof record?.benchmarkRunId === "string"
      && record.benchmarkRunId.trim().length > 0 && record.benchmarkRunId.length <= 240,
    riskReviewIsObject: Boolean(riskReview),
    riskReviewIsPassed: riskReview?.status === "passed" && riskReview?.passed === true,
    riskReviewIsRiskAuditorOwned: riskReview?.reviewerAgentId === "risk-auditor"
      && riskReview?.sourceRuntime === profile?.sourceRuntime
      && riskReview?.reviewScope === TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
    riskReviewTargetsExactTaskAndRun: riskReview?.targetTaskId === record?.benchmarkTaskId
      && riskReview?.targetRunId === record?.benchmarkRunId,
    riskReviewHasExactChecks: Number.isInteger(riskReview?.checksTotal) && riskReview.checksTotal > 0
      && riskReview.checksPassed === riskReview.checksTotal,
    riskReviewHasReviewerLineage: ["verificationId", "reviewerTaskId", "reviewerRunId", "reviewerInvocationId"]
      .every((field) => typeof riskReview?.[field] === "string"
        && riskReview[field].trim().length > 0 && riskReview[field].length <= 240)
      && SHA256.test(riskReview?.reviewerOutputHash ?? ""),
    riskReviewTargetHashPresent: SHA256.test(riskReview?.targetArtifactHash ?? ""),
    timestampsValid: false,
    receiptFresh: false,
    reviewerAfterBenchmark: false,
    artifactIntegrityReplayed: false,
    artifactHashMatchesRiskReceipt: false,
  };

  let recordedAt = NaN;
  let reviewedAt = NaN;
  try {
    recordedAt = parseTimestamp(record?.recordedAt, "benchmark recordedAt");
    reviewedAt = parseTimestamp(riskReview?.reviewedAt, "Risk review reviewedAt");
    checks.timestampsValid = true;
    checks.receiptFresh = recordedAt <= now && reviewedAt <= now
      && now - recordedAt <= maxAgeDays * DAY_MS
      && now - reviewedAt <= maxAgeDays * DAY_MS;
    checks.reviewerAfterBenchmark = reviewedAt >= recordedAt;
  } catch {
    // Invalid dates stay a failed qualification check.
  }

  if (registration && artifact) {
    try {
      const artifactReview = registration.reviewArtifact(artifact);
      checks.artifactIntegrityReplayed = artifactReview?.passed === true
        && artifactReview?.modelPassed === true;
    } catch {
      checks.artifactIntegrityReplayed = false;
    }
  }

  let artifactHash = null;
  if (artifact) {
    try {
      artifactHash = await hashTaskBenchmarkArtifact(artifact);
      checks.artifactHashMatchesRiskReceipt = riskReview?.targetArtifactHash === artifactHash;
    } catch {
      checks.artifactHashMatchesRiskReceipt = false;
    }
  }

  const checksPassed = Object.values(checks).filter(Boolean).length;
  const checksTotal = Object.keys(checks).length;
  const passed = checksPassed === checksTotal;
  return Object.freeze({
    contractVersion: TASK_BENCHMARK_RECEIPT_CONTRACT_VERSION,
    status: passed ? "qualified" : "not_qualified",
    qualified: passed,
    suiteId: registration?.suite.suiteId ?? null,
    sourceRuntime: profile?.sourceRuntime ?? null,
    agentId: profile?.agentId ?? null,
    taskProfileId: profile?.taskProfileId ?? null,
    complexity: profile?.complexity ?? null,
    modelName: typeof artifact?.modelName === "string" ? artifact.modelName : null,
    benchmarkTaskId: typeof record?.benchmarkTaskId === "string" ? record.benchmarkTaskId : null,
    benchmarkRunId: typeof record?.benchmarkRunId === "string" ? record.benchmarkRunId : null,
    artifactHash,
    checks,
    checksPassed,
    checksTotal,
    interpretation: passed
      ? "This exact registered task-profile model artifact passed its synthetic suite and has a matching, same-runtime Risk Auditor verification receipt. Qualification is evidence for a later advisory policy; it does not assign or load a model, start inference, enable provider failover or establish production suitability."
      : "The model task benchmark receipt is not qualified. Missing, stale, mismatched or failed artifact and Risk verification checks remain fail-closed.",
  });
}
