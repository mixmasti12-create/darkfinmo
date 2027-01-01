import assert from "node:assert/strict";
import test from "node:test";
import { createEntityCorePublicResearchChatResult, isEntityCorePublicResearchChatResult } from "../src/entity-core-chat-result.mjs";

const source = {
  title: "Source one",
  url: "https://example.org/source",
  publishedAt: "2026-12-31",
  retrievedAt: "2027-01-01T12:00:00.000Z",
  pageRetrievedAt: "2027-01-01T12:01:00.000Z",
  pageStatus: "retrieved-unverified",
};

function input(overrides = {}) {
  return {
    answer: "A bounded research answer with an explicit evidence boundary.",
    taskId: "task-public-research-1",
    sources: [source],
    evidenceRefs: ["memory-source-1"],
    searchRetrievedAt: "2027-01-01T12:00:00.000Z",
    completedAt: "2027-01-01T12:02:00.000Z",
    synthesisMode: "local-model",
    modelId: "local-model-1",
    riskAuditPassed: true,
    reportIntegrityPassed: true,
    ...overrides,
  };
}

test("public research result preserves source and task provenance in a versioned envelope", () => {
  const result = createEntityCorePublicResearchChatResult(input());
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.capabilityId, "general.public-web-research");
  assert.equal(result.taskRef.taskId, "task-public-research-1");
  assert.equal(result.sourceStatus, "accepted");
  assert.equal(result.evidence.status, "metadata_reviewed_claims_unverified");
  assert.deepEqual(result.evidence.refs, ["memory-source-1"]);
  assert.equal(result.evidence.verification.status, "passed");
  assert.equal(result.evidence.verification.scope, "source_metadata_and_report_integrity_only");
  assert.equal(result.evidence.verification.sourceClaimsIndependentlyVerified, false);
  assert.equal(result.sources[0].url, source.url);
  assert.equal(result.timestamps.searchRetrievedAt, "2027-01-01T12:00:00.000Z");
  assert.deepEqual(result.timestamps.sourceRetrievedAt, ["2027-01-01T12:00:00.000Z"]);
  assert.deepEqual(result.timestamps.pageRetrievedAt, ["2027-01-01T12:01:00.000Z"]);
  assert.equal(result.degradedMode, "none");
});

test("retrieval-only results state model degradation without overstating evidence verification", () => {
  const result = createEntityCorePublicResearchChatResult(input({
    synthesisMode: "retrieval-only",
    modelId: null,
  }));
  assert.equal(result.synthesis.mode, "retrieval-only");
  assert.equal(result.degradedMode, "retrieval_only");
  assert.ok(result.limitations.some((item) => /deterministic retrieval digest/.test(item)));
  assert.equal(result.evidence.verification.sourceClaimsIndependentlyVerified, false);
});

test("empty-source and unavailable-provider outcomes are distinct and machine-readable", () => {
  const empty = createEntityCorePublicResearchChatResult(input({
    sources: [],
    evidenceRefs: [],
    searchRetrievedAt: "2027-01-01T12:00:00.000Z",
    warning: "All configured public search sources returned no eligible results.",
    synthesisMode: "retrieval-only",
    modelId: null,
  }));
  assert.equal(empty.sourceStatus, "no_usable_sources");
  assert.equal(empty.evidence.status, "none");
  assert.equal(empty.degradedMode, "no_usable_sources");

  const unavailable = createEntityCorePublicResearchChatResult(input({
    sources: [],
    evidenceRefs: [],
    searchRetrievedAt: null,
    warning: "Public research unavailable (HTTP 503 (search_unavailable)): upstream providers unavailable.",
    synthesisMode: "retrieval-only",
    modelId: null,
  }));
  assert.equal(unavailable.sourceStatus, "unavailable");
  assert.equal(unavailable.evidence.status, "unavailable");
  assert.equal(unavailable.degradedMode, "provider_unavailable");
});

test("rejects publication without Risk Auditor and report-integrity passes", () => {
  assert.throws(
    () => createEntityCorePublicResearchChatResult(input({ riskAuditPassed: false })),
    /passing Risk Auditor checks/,
  );
  assert.throws(
    () => createEntityCorePublicResearchChatResult(input({ reportIntegrityPassed: false })),
    /passing Risk Auditor checks/,
  );
});

test("rejects malformed source URLs, timestamps and excessive source counts", () => {
  assert.throws(() => createEntityCorePublicResearchChatResult(input({
    sources: [{ ...source, url: "http://example.org/source" }],
  })), /safe HTTPS/);
  assert.throws(() => createEntityCorePublicResearchChatResult(input({
    sources: [{ ...source, retrievedAt: "2027-01-01T12:00:00" }],
  })), /explicit timezone/);
  assert.throws(() => createEntityCorePublicResearchChatResult(input({
    sources: Array.from({ length: 9 }, (_, index) => ({ ...source, title: "Source " + index })),
  })), /source limit/);
});


test("serialized result envelopes are task-bound and reject altered verification claims", () => {
  const result = JSON.parse(JSON.stringify(createEntityCorePublicResearchChatResult(input())));
  assert.equal(isEntityCorePublicResearchChatResult(result, "task-public-research-1"), true);
  assert.equal(isEntityCorePublicResearchChatResult(result, "different-task"), false);
  assert.equal(isEntityCorePublicResearchChatResult({ ...result, schemaVersion: 2 }, "task-public-research-1"), false);
  assert.equal(isEntityCorePublicResearchChatResult({
    ...result,
    evidence: {
      ...result.evidence,
      verification: { ...result.evidence.verification, sourceClaimsIndependentlyVerified: true },
    },
  }, "task-public-research-1"), false);
});
