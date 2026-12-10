import test from "node:test";
import assert from "node:assert/strict";
import { getEntityCoreCapabilities } from "../src/entity-core-capabilities.ts";
import { ENTITY_CORE_APPLICATION_EXECUTOR_IDS, getEntityCoreSkills } from "../src/entity-core-skills.ts";

const capabilities = getEntityCoreCapabilities({
  indexedDbSupported: true,
  localModelLoaded: false,
  browserWorkerSupported: true,
  fileApiSupported: true,
  githubReadOnlyAvailable: true,
  renderReadOnlyAvailable: true,
});

const completeExecutors = [...ENTITY_CORE_APPLICATION_EXECUTOR_IDS];

function skillIndex(skills) {
  return new Map(skills.map((skill) => [skill.skillId, skill]));
}

test("Entity Core skills register only when every required executor is present", () => {
  const skills = skillIndex(getEntityCoreSkills(capabilities, completeExecutors));

  for (const id of [
    "general.conversation-assistance",
    "general.coding-assistance",
    "general.public-web-research",
    "general.local-document-analysis",
    "general.source-code-review",
    "general.github-repository-review",
    "general.render-service-diagnostics",
    "general.task-trace-review",
    "general.first-party-experience-review",
    "general.evolution-review",
    "finance-news.direct-research",
    "finance-news.commander-handoff",
  ]) {
    assert.equal(skills.get(id)?.registered, true, id + " should have its full executor set");
  }

  assert.equal(skills.get("general.conversation-assistance")?.status, "user-opt-in",
    "A registered conversation handler still requires the user to load a model.");
  assert.equal(skills.get("general.coding-assistance")?.status, "user-opt-in",
    "A registered coding handler still requires the user to load a model.");
  const evolution = skills.get("general.evolution-review");
  assert.equal(evolution?.handlerId, "reviewEvolution");
  assert.equal(evolution?.status, "user-opt-in");
  assert.equal(evolution?.approvalGate, "commander-human-review");
  assert.equal(evolution?.registered, true);
  assert.match(evolution?.dataBoundary ?? "", /owner action only/i);
  assert.equal(skills.get("general.connected-app-review")?.registered, false,
    "Connected-app comparison stays unavailable until its dedicated executor exists.");
  assert.equal(skills.get("general.source-linked-synthesis")?.registered, false,
    "Standalone evidence-linked synthesis stays unavailable until its dedicated executor exists.");
});

test("multi-agent skills fail closed when one required specialist executor is missing", () => {
  const withoutRiskAudit = completeExecutors.filter((id) => id !== "entity-core-public-research-risk-audit");
  const research = skillIndex(getEntityCoreSkills(capabilities, withoutRiskAudit));
  assert.equal(research.get("general.public-web-research")?.registered, false);
  assert.equal(research.get("general.public-web-research")?.status, "unavailable");

  const withoutQuant = completeExecutors.filter((id) => id !== "entity-core-finance-news-quant");
  const finance = skillIndex(getEntityCoreSkills(capabilities, withoutQuant));
  assert.equal(finance.get("finance-news.direct-research")?.registered, false);

  const withoutCommanderRiskReview = completeExecutors.filter((id) =>
    id !== "entity-core-finance-news-commander-risk-audit");
  const financeWithoutCommanderRiskReview = skillIndex(getEntityCoreSkills(capabilities, withoutCommanderRiskReview));
  assert.equal(financeWithoutCommanderRiskReview.get("finance-news.direct-research")?.registered, false,
    "Finance & News stays unavailable until final Commander report review is registered.");

  const withoutFinancePublish = completeExecutors.filter((id) =>
    id !== "entity-core-finance-news-publish");
  const financeWithoutPublish = skillIndex(getEntityCoreSkills(capabilities, withoutFinancePublish));
  assert.equal(financeWithoutPublish.get("finance-news.direct-research")?.registered, false,
    "Finance & News stays unavailable until its verified report publication executor is registered.");

  const withoutEvolution = completeExecutors.filter((id) => id !== "entity-core-evolution-review");
  const evolution = skillIndex(getEntityCoreSkills(capabilities, withoutEvolution));
  assert.equal(evolution.get("general.evolution-review")?.registered, false);
  assert.equal(evolution.get("general.evolution-review")?.status, "unavailable",
    "The owner-only Evolution skill stays unavailable without its registered BCL work unit.");

  const withoutUxRiskAudit = completeExecutors.filter((id) => id !== "entity-core-ux-review-risk-audit");
  const uxReview = skillIndex(getEntityCoreSkills(capabilities, withoutUxRiskAudit));
  assert.equal(uxReview.get("general.first-party-experience-review")?.registered, false,
    "UX review is unavailable until independent Risk Auditor verification is registered.");

  const withoutDocumentSynthesis = completeExecutors.filter((id) => id !== "entity-core-local-documents-synthesis");
  const documents = skillIndex(getEntityCoreSkills(capabilities, withoutDocumentSynthesis));
  assert.equal(documents.get("general.local-document-analysis")?.registered, false);
  assert.equal(documents.get("general.source-code-review")?.registered, false);
});

test("skill registry rejects malformed executor registration input instead of guessing availability", () => {
  assert.throws(() => getEntityCoreSkills(capabilities, null), /actual registered executor IDs/);
  assert.throws(() => getEntityCoreSkills(capabilities, ["entity-core-general-assistance", " "]),
    /actual registered executor IDs/);
});
