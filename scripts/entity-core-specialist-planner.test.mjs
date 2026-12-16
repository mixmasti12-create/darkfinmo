import test from "node:test";
import assert from "node:assert/strict";
import {
  selectEntityCoreSpecialistRequirement,
  buildEntityCorePublicResearchExpansionQuery,
} from "../src/entity-core-specialist-planner.mjs";

test("ordinary public research does not create a temporary specialist", () => {
  assert.equal(selectEntityCoreSpecialistRequirement({
    capabilityId: "general.public-web-research",
    route: "public-web-research",
    query: "What are the latest public reports about battery recycling?",
  }), null);
});

test("explicit deep public research selects only the reviewed public-source template", () => {
  const requirement = selectEntityCoreSpecialistRequirement({
    capabilityId: "general.public-web-research",
    route: "public-web-research",
    query: "Run a deep dive into battery recycling policy and industry evidence.",
  });
  assert.equal(requirement.templateId, "public-source-domain-researcher.v1");
  assert.equal(requirement.maxToolInvocations, 1);
  assert.equal(requirement.maxWallTimeMs, 120_000);
  assert.match(requirement.scope, /read-only public-source search/);
  assert.match(requirement.scope, /Do not claim that source statements are true/);
});

test("the public-source specialist never routes Finance, connectors or document-analysis work", () => {
  for (const [capabilityId, route] of [
    ["finance-news.direct-research", "finance-news-direct-research"],
    ["general.github-readonly", "github-readonly"],
    ["general.local-document-analysis", "local-document-analysis"],
  ]) {
    assert.equal(selectEntityCoreSpecialistRequirement({
      capabilityId,
      route,
      query: "Perform a comprehensive investigation.",
    }), null);
  }
});

test("the expansion query is deterministic, bounded and never contains permission/tool overrides", () => {
  assert.equal(
    buildEntityCorePublicResearchExpansionQuery("Run a deep dive into battery recycling policy."),
    "Run a into battery recycling policy. official reports primary sources",
  );
  assert.ok(buildEntityCorePublicResearchExpansionQuery("x".repeat(2_000)).length <= 400);
  assert.throws(() => buildEntityCorePublicResearchExpansionQuery(" "), /Research request/);
});

test("the intent gate does not select a specialist from an unsupported request shape", () => {
  assert.throws(() => selectEntityCoreSpecialistRequirement(null), /input must be an object/);
  assert.equal(selectEntityCoreSpecialistRequirement({
    capabilityId: "general.public-web-research",
    route: "public-web-research",
    query: "Please search the web.",
  }), null);
});
