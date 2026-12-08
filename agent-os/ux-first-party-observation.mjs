import { createHash } from "node:crypto";

export const UX_FIRST_PARTY_OBSERVATION_MIN_CHARS = 20;
export const UX_FIRST_PARTY_OBSERVATION_MAX_CHARS = 5_000;

const REVIEW_CAVEATS = Object.freeze([
  "This index evaluates only whether topics are mentioned in the owner's supplied text.",
  "Mentioned does not mean the product passes a criterion; not-mentioned does not prove a product defect.",
  "No live page, DOM, screenshot, telemetry, analytics, customer account or external data was inspected.",
  "This is not a WCAG conformance result, usability study or product score; human reproduction and review remain required.",
  "The raw observation is processed in memory and is not included in persisted task input, evidence, invocation output or artifacts.",
]);

const DIMENSIONS = Object.freeze([
  {
    id: "task_clarity",
    label: "Task clarity and next action",
    patterns: /\b(?:primary action|next step|button|call to action|label|navigation|form|workflow|task flow|instruction)\b/i,
    reviewPrompt: "Check whether the user can identify the goal, primary action and expected next step.",
  },
  {
    id: "accessibility",
    label: "Accessibility and input support",
    patterns: /\b(?:accessibility|keyboard|focus|screen reader|contrast|alt text|semantic|tab order|captions|font size)\b/i,
    reviewPrompt: "Check keyboard operation, focus visibility, semantics, contrast and assistive-technology descriptions.",
  },
  {
    id: "mobile_layout",
    label: "Mobile and responsive layout",
    patterns: /\b(?:mobile|phone|responsive|viewport|small screen|touch target|tablet|horizontal scroll|breakpoint)\b/i,
    reviewPrompt: "Check narrow viewports, touch targets, content reflow and horizontal overflow.",
  },
  {
    id: "error_and_loading",
    label: "Errors, loading and empty states",
    patterns: /\b(?:error|loading|empty state|no results|retry|timeout|failed|failure|offline|progress|skeleton)\b/i,
    reviewPrompt: "Check progress, failure recovery and empty states for clear next actions.",
  },
  {
    id: "privacy_and_consent",
    label: "Privacy, permission and consent",
    patterns: /\b(?:privacy|permission|consent|personal data|account data|storage|retention|delete|sign out|upload|sharing)\b/i,
    reviewPrompt: "Check whether data access, storage, sharing and retention are disclosed and controlled.",
  },
  {
    id: "evidence_and_risk_disclosure",
    label: "Evidence, uncertainty and risk disclosure",
    patterns: /\b(?:source|evidence|verified|unverified|uncertainty|risk|warning|disclosure|timestamp|freshness|assumption|confidence)\b/i,
    reviewPrompt: "Check whether source, freshness, uncertainty, assumptions and risk are visible before consequential decisions.",
  },
]);

export function normalizeFirstPartyExperienceObservation(value) {
  if (typeof value !== "string") throw new Error("UX observation must be text.");
  const observation = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").trim();
  if (observation.length < UX_FIRST_PARTY_OBSERVATION_MIN_CHARS
    || observation.length > UX_FIRST_PARTY_OBSERVATION_MAX_CHARS) {
    throw new Error("Enter 20 to 5,000 characters of first-party product observations.");
  }
  if (/\b(?:password|passcode|api[\s_-]?key|secret|bearer token|access token|private key|recovery phrase)\b/i.test(observation)
    || /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(observation)
    || /\b(?:\+?\d[\d ()-]{8,}\d)\b/.test(observation)) {
    throw new Error("Remove credentials, contact details and personal account information before reviewing product observations.");
  }
  return observation;
}

export function hashFirstPartyExperienceObservation(value) {
  const observation = normalizeFirstPartyExperienceObservation(value);
  return "sha256:" + createHash("sha256").update(observation, "utf8").digest("hex");
}

/**
 * This is a deterministic coverage index over owner-provided text only.
 * It emits no excerpts or raw observation content and is not an accessibility
 * conformance check, usability study, live-site inspection or product score.
 */
export function buildFirstPartyExperienceCoverageIndex(value, options = {}) {
  const observation = normalizeFirstPartyExperienceObservation(value);
  const observationHash = hashFirstPartyExperienceObservation(observation);
  const dimensions = DIMENSIONS.map(dimension => ({
    id: dimension.id,
    label: dimension.label,
    coverage: dimension.patterns.test(observation) ? "mentioned" : "not-mentioned",
    reviewPrompt: dimension.reviewPrompt,
  }));
  return {
    reviewType: "owner-supplied-first-party-observation-index",
    observationHash,
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
    characterCount: observation.length,
    dimensions,
    caveats: [...REVIEW_CAVEATS],
  };
}

/**
 * Independently validates the exact persisted coverage-index envelope.
 * It deliberately validates fixed labels, prompts and caveats, rather than
 * attempting to reconstruct the private raw observation.
 */
export function validateFirstPartyExperienceCoverageIndex(value, expectedObservationHash) {
  const failResult = {
    passed: false,
    checks: {
      reviewTypeMatches: false,
      observationHashMatches: false,
      generatedAtValid: false,
      characterCountValid: false,
      dimensionSetComplete: false,
      fixedCaveatsMatch: false,
      noUnexpectedFields: false,
    },
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return failResult;
  const expectedTopKeys = [
    "reviewType", "observationHash", "generatedAt",
    "characterCount", "dimensions", "caveats",
  ].sort();
  const topKeys = Object.keys(value).sort();
  const noUnexpectedFields = topKeys.length === expectedTopKeys.length
    && expectedTopKeys.every((key, index) => key === topKeys[index]);
  const reviewTypeMatches = value.reviewType === "owner-supplied-first-party-observation-index";
  const observationHashMatches = typeof expectedObservationHash === "string"
    && /^sha256:[a-f0-9]{64}$/.test(expectedObservationHash)
    && value.observationHash === expectedObservationHash;
  const generatedAtValid = typeof value.generatedAt === "string"
    && Number.isFinite(Date.parse(value.generatedAt));
  const characterCountValid = Number.isInteger(value.characterCount)
    && value.characterCount >= UX_FIRST_PARTY_OBSERVATION_MIN_CHARS
    && value.characterCount <= UX_FIRST_PARTY_OBSERVATION_MAX_CHARS;
  const dimensions = Array.isArray(value.dimensions) ? value.dimensions : [];
  const dimensionSetComplete = dimensions.length === DIMENSIONS.length
    && dimensions.every((item, index) => {
      const expected = DIMENSIONS[index];
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const keys = Object.keys(item).sort();
      return keys.join(",") === "coverage,id,label,reviewPrompt"
        && item.id === expected.id
        && item.label === expected.label
        && item.reviewPrompt === expected.reviewPrompt
        && (item.coverage === "mentioned" || item.coverage === "not-mentioned");
    });
  const caveats = Array.isArray(value.caveats) ? value.caveats : [];
  const fixedCaveatsMatch = caveats.length === REVIEW_CAVEATS.length
    && REVIEW_CAVEATS.every((item, index) => caveats[index] === item);
  const checks = {
    reviewTypeMatches,
    observationHashMatches,
    generatedAtValid,
    characterCountValid,
    dimensionSetComplete,
    fixedCaveatsMatch,
    noUnexpectedFields,
  };
  return { passed: Object.values(checks).every(Boolean), checks };
}
