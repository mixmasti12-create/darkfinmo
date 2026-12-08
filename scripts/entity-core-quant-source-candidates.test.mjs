import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createInitialEntityState,
  createEntityTaskRecord,
  getEntityTaskCapabilityCheckpoint,
  recordEntityTaskCapabilityCheckpoint,
} from "../src/autonomous-entity-core.ts";
import {
  assessEntityCoreQuantSourceCandidates,
  createEntityCoreQuantSourceSensitivity,
  extractEntityCoreQuantSourceCandidates,
  normalizeEntityCoreQuantSourceCandidateReview,
  normalizeEntityCoreQuantSourceSensitivity,
  reviewEntityCoreQuantSourceSensitivity,
  sanitizeEntityCoreCapturedPageExcerpt,
  sha256EntityCoreSourceText,
} from "../src/entity-core-quant-source-candidates.mjs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

async function capturedSource(pageExcerpt, overrides = {}) {
  const capturedAt = overrides.pageRetrievedAt ?? new Date().toISOString();
  return {
    title: "Issuer annual results",
    url: "https://investor.example.com/results/fy2025",
    snippet: "Search snippets remain unverified.",
    publishedAt: "2026-05-01",
    retrievedAt: capturedAt,
    pageTitle: "Annual results",
    pagePublishedAt: "2026-05-01",
    pageRetrievedAt: capturedAt,
    pageExcerpt,
    pageExcerptSha256: await sha256EntityCoreSourceText(pageExcerpt),
    pageStatus: "retrieved-unverified",
    ...overrides,
  };
}

const oneClaim = "Apple Inc. reported revenue of USD 95 billion for FY 2025.";

test("captured page normalization preserves printable issuer text and numeric claims", () => {
  assert.equal(
    sanitizeEntityCoreCapturedPageExcerpt(oneClaim + "\u0001\u001f"),
    oneClaim,
  );
  assert.equal(
    sanitizeEntityCoreCapturedPageExcerpt("  " + oneClaim + "  "),
    oneClaim,
  );
});

test("extracts one numeric claim only from an integrity-matched retrieved page", async () => {
  const source = await capturedSource(oneClaim);
  const candidates = await extractEntityCoreQuantSourceCandidates([source]);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].entityKey, "apple_inc");
  assert.equal(candidates[0].metricKey, "revenue");
  assert.equal(candidates[0].reportingPeriodKey, "FY:2025");
  assert.equal(candidates[0].normalizedValue, 95_000_000_000);
  assert.equal(candidates[0].unitKey, "currency:USD");
  assert.equal(candidates[0].claimTruthStatus, "not_assessed");
  assert.equal(candidates[0].sourceIndependenceStatus, "not_assessed");
  assert.equal(candidates[0].interpretation, "illustrative_sensitivity_not_forecast");
});

test("ignores snippets and page excerpts without valid hashes or retrieval timestamps", async () => {
  const snippetOnly = await capturedSource(oneClaim, { pageStatus: "search-snippet-only" });
  const badHash = await capturedSource(oneClaim, { pageExcerptSha256: "sha256:" + "0".repeat(64) });
  const noTimestamp = await capturedSource(oneClaim, { pageRetrievedAt: null });
  assert.deepEqual(await extractEntityCoreQuantSourceCandidates([snippetOnly, badHash, noTimestamp]), []);
  assert.equal((await assessEntityCoreQuantSourceCandidates([badHash])).status, "invalid_capture");
});

test("rejects excerpt tampering after the page hash was recorded", async () => {
  const source = await capturedSource(oneClaim);
  source.pageExcerpt = "Apple Inc. reported revenue of USD 96 billion for FY 2025.";
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  assert.equal(review.status, "invalid_capture");
  assert.equal(review.candidate, null);
  assert.ok(review.checks.some((item) => item.checkId === "captured_page_excerpt_hash_matches" && item.status === "failed"));
});

test("does not choose among multiple numeric claims or invent a source value", async () => {
  const twoClaims = await capturedSource(
    "Apple Inc. reported revenue of USD 95 billion for FY 2025. Apple Inc. reported net income of USD 25 billion for FY 2025.",
  );
  const multiple = await assessEntityCoreQuantSourceCandidates([twoClaims]);
  assert.equal(multiple.status, "ambiguous");
  assert.equal(multiple.candidate, null);

  const noClaim = await capturedSource("Apple Inc. published a shareholder letter describing product strategy for FY 2025.");
  const unavailable = await assessEntityCoreQuantSourceCandidates([noClaim]);
  assert.equal(unavailable.status, "not_available");
  assert.equal(unavailable.candidate, null);
});

test("preserves corporate suffix punctuation while extracting a fiscal-year claim", async () => {
  const source = await capturedSource("Microsoft Corp. reported net income of USD 22 billion for FY 2025.");
  const candidate = (await assessEntityCoreQuantSourceCandidates([source])).candidate;
  assert.equal(candidate?.entityKey, "microsoft_corp");
  assert.equal(candidate?.metricKey, "net_income");
  assert.equal(candidate?.normalizedValue, 22_000_000_000);
});

test("creates deterministic non-forecast bull/base/stress sensitivity from the exact source candidate", async () => {
  const source = await capturedSource(oneClaim);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  assert.equal(sensitivity.baseValue, 95_000_000_000);
  assert.equal(sensitivity.displayValue, 95);
  assert.equal(sensitivity.displayUnit, "USD billion");
  assert.deepEqual(sensitivity.scenarios, [
    { label: "Bull", changePercent: 10, value: 104_500_000_000 },
    { label: "Base", changePercent: 0, value: 95_000_000_000 },
    { label: "Stress", changePercent: -10, value: 85_500_000_000 },
  ]);
  assert.match(sensitivity.note, /not predictions/i);
  const verified = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source],
    candidateReview: review,
    sensitivity,
  });
  assert.equal(verified.verificationStatus, "passed");
});

test("independent Risk review rejects altered arithmetic, result hashes and fabricated unavailable sensitivities", async () => {
  const source = await capturedSource(oneClaim);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  const wrongBase = { ...sensitivity, baseValue: sensitivity.baseValue + 1 };
  const failedCalculation = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity: wrongBase,
  });
  assert.equal(failedCalculation.verificationStatus, "failed");

  const wrongHash = { ...sensitivity, resultHash: "sha256:" + "0".repeat(64) };
  const failedHash = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity: wrongHash,
  });
  assert.equal(failedHash.verificationStatus, "failed");

  const malformedAssumptions = {
    ...sensitivity,
    assumptions: { bullChangePercent: "not-a-number", baseChangePercent: 0, stressChangePercent: -10 },
  };
  const failedMalformed = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity: malformedAssumptions,
  });
  assert.equal(failedMalformed.verificationStatus, "failed");
  assert.ok(failedMalformed.checks.some((item) =>
    item.checkId === "source_candidate_sensitivity_formula_and_hash_match" && item.status === "failed"));

  const noCandidate = await assessEntityCoreQuantSourceCandidates([]);
  const fabricated = await reviewEntityCoreQuantSourceSensitivity({
    sources: [], candidateReview: noCandidate, sensitivity,
  });
  assert.equal(fabricated.verificationStatus, "failed");
});

test("Risk refuses an invalid page capture even when the Quant step emits no sensitivity", async () => {
  const source = await capturedSource(oneClaim);
  source.pageExcerpt += " Tampered after capture.";
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const audit = await reviewEntityCoreQuantSourceSensitivity({
    sources: [source], candidateReview: review, sensitivity: null,
  });
  assert.equal(review.status, "invalid_capture");
  assert.equal(audit.verificationStatus, "failed");
});

test("rejects unbounded or out-of-range scenario assumptions", async () => {
  const source = await capturedSource(oneClaim);
  const candidate = (await assessEntityCoreQuantSourceCandidates([source])).candidate;
  await assert.rejects(
    createEntityCoreQuantSourceSensitivity(candidate, { bullChangePercent: 1001, baseChangePercent: 0, stressChangePercent: -10 }),
    /between -100 and 1000/,
  );
});

test("page hashes, Risk candidate receipts and source-derived sensitivity survive Entity Core checkpoint sanitization", async () => {
  const source = await capturedSource(oneClaim);
  const candidateReview = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(candidateReview.candidate);
  const createdAt = new Date().toISOString();
  const created = createEntityTaskRecord(createInitialEntityState(), {
    taskId: "quant-source-checkpoint-task",
    traceId: "quant-source-checkpoint-trace",
    conversationId: "quant-source-checkpoint-conversation",
    query: "Research a public topic with source evidence",
    domain: "general",
    capabilityId: "general.public-web-research",
    executionPlan: {
      version: 1,
      route: "public-web-research",
      capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      createdAt,
      steps: [{ stepId: "search", instruction: "Collect public source evidence.", expectedOutcome: "Persisted source evidence." }],
    },
  });
  const fingerprint = "a1b2c3d4";
  const next = recordEntityTaskCapabilityCheckpoint(created.state, created.task.taskId, {
    stageId: "quantitative-sensitivity",
    stageIndex: 58,
    status: "completed",
    inputFingerprint: fingerprint,
    agentId: "quant-strategist",
    executorId: "entity-core-finance-news-quant",
    summary: "Hash-bound source sensitivity persisted.",
    evidenceMemoryIds: [],
    output: {
      sources: [source],
      quantSourceCandidateReview: candidateReview,
      quantSourceSensitivity: sensitivity,
    },
  }, new Date());
  const saved = getEntityTaskCapabilityCheckpoint(next, created.task.taskId, "quantitative-sensitivity", fingerprint);
  assert.equal(saved?.status, "completed");
  assert.equal(saved.output.sources[0].pageExcerptSha256, source.pageExcerptSha256);
  assert.equal(saved.output.quantSourceCandidateReview.candidate.candidateId, candidateReview.candidate.candidateId);
  assert.equal(saved.output.quantSourceSensitivity.resultHash, sensitivity.resultHash);
  assert.equal(saved.output.quantSourceSensitivity.baseValue, 95_000_000_000);
});

test("checkpoint normalizers preserve only bounded source and calculation fields", async () => {
  const source = await capturedSource(oneClaim);
  const review = await assessEntityCoreQuantSourceCandidates([source]);
  const sensitivity = await createEntityCoreQuantSourceSensitivity(review.candidate);
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview(review).candidate.candidateId, review.candidate.candidateId);
  assert.equal(normalizeEntityCoreQuantSourceSensitivity(sensitivity).resultHash, sensitivity.resultHash);

  const invalidReview = normalizeEntityCoreQuantSourceCandidateReview({
    ...review,
    candidate: { ...review.candidate, extraPrompt: "untrusted-field" },
  });
  assert.equal(invalidReview.candidate.extraPrompt, undefined);
  const invalidSensitivity = normalizeEntityCoreQuantSourceSensitivity({
    ...sensitivity,
    scenarios: [{ label: "Bull", changePercent: 1000, value: 999999 }],
  });
  assert.equal(invalidSensitivity, null);
  assert.equal(normalizeEntityCoreQuantSourceCandidateReview({
    ...review,
    status: "passed",
    candidateCount: 2,
  }), null);
});

test("rejects stale or implausibly future-dated page captures even when their hash matches", async () => {
  const stale = await capturedSource(oneClaim, { pageRetrievedAt: "2026-10-01T00:00:00.000Z" });
  const future = await capturedSource(oneClaim, { pageRetrievedAt: "2027-01-01T00:00:00.000Z" });
  const oldReview = await assessEntityCoreQuantSourceCandidates([stale]);
  const futureReview = await assessEntityCoreQuantSourceCandidates([future]);
  assert.equal(oldReview.status, "invalid_capture");
  assert.equal(futureReview.status, "invalid_capture");
  assert.deepEqual(await extractEntityCoreQuantSourceCandidates([stale]), []);

  const fresh = await capturedSource(oneClaim);
  const approvedCandidate = (await assessEntityCoreQuantSourceCandidates([fresh])).candidate;
  await assert.rejects(
    createEntityCoreQuantSourceSensitivity({
      ...approvedCandidate,
      sourcePageRetrievedAt: "2026-10-01T00:00:00.000Z",
    }),
    /Risk-reviewed, unverified numeric source candidate is required/,
  );
});
