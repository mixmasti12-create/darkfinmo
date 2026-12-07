import test from "node:test";
import assert from "node:assert/strict";
import { verifyEntityConnectorEvidence } from "../src/entity-core-connector-evidence-audit.mjs";

const GITHUB = {
  handled: true,
  provider: "github",
  context: [
    "GitHub repository: example/project",
    "Access: explicitly selected repository, authenticated GitHub App user session, read-only only.",
    "No repository write, commit, PR creation, merge, workflow dispatch or secret access was performed.",
  ].join("\n"),
  sources: [{
    title: "example/project · README",
    url: "https://github.com/example/project",
    snippet: "Read-only repository metadata.",
    publishedAt: null,
    retrievedAt: "2026-12-08T00:00:00.000Z",
  }],
};
const RENDER = {
  handled: true,
  provider: "render",
  context: [
    "Selected Render service: api",
    "Access: explicitly selected Render service, authenticated account, read-only only.",
    "No environment variables, secrets, deploys, restarts, rollbacks or configuration writes were accessed.",
  ].join("\n"),
  sources: [{
    title: "api · Render service metadata",
    url: "https://api-example.onrender.com",
    snippet: "Service metadata returned.",
    publishedAt: null,
    retrievedAt: "2026-12-08T00:00:00.000Z",
  }],
};

test("GitHub connector evidence passes only its own bounded read-only citation contract", () => {
  const result = verifyEntityConnectorEvidence(GITHUB, "github");
  assert.equal(result.verificationStatus, "passed");
  assert.ok(result.checks.every((check) => check.status === "passed"));
});

test("Render connector evidence passes its own selected-service citation contract", () => {
  const result = verifyEntityConnectorEvidence(RENDER, "render");
  assert.equal(result.verificationStatus, "passed");
  assert.ok(result.checks.every((check) => check.status === "passed"));
});

test("connector evidence cannot be re-labelled as a different provider", () => {
  const result = verifyEntityConnectorEvidence(GITHUB, "render");
  assert.equal(result.verificationStatus, "failed");
  assert.ok(result.checks.some((check) => check.checkId === "connector_provider_matches_expected" && check.status === "failed"));
});

test("connector evidence rejects non-HTTPS and off-provider source URLs", () => {
  for (const url of ["http://github.com/example/project", "https://attacker.example/project", "https://user:pass@github.com/example/project"]) {
    const result = verifyEntityConnectorEvidence({
      ...GITHUB,
      sources: [{ ...GITHUB.sources[0], url }],
    }, "github");
    assert.equal(result.verificationStatus, "failed");
    assert.ok(result.checks.some((check) => check.checkId === "connector_source_urls_https_and_provider_scoped" && check.status === "failed"));
  }
});

test("connector evidence rejects malformed retrieval dates, duplicate sources and oversized excerpts", () => {
  const invalidDate = verifyEntityConnectorEvidence({
    ...GITHUB,
    sources: [{ ...GITHUB.sources[0], retrievedAt: "yesterday" }],
  }, "github");
  assert.ok(invalidDate.checks.some((check) => check.checkId === "connector_retrieval_timestamps_valid" && check.status === "failed"));

  const duplicate = verifyEntityConnectorEvidence({
    ...GITHUB,
    sources: [GITHUB.sources[0], GITHUB.sources[0]],
  }, "github");
  assert.ok(duplicate.checks.some((check) => check.checkId === "connector_source_urls_unique" && check.status === "failed"));

  const oversized = verifyEntityConnectorEvidence({
    ...GITHUB,
    sources: [{ ...GITHUB.sources[0], snippet: "x".repeat(851) }],
  }, "github");
  assert.ok(oversized.checks.some((check) => check.checkId === "connector_source_metadata_bounded" && check.status === "failed"));
});

test("connector evidence fails closed when the read-only context or sources are absent", () => {
  const noBoundary = verifyEntityConnectorEvidence({
    ...GITHUB,
    context: "Repository contents returned.",
  }, "github");
  assert.ok(noBoundary.checks.some((check) => check.checkId === "connector_read_only_boundary_explicit" && check.status === "failed"));

  const noSources = verifyEntityConnectorEvidence({
    ...GITHUB,
    sources: [],
  }, "github");
  assert.equal(noSources.verificationStatus, "failed");
});
