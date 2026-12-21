import {
  normalizeEntityExperienceObservation,
  reviewFirstPartyExperience,
} from "./entity-core-experience-review.ts";

const REQUIRED_DIMENSIONS = Object.freeze([
  "task-clarity",
  "accessibility",
  "mobile-layout",
  "error-and-loading",
  "privacy-and-consent",
  "evidence-and-risk-disclosure",
]);

function sameJson(left, right) {
  try { return JSON.stringify(left) === JSON.stringify(right); } catch { return false; }
}

/**
 * Verify the integrity of UX Intelligence's deterministic report against the
 * same ephemeral user observation. This validates report provenance and shape;
 * it does not establish actual usability, accessibility or WCAG conformance.
 */
export function verifyEntityCoreExperienceReview(observation, report) {
  const checks = [];
  const add = (checkId, passed) => checks.push({ checkId, status: passed ? "passed" : "failed" });
  let normalizedObservation = null;
  try {
    normalizedObservation = normalizeEntityExperienceObservation(observation);
  } catch {
    normalizedObservation = null;
  }
  const observationValid = normalizedObservation !== null;
  add("source_observation_valid", observationValid);

  const reportObject = report && typeof report === "object" && !Array.isArray(report);
  const timestamp = reportObject && typeof report.generatedAt === "string"
    ? new Date(report.generatedAt) : null;
  const timestampValid = Boolean(timestamp && Number.isFinite(timestamp.getTime())
    && timestamp.toISOString() === report.generatedAt);
  add("report_timestamp_valid", timestampValid);

  let expected = null;
  if (observationValid && timestampValid) {
    try { expected = reviewFirstPartyExperience(normalizedObservation, timestamp); } catch { expected = null; }
  }
  const metadataMatches = Boolean(expected && reportObject
    && report.reviewType === expected.reviewType
    && report.generatedAt === expected.generatedAt
    && report.characterCount === expected.characterCount);
  add("report_metadata_matches_observation", metadataMatches);

  const dimensionsMatch = Boolean(expected && Array.isArray(report?.dimensions)
    && report.dimensions.length === REQUIRED_DIMENSIONS.length
    && report.dimensions.every((item, index) => item?.id === REQUIRED_DIMENSIONS[index])
    && sameJson(report.dimensions, expected.dimensions));
  add("dimension_inventory_and_coverage_match", dimensionsMatch);

  const quotesMatch = Boolean(expected && Array.isArray(report?.dimensions)
    && report.dimensions.every((item, index) => item.evidenceQuote === expected.dimensions[index].evidenceQuote));
  add("evidence_quotes_are_source_verbatim", quotesMatch);

  const caveatsMatch = Boolean(expected && sameJson(report?.caveats, expected.caveats));
  add("scope_caveats_preserved", caveatsMatch);

  const knownKeys = reportObject && Object.keys(report).every((key) =>
    ["reviewType", "generatedAt", "characterCount", "dimensions", "caveats"].includes(key));
  add("report_contains_only_allowlisted_fields", Boolean(knownKeys));

  const passed = checks.every((item) => item.status === "passed");
  return {
    verificationStatus: passed ? "passed" : "failed",
    summary: passed
      ? "Risk Auditor recomputed the six-dimension UX observation index and confirmed its timestamp, coverage, verbatim quotes and scope caveats. This does not verify actual interface behavior or accessibility conformance."
      : "Risk Auditor could not reproduce the UX Intelligence report exactly from the supplied observation. The report is blocked from completion.",
    checks,
  };
}
