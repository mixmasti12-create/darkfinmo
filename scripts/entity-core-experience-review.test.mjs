import assert from "node:assert/strict";
import test from "node:test";
import {
  ENTITY_EXPERIENCE_REVIEW_MAX_CHARS,
  ENTITY_EXPERIENCE_REVIEW_MIN_CHARS,
  reviewFirstPartyExperience,
} from "../src/entity-core-experience-review.ts";
import {
  verifyEntityCoreExperienceReview,
} from "../src/entity-core-experience-review-audit.mjs";

const GENERATED_AT = new Date("2026-12-21T12:00:00.000Z");

function makeReview(observation) {
  const report = reviewFirstPartyExperience(observation, GENERATED_AT);
  return {
    report,
    audit: verifyEntityCoreExperienceReview(observation, report),
  };
}

test("the shared 20-character minimum is accepted by UX Intelligence and the Risk Auditor", () => {
  const observation = "button label unclear";
  assert.equal(observation.length, ENTITY_EXPERIENCE_REVIEW_MIN_CHARS);
  const { report, audit } = makeReview(observation);

  assert.equal(report.characterCount, ENTITY_EXPERIENCE_REVIEW_MIN_CHARS);
  assert.equal(report.reviewType, "user-supplied-first-party-observation-index");
  assert.equal(report.dimensions.length, 6);
  assert.equal(audit.verificationStatus, "passed");
  assert.ok(audit.checks.every((check) => check.status === "passed"));

  const padded = makeReview("  " + observation + " \n");
  assert.equal(padded.report.characterCount, ENTITY_EXPERIENCE_REVIEW_MIN_CHARS);
  assert.equal(padded.audit.verificationStatus, "passed");
});

test("UX intake rejects text outside the shared bounds and rejects non-text input", () => {
  assert.throws(
    () => reviewFirstPartyExperience("short note about ui"),
    /20 to 5,000 characters/,
  );
  assert.throws(
    () => reviewFirstPartyExperience("x".repeat(ENTITY_EXPERIENCE_REVIEW_MAX_CHARS + 1)),
    /20 to 5,000 characters/,
  );
  assert.throws(
    () => reviewFirstPartyExperience(null),
    /must be text/,
  );
});

test("UX intake rejects credentials and personal contact details", () => {
  for (const observation of [
    "This password must not be copied into a UX review report.",
    "Contact the user at sam@example.com for this product issue.",
    "Call 123-456-7890 to discuss the mobile layout problem.",
    "The API key is secret and must not be shown to UX Intelligence.",
  ]) {
    assert.throws(
      () => reviewFirstPartyExperience(observation),
      /Remove credentials, contact details and personal account information/,
    );
  }
});

test("UX Intelligence covers all six review dimensions with verbatim excerpts and explicit scope caveats", () => {
  const observation = [
    "The primary action button label identifies the next step.",
    "Accessibility keyboard focus and screen reader labels need review.",
    "Mobile responsive viewport and touch target sizing need review.",
    "Error and loading state explain retry.",
    "Privacy permission and consent disclose retention.",
    "Source evidence timestamp and risk uncertainty need disclosure.",
  ].join(" ");

  const { report, audit } = makeReview(observation);
  assert.deepEqual(
    report.dimensions.map((dimension) => dimension.id),
    [
      "task-clarity",
      "accessibility",
      "mobile-layout",
      "error-and-loading",
      "privacy-and-consent",
      "evidence-and-risk-disclosure",
    ],
  );
  assert.ok(report.dimensions.every((dimension) => dimension.coverage === "mentioned"));
  for (const dimension of report.dimensions) {
    assert.ok(dimension.evidenceQuote);
    assert.ok(observation.includes(dimension.evidenceQuote));
  }
  assert.equal(report.characterCount, observation.length);
  assert.ok(report.caveats.some((caveat) => /did not inspect the live website/i.test(caveat)));
  assert.ok(report.caveats.some((caveat) => /not a WCAG conformance result/i.test(caveat)));
  assert.ok(report.caveats.some((caveat) => /not saved to Entity Core memory/i.test(caveat)));
  assert.equal(audit.verificationStatus, "passed");
});

test("Risk Auditor blocks report timestamp, quote, dimension, caveat, count and field tampering", () => {
  const observation = [
    "Primary action label and next step are clear.",
    "Accessibility keyboard focus needs review.",
    "Mobile responsive layout supports touch targets.",
    "Error loading state explains retry.",
    "Privacy permission and consent explain retention.",
    "Evidence source timestamp and risk uncertainty are visible.",
  ].join(" ");
  const report = reviewFirstPartyExperience(observation, GENERATED_AT);

  const tamperedReports = [
    { ...structuredClone(report), generatedAt: "not-a-timestamp" },
    {
      ...structuredClone(report),
      dimensions: report.dimensions.map((dimension, index) =>
        index === 0 ? { ...dimension, evidenceQuote: "altered evidence" } : dimension),
    },
    {
      ...structuredClone(report),
      dimensions: [report.dimensions[1], report.dimensions[0], ...report.dimensions.slice(2)],
    },
    { ...structuredClone(report), caveats: report.caveats.slice(1) },
    { ...structuredClone(report), characterCount: report.characterCount + 1 },
    { ...structuredClone(report), internalNotes: "unreviewed extension" },
  ];

  for (const changed of tamperedReports) {
    const verification = verifyEntityCoreExperienceReview(observation, changed);
    assert.equal(verification.verificationStatus, "failed");
    assert.ok(verification.checks.some((check) => check.status === "failed"));
  }
});
